/**
 * Utilidad de compresión inteligente de imágenes en el cliente (Frontend)
 * para optimización de latencia en peticiones a OpenAI / AMEXito IA.
 * 
 * Reduce imágenes de 5-12 MB (cámara de celular / capturas 4K) a ~120-180 KB
 * manteniendo nitidez tipográfica óptima para OCR de DNIs, rótulos y boletas.
 */

export interface CompressOptions {
  maxWidth?: number;
  maxHeight?: number;
  quality?: number;
  mimeType?: string;
}

/**
 * Comprime una imagen en formato base64 o data URL reduciendo dimensiones y peso.
 * Si se ejecuta en el servidor (SSR) o el input no es imagen, retorna el valor original intacto.
 */
export async function compressImageForAi(
  base64OrDataUrl: string,
  maxWidth = 1200,
  quality = 0.85,
  rotationDegrees = 0
): Promise<string> {
  if (typeof window === 'undefined' || !base64OrDataUrl) {
    return base64OrDataUrl;
  }

  // Si no es imagen (ej: application/pdf), retornar sin modificar
  if (base64OrDataUrl.startsWith('data:application/pdf') || base64OrDataUrl.includes('application/pdf')) {
    return base64OrDataUrl;
  }

  return new Promise((resolve) => {
    try {
      const img = new Image();
      if (/^https?:\/\//i.test(base64OrDataUrl)) {
        img.crossOrigin = 'anonymous';
      }

      img.onload = () => {
        try {
          let { width, height } = img;
          const origWidth = width;
          const origHeight = height;

          // Redimensionar proporcionalmente si supera maxWidth
          if (width > maxWidth || height > maxWidth) {
            if (width > height) {
              height = Math.round((height * maxWidth) / width);
              width = maxWidth;
            } else {
              width = Math.round((width * maxWidth) / height);
              height = maxWidth;
            }
          }

          const normRotation = ((rotationDegrees % 360) + 360) % 360;
          const isSideways = normRotation === 90 || normRotation === 270;

          const canvas = document.createElement('canvas');
          canvas.width = isSideways ? height : width;
          canvas.height = isSideways ? width : height;

          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(base64OrDataUrl);
            return;
          }

          // Renderizado suavizado de alta calidad para preservar caracteres tipográficos
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';

          // Fondo blanco para manejar PNGs transparentes al exportar a JPEG
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, canvas.width, canvas.height);

          // Si hay rotación, centrar y rotar el lienzo para enviar la imagen derecha a la IA
          if (normRotation !== 0) {
            ctx.save();
            ctx.translate(canvas.width / 2, canvas.height / 2);
            ctx.rotate((normRotation * Math.PI) / 180);
            ctx.drawImage(img, -width / 2, -height / 2, width, height);
            ctx.restore();
          } else {
            ctx.drawImage(img, 0, 0, width, height);
          }

          const compressedDataUrl = canvas.toDataURL('image/jpeg', quality);
          canvas.width = 0;
          canvas.height = 0;

          if (process.env.NODE_ENV === 'development') {
            const origSizeKB = Math.round((base64OrDataUrl.length * 3) / 4 / 1024);
            const compSizeKB = Math.round((compressedDataUrl.length * 3) / 4 / 1024);
            const savedPct = origSizeKB > 0 ? Math.round(((origSizeKB - compSizeKB) / origSizeKB) * 100) : 0;
            console.debug(
              `⚡ [AMEXito Compressor] ${origWidth}x${origHeight} (${origSizeKB} KB) ➔ Rot:${normRotation}° ➔ ${canvas.width}x${canvas.height} (${compSizeKB} KB) | Reducción: -${savedPct}%`
            );
          }

          resolve(compressedDataUrl);
        } catch (err) {
          console.warn('[AMEXito Compressor] Error al comprimir en canvas, usando original:', err);
          resolve(base64OrDataUrl);
        }
      };

      img.onerror = (e) => {
        console.warn('[AMEXito Compressor] No se pudo cargar imagen para compresión:', e);
        resolve(base64OrDataUrl);
      };

      // Si es URL (proxy R2 / HTTP / Blob) o Data URL, asignar directo; si es base64 puro, anteponer cabecera
      if (
        base64OrDataUrl.startsWith('data:') ||
        base64OrDataUrl.startsWith('/api/') ||
        base64OrDataUrl.startsWith('http://') ||
        base64OrDataUrl.startsWith('https://') ||
        base64OrDataUrl.startsWith('blob:')
      ) {
        img.src = base64OrDataUrl;
      } else {
        img.src = `data:image/jpeg;base64,${base64OrDataUrl}`;
      }
    } catch (err) {
      console.warn('[AMEXito Compressor] Excepción en compressImageForAi:', err);
      resolve(base64OrDataUrl);
    }
  });
}

/**
 * Convierte y comprime un archivo (File) para envío directo a la API de IA.
 * Si es PDF se extrae su base64 de forma nativa en el navegador; si es imagen se redimensiona con alta fidelidad.
 */
export async function compressFileForAi(
  file: File,
  maxWidth = 2048,
  quality = 0.92
): Promise<{ mimeType: string; base64: string }> {
  const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');

  if (isPdf) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const result = reader.result as string;
          const commaIdx = result.indexOf(',');
          const base64 = commaIdx !== -1 ? result.substring(commaIdx + 1) : result;
          resolve({
            mimeType: 'application/pdf',
            base64
          });
        } catch (e) {
          reject(e);
        }
      };
      reader.onerror = (err) => reject(err);
      reader.readAsDataURL(file);
    });
  }

  // Es una imagen (JPEG, PNG, WEBP, etc.)
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const rawDataUrl = reader.result as string;
        const compressedDataUrl = await compressImageForAi(rawDataUrl, maxWidth, quality);
        
        // Extraer mimeType y base64 puro
        const commaIdx = compressedDataUrl.indexOf(',');
        const base64 = commaIdx !== -1 ? compressedDataUrl.substring(commaIdx + 1) : compressedDataUrl;
        const mimeMatch = compressedDataUrl.substring(0, commaIdx).match(/data:([^;]+)/);
        const mimeType = mimeMatch ? mimeMatch[1] : 'image/jpeg';

        resolve({ mimeType, base64 });
      } catch (e) {
        reject(e);
      }
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}


/**
 * Comprime un archivo File de imagen para subida rápida en redes móviles a R2 / servidor.
 * Reduce fotos pesadas de celular (8-25 MB) a ~250-450 KB en formato JPEG manteniendo nitidez.
 * Si no es imagen o ya es liviana (< 400 KB), retorna el archivo intacto de inmediato.
 */
export async function compressImageFile(
  file: File,
  maxWidth = 1600,
  quality = 0.82
): Promise<File> {
  if (typeof window === 'undefined' || !file || !file.type.startsWith('image/')) {
    return file;
  }

  // Si ya es menor a 400 KB, no es necesario recomprimir
  if (file.size <= 400 * 1024) {
    return file;
  }

  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        try {
          let { width, height } = img;
          if (width > maxWidth || height > maxWidth) {
            if (width > height) {
              height = Math.round((height * maxWidth) / width);
              width = maxWidth;
            } else {
              width = Math.round((width * maxWidth) / height);
              height = maxWidth;
            }
          }

          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(file);
            return;
          }

          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, width, height);
          ctx.drawImage(img, 0, 0, width, height);

          canvas.toBlob(
            (blob) => {
              if (blob) {
                const newName = file.name.replace(/\.[^/.]+$/, '') + '.jpg';
                const compressedFile = new File([blob], newName, {
                  type: 'image/jpeg',
                  lastModified: Date.now()
                });
                resolve(compressedFile);
              } else {
                resolve(file);
              }
            },
            'image/jpeg',
            quality
          );
        } catch (e) {
          console.warn('[AMEX Compressor] Falló compresión de File en canvas, usando original:', e);
          resolve(file);
        }
      };
      img.onerror = () => resolve(file);
      img.src = reader.result as string;
    };
    reader.onerror = () => resolve(file);
    reader.readAsDataURL(file);
  });
}
