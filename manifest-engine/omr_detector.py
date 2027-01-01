from typing import Any, Dict, List, Optional

import cv2
import numpy as np

MODALIDAD_LABELS = ("DOMICILIO", "OFICINA", "PROVINCIA")


def _interior_ink_ratio(gray: np.ndarray, x1: int, y1: int, x2: int, y2: int) -> float:
    """Mide la proporción de tinta oscura dentro del interior de una casilla (excluyendo el borde del recuadro)."""
    h, w = gray.shape[:2]
    x1 = max(0, min(w - 1, x1))
    x2 = max(x1 + 1, min(w, x2))
    y1 = max(0, min(h - 1, y1))
    y2 = max(y1 + 1, min(h, y2))

    crop = gray[y1:y2, x1:x2]
    if crop.size == 0 or crop.shape[0] < 8 or crop.shape[1] < 8:
        return 0.0

    # Recortar 22% de margen interior para no contar las líneas del borde de la caja
    pad_y = max(2, int(crop.shape[0] * 0.22))
    pad_x = max(2, int(crop.shape[1] * 0.22))
    inner = crop[pad_y : crop.shape[0] - pad_y, pad_x : crop.shape[1] - pad_x]
    if inner.size == 0:
        return 0.0

    _, thresh = cv2.threshold(inner, 0, 255, cv2.THRESH_BINARY_INV + cv2.THRESH_OTSU)
    # Si toda la zona es uniforme (blanca), Otsu puede invertir ruido: verificar contraste real
    if float(np.std(inner)) < 12.0 and float(np.mean(inner)) > 200.0:
        return 0.0
    return float(np.count_nonzero(thresh)) / float(inner.size)


def detect_modalidad_omr(
    img_bgr: np.ndarray,
    ocr_boxes: Optional[List[Dict[str, Any]]] = None,
) -> str:
    """
    Detector OMR adaptable para manifiestos TIB con 2 checkboxes (OFICINA / PROVINCIA)
    o 3 checkboxes (DOMICILIO / OFICINA / PROVINCIA).
    Usa las coordenadas OCR de las etiquetas para localizar con precisión el recuadro a su derecha.
    """
    gray = cv2.cvtColor(img_bgr, cv2.COLOR_BGR2GRAY) if len(img_bgr.shape) == 3 else img_bgr
    h, w = gray.shape[:2]
    header_limit_y = int(h * 0.30)

    # 1. Si tenemos cajas OCR del encabezado, buscar etiquetas DOMICILIO / OFICINA / PROVINCIA
    if ocr_boxes:
        label_boxes: Dict[str, Dict[str, Any]] = {}
        x_marks: List[Dict[str, Any]] = []

        for box in ocr_boxes:
            if box["y_center"] > header_limit_y:
                continue
            txt = box["text"].upper().strip()
            clean = "".join(ch for ch in txt if ch.isalpha())
            for lbl in MODALIDAD_LABELS:
                if lbl in clean and lbl not in label_boxes:
                    label_boxes[lbl] = box
            # Marca explícita leída por OCR como "X" o "x" en zona de checkboxes
            if clean in ("X", "XX") or txt in ("X", "x", "[X]", "☒"):
                x_marks.append(box)

        if label_boxes:
            # 1a. Primero verificar si OCR detectó una 'X' al costado derecho de una etiqueta.
            # Asignar cada 'X' a la etiqueta MÁS CERCANA verticalmente (evita que DOMICILIO robe la 'X' de OFICINA).
            best_x_match: Optional[tuple] = None  # (dy_norm, dy_px, dx, lbl)
            for xm in x_marks:
                candidates = []
                for lbl, lbox in label_boxes.items():
                    lh = max(16.0, lbox["y_max"] - lbox["y_min"])
                    dx = xm["x_center"] - lbox["x_max"]
                    dy = abs(xm["y_center"] - lbox["y_center"])
                    if -lh * 0.25 <= dx <= lh * 5.0 and dy <= lh * 1.15:
                        candidates.append((dy, dx, lbl))
                if candidates:
                    candidates.sort(key=lambda item: (item[0], item[1]))
                    dy, dx, lbl = candidates[0]
                    cand_tuple = (dy, dx, lbl)
                    if best_x_match is None or cand_tuple[0] < best_x_match[0]:
                        best_x_match = cand_tuple
            if best_x_match is not None:
                return best_x_match[2]

            # 1b. Medir densidad de tinta en el recuadro alineado horizontalmente a la derecha de cada etiqueta
            scores: Dict[str, float] = {}
            label_centers = {lbl: lb["y_center"] for lbl, lb in label_boxes.items()}
            for lbl, lbox in label_boxes.items():
                lh = max(18.0, lbox["y_max"] - lbox["y_min"])
                # Buscar el recuadro real usando contornos en la banda horizontal estricta de esta etiqueta
                search_x1 = int(lbox["x_max"] + 2)
                search_x2 = int(min(w, lbox["x_max"] + lh * 4.5))
                search_y1 = int(max(0, lbox["y_center"] - lh * 1.0))
                search_y2 = int(min(h, lbox["y_center"] + lh * 1.0))

                roi = gray[search_y1:search_y2, search_x1:search_x2]
                best_ratio = 0.0
                found_square = False

                if roi.size > 0 and roi.shape[0] >= 10 and roi.shape[1] >= 10:
                    bin_roi = cv2.adaptiveThreshold(
                        roi, 255, cv2.ADAPTIVE_THRESH_GAUSSIAN_C, cv2.THRESH_BINARY_INV, 15, 6
                    )
                    contours, _ = cv2.findContours(bin_roi, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
                    best_dist = 1e9
                    for cnt in contours:
                        cx, cy, cw, ch = cv2.boundingRect(cnt)
                        aspect = cw / float(ch) if ch > 0 else 0.0
                        if 14 <= cw <= lh * 2.5 and 14 <= ch <= lh * 2.5 and 0.65 <= aspect <= 1.55:
                            box_yc = search_y1 + cy + ch / 2.0
                            my_dist = abs(box_yc - lbox["y_center"])
                            # Descartar casillas que están más cerca de otra etiqueta (ej. DOMICILIO vs OFICINA)
                            if any(
                                other_lbl != lbl and abs(box_yc - other_yc) + 2.0 < my_dist
                                for other_lbl, other_yc in label_centers.items()
                            ):
                                continue
                            if my_dist < best_dist:
                                best_dist = my_dist
                                found_square = True
                                best_ratio = _interior_ink_ratio(
                                    gray,
                                    search_x1 + cx,
                                    search_y1 + cy,
                                    search_x1 + cx + cw,
                                    search_y1 + cy + ch,
                                )

                if not found_square:
                    # Fallback: medir ventana estándar estrictamente centrada en la etiqueta
                    box_w = int(lh * 1.6)
                    best_ratio = _interior_ink_ratio(
                        gray,
                        int(lbox["x_max"] + lh * 0.25),
                        int(lbox["y_center"] - lh * 0.45),
                        int(lbox["x_max"] + lh * 0.25 + box_w),
                        int(lbox["y_center"] + lh * 0.45),
                    )
                scores[lbl] = best_ratio

            if scores:
                best_lbl = max(scores, key=lambda k: scores[k])
                if scores[best_lbl] >= 0.08:
                    return best_lbl

    # 2. Fallback puramente geométrico (acepta 2 o 3 checkboxes en el tercio superior derecho)
    header_roi = gray[0 : int(h * 0.25), int(w * 0.35) : int(w * 0.95)]
    if header_roi.size > 0:
        thresh = cv2.adaptiveThreshold(
            header_roi, 255, cv2.ADAPTIVE_THRESH_GAUSSIAN_C, cv2.THRESH_BINARY_INV, 15, 5
        )
        contours, _ = cv2.findContours(thresh, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        boxes = []
        for cnt in contours:
            x, y, cw, ch = cv2.boundingRect(cnt)
            aspect = cw / float(ch) if ch > 0 else 0.0
            if 18 <= cw <= 75 and 18 <= ch <= 75 and 0.72 <= aspect <= 1.38:
                ratio = _interior_ink_ratio(header_roi, x, y, x + cw, y + ch)
                boxes.append((y, ratio))

        boxes.sort(key=lambda item: item[0])
        if len(boxes) == 2:
            # Formato de 2 casillas: arriba OFICINA, abajo PROVINCIA
            labels = ("OFICINA", "PROVINCIA")
            idx = 0 if boxes[0][1] >= boxes[1][1] else 1
            if boxes[idx][1] >= 0.08:
                return labels[idx]
        elif len(boxes) >= 3:
            labels = ("DOMICILIO", "OFICINA", "PROVINCIA")
            top3 = boxes[:3]
            idx = max(range(3), key=lambda i: top3[i][1])
            if top3[idx][1] >= 0.08:
                return labels[idx]

    return "OFICINA"
