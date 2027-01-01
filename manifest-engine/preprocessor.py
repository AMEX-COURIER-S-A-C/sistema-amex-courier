import base64
from typing import List, Optional, Tuple

import cv2
import pymupdf as fitz  # PyMuPDF
import numpy as np


def open_document_source(file_bytes: bytes, filename: str = "", content_type: str = "") -> Tuple[Optional[fitz.Document], Optional[np.ndarray], int]:
    """
    Abre un PDF o una imagen sin cargar todas las páginas en RAM a la vez.
    Retorna (fitz_doc, single_image_bgr, total_pages).
    """
    is_pdf = (
        file_bytes[:5] == b"%PDF-"
        or filename.lower().endswith(".pdf")
        or "pdf" in (content_type or "").lower()
    )
    if is_pdf:
        try:
            doc = fitz.open(stream=file_bytes, filetype="pdf")
            if len(doc) > 0:
                return doc, None, len(doc)
            doc.close()
        except Exception:
            pass

    arr = np.frombuffer(file_bytes, dtype=np.uint8)
    img = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    if img is not None:
        return None, img, 1
    return None, None, 0


def render_page_bgr(
    doc: Optional[fitz.Document],
    single_image: Optional[np.ndarray],
    page_index: int,
    dpi: int = 200,
) -> np.ndarray:
    """Renderiza únicamente la página solicitada directo a BGR (zero-copy desde PyMuPDF, sin PNG/JPEG intermedio)."""
    if doc is not None:
        page = doc.load_page(page_index)
        zoom = dpi / 72.0
        pix = page.get_pixmap(matrix=fitz.Matrix(zoom, zoom), alpha=False)
        rgb = np.frombuffer(pix.samples, dtype=np.uint8).reshape(pix.height, pix.width, 3)
        bgr = cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR)
        return bgr
    if single_image is not None:
        return single_image.copy()
    raise ValueError("No hay documento ni imagen fuente para renderizar.")


def deskew_image(img_bgr: np.ndarray) -> Tuple[np.ndarray, float]:
    """
    Endereza la imagen detectando las líneas horizontales de la tabla TIB mediante HoughLinesP.
    Evita el bug histórico de minAreaRect en OpenCV >= 4.5 y corrige inclinaciones de hasta ±12°.
    """
    try:
        gray = cv2.cvtColor(img_bgr, cv2.COLOR_BGR2GRAY) if len(img_bgr.shape) == 3 else img_bgr
        h, w = gray.shape[:2]

        # Redimensionar a ~1000px de ancho para detectar ángulo rápido en 1 vCPU
        scale = 1.0
        if w > 1100:
            scale = 1000.0 / float(w)
            small = cv2.resize(gray, (1000, int(h * scale)), interpolation=cv2.INTER_AREA)
        else:
            small = gray

        edges = cv2.Canny(small, 50, 150, apertureSize=3)
        min_len = max(80, int(small.shape[1] * 0.14))
        lines = cv2.HoughLinesP(edges, 1, np.pi / 720.0, threshold=50, minLineLength=min_len, maxLineGap=25)

        angles = []
        if lines is not None:
            for line in lines:
                vals = np.asarray(line).ravel()
                if vals.size < 4:
                    continue
                x1, y1, x2, y2 = float(vals[0]), float(vals[1]), float(vals[2]), float(vals[3])
                dx = x2 - x1
                dy = y2 - y1
                if abs(dx) > min_len * 0.7:
                    angle = float(np.degrees(np.arctan2(dy, dx)))
                    if abs(angle) <= 12.0:
                        angles.append(angle)

        if angles:
            median_angle = float(np.median(angles))
            if abs(median_angle) >= 0.25:
                center = (w // 2, h // 2)
                matrix = cv2.getRotationMatrix2D(center, median_angle, 1.0)
                rotated = cv2.warpAffine(
                    img_bgr,
                    matrix,
                    (w, h),
                    flags=cv2.INTER_CUBIC,
                    borderMode=cv2.BORDER_REPLICATE,
                )
                return rotated, round(median_angle, 2)
    except Exception:
        pass
    return img_bgr, 0.0


def enhance_for_ocr(img_bgr: np.ndarray) -> np.ndarray:
    """
    Mejora contraste y nitidez para impresiones de matriz de puntos y escaneos claros
    preservando huecos internos de dígitos (0/8, 3/8, 1/4, 1/7).
    """
    gray = cv2.cvtColor(img_bgr, cv2.COLOR_BGR2GRAY) if len(img_bgr.shape) == 3 else img_bgr
    clahe = cv2.createCLAHE(clipLimit=2.0, tileGridSize=(8, 8))
    contrasted = clahe.apply(gray)

    # Unsharp mask suave para definir agujas de matriz de puntos sin engrosar bordes
    blurred = cv2.GaussianBlur(contrasted, (0, 0), sigmaX=1.0)
    sharpened = cv2.addWeighted(contrasted, 1.35, blurred, -0.35, 0)
    return cv2.cvtColor(sharpened, cv2.COLOR_GRAY2BGR)


def detect_table_h_lines(img_bgr: np.ndarray) -> List[float]:
    """
    Detecta las coordenadas Y de las líneas divisorias horizontales de la tabla TIB
    sobre la imagen ya enderezada, para agrupar correctamente celdas WR multilínea.
    """
    try:
        gray = cv2.cvtColor(img_bgr, cv2.COLOR_BGR2GRAY) if len(img_bgr.shape) == 3 else img_bgr
        h, w = gray.shape[:2]
        bw = cv2.adaptiveThreshold(
            gray, 255, cv2.ADAPTIVE_THRESH_GAUSSIAN_C, cv2.THRESH_BINARY_INV, 25, 12
        )
        h_kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (max(80, int(w * 0.22)), 1))
        h_lines_img = cv2.morphologyEx(bw, cv2.MORPH_OPEN, h_kernel)
        proj = np.sum(h_lines_img > 0, axis=1)
        active = proj >= (w * 0.30)

        ys: List[float] = []
        start: Optional[int] = None
        for y, is_on in enumerate(active):
            if is_on and start is None:
                start = y
            elif not is_on and start is not None:
                ys.append((start + y - 1) / 2.0)
                start = None
        if start is not None:
            ys.append((start + h - 1) / 2.0)

        # Fusionar detecciones casi duplicadas (< 10px)
        merged: List[float] = []
        for yv in ys:
            if not merged or (yv - merged[-1]) >= 10.0:
                merged.append(round(yv, 1))
            else:
                merged[-1] = round((merged[-1] + yv) / 2.0, 1)
        return merged
    except Exception:
        return []


def estimate_visual_table_rows(img_bgr: np.ndarray, table_top_y: int = 0) -> int:
    """
    Estima la cantidad de filas horizontales con texto o divisiones en la tabla
    para detectar si el OCR local omitió bloques enteros de una página.
    """
    try:
        gray = cv2.cvtColor(img_bgr, cv2.COLOR_BGR2GRAY) if len(img_bgr.shape) == 3 else img_bgr
        h, w = gray.shape[:2]
        y0 = max(0, min(h - 1, table_top_y))
        roi = gray[y0:, int(w * 0.55) : int(w * 0.98)]
        if roi.size == 0:
            return 0

        # Binarización invertida: tinta oscura = 255
        binary = cv2.adaptiveThreshold(
            roi, 255, cv2.ADAPTIVE_THRESH_GAUSSIAN_C, cv2.THRESH_BINARY_INV, 21, 12
        )
        # Eliminar líneas verticales largas y horizontales de bordes
        h_kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (max(40, roi.shape[1] // 3), 1))
        h_lines = cv2.morphologyEx(binary, cv2.MORPH_OPEN, h_kernel)
        v_kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (1, 35))
        v_lines = cv2.morphologyEx(binary, cv2.MORPH_OPEN, v_kernel)
        text_only = cv2.subtract(binary, cv2.bitwise_or(h_lines, v_lines))

        # Proyección horizontal: contar bandas activas de texto en la columna WR
        row_sums = np.sum(text_only > 0, axis=1)
        min_ink = max(12, int(roi.shape[1] * 0.035))
        active = row_sums >= min_ink

        bands = 0
        in_band = False
        band_len = 0
        for is_on in active:
            if is_on:
                if not in_band:
                    in_band = True
                    band_len = 1
                else:
                    band_len += 1
            else:
                if in_band:
                    if band_len >= 6:
                        bands += 1
                    in_band = False
                    band_len = 0
        if in_band and band_len >= 6:
            bands += 1
        return bands
    except Exception:
        return 0


def encode_jpeg_base64(img_bgr: np.ndarray, max_width: int = 1650, quality: int = 88) -> str:
    """Codifica una página a JPEG base64 acotado para envío rápido al rescate IA."""
    h, w = img_bgr.shape[:2]
    target = img_bgr
    if w > max_width:
        scale = max_width / float(w)
        target = cv2.resize(img_bgr, (max_width, int(h * scale)), interpolation=cv2.INTER_AREA)
    ok, buf = cv2.imencode(".jpg", target, [int(cv2.IMWRITE_JPEG_QUALITY), quality])
    if not ok:
        raise ValueError("No se pudo codificar la página a JPEG.")
    return base64.b64encode(buf.tobytes()).decode("utf-8")
