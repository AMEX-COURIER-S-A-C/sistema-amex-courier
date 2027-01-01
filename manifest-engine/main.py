import asyncio
import gc
import hmac
import ipaddress
import os
import socket
import statistics
import time
import uuid
from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional
from urllib.parse import urlparse

import httpx
import uvicorn
from fastapi import Depends, FastAPI, File, Header, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from ai_rescue import ProviderCircuitBreaker, rescue_page_with_ai
from config import (
    AI_RESCUE_DPI,
    ENGINE_VERSION,
    GEMINI_API_KEY,
    GEMINI_MANIFEST_MODEL,
    JOB_TTL_SECONDS,
    MANIFEST_ENGINE_API_KEY,
    MAX_AI_RESCUE_PAGES_PER_JOB,
    MAX_CONCURRENT_JOBS,
    MAX_DOWNLOAD_BYTES,
    OCR_RENDER_DPI,
    OPENAI_API_KEY,
    OPENAI_MANIFEST_MODEL,
)
from local_ocr import get_local_ocr_info, run_local_ocr
from omr_detector import detect_modalidad_omr
from parser import parse_header_from_boxes, parse_page_table_from_boxes
from preprocessor import (
    deskew_image,
    detect_table_h_lines,
    encode_jpeg_base64,
    enhance_for_ocr,
    estimate_visual_table_rows,
    open_document_source,
    render_page_bgr,
)
from reconciler import detect_duplicate_wrs, reconcile_manifest

app = FastAPI(
    title="AMEX TIB Hybrid Manifest Engine v3 (RapidOCR + Multi-IA Rescue)",
    version=ENGINE_VERSION,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
)

JOB_SEMAPHORE = asyncio.Semaphore(MAX_CONCURRENT_JOBS)


def _get_rss_mb() -> float:
    """Lee el consumo real de RAM (VmRSS) del proceso en Linux sin dependencias externas."""
    try:
        with open("/proc/self/status", "r", encoding="utf-8") as fh:
            for line in fh:
                if line.startswith("VmRSS:"):
                    kb = float(line.split()[1])
                    return round(kb / 1024.0, 1)
    except Exception:
        pass
    return 0.0


def verify_engine_key(x_engine_key: Optional[str] = Header(default=None)) -> None:
    """Valida autenticación compartida X-Engine-Key en tiempo constante."""
    if not MANIFEST_ENGINE_API_KEY:
        return
    if not x_engine_key or not hmac.compare_digest(x_engine_key.strip(), MANIFEST_ENGINE_API_KEY):
        raise HTTPException(status_code=401, detail="Unauthorized: X-Engine-Key inválida o ausente.")


def _validate_download_url(raw_url: str) -> str:
    """Bloquea esquemas no-HTTPS y direcciones privadas/localhost (protección SSRF)."""
    url = (raw_url or "").strip()
    parsed = urlparse(url)
    if parsed.scheme != "https" or not parsed.hostname:
        raise HTTPException(status_code=400, detail="download_url debe usar HTTPS y un host válido.")

    host = parsed.hostname
    try:
        infos = socket.getaddrinfo(host, parsed.port or 443, type=socket.SOCK_STREAM)
    except Exception:
        raise HTTPException(status_code=400, detail=f"No se pudo resolver el host de descarga: {host}")

    for info in infos:
        ip_str = info[4][0]
        ip_obj = ipaddress.ip_address(ip_str)
        if (
            ip_obj.is_private
            or ip_obj.is_loopback
            or ip_obj.is_link_local
            or ip_obj.is_multicast
            or ip_obj.is_reserved
            or ip_obj.is_unspecified
        ):
            raise HTTPException(status_code=400, detail="URL de descarga bloqueada por política SSRF.")
    return url


async def _download_remote_file(download_url: str) -> bytes:
    """Descarga el archivo directamente desde Cloudflare R2 (presigned GET) con límite de tamaño."""
    safe_url = _validate_download_url(download_url)
    chunks: List[bytes] = []
    total = 0

    async with httpx.AsyncClient(timeout=httpx.Timeout(60.0, connect=15.0), follow_redirects=True) as client:
        async with client.stream("GET", safe_url) as response:
            if response.status_code != 200:
                raise HTTPException(
                    status_code=502,
                    detail=f"No se pudo descargar el documento desde R2 (HTTP {response.status_code}).",
                )
            async for chunk in response.aiter_bytes(chunk_size=128 * 1024):
                total += len(chunk)
                if total > MAX_DOWNLOAD_BYTES:
                    raise HTTPException(status_code=413, detail="El documento excede el tamaño máximo permitido.")
                chunks.append(chunk)

    return b"".join(chunks)


@dataclass
class JobState:
    job_id: str
    filename: str
    status: str = "queued"  # queued | downloading | processing | rescuing | completed | failed
    stage: int = 1  # 1: descarga/preparación, 2: OCR local, 3: rescate IA / conciliación
    current_page: int = 0
    total_pages: int = 0
    percent: int = 5
    message: str = "En cola del motor híbrido VPS..."
    created_at: float = field(default_factory=time.time)
    updated_at: float = field(default_factory=time.time)
    ocr_local_pages: int = 0
    ai_rescue_openai_pages: int = 0
    ai_rescue_gemini_pages: int = 0
    wrs_extracted: int = 0
    warnings: List[str] = field(default_factory=list)
    result: Optional[Dict[str, Any]] = None
    error: Optional[str] = None


JOBS: Dict[str, JobState] = {}


def _purge_expired_jobs() -> None:
    now = time.time()
    expired = [
        jid
        for jid, st in JOBS.items()
        if st.status in ("completed", "failed") and (now - st.updated_at) > JOB_TTL_SECONDS
    ]
    for jid in expired:
        JOBS.pop(jid, None)


class JobCreatePayload(BaseModel):
    download_url: str
    filename: str = "manifiesto.pdf"
    content_type: str = "application/pdf"
    r2_key: Optional[str] = None


def _process_single_page_local_sync(
    doc,
    single_image,
    page_idx: int,
    inherited_layout: Optional[Dict[str, float]],
) -> Dict[str, Any]:
    """
    Ejecuta en hilo worker (sin bloquear el event loop) el render, deskew, mejora y RapidOCR
    de UNA sola página, liberando los arrays OpenCV antes de retornar.
    """
    page_num = page_idx + 1
    is_first = page_idx == 0

    raw_bgr = render_page_bgr(doc, single_image, page_idx, dpi=OCR_RENDER_DPI)
    deskewed, angle = deskew_image(raw_bgr)
    del raw_bgr

    enhanced = enhance_for_ocr(deskewed)
    boxes = run_local_ocr(enhanced)
    h, w = enhanced.shape[:2]

    header_data = None
    header_conf = 1.0
    if is_first:
        modalidad_omr = detect_modalidad_omr(deskewed, boxes)
        header_data, header_conf = parse_header_from_boxes(boxes, h, modalidad_omr=modalidad_omr)

    # Estimar filas visuales y bordes horizontales de celda para celdas WR multilínea
    tentative_top = int(h * 0.22) if is_first else 0
    visual_rows = estimate_visual_table_rows(deskewed, table_top_y=tentative_top)
    row_dividers = detect_table_h_lines(deskewed)

    table_parsed = parse_page_table_from_boxes(
        boxes=boxes,
        img_width=w,
        img_height=h,
        page_num=page_num,
        is_first_page=is_first,
        inherited_layout=inherited_layout,
        visual_row_estimate=visual_rows,
        row_dividers=row_dividers,
    )

    if is_first and header_conf < 0.70:
        table_parsed["needs_ai_rescue"] = True
        table_parsed["rescue_reasons"].append("encabezado de página 1 incompleto (# paquetes no detectado)")

    del deskewed
    del enhanced

    return {
        "page_num": page_num,
        "skew_angle": angle,
        "header": header_data,
        "header_conf": header_conf,
        "rows": table_parsed["rows"],
        "layout": table_parsed["layout"],
        "avg_conf": table_parsed["avg_conf"],
        "min_conf": table_parsed["min_conf"],
        "suspect_count": table_parsed["suspect_count"],
        "unparsed_wr_tokens": table_parsed["unparsed_wr_tokens"],
        "needs_ai_rescue": table_parsed["needs_ai_rescue"],
        "rescue_reasons": table_parsed["rescue_reasons"],
        "visual_row_estimate": table_parsed["visual_row_estimate"],
        "source": "ocr_local",
    }


def _render_page_for_ai_sync(doc, single_image, page_idx: int) -> str:
    raw_bgr = render_page_bgr(doc, single_image, page_idx, dpi=AI_RESCUE_DPI)
    deskewed, _ = deskew_image(raw_bgr)
    del raw_bgr
    b64 = encode_jpeg_base64(deskewed, max_width=1650, quality=88)
    del deskewed
    return b64


async def run_hybrid_manifest_pipeline(
    file_bytes: bytes,
    filename: str,
    content_type: str,
    job: Optional[JobState] = None,
) -> Dict[str, Any]:
    """
    Pipeline Híbrido v3:
    1) Streaming página por página con RapidOCR + OpenCV ($0 en páginas nítidas).
    2) Rescate selectivo Multi-IA (OpenAI principal → Gemini respaldo) SOLO en páginas dudosas
       o cuando el conteo global no cuadra con el encabezado (corte temprano al lograr cuadre).
    3) Reconciliación completa (AMX y Solo-WR), detección de duplicados y telemetría detallada.
    """
    t0 = time.monotonic()

    doc, single_image, total_pages = await asyncio.to_thread(
        open_document_source, file_bytes, filename, content_type
    )
    if total_pages <= 0:
        raise HTTPException(status_code=400, detail="No se pudieron extraer páginas legibles del documento.")

    if job:
        job.status = "processing"
        job.stage = 2
        job.total_pages = total_pages
        job.percent = 12
        job.message = f"Analizando {total_pages} página(s) con OCR local en VPS..."
        job.updated_at = time.time()

    encabezado_global: Dict[str, Any] = {
        "fecha_vuelo": "",
        "cliente": "AMEX",
        "modalidad": "OFICINA",
        "guias_declaradas": 0,
        "paquetes_declarados": 0,
    }

    page_results: List[Dict[str, Any]] = []
    inherited_layout: Optional[Dict[str, float]] = None
    breaker = ProviderCircuitBreaker()
    warnings: List[str] = []
    openai_usage_agg: Dict[str, Any] = {
        "model": OPENAI_MANIFEST_MODEL,
        "prompt_tokens": 0,
        "completion_tokens": 0,
        "total_tokens": 0,
        "cached_tokens": 0,
    }

    try:
        # FASE 1: OCR local streaming página por página ($0)
        for idx in range(total_pages):
            p_res = await asyncio.to_thread(
                _process_single_page_local_sync,
                doc,
                single_image,
                idx,
                inherited_layout,
            )
            page_results.append(p_res)

            if idx == 0:
                if p_res.get("header"):
                    encabezado_global.update(p_res["header"])
                if p_res.get("layout", {}).get("detected_header"):
                    inherited_layout = p_res["layout"]
            elif inherited_layout is None and p_res.get("layout", {}).get("detected_header"):
                inherited_layout = p_res["layout"]

            # Liberar periódicamente para mantener RSS bajo en PDFs largos
            if (idx + 1) % 4 == 0:
                gc.collect()

            if job:
                wrs_so_far = sum(
                    len(r.get("wrs") or []) for pr in page_results for r in pr["rows"]
                )
                job.current_page = idx + 1
                job.wrs_extracted = wrs_so_far
                job.ocr_local_pages = idx + 1
                job.percent = 12 + int(((idx + 1) / total_pages) * 63)
                job.message = f"Página {idx + 1}/{total_pages} • OCR local ($0): {wrs_so_far} WRs extraídos"
                job.updated_at = time.time()

        # FASE 2: Rescate selectivo Multi-IA (OpenAI -> Gemini) solo cuando hace falta
        rescued_indices = set()
        rescue_budget = MAX_AI_RESCUE_PAGES_PER_JOB

        async def _try_rescue_page(p_idx: int, reason_text: str) -> bool:
            nonlocal rescue_budget
            if p_idx in rescued_indices or rescue_budget <= 0:
                return False
            rescued_indices.add(p_idx)
            rescue_budget -= 1

            p_num = p_idx + 1
            if job:
                job.status = "rescuing"
                job.stage = 3
                job.message = f"Rescate IA en página {p_num}/{total_pages} ({reason_text})..."
                job.updated_at = time.time()

            img_b64 = await asyncio.to_thread(_render_page_for_ai_sync, doc, single_image, p_idx)
            res = await rescue_page_with_ai(
                img_base64=img_b64,
                page_num=p_num,
                is_first_page=(p_idx == 0),
                breaker=breaker,
                reason=reason_text,
            )
            del img_b64

            if res.usage:
                openai_usage_agg["prompt_tokens"] += int(res.usage.get("prompt_tokens") or 0)
                openai_usage_agg["completion_tokens"] += int(res.usage.get("completion_tokens") or 0)
                openai_usage_agg["total_tokens"] += int(res.usage.get("total_tokens") or 0)
                openai_usage_agg["cached_tokens"] += int(res.usage.get("cached_tokens") or 0)
                if res.usage.get("model"):
                    openai_usage_agg["model"] = str(res.usage["model"])

            if res.ok:
                # Reemplazar encabezado solo si pág. 1 devolvió valores útiles
                if p_idx == 0 and res.encabezado:
                    for k in ("fecha_vuelo", "cliente", "modalidad"):
                        if res.encabezado.get(k):
                            encabezado_global[k] = res.encabezado[k]
                    if res.encabezado.get("paquetes_declarados", 0) > 0:
                        encabezado_global["paquetes_declarados"] = res.encabezado["paquetes_declarados"]
                    if res.encabezado.get("guias_declaradas", 0) > 0:
                        encabezado_global["guias_declaradas"] = res.encabezado["guias_declaradas"]

                # Reemplazar filas de la página si la IA devolvió filas reales
                if res.rows:
                    page_results[p_idx]["rows"] = res.rows
                    page_results[p_idx]["source"] = f"rescate_{res.provider}"
                    page_results[p_idx]["suspect_count"] = 0
                    page_results[p_idx]["unparsed_wr_tokens"] = 0
                    page_results[p_idx]["needs_ai_rescue"] = False

                if job:
                    if res.provider == "openai":
                        job.ai_rescue_openai_pages += 1
                    elif res.provider == "gemini":
                        job.ai_rescue_gemini_pages += 1
                    job.ocr_local_pages = sum(1 for pr in page_results if pr["source"] == "ocr_local")
                    job.wrs_extracted = sum(
                        len(r.get("wrs") or []) for pr in page_results for r in pr["rows"]
                    )
                    job.updated_at = time.time()
                return True

            warn_msg = f"Pág. {p_num}: se mantuvo OCR local porque el rescate IA falló ({res.error})."
            warnings.append(warn_msg)
            page_results[p_idx]["rescue_error"] = res.error
            if job:
                job.warnings = list(warnings)
                job.updated_at = time.time()
            return False

        def _collect_all_rows() -> List[Dict[str, Any]]:
            out: List[Dict[str, Any]] = []
            for pr in page_results:
                out.extend(pr["rows"])
            return out

        initial_cuadre = reconcile_manifest(encabezado_global, _collect_all_rows())

        # 2a. Rescatar primero las páginas con errores reales de OCR local (baja confianza, celda ilegible o pág. 1 sin encabezado)
        immediate_candidates = [
            idx
            for idx, pr in enumerate(page_results)
            if pr.get("needs_ai_rescue")
            and (
                not initial_cuadre["cuadre_perfecto"]
                or pr.get("unparsed_wr_tokens", 0) > 0
                or pr.get("suspect_count", 0) > 0
                or (idx == 0 and pr.get("header_conf", 1.0) < 0.7)
            )
        ]
        # Priorizar página 1 si su encabezado falló, luego mayor cantidad de tokens ilegibles / sospechosos
        immediate_candidates.sort(
            key=lambda i: (
                0 if i == 0 and page_results[i].get("header_conf", 1.0) < 0.7 else 1,
                -page_results[i].get("unparsed_wr_tokens", 0),
                -page_results[i].get("suspect_count", 0),
                page_results[i].get("min_conf", 1.0),
            )
        )

        for p_idx in immediate_candidates:
            if rescue_budget <= 0:
                warnings.append(
                    f"Pág. {p_idx + 1}: marcada para revisión manual (se alcanzó el límite de {MAX_AI_RESCUE_PAGES_PER_JOB} páginas de rescate IA)."
                )
                continue
            reasons_str = "; ".join(page_results[p_idx].get("rescue_reasons") or ["baja confianza OCR"])
            await _try_rescue_page(p_idx, reasons_str)

        # 2b. Reconciliación global: si todavía hay descuadre, rescatar selectivamente las páginas más sospechosas
        current_cuadre = reconcile_manifest(encabezado_global, _collect_all_rows())

        if (
            not current_cuadre["cuadre_perfecto"]
            and encabezado_global.get("paquetes_declarados", 0) > 0
            and rescue_budget > 0
            and not (breaker.openai_disabled_reason and breaker.gemini_disabled_reason)
        ):
            # Calcular mediana de filas en páginas intermedias para detectar páginas con filas omitidas
            interior_counts = [
                len(pr["rows"])
                for idx, pr in enumerate(page_results)
                if 0 < idx < total_pages - 1 and len(pr["rows"]) > 0
            ]
            median_page_rows = statistics.median(interior_counts) if interior_counts else 0
            missing_wrs = current_cuadre["totales"]["diferencia_paquetes"] < 0

            scored_remaining: List[tuple[float, int, str]] = []
            for idx, pr in enumerate(page_results):
                if idx in rescued_indices:
                    continue
                score = 0.0
                reasons: List[str] = []

                if pr["unparsed_wr_tokens"] > 0:
                    score += pr["unparsed_wr_tokens"] * 50.0
                    reasons.append("celda WR no parseada")
                if pr["suspect_count"] > 0:
                    score += pr["suspect_count"] * 20.0
                    reasons.append("confianza baja")
                if pr["avg_conf"] > 0:
                    score += max(0.0, (0.98 - pr["avg_conf"]) * 120.0)
                if pr["visual_row_estimate"] > len(pr["rows"]):
                    gap = pr["visual_row_estimate"] - len(pr["rows"])
                    score += gap * 7.0
                    if gap >= 2:
                        reasons.append(f"posibles {gap} fila(s) omitida(s)")
                if missing_wrs and median_page_rows >= 10 and 0 < idx < total_pages - 1:
                    if len(pr["rows"]) < median_page_rows - 1:
                        shortfall = median_page_rows - len(pr["rows"])
                        score += shortfall * 14.0
                        reasons.append(f"{len(pr['rows'])} filas vs mediana {int(median_page_rows)}")
                if len(pr["rows"]) == 0:
                    score += 80.0
                    reasons.append("0 filas extraídas")

                if score > 0:
                    reason_label = ", ".join(reasons) if reasons else "verificación por descuadre global"
                    scored_remaining.append((score, idx, reason_label))

            scored_remaining.sort(key=lambda item: -item[0])

            for _score, p_idx, r_label in scored_remaining:
                if rescue_budget <= 0:
                    break
                if breaker.openai_disabled_reason and breaker.gemini_disabled_reason:
                    break
                await _try_rescue_page(p_idx, f"descuadre global ({r_label})")
                current_cuadre = reconcile_manifest(encabezado_global, _collect_all_rows())
                if current_cuadre["cuadre_perfecto"]:
                    break

        # FASE 3: Consolidar resultado final, alertas y telemetría
        todas_las_filas = _collect_all_rows()
        cuadre_final = reconcile_manifest(encabezado_global, todas_las_filas)
        duplicados = detect_duplicate_wrs(todas_las_filas)

        if duplicados:
            sample = ", ".join(
                f"{d['wr']} (pág. {'/'.join(str(p) for p in d['paginas'])})"
                for d in duplicados[:5]
            )
            warnings.append(f"Se detectaron {len(duplicados)} WR(s) duplicado(s): {sample}")

        warnings.extend(breaker.failover_events)

        ocr_local_count = sum(1 for pr in page_results if pr["source"] == "ocr_local")
        openai_count = sum(1 for pr in page_results if pr["source"] == "rescate_openai")
        gemini_count = sum(1 for pr in page_results if pr["source"] == "rescate_gemini")
        elapsed_ms = int((time.monotonic() - t0) * 1000)

        paginas_detalle = [
            {
                "pagina": pr["page_num"],
                "fuente": pr["source"],
                "filas": len(pr["rows"]),
                "wrs": sum(len(r.get("wrs") or []) for r in pr["rows"]),
                "confianza_promedio": pr["avg_conf"],
                "inclinacion_grados": pr["skew_angle"],
                "dudosos": pr["suspect_count"],
                "alerta": pr.get("rescue_error") or ("; ".join(pr["rescue_reasons"]) if pr.get("needs_ai_rescue") else None),
            }
            for pr in page_results
        ]

        encabezado_global["guias_extraidas"] = cuadre_final["totales"]["guias_extraidas"]
        encabezado_global["paquetes_extraidos"] = cuadre_final["totales"]["paquetes_extraidos"]
        encabezado_global["es_cuadre_perfecto"] = cuadre_final["cuadre_perfecto"]

        motor_label = (
            "vps_hybrid_rapidocr_local_zero_cost"
            if (openai_count == 0 and gemini_count == 0)
            else "vps_hybrid_rapidocr_plus_ai_rescue"
        )

        result_payload = {
            "success": True,
            "archivo": filename,
            "motor": motor_label,
            "engine_version": ENGINE_VERSION,
            "total_paginas": total_pages,
            "encabezado": encabezado_global,
            "cuadre": cuadre_final,
            "filas": todas_las_filas,
            "telemetria": {
                "tiempo_ms": elapsed_ms,
                "paginas_totales": total_pages,
                "paginas_ocr_local": ocr_local_count,
                "paginas_rescate_openai": openai_count,
                "paginas_rescate_gemini": gemini_count,
                "ahorro_ia_pct": round((ocr_local_count / max(1, total_pages)) * 100),
                "openai_estado": breaker.openai_disabled_reason or ("activo" if OPENAI_API_KEY else "no_configurado"),
                "gemini_estado": breaker.gemini_disabled_reason or ("activo" if GEMINI_API_KEY else "no_configurado"),
                "openai_usage": openai_usage_agg if openai_usage_agg["total_tokens"] > 0 else None,
                "wrs_duplicados": duplicados,
                "alertas": warnings,
                "paginas": paginas_detalle,
                "memoria_rss_mb": _get_rss_mb(),
            },
        }

        if job:
            job.status = "completed"
            job.stage = 3
            job.current_page = total_pages
            job.percent = 100
            job.ocr_local_pages = ocr_local_count
            job.ai_rescue_openai_pages = openai_count
            job.ai_rescue_gemini_pages = gemini_count
            job.wrs_extracted = cuadre_final["totales"]["paquetes_extraidos"]
            job.warnings = warnings
            job.message = (
                f"✓ Completado en {(elapsed_ms / 1000):.1f}s • {ocr_local_count} pág. OCR local ($0)"
                + (f" + {openai_count + gemini_count} pág. Rescate IA" if (openai_count + gemini_count) > 0 else "")
            )
            job.result = result_payload
            job.updated_at = time.time()

        return result_payload
    finally:
        if doc is not None:
            try:
                doc.close()
            except Exception:
                pass
        del single_image
        gc.collect()


async def _run_job_background(
    job: JobState,
    download_url: Optional[str] = None,
    file_bytes: Optional[bytes] = None,
    content_type: str = "application/pdf",
) -> None:
    try:
        async with JOB_SEMAPHORE:
            if file_bytes is None:
                job.status = "downloading"
                job.stage = 1
                job.percent = 8
                job.message = "Descargando documento directamente desde Cloudflare R2 al VPS..."
                job.updated_at = time.time()
                file_bytes = await _download_remote_file(download_url or "")

            await run_hybrid_manifest_pipeline(
                file_bytes=file_bytes,
                filename=job.filename,
                content_type=content_type,
                job=job,
            )
    except HTTPException as http_err:
        job.status = "failed"
        job.error = str(http_err.detail)
        job.message = f"Error: {http_err.detail}"
        job.updated_at = time.time()
    except Exception as exc:
        job.status = "failed"
        job.error = str(exc)
        job.message = f"Error interno en motor VPS: {exc}"
        job.updated_at = time.time()
    finally:
        file_bytes = None
        gc.collect()
        _purge_expired_jobs()


@app.get("/health")
def health():
    active_jobs = sum(1 for j in JOBS.values() if j.status in ("queued", "downloading", "processing", "rescuing"))
    return {
        "status": "ok",
        "service": "amex-manifest-engine-v3",
        "version": ENGINE_VERSION,
        "engine": "Hybrid-RapidOCR-OpenCV+MultiAI(OpenAI->Gemini)",
        "auth_enabled": bool(MANIFEST_ENGINE_API_KEY),
        "providers": {
            "local_ocr": "rapidocr_onnxruntime",
            "local_ocr_info": get_local_ocr_info(),
            "openai_configured": bool(OPENAI_API_KEY),
            "openai_model": OPENAI_MANIFEST_MODEL if OPENAI_API_KEY else None,
            "gemini_configured": bool(GEMINI_API_KEY),
            "gemini_model": GEMINI_MANIFEST_MODEL if GEMINI_API_KEY else None,
        },
        "active_jobs": active_jobs,
        "rss_mb": _get_rss_mb(),
    }


@app.post("/jobs/manifest", dependencies=[Depends(verify_engine_key)])
async def create_manifest_job(payload: JobCreatePayload):
    """Crea un job asíncrono descargando el archivo directo desde R2 (0 MB pasando por Vercel)."""
    _purge_expired_jobs()
    _validate_download_url(payload.download_url)

    job_id = uuid.uuid4().hex
    job = JobState(job_id=job_id, filename=payload.filename)
    JOBS[job_id] = job

    asyncio.create_task(
        _run_job_background(
            job=job,
            download_url=payload.download_url,
            content_type=payload.content_type,
        )
    )

    return {
        "job_id": job_id,
        "status": job.status,
        "message": job.message,
    }


@app.post("/jobs/manifest-upload", dependencies=[Depends(verify_engine_key)])
async def create_manifest_job_upload(file: UploadFile = File(...)):
    """Variante asíncrona para subida directa multipart cuando no se usa presigned R2."""
    _purge_expired_jobs()
    file_bytes = await file.read()
    if not file_bytes:
        raise HTTPException(status_code=400, detail="Archivo vacío.")
    if len(file_bytes) > MAX_DOWNLOAD_BYTES:
        raise HTTPException(status_code=413, detail="El archivo supera el tamaño máximo permitido.")

    job_id = uuid.uuid4().hex
    job = JobState(job_id=job_id, filename=file.filename or "manifiesto.pdf")
    JOBS[job_id] = job

    asyncio.create_task(
        _run_job_background(
            job=job,
            file_bytes=file_bytes,
            content_type=file.content_type or "application/pdf",
        )
    )

    return {
        "job_id": job_id,
        "status": job.status,
        "message": job.message,
    }


@app.get("/jobs/{job_id}", dependencies=[Depends(verify_engine_key)])
def get_manifest_job(job_id: str):
    """Consulta en vivo el estado y progreso real página por página del job."""
    job = JOBS.get(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Job no encontrado o expirado.")

    return {
        "job_id": job.job_id,
        "status": job.status,
        "stage": job.stage,
        "current_page": job.current_page,
        "total_pages": job.total_pages,
        "percent": job.percent,
        "message": job.message,
        "stats": {
            "ocr_local_pages": job.ocr_local_pages,
            "ai_rescue_openai_pages": job.ai_rescue_openai_pages,
            "ai_rescue_gemini_pages": job.ai_rescue_gemini_pages,
            "wrs_extracted": job.wrs_extracted,
            "warnings_count": len(job.warnings),
        },
        "result": job.result if job.status == "completed" else None,
        "error": job.error if job.status == "failed" else None,
    }


@app.post("/process-manifest-hd", dependencies=[Depends(verify_engine_key)])
async def process_manifest_hd_sync(file: UploadFile = File(...)):
    """Endpoint síncrono retrocompatible que usa el mismo motor híbrido v3."""
    file_bytes = await file.read()
    if not file_bytes:
        raise HTTPException(status_code=400, detail="Archivo vacío.")
    async with JOB_SEMAPHORE:
        return await run_hybrid_manifest_pipeline(
            file_bytes=file_bytes,
            filename=file.filename or "manifiesto.pdf",
            content_type=file.content_type or "application/pdf",
            job=None,
        )


if __name__ == "__main__":
    port = int(os.getenv("PORT", "8000"))
    uvicorn.run(app, host="0.0.0.0", port=port, log_level="info")
