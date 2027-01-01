from collections import defaultdict
from typing import Any, Dict, List


def detect_duplicate_wrs(filas: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Detecta códigos WR repetidos a lo largo de todas las páginas del manifiesto."""
    occurrences: Dict[str, List[int]] = defaultdict(list)
    for row in filas:
        pagina = int(row.get("pagina", 1) or 1)
        for wr in row.get("wrs") or []:
            code = str(wr or "").strip()
            if code:
                occurrences[code].append(pagina)

    duplicates: List[Dict[str, Any]] = []
    for wr, pages in occurrences.items():
        if len(pages) > 1:
            duplicates.append({
                "wr": wr,
                "veces": len(pages),
                "paginas": sorted(set(pages)),
            })
    duplicates.sort(key=lambda item: (-item["veces"], item["wr"]))
    return duplicates


def reconcile_manifest(encabezado: Dict[str, Any], filas: List[Dict[str, Any]]) -> Dict[str, Any]:
    """
    Reconcilia matemáticamente un manifiesto TIB (con paridad exacta con lib/manifiestos-tib/reconcile.ts).
    Soporta tanto manifiestos con columna GUIA (AMX...) como manifiestos Solo-WR.
    """
    guias_declaradas = max(0, int(encabezado.get("guias_declaradas", 0) or 0))
    paquetes_declarados = max(0, int(encabezado.get("paquetes_declarados", 0) or 0))

    total_wrs_extraidos = 0
    filas_con_guia = 0
    guias_multi_paquete: List[Dict[str, Any]] = []
    guias_sin_paquete: List[Dict[str, Any]] = []

    for f in filas:
        guia = str(f.get("guia", "") or "").strip()
        observacion = str(f.get("observacion", "") or "").strip()
        wrs = [str(w).strip() for w in (f.get("wrs") or []) if str(w or "").strip()]

        if guia:
            filas_con_guia += 1

        total_wrs_extraidos += len(wrs)

        if len(wrs) > 1:
            guias_multi_paquete.append({
                "guia": guia or "SIN_GUIA",
                "cantidad": len(wrs),
                "wrs": wrs,
                "pagina": int(f.get("pagina", 1) or 1),
            })
        elif len(wrs) == 0:
            guias_sin_paquete.append({
                "guia": guia or "SIN_GUIA",
                "observacion": observacion,
                "pagina": int(f.get("pagina", 1) or 1),
            })

    sin_guias = guias_declaradas == 0 and filas_con_guia == 0 and paquetes_declarados > 0

    unique_guias = {
        str(f.get("guia", "") or "").strip().upper()
        for f in filas
        if str(f.get("guia", "") or "").strip()
    }
    total_guias_extraidas = 0 if sin_guias else (len(unique_guias) if unique_guias else len(filas))
    dif_guias = 0 if sin_guias else (total_guias_extraidas - guias_declaradas)
    dif_paquetes = total_wrs_extraidos - paquetes_declarados

    if sin_guias:
        cuadre_perfecto = paquetes_declarados > 0 and dif_paquetes == 0
    else:
        cuadre_perfecto = guias_declaradas > 0 and dif_guias == 0 and dif_paquetes == 0

    if sin_guias:
        mensaje = (
            f"✓ Cuadre Perfecto (Solo WRs): 100% de coincidencia ({total_wrs_extraidos}/{paquetes_declarados} Paquetes) con Motor Híbrido VPS v3."
            if cuadre_perfecto
            else f"⚠️ Descuadre detectado (Solo WRs): Paquetes ({total_wrs_extraidos}/{paquetes_declarados})"
        )
    else:
        mensaje = (
            f"✓ Cuadre Perfecto: 100% de coincidencia ({total_guias_extraidas} Guías / {total_wrs_extraidos} Paquetes) con Motor Híbrido VPS v3."
            if cuadre_perfecto
            else f"⚠️ Descuadre detectado: Guías ({total_guias_extraidas}/{guias_declaradas}) • Paquetes ({total_wrs_extraidos}/{paquetes_declarados})"
        )

    duplicados = detect_duplicate_wrs(filas)

    return {
        "cuadre_perfecto": cuadre_perfecto,
        "status_code": "CUADRE_PERFECTO" if cuadre_perfecto else "DESCUADRE",
        "mensaje": mensaje,
        "sin_guias": sin_guias,
        "totales": {
            "guias_declaradas": guias_declaradas,
            "guias_extraidas": total_guias_extraidas,
            "diferencia_guias": dif_guias,
            "paquetes_declarados": paquetes_declarados,
            "paquetes_extraidos": total_wrs_extraidos,
            "diferencia_paquetes": dif_paquetes,
        },
        "auditoria": {
            "total_guias_con_multiples_paquetes": len(guias_multi_paquete),
            "guias_multi_paquete": guias_multi_paquete,
            "total_guias_sin_paquete": len(guias_sin_paquete),
            "guias_sin_paquete": guias_sin_paquete,
            "total_wrs_duplicados": len(duplicados),
            "wrs_duplicados": duplicados,
        },
    }
