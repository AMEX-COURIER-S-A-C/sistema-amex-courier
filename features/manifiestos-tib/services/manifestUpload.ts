/**
 * Utilidades de subida directa a Cloudflare R2 y parseo seguro de respuestas API
 * para el Módulo 17 (Manifiestos TIB).
 * Evita el límite de 4.5 MB de Vercel Serverless Functions en PDFs escaneados multipágina.
 */

export const DIRECT_UPLOAD_FALLBACK_MAX_BYTES = 4 * 1024 * 1024; // 4 MB
export const MAX_MANIFEST_UPLOAD_BYTES = 50 * 1024 * 1024; // 50 MB

export interface DirectR2UploadResult {
  key: string;
  contentType: string;
  archivoUrl: string;
}

/**
 * Parsea de forma segura una respuesta HTTP sin lanzar `Unexpected token 'R'...`
 * cuando el gateway devuelve texto plano (ej. HTTP 413 Request Entity Too Large o 504 Gateway Timeout).
 */
export async function parseApiResponseSafe<T = Record<string, any>>(
  res: Response
): Promise<{ data: T | null; rawText: string; errorMessage: string | null }> {
  const rawText = await res.text();
  let data: T | null = null;

  if (rawText) {
    try {
      data = JSON.parse(rawText) as T;
    } catch {
      data = null;
    }
  }

  if (res.ok && data !== null) {
    return { data, rawText, errorMessage: null };
  }

  if (data && typeof (data as Record<string, unknown>).error === 'string') {
    return { data, rawText, errorMessage: String((data as Record<string, unknown>).error) };
  }

  if (res.status === 413 || /request entity too large/i.test(rawText)) {
    return {
      data,
      rawText,
      errorMessage: 'El archivo excede el límite de tamaño de la solicitud (4.5 MB). Intenta recargar la página para usar la subida directa a la nube.',
    };
  }

  if (res.status === 504 || /timeout|timed out/i.test(rawText)) {
    return {
      data,
      rawText,
      errorMessage: 'El procesamiento tardó demasiado y el servidor alcanzó el tiempo límite. Intenta nuevamente.',
    };
  }

  const trimmed = rawText.trim().slice(0, 180);
  return {
    data,
    rawText,
    errorMessage: trimmed || `Error del servidor (HTTP ${res.status}).`,
  };
}

function putFileWithProgress(
  uploadUrl: string,
  file: File,
  contentType: string,
  onProgress?: (pct: number) => void
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', uploadUrl);
    xhr.setRequestHeader('Content-Type', contentType);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && onProgress) {
        onProgress(Math.min(100, Math.round((e.loaded / e.total) * 100)));
      }
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress?.(100);
        resolve();
      } else {
        reject(new Error(`Error al subir el archivo a la nube (R2 HTTP ${xhr.status}).`));
      }
    };
    xhr.onerror = () => reject(new Error('Error de red al subir el archivo directamente a la nube (R2).'));
    xhr.send(file);
  });
}

/**
 * Solicita una URL presignada y sube el archivo directamente del navegador a Cloudflare R2.
 */
export async function uploadManifestFileDirectToR2(
  file: File,
  onProgress?: (pct: number) => void
): Promise<DirectR2UploadResult> {
  if (file.size > MAX_MANIFEST_UPLOAD_BYTES) {
    throw new Error(`El archivo (${(file.size / 1024 / 1024).toFixed(2)} MB) supera el máximo permitido de 50 MB.`);
  }

  const presignRes = await fetch('/api/manifiestos-tib/presign', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      filename: file.name,
      contentType: file.type || undefined,
      size: file.size,
    }),
  });

  const { data: presignData, errorMessage } = await parseApiResponseSafe<{
    key?: string;
    uploadUrl?: string;
    contentType?: string;
    archivoUrl?: string;
    error?: string;
  }>(presignRes);

  if (!presignRes.ok || !presignData?.uploadUrl || !presignData?.key) {
    throw new Error(errorMessage || 'No se pudo generar la URL de subida directa a la nube.');
  }

  const resolvedContentType = presignData.contentType || file.type || 'application/pdf';
  await putFileWithProgress(presignData.uploadUrl, file, resolvedContentType, onProgress);

  return {
    key: presignData.key,
    contentType: resolvedContentType,
    archivoUrl: presignData.archivoUrl || `/api/storage/file?key=${encodeURIComponent(presignData.key)}`,
  };
}
