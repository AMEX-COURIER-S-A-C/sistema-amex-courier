export interface CropRect {
  /** Coordenada X normalizada [0..1] */
  x: number;
  /** Coordenada Y normalizada [0..1] */
  y: number;
  /** Ancho normalizado [0..1] */
  width: number;
  /** Alto normalizado [0..1] */
  height: number;
}

/** Relación de aspecto estándar ISO/IEC 7810 ID-1 (85.60 × 53.98 mm) para DNI peruano */
export const DNI_CARD_ASPECT_RATIO = 85.6 / 53.98;

const DEFAULT_FALLBACK_RECT: CropRect = {
  x: 0.04,
  y: 0.04,
  width: 0.92,
  height: 0.92,
};

/**
 * Restringe un rectángulo normalizado al rango válido `[0..1]` con tamaño mínimo seguro.
 */
export function clampCropRect(rect: CropRect, minSize = 0.08): CropRect {
  const width = Math.min(1, Math.max(minSize, Number.isFinite(rect.width) ? rect.width : 1));
  const height = Math.min(1, Math.max(minSize, Number.isFinite(rect.height) ? rect.height : 1));
  const x = Math.min(1 - width, Math.max(0, Number.isFinite(rect.x) ? rect.x : 0));
  const y = Math.min(1 - height, Math.max(0, Number.isFinite(rect.y) ? rect.y : 0));

  return {
    x: Math.round(x * 10000) / 10000,
    y: Math.round(y * 10000) / 10000,
    width: Math.round(width * 10000) / 10000,
    height: Math.round(height * 10000) / 10000,
  };
}

/**
 * Heurística pura de detección de bordes de tarjeta sobre un buffer RGBA.
 * Muestrea el color promedio del perímetro (mesa/escritorio/fondo uniforme) y encuentra
 * la caja contenedora donde los píxeles difieren significativamente del fondo.
 */
export function detectDocumentCropRectFromPixels(
  rgba: Uint8ClampedArray,
  width: number,
  height: number
): CropRect {
  if (!rgba || width < 16 || height < 16) {
    return DEFAULT_FALLBACK_RECT;
  }

  // 1. Muestrear el color promedio del borde perimetral (franja del 3%)
  const borderBandX = Math.max(1, Math.floor(width * 0.03));
  const borderBandY = Math.max(1, Math.floor(height * 0.03));
  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let borderSamples = 0;

  const samplePixel = (px: number, py: number) => {
    const idx = (py * width + px) * 4;
    sumR += rgba[idx];
    sumG += rgba[idx + 1];
    sumB += rgba[idx + 2];
    borderSamples++;
  };

  for (let x = 0; x < width; x++) {
    for (let y = 0; y < borderBandY; y++) samplePixel(x, y);
    for (let y = height - borderBandY; y < height; y++) samplePixel(x, y);
  }
  for (let y = borderBandY; y < height - borderBandY; y++) {
    for (let x = 0; x < borderBandX; x++) samplePixel(x, y);
    for (let x = width - borderBandX; x < width; x++) samplePixel(x, y);
  }

  if (borderSamples === 0) return DEFAULT_FALLBACK_RECT;
  const bgR = sumR / borderSamples;
  const bgG = sumG / borderSamples;
  const bgB = sumB / borderSamples;

  // 2. Calcular desviación estándar aproximada del fondo para adaptar el umbral
  let distSum = 0;
  const pixelColorDist = (px: number, py: number) => {
    const idx = (py * width + px) * 4;
    const dr = rgba[idx] - bgR;
    const dg = rgba[idx + 1] - bgG;
    const db = rgba[idx + 2] - bgB;
    return Math.sqrt(dr * dr + dg * dg + db * db);
  };

  for (let x = 0; x < width; x += 2) {
    distSum += pixelColorDist(x, 0) + pixelColorDist(x, height - 1);
  }
  const avgBorderNoise = distSum / Math.max(1, Math.ceil(width / 2) * 2);
  const threshold = Math.max(26, Math.min(72, avgBorderNoise * 2.2 + 18));

  // 3. Contar proporción de píxeles distintos al fondo en cada fila y columna
  const rowActive = new Float32Array(height);
  const colActive = new Float32Array(width);

  for (let y = 0; y < height; y++) {
    let fgInRow = 0;
    for (let x = 0; x < width; x++) {
      if (pixelColorDist(x, y) > threshold) {
        fgInRow++;
        colActive[x]++;
      }
    }
    rowActive[y] = fgInRow / width;
  }
  for (let x = 0; x < width; x++) {
    colActive[x] = colActive[x] / height;
  }

  const minBandRatio = 0.08;
  let top = 0;
  while (top < height - 1 && rowActive[top] < minBandRatio) top++;

  let bottom = height - 1;
  while (bottom > top && rowActive[bottom] < minBandRatio) bottom--;

  let left = 0;
  while (left < width - 1 && colActive[left] < minBandRatio) left++;

  let right = width - 1;
  while (right > left && colActive[right] < minBandRatio) right--;

  const detectedW = (right - left + 1) / width;
  const detectedH = (bottom - top + 1) / height;

  // Si la detección colapsa demasiado (< 20%) o no recortó casi nada (> 98%), usar fallback seguro
  if (detectedW < 0.2 || detectedH < 0.2 || (detectedW > 0.98 && detectedH > 0.98)) {
    return DEFAULT_FALLBACK_RECT;
  }

  // Margen de seguridad suave (1.2%) para no morder esquinas del DNI
  const padX = 0.012;
  const padY = 0.012;
  const x = Math.max(0, left / width - padX);
  const y = Math.max(0, top / height - padY);
  const x2 = Math.min(1, (right + 1) / width + padX);
  const y2 = Math.min(1, (bottom + 1) / height + padY);

  return clampCropRect({
    x,
    y,
    width: x2 - x,
    height: y2 - y,
  });
}

/**
 * Carga una imagen (Data URL o URL `/api/storage/file?...`) y la renderiza ya rotada
 * en un HTMLCanvasElement con el bounding box exacto.
 */
export async function renderRotatedImageToCanvas(
  imageSrc: string,
  rotation = 0,
  maxDimension = 1800
): Promise<HTMLCanvasElement> {
  if (typeof window === 'undefined') {
    throw new Error('El procesamiento de imágenes requiere entorno de navegador.');
  }

  return new Promise((resolve, reject) => {
    const img = new Image();
    if (/^https?:\/\//i.test(imageSrc)) {
      img.crossOrigin = 'anonymous';
    }

    img.onload = () => {
      const normalizedAngle = ((rotation % 360) + 360) % 360;
      const rad = (normalizedAngle * Math.PI) / 180;

      const origW = img.naturalWidth || img.width;
      const origH = img.naturalHeight || img.height;

      const rawBoundW = Math.max(1, Math.round(Math.abs(origW * Math.cos(rad)) + Math.abs(origH * Math.sin(rad))));
      const rawBoundH = Math.max(1, Math.round(Math.abs(origW * Math.sin(rad)) + Math.abs(origH * Math.cos(rad))));

      const scale = Math.min(1, maxDimension / Math.max(rawBoundW, rawBoundH));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(rawBoundW * scale));
      canvas.height = Math.max(1, Math.round(rawBoundH * scale));

      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('No se pudo inicializar el contexto Canvas 2D.'));
        return;
      }

      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      ctx.save();
      ctx.translate(canvas.width / 2, canvas.height / 2);
      if (normalizedAngle !== 0) {
        ctx.rotate(rad);
      }
      ctx.scale(scale, scale);
      ctx.drawImage(img, -origW / 2, -origH / 2);
      ctx.restore();

      resolve(canvas);
    };

    img.onerror = () => reject(new Error('No se pudo cargar la imagen para recortar.'));
    img.src = imageSrc;
  });
}

/**
 * Ejecuta la detección automática de bordes sobre un canvas ya renderizado (copia ligera <= 320px).
 */
export function detectDocumentCropRect(sourceCanvas: HTMLCanvasElement): CropRect {
  const maxSample = 320;
  const scale = Math.min(1, maxSample / Math.max(sourceCanvas.width, sourceCanvas.height));
  const sampleCanvas = document.createElement('canvas');
  sampleCanvas.width = Math.max(16, Math.round(sourceCanvas.width * scale));
  sampleCanvas.height = Math.max(16, Math.round(sourceCanvas.height * scale));

  const ctx = sampleCanvas.getContext('2d');
  if (!ctx) return DEFAULT_FALLBACK_RECT;

  ctx.drawImage(sourceCanvas, 0, 0, sampleCanvas.width, sampleCanvas.height);
  const imageData = ctx.getImageData(0, 0, sampleCanvas.width, sampleCanvas.height);
  const rect = detectDocumentCropRectFromPixels(imageData.data, sampleCanvas.width, sampleCanvas.height);
  sampleCanvas.width = 0;
  sampleCanvas.height = 0;
  return rect;
}

/**
 * Aplica la rotación y el recorte normalizado sobre una imagen y retorna un Data URL JPEG nítido.
 */
export async function applyCropToImage(
  imageSrc: string,
  rotation: number,
  cropRect: CropRect,
  maxOutputDimension = 1600
): Promise<string> {
  const safeRect = clampCropRect(cropRect);
  const rotatedCanvas = await renderRotatedImageToCanvas(imageSrc, rotation, 2200);

  const sx = Math.round(safeRect.x * rotatedCanvas.width);
  const sy = Math.round(safeRect.y * rotatedCanvas.height);
  const sw = Math.max(1, Math.round(safeRect.width * rotatedCanvas.width));
  const sh = Math.max(1, Math.round(safeRect.height * rotatedCanvas.height));

  const outScale = Math.min(1, maxOutputDimension / Math.max(sw, sh));
  const outCanvas = document.createElement('canvas');
  try {
    outCanvas.width = Math.max(1, Math.round(sw * outScale));
    outCanvas.height = Math.max(1, Math.round(sh * outScale));

    const ctx = outCanvas.getContext('2d');
    if (!ctx) {
      throw new Error('No se pudo crear el canvas de salida para el recorte.');
    }

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, outCanvas.width, outCanvas.height);
    ctx.drawImage(rotatedCanvas, sx, sy, sw, sh, 0, 0, outCanvas.width, outCanvas.height);

    return outCanvas.toDataURL('image/jpeg', 0.93);
  } finally {
    rotatedCanvas.width = 0;
    rotatedCanvas.height = 0;
    outCanvas.width = 0;
    outCanvas.height = 0;
  }
}
