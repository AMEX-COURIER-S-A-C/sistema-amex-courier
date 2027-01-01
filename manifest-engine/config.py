import os
from pathlib import Path
from typing import Dict


def load_dotenv_file(env_path: str | Path | None = None) -> Dict[str, str]:
    """Carga variables desde un archivo .env sin sobrescribir variables ya definidas en el entorno."""
    loaded: Dict[str, str] = {}
    candidates = []
    if env_path:
        candidates.append(Path(env_path))
    else:
        candidates.append(Path(__file__).resolve().parent / ".env")
        candidates.append(Path("/opt/amex-ocr/.env"))

    for path in candidates:
        if not path.is_file():
            continue
        try:
            for raw_line in path.read_text(encoding="utf-8").splitlines():
                line = raw_line.strip()
                if not line or line.startswith("#") or "=" not in line:
                    continue
                key, value = line.split("=", 1)
                key = key.strip()
                value = value.strip()
                if (value.startswith('"') and value.endswith('"')) or (
                    value.startswith("'") and value.endswith("'")
                ):
                    value = value[1:-1]
                if key and key not in os.environ:
                    os.environ[key] = value
                if key:
                    loaded[key] = value
        except Exception:
            pass
        break
    return loaded


load_dotenv_file()


def get_env_str(name: str, default: str = "") -> str:
    return os.getenv(name, default).strip()


def get_env_int(name: str, default: int) -> int:
    try:
        return int(os.getenv(name, str(default)).strip())
    except Exception:
        return default


def get_env_float(name: str, default: float) -> float:
    try:
        return float(os.getenv(name, str(default)).strip())
    except Exception:
        return default


def get_env_bool(name: str, default: bool = False) -> bool:
    raw = os.getenv(name)
    if raw is None:
        return default
    return raw.strip().lower() in ("1", "true", "yes", "on", "si", "sí")


ENGINE_VERSION = "3.0.0"

# Seguridad del motor
MANIFEST_ENGINE_API_KEY = get_env_str("MANIFEST_ENGINE_API_KEY", "")

# Proveedores IA para rescate selectivo (OpenAI principal -> Gemini respaldo)
OPENAI_API_KEY = get_env_str("OPENAI_API_KEY", "")
OPENAI_MANIFEST_MODEL = get_env_str("OPENAI_MANIFEST_MODEL", "gpt-6.1-terra")
OPENAI_SERVICE_TIER = get_env_str("OPENAI_SERVICE_TIER", "auto")
OPENAI_REASONING_EFFORT = get_env_str("OPENAI_REASONING_EFFORT", "low")

GEMINI_API_KEY = get_env_str("GEMINI_API_KEY", "")
GEMINI_MANIFEST_MODEL = get_env_str("GEMINI_MANIFEST_MODEL", "gemini-3.8-flash")
GEMINI_FALLBACK_MODEL = get_env_str("GEMINI_FALLBACK_MODEL", "gemini-flash-latest")

# Rendimiento y control de recursos (VPS 1 vCPU / 3.8 GB RAM compartido)
OCR_RENDER_DPI = max(150, min(300, get_env_int("OCR_RENDER_DPI", 200)))
OCR_USE_CLS = get_env_bool("OCR_USE_CLS", False)
OCR_THREADS = max(1, min(8, get_env_int("OCR_THREADS", 1)))
OCR_DET_MODEL_PATH = get_env_str(
    "OCR_DET_MODEL_PATH", "/opt/amex-ocr/models/ch_PP-OCRv5_det_mobile.onnx"
)
OCR_REC_MODEL_PATH = get_env_str(
    "OCR_REC_MODEL_PATH", "/opt/amex-ocr/models/latin_PP-OCRv5_rec_mobile.onnx"
)
AI_RESCUE_DPI = max(180, min(260, get_env_int("AI_RESCUE_DPI", 210)))
OCR_LOW_CONFIDENCE_THRESHOLD = get_env_float("OCR_LOW_CONFIDENCE_THRESHOLD", 0.84)
MAX_AI_RESCUE_PAGES_PER_JOB = max(1, min(30, get_env_int("MAX_AI_RESCUE_PAGES_PER_JOB", 8)))
MAX_CONCURRENT_JOBS = max(1, min(2, get_env_int("MAX_CONCURRENT_JOBS", 1)))
JOB_TTL_SECONDS = max(300, get_env_int("JOB_TTL_SECONDS", 1800))
MAX_DOWNLOAD_BYTES = get_env_int("MAX_DOWNLOAD_BYTES", 55 * 1024 * 1024)
AI_REQUEST_TIMEOUT_SECONDS = get_env_float("AI_REQUEST_TIMEOUT_SECONDS", 40.0)
