import logging
import os
import threading
from typing import Any, Dict, List

import numpy as np

from config import (
    OCR_DET_MODEL_PATH,
    OCR_REC_MODEL_PATH,
    OCR_THREADS,
    OCR_USE_CLS,
)

logger = logging.getLogger("amex-ocr.local")

_OCR_LOCK = threading.Lock()
_OCR_INSTANCE = None
_OCR_INFO: Dict[str, Any] = {
    "profile": "uninitialized",
    "det_model": None,
    "rec_model": None,
    "use_cls": OCR_USE_CLS,
    "threads": OCR_THREADS,
}


def get_local_ocr_info() -> Dict[str, Any]:
    """Devuelve metadatos del perfil y modelos activos (o configurados) del motor OCR local."""
    if _OCR_INSTANCE is not None:
        return {**_OCR_INFO, "loaded": True}
    custom_kwargs = _resolve_custom_model_kwargs()
    use_v5_pair = "det_model_path" in custom_kwargs and "rec_model_path" in custom_kwargs
    if use_v5_pair:
        return {
            "profile": "pp-ocrv5-latin-fp32",
            "det_model": os.path.basename(custom_kwargs["det_model_path"]),
            "rec_model": os.path.basename(custom_kwargs["rec_model_path"]),
            "use_cls": OCR_USE_CLS,
            "threads": OCR_THREADS,
            "loaded": False,
        }
    return {
        "profile": "pp-ocrv4-default-fallback",
        "det_model": "ch_PP-OCRv4_det_infer.onnx",
        "rec_model": "ch_PP-OCRv4_rec_infer.onnx",
        "use_cls": OCR_USE_CLS,
        "threads": OCR_THREADS,
        "loaded": False,
    }


def _resolve_custom_model_kwargs() -> Dict[str, str]:
    kwargs: Dict[str, str] = {}
    if OCR_DET_MODEL_PATH and os.path.isfile(OCR_DET_MODEL_PATH):
        kwargs["det_model_path"] = OCR_DET_MODEL_PATH
    if OCR_REC_MODEL_PATH and os.path.isfile(OCR_REC_MODEL_PATH):
        kwargs["rec_model_path"] = OCR_REC_MODEL_PATH
    return kwargs


def get_rapid_ocr():
    """
    Inicializa RapidOCR (ONNX Runtime CPU) como singleton.
    Usa PP-OCRv5 det_mobile + latin_PP-OCRv5 rec_mobile (FP32) cuando ambos modelos
    existen en disco; en caso contrario cae de forma automática a PP-OCRv4 integrado.
    """
    global _OCR_INSTANCE, _OCR_INFO
    if _OCR_INSTANCE is not None:
        return _OCR_INSTANCE

    with _OCR_LOCK:
        if _OCR_INSTANCE is not None:
            return _OCR_INSTANCE
        try:
            from rapidocr_onnxruntime import RapidOCR

            custom_kwargs = _resolve_custom_model_kwargs()
            use_v5_pair = "det_model_path" in custom_kwargs and "rec_model_path" in custom_kwargs
            if use_v5_pair:
                try:
                    _OCR_INSTANCE = RapidOCR(
                        intra_op_num_threads=OCR_THREADS,
                        inter_op_num_threads=1,
                        **custom_kwargs,
                    )
                    _OCR_INFO = {
                        "profile": "pp-ocrv5-latin-fp32",
                        "det_model": os.path.basename(custom_kwargs["det_model_path"]),
                        "rec_model": os.path.basename(custom_kwargs["rec_model_path"]),
                        "use_cls": OCR_USE_CLS,
                        "threads": OCR_THREADS,
                    }
                    return _OCR_INSTANCE
                except Exception as exc:
                    logger.warning(
                        "Fallo cargando modelos PP-OCRv5 (%s); usando fallback PP-OCRv4 integrado.",
                        exc,
                    )

            _OCR_INSTANCE = RapidOCR(
                intra_op_num_threads=OCR_THREADS,
                inter_op_num_threads=1,
            )
            _OCR_INFO = {
                "profile": "pp-ocrv4-default-fallback",
                "det_model": "ch_PP-OCRv4_det_infer.onnx",
                "rec_model": "ch_PP-OCRv4_rec_infer.onnx",
                "use_cls": OCR_USE_CLS,
                "threads": OCR_THREADS,
            }
            return _OCR_INSTANCE
        except ImportError:
            # Compatibilidad con paquete nuevo `rapidocr` (v2+) si rapidocr_onnxruntime no está instalado
            from rapidocr import RapidOCR

            _OCR_INSTANCE = RapidOCR()
            _OCR_INFO = {
                "profile": "rapidocr-v2-default",
                "det_model": "default",
                "rec_model": "default",
                "use_cls": OCR_USE_CLS,
                "threads": OCR_THREADS,
            }
            return _OCR_INSTANCE


def run_local_ocr(img_bgr: np.ndarray) -> List[Dict[str, Any]]:
    """
    Ejecuta OCR local sobre una página preprocesada y normaliza la salida
    a una lista uniforme de cajas {text, confidence, x_min, y_min, x_max, y_max, x_center, y_center}.
    """
    engine = get_rapid_ocr()
    try:
        raw_output = engine(img_bgr, use_det=True, use_cls=OCR_USE_CLS, use_rec=True)
    except TypeError:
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
