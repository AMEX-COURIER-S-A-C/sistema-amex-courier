import json
import re
from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional, Tuple

import httpx

from config import (
    AI_REQUEST_TIMEOUT_SECONDS,
    GEMINI_API_KEY,
    GEMINI_FALLBACK_MODEL,
    GEMINI_MANIFEST_MODEL,
    OPENAI_API_KEY,
    OPENAI_MANIFEST_MODEL,
    OPENAI_REASONING_EFFORT,
    OPENAI_SERVICE_TIER,
)
from parser import canonical_amx, canonical_wr


@dataclass
class ProviderCircuitBreaker:
    """Evita reintentar un proveedor que ya agotó créditos (429) o rechazó credenciales (401/403) en el mismo job."""

    openai_disabled_reason: Optional[str] = None
    gemini_disabled_reason: Optional[str] = None
    failover_events: List[str] = field(default_factory=list)


@dataclass
class RescueResult:
    ok: bool
    provider: Optional[str] = None  # "openai" | "gemini" | None
    model: Optional[str] = None
    encabezado: Optional[Dict[str, Any]] = None
    rows: List[Dict[str, Any]] = field(default_factory=list)
    error: Optional[str] = None


def _clean_json_text(text: str) -> Dict[str, Any]:
    raw = (text or "").strip()
    if raw.startswith("```json"):
        raw = raw[7:]
    elif raw.startswith("```"):
        raw = raw[3:]
    if raw.endswith("```"):
        raw = raw[:-3]
    raw = raw.strip()
    try:
        parsed = json.loads(raw)
        if isinstance(parsed, dict):
            return parsed
    except Exception:
        m = re.search(r"\{.*\}", raw, re.DOTALL)
        if m:
            try:
                parsed = json.loads(m.group(0))
                if isinstance(parsed, dict):
                    return parsed
            except Exception:
                pass
    return {}


def _build_rescue_prompt(page_num: int, is_first_page: bool, reason: str = "") -> str:
    header_block = (
        """1. "encabezado" (Solo en página 1):
   - "fecha_vuelo": Texto en 'FECHA DE VUELO' (ej: "23-12" o "4-10").
   - "cliente": Nombre del cliente (ej: "AMEX").
   - "modalidad": Uno de ["OFICINA", "DOMICILIO", "PROVINCIA"] según el recuadro que tenga la 'X'.
   - "guias_declaradas": Número entero en '# GUIAS' (si está en blanco, devuelve 0).
   - "paquetes_declarados": Número entero en '# PAQUETES EMBARCADOS' o '# PAQUETES ENTREGADOS'.
"""
        if is_first_page
        else ""
    )

    reason_note = f"Motivo de verificación: {reason}.\n" if reason else ""

    return f"""Eres el motor forense de rescate visual de AMEX Courier para la Página {page_num} de un manifiesto TIB.
{reason_note}La tabla tiene 3 columnas: "GUIA", "OBSERVACION" y "WR".

Extrae ÚNICAMENTE un JSON válido con:
{header_block}2. "filas": Arreglo ordenado de arriba hacia abajo con TODAS las filas visibles con datos:
   - "guia": Código "AMX..." si existe en la columna GUIA; si la columna GUIA está en blanco (manifiesto Solo-WR), devuelve "".
   - "wrs": Arreglo de códigos WR canónicos de 11 caracteres ("WR000XXXXXX"). Si una fila tiene varios WR separados por '/' o '-', inclúyelos todos.
   - "observacion": Texto en la columna OBSERVACION o "".

REGLAS CRÍTICAS DE MATRIZ DE PUNTOS:
- Todo WR tiene 11 caracteres: WR + 3 ceros + 6 dígitos (ej. WR000519864). Si falta un cero en el borde izquierdo (WR00...), normalízalo a WR000...
- Distingue con extrema precisión: 0 vs 8, 3 vs 8, 1 vs 4, 1 vs 7.
- NO omitas ninguna fila con datos y NO incluyas renglones completamente en blanco al final de la hoja.
- Responde SOLO JSON puro sin texto adicional."""


def _normalize_ai_payload(
    parsed: Dict[str, Any],
    page_num: int,
    is_first_page: bool,
    provider: str,
) -> Tuple[Optional[Dict[str, Any]], List[Dict[str, Any]]]:
    enc_out: Optional[Dict[str, Any]] = None
    if is_first_page and isinstance(parsed.get("encabezado"), dict):
        enc = parsed["encabezado"]
        modalidad = str(enc.get("modalidad", "OFICINA") or "OFICINA").upper().strip()
        if modalidad not in ("OFICINA", "DOMICILIO", "PROVINCIA"):
            modalidad = "OFICINA"
        enc_out = {
            "fecha_vuelo": str(enc.get("fecha_vuelo", "") or "").strip(),
            "cliente": str(enc.get("cliente", "AMEX") or "AMEX").strip() or "AMEX",
            "modalidad": modalidad,
            "guias_declaradas": max(0, int(enc.get("guias_declaradas", 0) or 0)),
            "paquetes_declarados": max(0, int(enc.get("paquetes_declarados", 0) or 0)),
        }

    rows_out: List[Dict[str, Any]] = []
    raw_filas = parsed.get("filas")
    if isinstance(raw_filas, list):
        for item in raw_filas:
            if not isinstance(item, dict):
                continue
            guia = canonical_amx(str(item.get("guia", "") or ""))
            obs = str(item.get("observacion", "") or "").strip()
            raw_wrs = item.get("wrs") if isinstance(item.get("wrs"), list) else []
            wrs: List[str] = []
            seen = set()
            for w in raw_wrs:
                norm = canonical_wr(str(w or ""))
                if norm and norm not in seen:
                    seen.add(norm)
                    wrs.append(norm)
            if not guia and not wrs and not obs:
                continue
            rows_out.append({
                "guia": guia,
                "wrs": wrs,
                "observacion": obs,
                "pagina": page_num,
                "fuente": f"rescate_{provider}",
                "confianza": 0.96,
                "dudoso": False,
            })

    return enc_out, rows_out


def _is_fatal_quota_or_auth_error(status_code: int, body_text: str) -> bool:
    if status_code in (401, 403):
        return True
    if status_code == 429:
        low = body_text.lower()
        if any(tok in low for tok in ("credit_balance_exhausted", "insufficient_quota", "billing", "quota")):
            return True
    return False


async def _call_openai_vision(
    prompt: str,
    img_base64: str,
    breaker: ProviderCircuitBreaker,
) -> Tuple[Optional[Dict[str, Any]], Optional[str]]:
    if not OPENAI_API_KEY:
        breaker.openai_disabled_reason = "OPENAI_API_KEY no configurada en VPS"
        return None, breaker.openai_disabled_reason
    if breaker.openai_disabled_reason:
        return None, breaker.openai_disabled_reason

    headers = {
        "Authorization": f"Bearer {OPENAI_API_KEY}",
        "Content-Type": "application/json",
    }

    responses_payload: Dict[str, Any] = {
        "model": OPENAI_MANIFEST_MODEL,
        "input": [
            {
                "role": "user",
                "content": [
                    {"type": "input_text", "text": prompt},
                    {"type": "input_image", "image_url": f"data:image/jpeg;base64,{img_base64}"},
                ],
            }
        ],
    }
    if OPENAI_SERVICE_TIER:
        responses_payload["service_tier"] = OPENAI_SERVICE_TIER

    async with httpx.AsyncClient(timeout=AI_REQUEST_TIMEOUT_SECONDS) as client:
        # 1. Intentar Responses API
        try:
            res = await client.post("https://api.openai.com/v1/responses", headers=headers, json=responses_payload)
            if res.status_code == 200:
                data = res.json()
                chunks: List[str] = []
                for item in data.get("output", []):
                    if item.get("type") == "message":
                        for c in item.get("content", []):
                            if c.get("type") == "output_text" and c.get("text"):
                                chunks.append(c["text"])
                parsed = _clean_json_text("\n".join(chunks))
                if parsed:
                    return parsed, None
            else:
                body_snippet = res.text[:260]
                if _is_fatal_quota_or_auth_error(res.status_code, body_snippet):
                    reason = f"OpenAI HTTP {res.status_code} (sin créditos o credencial inválida)"
                    breaker.openai_disabled_reason = reason
                    return None, reason
        except Exception as err:
            last_err = f"OpenAI Responses error: {err}"
        else:
            last_err = f"OpenAI Responses HTTP {res.status_code}"

        # 2. Fallback a Chat Completions JSON solo si NO fue error fatal de saldo/auth
        chat_payload: Dict[str, Any] = {
            "model": OPENAI_MANIFEST_MODEL,
            "messages": [
                {
                    "role": "user",
                    "content": [
                        {"type": "text", "text": prompt},
                        {"type": "image_url", "image_url": {"url": f"data:image/jpeg;base64,{img_base64}"}},
                    ],
                }
            ],
            "response_format": {"type": "json_object"},
            "max_completion_tokens": 4096,
        }
        if OPENAI_REASONING_EFFORT:
            chat_payload["reasoning_effort"] = OPENAI_REASONING_EFFORT

        try:
            res2 = await client.post("https://api.openai.com/v1/chat/completions", headers=headers, json=chat_payload)
            if res2.status_code == 200:
                data2 = res2.json()
                text2 = (
                    data2.get("choices", [{}])[0]
                    .get("message", {})
                    .get("content", "")
                )
                parsed2 = _clean_json_text(text2)
                if parsed2:
                    return parsed2, None
            body_snippet2 = res2.text[:260]
            if _is_fatal_quota_or_auth_error(res2.status_code, body_snippet2):
                reason = f"OpenAI HTTP {res2.status_code} (sin créditos o credencial inválida)"
                breaker.openai_disabled_reason = reason
                return None, reason
            return None, f"OpenAI Chat HTTP {res2.status_code}: {body_snippet2[:120]}"
        except Exception as err2:
            return None, f"{last_err}; Chat fallback error: {err2}"


async def _call_gemini_vision(
    prompt: str,
    img_base64: str,
    breaker: ProviderCircuitBreaker,
) -> Tuple[Optional[Dict[str, Any]], Optional[str]]:
    if not GEMINI_API_KEY:
        breaker.gemini_disabled_reason = "GEMINI_API_KEY no configurada en VPS"
        return None, breaker.gemini_disabled_reason
    if breaker.gemini_disabled_reason:
        return None, breaker.gemini_disabled_reason

    models_to_try = [GEMINI_MANIFEST_MODEL]
    for fallback_candidate in (GEMINI_FALLBACK_MODEL, "gemini-3.5-flash", "gemini-flash-latest"):
        if fallback_candidate and fallback_candidate not in models_to_try:
            models_to_try.append(fallback_candidate)

    payload = {
        "contents": [
            {
                "role": "user",
                "parts": [
                    {"text": prompt},
                    {"inline_data": {"mime_type": "image/jpeg", "data": img_base64}},
                ],
            }
        ],
        "generationConfig": {
            "temperature": 0.0,
            "responseMimeType": "application/json",
        },
    }

    last_err = "Gemini sin respuesta"
    async with httpx.AsyncClient(timeout=AI_REQUEST_TIMEOUT_SECONDS) as client:
        for model_name in models_to_try:
            url = f"https://generativelanguage.googleapis.com/v1beta/models/{model_name}:generateContent"
            try:
                res = await client.post(url, params={"key": GEMINI_API_KEY}, json=payload)
                if res.status_code == 200:
                    data = res.json()
                    candidates = data.get("candidates") or []
                    if candidates:
                        parts = candidates[0].get("content", {}).get("parts", [])
                        text = "\n".join(str(p.get("text", "")) for p in parts if p.get("text"))
                        parsed = _clean_json_text(text)
                        if parsed:
                            return parsed, None
                    last_err = f"Gemini ({model_name}) respondió vacío o sin JSON válido"
                    continue

                body_snippet = res.text[:260]
                if res.status_code in (401, 403):
                    reason = f"Gemini HTTP {res.status_code} (clave inválida o sin permisos)"
                    breaker.gemini_disabled_reason = reason
                    return None, reason
                last_err = f"Gemini ({model_name}) HTTP {res.status_code}: {body_snippet[:120]}"
                # Si el modelo concreto está saturado (503/429) o no existe (404), rotar al siguiente modelo Flash
                if res.status_code in (404, 429, 500, 502, 503, 504):
                    continue
                return None, last_err
            except Exception as err:
                last_err = f"Gemini ({model_name}) request error: {err}"
                continue
    return None, last_err


async def rescue_page_with_ai(
    img_base64: str,
    page_num: int,
    is_first_page: bool,
    breaker: ProviderCircuitBreaker,
    reason: str = "",
) -> RescueResult:
    """
    Ejecuta rescate visual selectivo con orden estricto:
    1) OpenAI principal
    2) Failover automático a Gemini respaldo si OpenAI falla o está sin créditos (429)
    Nunca oculta errores devolviendo un falso éxito vacío.
    """
    prompt = _build_rescue_prompt(page_num, is_first_page, reason)
    errors: List[str] = []

    # 1. OpenAI principal
    openai_was_active = breaker.openai_disabled_reason is None
    parsed_openai, openai_err = await _call_openai_vision(prompt, img_base64, breaker)
    if parsed_openai is not None:
        enc, rows = _normalize_ai_payload(parsed_openai, page_num, is_first_page, "openai")
        if rows or (is_first_page and enc):
            return RescueResult(
                ok=True,
                provider="openai",
                model=OPENAI_MANIFEST_MODEL,
                encabezado=enc,
                rows=rows,
            )
        openai_err = "OpenAI no devolvió filas ni encabezado"

    if openai_err:
        errors.append(openai_err)
        if openai_was_active:
            breaker.failover_events.append(f"Pág. {page_num}: OpenAI falló ({openai_err}) → failover automático a Gemini")

    # 2. Gemini respaldo automático
    parsed_gemini, gemini_err = await _call_gemini_vision(prompt, img_base64, breaker)
    if parsed_gemini is not None:
        enc, rows = _normalize_ai_payload(parsed_gemini, page_num, is_first_page, "gemini")
        if rows or (is_first_page and enc):
            return RescueResult(
                ok=True,
                provider="gemini",
                model=GEMINI_MANIFEST_MODEL,
                encabezado=enc,
                rows=rows,
            )
        gemini_err = "Gemini no devolvió filas ni encabezado"

    if gemini_err:
        errors.append(gemini_err)

    return RescueResult(
        ok=False,
        error=" | ".join(errors) or "Sin proveedores IA disponibles",
    )
