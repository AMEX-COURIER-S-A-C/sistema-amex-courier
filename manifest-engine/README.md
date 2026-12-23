# AMEX TIB Hybrid Manifest Engine v3

Motor OCR híbrido para digitalización y cuadre matemático de manifiestos TIB en el VPS (`/opt/amex-ocr`).

## Arquitectura v3
- **OCR Local Principal (`RapidOCR` + `OpenCV`)**: procesamiento página por página en streaming (`asyncio.to_thread`), enderezado óptico (`deskew`), mejora de contraste para matriz de puntos, OMR adaptable (2 o 3 checkboxes) y parser de tabla por coordenadas con soporte completo para **Guías AMX** y **Solo-WR**.
- **Rescate Multi-IA Selectivo (`OpenAI` principal → `Gemini` respaldo)**: solo se invoca en páginas con baja confianza, celdas ilegibles o descuadre global (con corte temprano al lograr cuadre y *circuit breaker* ante `429 sin créditos`).
- **Descarga Directa `R2 → VPS` + Jobs Asíncronos**: `POST /jobs/manifest` + `GET /jobs/{job_id}` para PDFs de 15–50+ páginas sin timeouts y con progreso real por página.
- **Seguridad y Recursos**: autenticación obligatoria vía header `X-Engine-Key`, credenciales en `/opt/amex-ocr/.env` (`chmod 600`) y límites `MemoryMax` / `Nice` en `systemd`.

## Despliegue en 1 comando
```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\vps-deploy-ocr.ps1
```
