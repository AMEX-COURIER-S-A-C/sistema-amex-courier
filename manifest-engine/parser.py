from bisect import bisect_right
import re
from typing import Any, Dict, List, Optional, Tuple

from config import OCR_LOW_CONFIDENCE_THRESHOLD

# Mapa conservador para corregir confusiones típicas de OCR solo dentro de segmentos numéricos
DIGIT_OCR_TRANS = str.maketrans({
    "O": "0",
    "Q": "0",
    "D": "0",
    "I": "1",
    "L": "1",
    "|": "1",
    "S": "5",
    "B": "8",
    "Z": "2",
})

# Regex para encontrar candidatos WR (incluyendo casos donde la tinta corta el borde izquierdo: WR00..., R000...)
WR_CANDIDATE_RE = re.compile(r"(?:W?R|WR)\s*[0-9OQDIlL|SBZ]{6,10}", re.IGNORECASE)
AMX_CANDIDATE_RE = re.compile(r"A\s*M\s*X\s*[0-9OQDIlL|SBZ]{6,12}", re.IGNORECASE)
PURE_LONG_WR_DIGITS_RE = re.compile(r"\b000[0-9]{6}\b")
DATE_CANDIDATE_RE = re.compile(r"\b(\d{1,2}[-/]\d{1,2}(?:[-/]\d{2,4})?|[Vv]\d{1,2}[-/]\d{1,2})\b")


def clean_numeric_segment(text: str) -> str:
    """Aplica corrección de dígitos OCR solo sobre la porción numérica de un código."""
    if not text:
        return ""
    upper = text.upper().translate(DIGIT_OCR_TRANS)
    return re.sub(r"[^0-9]", "", upper)


def canonical_wr(code: str) -> str:
    """
    Normaliza un código WR a formato canónico TIB de 11 caracteres: WR000XXXXXX.
    Soporta variantes con borde izquierdo cortado (WR00..., R000..., 000XXXXXX).
    """
    if not code:
        return ""
    raw = re.sub(r"[^A-Za-z0-9|]", "", str(code)).upper().strip()
    if not raw:
        return ""

    if raw.startswith("WR"):
        digits = clean_numeric_segment(raw[2:])
    elif raw.startswith("R") and len(raw) >= 7:
        digits = clean_numeric_segment(raw[1:])
    elif raw.startswith("000") and len(raw) == 9 and raw.isdigit():
        digits = raw
    else:
        return ""

    if len(digits) == 6:
        return f"WR000{digits}"
    if len(digits) == 7:
        return f"WR00{digits}"
    if len(digits) == 8:
        return f"WR0{digits}"
    if len(digits) == 9:
        return f"WR{digits}"
    # Caso raro: 10 dígitos donde se coló un cero inicial extra (ej. WR0000519864)
    if len(digits) == 10 and digits.startswith("0000"):
        return f"WR{digits[1:]}"
    return ""


def canonical_amx(code: str) -> str:
    """Normaliza un código de guía AMX (ej. AMX000010901)."""
    if not code:
        return ""
    raw = re.sub(r"[^A-Za-z0-9|]", "", str(code)).upper().strip()
    if not raw.startswith("AMX"):
        return ""
    digits = clean_numeric_segment(raw[3:])
    if len(digits) < 6 or len(digits) > 12:
        return ""
    return f"AMX{digits}"


def _stitch_inline_split_wrs(text: str) -> str:
    """
    Une un código WR partido por un espacio dentro de la misma línea (ej. 'WR000486352-WR0004865 23'
    -> 'WR000486352-WR000486523') solo cuando la suma de dígitos completa exactamente 9 dígitos.
    """
    def _repl(m: re.Match) -> str:
        prefix = m.group(1)
        tail = m.group(2)
        pref_digits = clean_numeric_segment(prefix[2:] if prefix.upper().startswith("WR") else prefix[1:])
        tail_digits = clean_numeric_segment(tail)
        if len(pref_digits) + len(tail_digits) == 9:
            return f"{prefix}{tail}"
        return m.group(0)

    return re.sub(
        r"((?:W?R)[0-9OQDIlL|SBZ]{6,8})\s+([0-9OQDIlL|SBZ]{1,3})(?=\s|$|[-/,])",
        _repl,
        text,
        flags=re.IGNORECASE,
    )


def extract_wrs_from_text(text: str) -> Tuple[List[str], bool]:
    """
    Extrae todos los códigos WR válidos de un texto de celda.
    Retorna (lista_wrs_canonicos, hubo_token_sospechoso_no_parseado).
    """
    if not text or not text.strip():
        return [], False

    text = _stitch_inline_split_wrs(text)

    found: List[str] = []
    seen = set()

    for m in WR_CANDIDATE_RE.finditer(text):
        norm = canonical_wr(m.group(0))
        if norm and norm not in seen:
            seen.add(norm)
            found.append(norm)

    if not found:
        for m in PURE_LONG_WR_DIGITS_RE.finditer(text):
            norm = canonical_wr(m.group(0))
            if norm and norm not in seen:
                seen.add(norm)
                found.append(norm)

    # Detectar si quedó texto con pinta de código numérico largo sin poder normalizarse
    residual = WR_CANDIDATE_RE.sub(" ", text)
    residual = PURE_LONG_WR_DIGITS_RE.sub(" ", residual)
    residual_alnum = re.sub(r"[^A-Za-z0-9]", "", residual).upper()
    has_unparsed_suspect = False
    if residual_alnum and not residual_alnum in ("WR", "WAREHOUSE", "PAQUETES"):
        digit_count = sum(ch.isdigit() for ch in residual_alnum)
        if digit_count >= 4 or "WR" in residual_alnum:
            has_unparsed_suspect = True

    return found, has_unparsed_suspect


def extract_amx_from_text(text: str) -> str:
    if not text:
        return ""
    m = AMX_CANDIDATE_RE.search(text)
    if not m:
        return ""
    return canonical_amx(m.group(0))


def _find_right_value(
    anchor: Dict[str, Any],
    boxes: List[Dict[str, Any]],
    max_dx: float = 650.0,
    max_dy_factor: float = 1.65,
) -> Optional[Dict[str, Any]]:
    """Encuentra el bloque OCR más cercano a la derecha (en la misma banda horizontal) de una etiqueta del encabezado."""
    ah = max(18.0, anchor["y_max"] - anchor["y_min"])
    candidates = []
    for b in boxes:
        if b is anchor:
            continue
        dx = b["x_min"] - anchor["x_max"]
        dy = abs(b["y_center"] - anchor["y_center"])
        if -12.0 <= dx <= max_dx and dy <= ah * max_dy_factor:
            candidates.append((dx, dy, b))
    if not candidates:
        return None
    candidates.sort(key=lambda item: (item[0] + item[1] * 2.5))
    return candidates[0][2]


def _find_below_value(
    anchor: Dict[str, Any],
    boxes: List[Dict[str, Any]],
    max_dy: float = 95.0,
) -> Optional[Dict[str, Any]]:
    """Encuentra el valor ubicado directamente debajo de una etiqueta centrada (ej. FECHA DE VUELO -> V.21/12/2026)."""
    candidates = []
    for b in boxes:
        if b is anchor:
            continue
        dy = b["y_min"] - anchor["y_max"]
        dx_overlap = min(anchor["x_max"], b["x_max"]) - max(anchor["x_min"], b["x_min"])
        if -8.0 <= dy <= max_dy and dx_overlap > 10.0:
            candidates.append((max(0.0, dy), abs(b["x_center"] - anchor["x_center"]), b))
    if not candidates:
        return None
    candidates.sort(key=lambda item: (item[0] * 2.0 + item[1]))
    return candidates[0][2]


def _extract_first_int(text: str) -> Optional[int]:
    if not text:
        return None
    m = re.search(r"\b(\d{1,5})\b", text.replace(",", "").replace(".", ""))
    if not m:
        return None
    try:
        return int(m.group(1))
    except Exception:
        return None


def parse_header_from_boxes(
    boxes: List[Dict[str, Any]],
    img_height: int,
    modalidad_omr: str = "OFICINA",
) -> Tuple[Dict[str, Any], float]:
    """
    Extrae el encabezado de la página 1 usando relaciones espaciales entre etiquetas y valores.
    Soporta tanto '# PAQUETES EMBARCADOS' como '# PAQUETES ENTREGADOS', y '# GUIAS' en blanco.
    """
    header_limit_y = img_height * 0.34
    header_boxes = [b for b in boxes if b["y_center"] <= header_limit_y]
    est_width = max((b["x_max"] for b in boxes), default=1600.0)
    right_max_dx = max(450.0, est_width * 0.48)

    fecha_vuelo = ""
    cliente = "AMEX"
    guias_declaradas = 0
    paquetes_declarados = 0
    found_paquetes_label = False
    guias_label_box: Optional[Dict[str, Any]] = None
    paquetes_label_box: Optional[Dict[str, Any]] = None
    inline_guias_val: Optional[int] = None
    inline_paquetes_val: Optional[int] = None

    for b in header_boxes:
        txt_up = b["text"].upper().strip()
        txt_compact = re.sub(r"\s+", "", txt_up)

        # 1. Fecha de vuelo (soporta valor a la derecha o directamente debajo de la etiqueta)
        if not fecha_vuelo and ("VUELO" in txt_compact):
            m_inline = DATE_CANDIDATE_RE.search(txt_up)
            if m_inline:
                fecha_vuelo = m_inline.group(1)
            else:
                neighbor = _find_right_value(b, header_boxes, max_dx=right_max_dx) or _find_below_value(b, header_boxes)
                if neighbor:
                    val_txt = neighbor["text"].strip()
                    m_r = DATE_CANDIDATE_RE.search(val_txt)
                    fecha_vuelo = val_txt if val_txt.upper().startswith("V") else (m_r.group(1) if m_r else val_txt)

        # 2. Cliente
        if "CLIENTE" in txt_compact:
            m_cli = re.search(r"CLIENTE\s*[:\-]?\s*([A-Z0-9\s]{2,25})", txt_up)
            if m_cli and m_cli.group(1).strip():
                cliente = m_cli.group(1).strip()
            else:
                right = _find_right_value(b, header_boxes, max_dx=right_max_dx)
                if right and right["text"].strip():
                    cand = right["text"].strip().upper()
                    if not any(k in cand for k in ("OFICINA", "PROVINCIA", "DOMICILIO", "PAQUETES", "GUIAS")):
                        cliente = cand

        # 3. # GUIAS (puede venir en blanco en manifiestos Solo-WR)
        if "GUIA" in txt_compact and "PAQUETE" not in txt_compact and ("#" in txt_up or "GUIAS" in txt_compact or "GUÍAS" in txt_compact):
            if b["y_center"] < img_height * 0.28:
                guias_label_box = b
                val = _extract_first_int(txt_up)
                if val is not None:
                    inline_guias_val = val

        # 4. # PAQUETES EMBARCADOS o # PAQUETES ENTREGADOS
        if "PAQUETE" in txt_compact or "EMBARCADO" in txt_compact or "ENTREGADO" in txt_compact:
            found_paquetes_label = True
            # Preferir la etiqueta que sí tenga número al costado (ej. EMBARCADOS sobre ENTREGADOS vacío)
            if paquetes_label_box is None or "EMBARCADO" in txt_compact:
                paquetes_label_box = b
            val = _extract_first_int(txt_up)
            if val is not None:
                inline_paquetes_val = val

    # Emparejamiento 1-a-1 de valores numéricos a la derecha para evitar que '# GUIAS' robe '# PAQUETES'
    numeric_candidates: List[Tuple[Dict[str, Any], int]] = []
    for nb in header_boxes:
        if nb is guias_label_box or nb is paquetes_label_box:
            continue
        raw_t = nb["text"].strip()
        if not re.fullmatch(r"\d{1,5}(?:[.,]\d{3})*", raw_t):
            continue
        iv = _extract_first_int(raw_t)
        if iv is not None:
            numeric_candidates.append((nb, iv))

    used_boxes = set()

    def _match_label_to_num(label_box: Optional[Dict[str, Any]], other_label: Optional[Dict[str, Any]]) -> Optional[int]:
        if label_box is None:
            return None
        lh = max(18.0, label_box["y_max"] - label_box["y_min"])
        scored = []
        for nb, iv in numeric_candidates:
            if id(nb) in used_boxes:
                continue
            dx = nb["x_min"] - label_box["x_max"]
            if dx < -12.0 or dx > right_max_dx:
                continue
            dy = abs(nb["y_center"] - label_box["y_center"])
            if dy > lh * 1.9:
                continue
            # No robar un número que está claramente alineado con la otra etiqueta
            if other_label is not None:
                other_dy = abs(nb["y_center"] - other_label["y_center"])
                if other_dy + 3.0 < dy:
                    continue
            scored.append((dy, dx, nb, iv))
        if not scored:
            return None
        scored.sort(key=lambda item: (item[0] * 3.0 + max(0.0, item[1]) * 0.25))
        chosen_nb, chosen_val = scored[0][2], scored[0][3]
        used_boxes.add(id(chosen_nb))
        return chosen_val

    if inline_guias_val is not None:
        guias_declaradas = inline_guias_val
    else:
        matched_g = _match_label_to_num(guias_label_box, paquetes_label_box)
        if matched_g is not None:
            guias_declaradas = matched_g

    if inline_paquetes_val is not None:
        paquetes_declarados = inline_paquetes_val
    else:
        matched_p = _match_label_to_num(paquetes_label_box, guias_label_box)
        if matched_p is not None:
            paquetes_declarados = matched_p
        elif paquetes_label_box is not None:
            # Fallback si no hubo candidato estricto en la primera etiqueta 'PAQUETE'
            for fb in header_boxes:
                tc = re.sub(r"\s+", "", fb["text"].upper())
                if ("PAQUETE" in tc or "EMBARCADO" in tc or "ENTREGADO" in tc) and fb is not paquetes_label_box:
                    matched_p = _match_label_to_num(fb, guias_label_box)
                    if matched_p is not None:
                        paquetes_declarados = matched_p
                        break

    # Fallback de fecha si apareció suelta arriba sin asociar etiqueta
    if not fecha_vuelo:
        for b in header_boxes:
            m_d = DATE_CANDIDATE_RE.search(b["text"])
            if m_d:
                fecha_vuelo = m_d.group(1)
                break

    header_confidence = 1.0
    if paquetes_declarados <= 0:
        header_confidence = 0.45 if found_paquetes_label else 0.30
    elif not fecha_vuelo:
        header_confidence = 0.85

    return (
        {
            "fecha_vuelo": fecha_vuelo,
            "cliente": cliente or "AMEX",
            "modalidad": modalidad_omr or "OFICINA",
            "guias_declaradas": int(guias_declaradas),
            "paquetes_declarados": int(paquetes_declarados),
        },
        header_confidence,
    )


def detect_table_layout(
    boxes: List[Dict[str, Any]],
    img_width: int,
    img_height: int,
    is_first_page: bool,
    inherited_layout: Optional[Dict[str, float]] = None,
) -> Dict[str, float]:
    """
    Detecta los límites X de las columnas (GUIA | OBSERVACION | WR) y la coordenada Y de inicio de tabla.
    Si una página de continuación no repite encabezados, hereda los límites X de la página 1.
    """
    top_search_y = img_height * (0.36 if is_first_page else 0.18)

    guia_hdr = None
    obs_hdr = None
    wr_hdr = None

    for b in boxes:
        if b["y_center"] > top_search_y:
            continue
        clean = re.sub(r"[^A-Z0-9]", "", b["text"].upper())
        if clean in ("GUIA", "GUIAS") and b["x_center"] < img_width * 0.45:
            # Preferir la ocurrencia más baja dentro del encabezado (la cabecera de la tabla, no '# GUIAS')
            if "#" not in b["text"] and (guia_hdr is None or b["y_center"] > guia_hdr["y_center"]):
                guia_hdr = b
        elif clean.startswith("OBSERV") and img_width * 0.20 < b["x_center"] < img_width * 0.78:
            if obs_hdr is None or b["y_center"] > obs_hdr["y_center"]:
                obs_hdr = b
        elif clean in ("WR", "WRS", "WAREHOUSE") and b["x_center"] > img_width * 0.50:
            if wr_hdr is None or b["y_center"] > wr_hdr["y_center"]:
                wr_hdr = b

    header_ys = [h["y_max"] for h in (guia_hdr, obs_hdr, wr_hdr) if h is not None]
    if header_ys:
        table_top_y = max(header_ys) + 4.0
    elif is_first_page:
        table_top_y = img_height * 0.22
    else:
        table_top_y = 0.0

    # Límites X entre columnas
    if guia_hdr and obs_hdr and wr_hdr:
        guia_obs_split = (guia_hdr["x_max"] + obs_hdr["x_min"]) / 2.0
        obs_wr_split = (obs_hdr["x_max"] + wr_hdr["x_min"]) / 2.0
    elif obs_hdr and wr_hdr:
        guia_obs_split = obs_hdr["x_min"] - img_width * 0.04
        obs_wr_split = (obs_hdr["x_max"] + wr_hdr["x_min"]) / 2.0
    elif wr_hdr:
        guia_obs_split = img_width * 0.30
        obs_wr_split = min(wr_hdr["x_min"] - img_width * 0.05, img_width * 0.62)
    elif inherited_layout:
        return {
            "guia_obs_split": inherited_layout["guia_obs_split"],
            "obs_wr_split": inherited_layout["obs_wr_split"],
            "table_top_y": table_top_y,
            "detected_header": bool(header_ys),
        }
    else:
        guia_obs_split = img_width * 0.32
        obs_wr_split = img_width * 0.60

    # Garantizar orden razonable
    guia_obs_split = max(img_width * 0.18, min(img_width * 0.45, guia_obs_split))
    obs_wr_split = max(guia_obs_split + img_width * 0.12, min(img_width * 0.78, obs_wr_split))

    return {
        "guia_obs_split": guia_obs_split,
        "obs_wr_split": obs_wr_split,
        "table_top_y": table_top_y,
        "detected_header": bool(header_ys),
    }


def _cluster_boxes_by_y(
    boxes: List[Dict[str, Any]],
    row_tol: float,
) -> List[List[Dict[str, Any]]]:
    sorted_boxes = sorted(boxes, key=lambda b: (b["y_center"], b["x_min"]))
    if not sorted_boxes:
        return []
    lines: List[List[Dict[str, Any]]] = []
    current_line: List[Dict[str, Any]] = [sorted_boxes[0]]
    current_y = sorted_boxes[0]["y_center"]

    for b in sorted_boxes[1:]:
        if abs(b["y_center"] - current_y) <= row_tol:
            current_line.append(b)
            current_y = sum(item["y_center"] for item in current_line) / len(current_line)
        else:
            lines.append(sorted(current_line, key=lambda item: (round(item["y_center"] / 12.0), item["x_min"])))
            current_line = [b]
            current_y = b["y_center"]
    lines.append(sorted(current_line, key=lambda item: (round(item["y_center"] / 12.0), item["x_min"])))
    return lines


def parse_page_table_from_boxes(
    boxes: List[Dict[str, Any]],
    img_width: int,
    img_height: int,
    page_num: int,
    is_first_page: bool,
    inherited_layout: Optional[Dict[str, float]] = None,
    visual_row_estimate: int = 0,
    row_dividers: Optional[List[float]] = None,
) -> Dict[str, Any]:
    """
    Reconstruye las filas de la tabla TIB desde las cajas OCR ordenadas espacialmente.
    Funciona tanto en manifiestos con columna GUIA (AMX...) como en manifiestos Solo-WR.
    Calcula confianza y determina si esta página necesita rescate con IA.
    """
    layout = detect_table_layout(boxes, img_width, img_height, is_first_page, inherited_layout)
    table_top_y = layout["table_top_y"]
    guia_obs_split = layout["guia_obs_split"]
    obs_wr_split = layout["obs_wr_split"]

    # Filtrar solo cajas dentro del cuerpo de la tabla (descartar pie de página si existiera)
    table_boxes = [
        b for b in boxes
        if b["y_center"] > table_top_y and b["y_center"] < img_height * 0.985
    ]

    if not table_boxes:
        return {
            "rows": [],
            "layout": layout,
            "avg_conf": 0.0,
            "min_conf": 0.0,
            "suspect_count": 0,
            "unparsed_wr_tokens": 0,
            "needs_ai_rescue": visual_row_estimate >= 2,
            "rescue_reasons": ["OCR local no extrajo filas pese a tinta visible en tabla"] if visual_row_estimate >= 2 else [],
            "visual_row_estimate": visual_row_estimate,
        }

    heights = sorted(max(10.0, b["y_max"] - b["y_min"]) for b in table_boxes)
    median_h = heights[len(heights) // 2]
    row_tol = max(10.0, median_h * 0.62)

    # Agrupar cajas por celda usando bordes horizontales reales de la tabla (si están disponibles),
    # con fallback a clustering por y_center dentro de bandas sin borde detectado.
    valid_dividers = sorted(y for y in (row_dividers or []) if y >= table_top_y - 12.0)
    raw_lines: List[List[Dict[str, Any]]] = []
    if len(valid_dividers) >= 4:
        bands: Dict[int, List[Dict[str, Any]]] = {}
        for b in table_boxes:
            idx = bisect_right(valid_dividers, b["y_center"])
            bands.setdefault(idx, []).append(b)
        for band_idx in sorted(bands.keys()):
            band_boxes = sorted(bands[band_idx], key=lambda item: (item["y_center"], item["x_min"]))
            amx_in_band = sum(1 for item in band_boxes if AMX_CANDIDATE_RE.search(item["text"]))
            if amx_in_band <= 1:
                raw_lines.append(band_boxes)
            else:
                raw_lines.extend(_cluster_boxes_by_y(band_boxes, row_tol))
    else:
        raw_lines = _cluster_boxes_by_y(table_boxes, row_tol)

    # Convertir líneas en filas estructuradas
    rows: List[Dict[str, Any]] = []
    wr_confidences: List[float] = []
    suspect_count = 0
    unparsed_wr_tokens = 0
    page_has_any_guia = False
    pending_wrs: List[str] = []
    pending_wr_confs: List[float] = []

    for line in raw_lines:
        guia_parts: List[str] = []
        obs_parts: List[str] = []
        wr_parts: List[str] = []
        line_wr_confs: List[float] = []

        for b in line:
            txt = b["text"].strip()
            if not txt:
                continue
            up_clean = re.sub(r"[^A-Z0-9]", "", txt.upper())
            # Saltar encabezados repetidos exactos (sin eliminar códigos alfanuméricos como WR000511201)
            if up_clean in ("GUIA", "GUIAS", "OBSERVACION", "WR", "WRS", "MANIFIESTO"):
                continue

            # Clasificación híbrida: primero por patrón inequívoco, luego por columna X
            if AMX_CANDIDATE_RE.search(txt):
                guia_parts.append(txt)
            elif WR_CANDIDATE_RE.search(txt) or (b["x_center"] >= obs_wr_split):
                wr_parts.append(txt)
                line_wr_confs.append(float(b["confidence"]))
            elif b["x_center"] < guia_obs_split:
                guia_parts.append(txt)
            else:
                obs_parts.append(txt)

        guia_code = extract_amx_from_text(" ".join(guia_parts))
        wr_text = _stitch_inline_split_wrs(" ".join(wr_parts).strip())
        obs_text = " ".join(obs_parts).strip()
        line_y = sum(b["y_center"] for b in line) / len(line)

        # UnirWR partido en 2 líneas (ej. "WR000486571-WR0004864" + "60" en la siguiente línea)
        compact_wr_digits = re.sub(r"[^0-9]", "", wr_text)
        if (
            not guia_code
            and rows
            and rows[-1].get("_partial_wr_prefix")
            and wr_text
            and re.fullmatch(r"[0-9OQDIlL|SBZ]{1,4}", re.sub(r"\s+", "", wr_text).upper())
            and (line_y - rows[-1].get("_y_center", -9999.0)) <= median_h * 2.1
        ):
            stitched = canonical_wr(f"{rows[-1]['_partial_wr_prefix']}{compact_wr_digits}")
            if stitched:
                if stitched not in rows[-1]["wrs"]:
                    rows[-1]["wrs"].append(stitched)
                rows[-1]["_partial_wr_prefix"] = ""
                rows[-1]["_y_center"] = line_y
                if line_wr_confs:
                    rows[-1]["confianza"] = round(min(rows[-1]["confianza"], min(line_wr_confs)), 3)
                # Recalcular estado dudoso al completar el WR partido
                if rows[-1]["confianza"] >= OCR_LOW_CONFIDENCE_THRESHOLD and rows[-1]["wrs"]:
                    rows[-1]["dudoso"] = False
                continue

        # Detectar si al final de esta línea quedó un WR truncado (ej. "...-WR0004864" esperando "60")
        m_partial = re.search(r"((?:W?R)[0-9OQDIlL|SBZ]{6,8})$", re.sub(r"\s+", "", wr_text).upper())
        partial_wr_prefix = ""
        if m_partial:
            raw_tail = m_partial.group(1)
            tail_digits = clean_numeric_segment(raw_tail[2:] if raw_tail.startswith("WR") else raw_tail[1:])
            if len(tail_digits) in (6, 7, 8):
                # Si la siguiente línea tiene 1-3 dígitos, se unirá en lugar de emitir WR truncado
                if wr_text.strip().upper().endswith(raw_tail) and len(tail_digits) < 9:
                    # Solo marcar como parcial si el prefijo tiene longitud truncada típica (7 u 8 dígitos)
                    if len(tail_digits) in (7, 8) and ("-" in wr_text or "/" in wr_text):
                        partial_wr_prefix = raw_tail

        wr_text_for_extract = wr_text
        if partial_wr_prefix:
            # Quitar el fragmento truncado del parseo inmediato para no crear basura "WR000004865"
            wr_text_for_extract = re.sub(re.escape(partial_wr_prefix) + r"\s*$", "", wr_text, flags=re.IGNORECASE).strip(" -/")

        wrs, has_unparsed = extract_wrs_from_text(wr_text_for_extract)

        if has_unparsed:
            unparsed_wr_tokens += 1

        if guia_code:
            page_has_any_guia = True

        # Ignorar filas totalmente vacías o ruido de pie de página (ej. "Página 1 de 17")
        if not guia_code and not wrs:
            if obs_text and re.search(r"PAGINA|PAGE|TOTAL|FIRMA|RECIBIDO", obs_text.upper()):
                continue
            if has_unparsed:
                # Celda WR dañada que no se pudo leer: registrar para disparar rescate IA
                suspect_count += 1
            continue

        row_conf = min(line_wr_confs) if line_wr_confs else (0.50 if guia_code and not wrs else 0.95)
        if wrs and line_wr_confs:
            wr_confidences.extend(line_wr_confs)

        # Fila con guía AMX pero SIN ningún WR extraído DEBE marcarse dudosa para disparar rescate IA
        missing_wr_on_guia = bool(guia_code and not wrs)
        is_low_conf = (
            bool(line_wr_confs and row_conf < OCR_LOW_CONFIDENCE_THRESHOLD)
            or has_unparsed
            or missing_wr_on_guia
        )
        if is_low_conf:
            suspect_count += 1

        # En manifiestos CON guías AMX, una línea sin guía cuyo texto WR termina en '-' o '/'
        # es la primera línea de una celda WR multilínea y pertenece a la guía de ABAJO.
        if (
            not guia_code
            and wrs
            and re.search(r"[-/]\s*$", wr_text)
        ):
            for w_code in wrs:
                if w_code not in pending_wrs:
                    pending_wrs.append(w_code)
            pending_wr_confs.extend(line_wr_confs)
            continue

        if guia_code and pending_wrs:
            merged_wrs: List[str] = []
            for w_code in list(pending_wrs) + list(wrs):
                if w_code not in merged_wrs:
                    merged_wrs.append(w_code)
            wrs = merged_wrs
            line_wr_confs = list(pending_wr_confs) + list(line_wr_confs)
            pending_wrs = []
            pending_wr_confs = []

        # En manifiestos CON guías AMX, una línea sin guía con WR suele ser continuación multipaquete de la fila anterior
        if page_has_any_guia and not guia_code and wrs and rows and rows[-1]["guia"]:
            prev_y = rows[-1].get("_y_center", -9999.0)
            if (line_y - prev_y) <= median_h * 2.1:
                for w_code in wrs:
                    if w_code not in rows[-1]["wrs"]:
                        rows[-1]["wrs"].append(w_code)
                if is_low_conf:
                    rows[-1]["dudoso"] = True
                if partial_wr_prefix:
                    rows[-1]["_partial_wr_prefix"] = partial_wr_prefix
                rows[-1]["confianza"] = round(min(rows[-1]["confianza"], row_conf), 3)
                rows[-1]["_y_center"] = line_y
                continue

        rows.append({
            "guia": guia_code,
            "wrs": wrs,
            "observacion": obs_text,
            "pagina": page_num,
            "fuente": "ocr_local",
            "confianza": round(row_conf, 3),
            "dudoso": is_low_conf,
            "_y_center": line_y,
            "_partial_wr_prefix": partial_wr_prefix,
        })

    # Vaciar cualquier WR pendiente al final de la página (si no hubo guía siguiente)
    if pending_wrs:
        if rows and rows[-1].get("guia"):
            for w_code in pending_wrs:
                if w_code not in rows[-1]["wrs"]:
                    rows[-1]["wrs"].append(w_code)
        else:
            rows.append({
                "guia": "",
                "wrs": list(pending_wrs),
                "observacion": "",
                "pagina": page_num,
                "fuente": "ocr_local",
                "confianza": round(min(pending_wr_confs), 3) if pending_wr_confs else 0.95,
                "dudoso": True,
            })
        suspect_count += 1

    # Si al final de la página quedó algún WR truncado sin línea siguiente, marcarlo sospechoso
    for r in rows:
        leftover = r.pop("_partial_wr_prefix", "")
        if leftover:
            reconstructed = canonical_wr(leftover)
            if reconstructed and reconstructed not in r["wrs"]:
                r["wrs"].append(reconstructed)
            r["dudoso"] = True
            suspect_count += 1
            unparsed_wr_tokens += 1
        r.pop("_y_center", None)

    avg_conf = (sum(wr_confidences) / len(wr_confidences)) if wr_confidences else 0.0
    min_conf = min(wr_confidences) if wr_confidences else 0.0

    missing_wr_on_guia_count = sum(1 for r in rows if r.get("guia") and not r.get("wrs"))
    orphan_wr_row_count = (
        sum(1 for r in rows if not r.get("guia") and r.get("wrs"))
        if page_has_any_guia
        else 0
    )

    rescue_reasons: List[str] = []
    if unparsed_wr_tokens > 0:
        rescue_reasons.append(f"{unparsed_wr_tokens} celda(s) WR ilegible(s)")
    if missing_wr_on_guia_count > 0:
        rescue_reasons.append(f"{missing_wr_on_guia_count} fila(s) con guía AMX sin WR")
    if orphan_wr_row_count > 0:
        suspect_count += orphan_wr_row_count
        rescue_reasons.append(f"{orphan_wr_row_count} fila(s) con WR sin guía AMX")
    if suspect_count > 0 and min_conf < OCR_LOW_CONFIDENCE_THRESHOLD:
        rescue_reasons.append(f"confianza OCR baja ({min_conf:.2f}) en {suspect_count} fila(s)")
    if len(rows) == 0 and visual_row_estimate >= 2:
        rescue_reasons.append(
            f"sin filas extraídas pese a ~{visual_row_estimate} bandas visibles"
        )

    return {
        "rows": rows,
        "layout": layout,
        "avg_conf": round(avg_conf, 4),
        "min_conf": round(min_conf, 4),
        "suspect_count": suspect_count,
        "unparsed_wr_tokens": unparsed_wr_tokens,
        "needs_ai_rescue": len(rescue_reasons) > 0,
        "rescue_reasons": rescue_reasons,
        "visual_row_estimate": visual_row_estimate,
    }
