import threading
from typing import Any, Dict, List, Optional

import numpy as np

_OCR_LOCK = threading.Lock()
_OCR_INSTANCE = None


def get_rapid_ocr():
    """
    Inicializa RapidOCR (ONNX Runtime CPU) como singleton liviano afinado para 1 vCPU.
    Evita sobrecargar otros servicios del VPS limitando hilos intra/inter op.
    """
    global _OCR_INSTANCE
    if _OCR_INSTANCE is not None:
        return _OCR_INSTANCE

    with _OCR_LOCK:
        if _OCR_INSTANCE is not None:
            return _OCR_INSTANCE
        try:
            from rapidocr_onnxruntime import RapidOCR

            _OCR_INSTANCE = RapidOCR(
                intra_op_num_threads=1,
                inter_op_num_threads=1,
            )
            return _OCR_INSTANCE
        except ImportError:
            # Compatibilidad con paquete nuevo `rapidocr` (v2+) si rapidocr_onnxruntime no está instalado
            from rapidocr import RapidOCR

            _OCR_INSTANCE = RapidOCR()
            return _OCR_INSTANCE


def run_local_ocr(img_bgr: np.ndarray) -> List[Dict[str, Any]]:
    """
    Ejecuta OCR local sobre una página preprocesada y normaliza la salida
    a una lista uniforme de cajas {text, confidence, x_min, y_min, x_max, y_max, x_center, y_center}.
    """
    engine = get_rapid_ocr()
    raw_output = engine(img_bgr)

    # Soportar tanto rapidocr_onnxruntime (tupla (result, elapse)) como rapidocr v2+ (objeto con .boxes/.txts/.scores)
    boxes_out: List[Dict[str, Any]] = []

    if raw_output is None:
        return boxes_out

    if isinstance(raw_output, tuple):
        result_list = raw_output[0] or []
        for item in result_list:
            if not item or len(item) < 3:
                continue
            poly, text, conf = item[0], str(item[1] or "").strip(), float(item[2] or 0.0)
            if not text or not poly:
                continue
            xs = [float(pt[0]) for pt in poly]
            ys = [float(pt[1]) for pt in poly]
            x_min, x_max = min(xs), max(xs)
            y_min, y_max = min(ys), max(ys)
            boxes_out.append({
                "text": text,
                "confidence": conf,
                "x_min": x_min,
                "y_min": y_min,
                "x_max": x_max,
                "y_max": y_max,
                "x_center": (x_min + x_max) / 2.0,
                "y_center": (y_min + y_max) / 2.0,
            })
        return boxes_out

    # Formato rapidocr v2+ (RapidOCROutput)
    polys = getattr(raw_output, "boxes", None)
    txts = getattr(raw_output, "txts", None)
    scores = getattr(raw_output, "scores", None)
    if polys is not None and txts is not None:
        score_list = list(scores) if scores is not None else [1.0] * len(txts)
        for poly, text, conf in zip(polys, txts, score_list):
            t = str(text or "").strip()
            if not t:
                continue
            xs = [float(pt[0]) for pt in poly]
            ys = [float(pt[1]) for pt in poly]
            x_min, x_max = min(xs), max(xs)
            y_min, y_max = min(ys), max(ys)
            boxes_out.append({
                "text": t,
                "confidence": float(conf or 0.0),
                "x_min": x_min,
                "y_min": y_min,
                "x_max": x_max,
                "y_max": y_max,
                "x_center": (x_min + x_max) / 2.0,
                "y_center": (y_min + y_max) / 2.0,
            })
    return boxes_out
