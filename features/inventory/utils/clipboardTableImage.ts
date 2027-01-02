import { Paquete } from '@/types';

const MAX_IMAGE_ROWS = 100;
const OFFICIAL_LOGO_PATH = '/images/logo-amex-clean.png';

export interface RenderPackagesTableOptions {
  logoImage?: HTMLImageElement | null;
}

/**
 * Genera un canvas Ultra-HD (3x Retina / 3K) con la tabla corporativa de paquetes
 * optimizada para máxima nitidez, contraste y legibilidad al hacer zoom en WhatsApp.
 */
export function renderPackagesTableCanvas(
  packages: Paquete[],
  options?: RenderPackagesTableOptions
): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  const dpr = 3; // Factor de resolución 3x Ultra-HD para nitidez cristalina en WhatsApp al hacer zoom

  const width = 1140;
  const headerHeight = 90;
  const columnHeaderHeight = 40;
  const rowHeight = 44;
  const isTruncated = packages.length > MAX_IMAGE_ROWS;
  const footerHeight = isTruncated ? 64 : 46;
  const totalRows = Math.min(packages.length, MAX_IMAGE_ROWS); // Límite razonable por imagen
  const height = headerHeight + columnHeaderHeight + (totalRows * rowHeight) + footerHeight;

  canvas.width = width * dpr;
  canvas.height = height * dpr;
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;

  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  ctx.scale(dpr, dpr);

  // Activación de calidad máxima de suavizado en Canvas
  if ('imageSmoothingEnabled' in ctx) {
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
  }

  // 1. Fondo general blanco nítido
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);

  // 2. Cabecera Corporativa (Gradiente Azul AMEX Profundo)
  const headerGrad = ctx.createLinearGradient(0, 0, width, headerHeight);
  headerGrad.addColorStop(0, '#0f172a');
  headerGrad.addColorStop(1, '#1e3a8a');
  ctx.fillStyle = headerGrad;
  ctx.fillRect(0, 0, width, headerHeight);

  // Logo oficial AMEX Courier (con fallback limpio en texto si no cargó la imagen)
  const logoImage = options?.logoImage;
  if (logoImage && typeof ctx.drawImage === 'function' && logoImage.naturalWidth > 0 && logoImage.naturalHeight > 0) {
    const ratio = logoImage.naturalWidth / logoImage.naturalHeight;
    const drawH = 34;
    const drawW = Math.min(180, drawH * ratio);
    ctx.drawImage(logoImage, 24, 15, drawW, drawH);
  } else {
    ctx.fillStyle = '#f59e0b';
    ctx.font = 'bold 22px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", sans-serif';
    ctx.fillText('AMEX COURIER', 24, 42);
  }

  ctx.fillStyle = '#93c5fd';
  ctx.font = '600 13px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  ctx.fillText('Almacén Central Lince • Reporte de Bultos & Ubicación', 24, 67);

  // Fecha actual
  const now = new Date();
  const fechaStr = now.toLocaleDateString('es-PE', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric'
  });
  const horaStr = now.toLocaleTimeString('es-PE', {
    hour: '2-digit',
    minute: '2-digit'
  });

  ctx.fillStyle = '#cbd5e1';
  ctx.font = '600 12px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(`Generado: ${fechaStr} ${horaStr}`, width - 24, 38);

  // Badge Contador de Bultos
  const totalKg = packages.reduce((acc, p) => acc + Number(p.pesoKg || 0), 0).toFixed(2);
  const badgeText = `${packages.length} ${packages.length === 1 ? 'BULTO' : 'BULTOS'} (${totalKg} kg)`;
  ctx.font = 'bold 12px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  const badgeWidth = ctx.measureText(badgeText).width + 22;
  const badgeX = width - 24 - badgeWidth;
  const badgeY = 48;

  ctx.fillStyle = '#2563eb';
  ctx.beginPath();
  ctx.roundRect(badgeX, badgeY, badgeWidth, 26, 6);
  ctx.fill();

  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.fillText(badgeText, badgeX + badgeWidth / 2, badgeY + 18);

  // 3. Encabezados de Columna
  ctx.textAlign = 'left';
  const colY = headerHeight;
  ctx.fillStyle = '#f1f5f9';
  ctx.fillRect(0, colY, width, columnHeaderHeight);

  ctx.fillStyle = '#cbd5e1';
  ctx.fillRect(0, colY + columnHeaderHeight - 1, width, 1.5);

  ctx.fillStyle = '#334155';
  ctx.font = 'bold 12px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';

  // Coordenadas de columnas optimizadas para ancho 1140px:
  const colX = {
    cliente: 24,
    wr: 290,
    tracking: 430,
    tipoCaja: 580,
    peso: 710,
    ubicacion: 805,
    estado: 940
  };

  ctx.fillText('CLIENTE / CONSIGNATARIO', colX.cliente, colY + 25);
  ctx.fillText('GUÍA WR', colX.wr, colY + 25);
  ctx.fillText('TRACKING', colX.tracking, colY + 25);
  ctx.fillText('TIPO DE CAJA', colX.tipoCaja, colY + 25);
  ctx.fillText('PESO', colX.peso, colY + 25);
  ctx.fillText('UBICACIÓN', colX.ubicacion, colY + 25);
  ctx.fillText('ESTADO AMEX', colX.estado, colY + 25);

  // 4. Filas de Paquetes
  let currentY = headerHeight + columnHeaderHeight;

  packages.slice(0, totalRows).forEach((pkg, index) => {
    // Fondo alternado de alto contraste
    ctx.fillStyle = index % 2 === 0 ? '#ffffff' : '#f8fafc';
    ctx.fillRect(0, currentY, width, rowHeight);

    // Borde inferior sutil
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(0, currentY + rowHeight - 1, width, 1);

    // Columna 1: Nombre de Cliente / Consignatario (tipografía más grande y nítida)
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 13.5px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    const rawNombre = (pkg.nombreConsignatario || 'CLIENTE AMEX').trim();
    const cleanNombre = rawNombre.length > 30 ? `${rawNombre.slice(0, 28)}...` : rawNombre;
    ctx.fillText(cleanNombre, colX.cliente, currentY + 27);

    // Columna 2: Guía WR (Extra nítida, negrita y color azul institucional)
    ctx.fillStyle = '#1e3a8a';
    ctx.font = 'bold 13.5px "JetBrains Mono", Consolas, "Liberation Mono", Menlo, monospace';
    const wrText = pkg.numeroReciboBodega || pkg.tracking || 'S/N';
    const cleanWr = wrText.length > 14 ? `${wrText.slice(0, 13)}.` : wrText;
    ctx.fillText(cleanWr, colX.wr, currentY + 27);

    // Columna 3: Tracking
    ctx.fillStyle = '#334155';
    ctx.font = '600 12px "JetBrains Mono", Consolas, "Liberation Mono", Menlo, monospace';
    const rawTracking = (pkg.tracking || '-').trim();
    const cleanTracking = rawTracking.length > 18 ? `${rawTracking.slice(0, 16)}...` : rawTracking;
    ctx.fillText(cleanTracking, colX.tracking, currentY + 27);

    // Columna 4: Tipo de Caja (Píldora distintiva de alto contraste)
    const rawTipo = (pkg.tipoEmpaque || 'CAJA').trim().toUpperCase();
    let tipoBg = '#fef3c7';
    let tipoColor = '#92400e';
    let tipoBorder = '#fde68a';

    if (rawTipo.includes('SOBRE')) {
      tipoBg = '#e0e7ff';
      tipoColor = '#3730a3';
      tipoBorder = '#c7d2fe';
    } else if (rawTipo.includes('BOLSA')) {
      tipoBg = '#ecfdf5';
      tipoColor = '#065f46';
      tipoBorder = '#a7f3d0';
    } else if (rawTipo.includes('SACA')) {
      tipoBg = '#f3e8ff';
      tipoColor = '#6b21a8';
      tipoBorder = '#e9d5ff';
    }

    const tipoLabel = rawTipo.length > 12 ? `${rawTipo.slice(0, 11)}.` : rawTipo;
    ctx.font = 'bold 11px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    const tipoWidth = ctx.measureText(tipoLabel).width + 16;
    const tipoPillY = currentY + 10;

    ctx.fillStyle = tipoBg;
    ctx.beginPath();
    ctx.roundRect(colX.tipoCaja, tipoPillY, tipoWidth, 24, 6);
    ctx.fill();

    ctx.strokeStyle = tipoBorder;
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = tipoColor;
    ctx.fillText(tipoLabel, colX.tipoCaja + 8, tipoPillY + 17);

    // Columna 5: Peso
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 13px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    const pNum = Number(pkg.pesoKg);
    const pesoText = !isNaN(pNum) && pNum > 0 ? `${pNum.toFixed(2)} kg` : (pkg.pesoKg ? `${pkg.pesoKg} kg` : '-');
    ctx.fillText(pesoText, colX.peso, currentY + 27);

    // Columna 5: Ubicación WMS (Insignia visual nítida)
    const pos =
      pkg.posicionEstante ||
      (pkg.anaquel && pkg.piso ? `${pkg.anaquel}-${pkg.piso}` : pkg.anaquel || 'REC');

    // Colores según zona
    let locBg = '#f1f5f9';
    let locColor = '#334155';
    let locBorder = '#cbd5e1';

    if (pos.startsWith('DSP')) {
      locBg = '#fdf2f8';
      locColor = '#9d174d';
      locBorder = '#fbcfe8';
    } else if (pos.startsWith('OFI')) {
      locBg = '#eff6ff';
      locColor = '#1d4ed8';
      locBorder = '#bfdbfe';
    } else if (pos.startsWith('A1') || pos.startsWith('A2')) {
      locBg = '#f0fdf4';
      locColor = '#15803d';
      locBorder = '#bbf7d0';
    } else if (pos.startsWith('REC')) {
      locBg = '#fffbeb';
      locColor = '#b45309';
      locBorder = '#fde68a';
    }

    const locText = pos;
    ctx.font = 'bold 12px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    const locWidth = ctx.measureText(locText).width + 18;
    const locPillY = currentY + 10;

    ctx.fillStyle = locBg;
    ctx.beginPath();
    ctx.roundRect(colX.ubicacion, locPillY, locWidth, 24, 6);
    ctx.fill();

    ctx.strokeStyle = locBorder;
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.fillStyle = locColor;
    ctx.fillText(locText, colX.ubicacion + 9, locPillY + 17);

    // Columna 6: Estado AMEX (Píldora de estado con bordes limpios)
    const rawEst = (pkg.estadoAmex || 'en_almacen').toLowerCase();
    const est = rawEst === 'recibido' ? 'en_almacen' : rawEst;
    let estBg = '#faf5ff';
    let estColor = '#7e22ce';
    let estLabel = 'EN ALMACÉN';
    let estBorder = '#e9d5ff';

    if (est === 'entregado') {
      estBg = '#f0fdf4';
      estColor = '#15803d';
      estLabel = 'ENTREGADO';
      estBorder = '#bbf7d0';
    } else if (est === 'en_almacen' || est === 'recibido' || est === 'listo_recojo') {
      estBg = '#faf5ff';
      estColor = '#7e22ce';
      estLabel = 'EN ALMACÉN';
      estBorder = '#e9d5ff';
    } else if (est === 'en_ruta') {
      estBg = '#fff7ed';
      estColor = '#c2410c';
      estLabel = 'EN RUTA';
      estBorder = '#fed7aa';
    }

    ctx.font = 'bold 11px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    const estWidth = ctx.measureText(estLabel).width + 16;
    const estPillY = currentY + 10;

    ctx.fillStyle = estBg;
    ctx.beginPath();
    ctx.roundRect(colX.estado, estPillY, estWidth, 24, 6);
    ctx.fill();

    ctx.strokeStyle = estBorder;
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = estColor;
    ctx.fillText(estLabel, colX.estado + 8, estPillY + 17);

    currentY += rowHeight;
  });

  // 5. Pie de Página Corporativo
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, currentY, width, footerHeight);

  ctx.fillStyle = '#e2e8f0';
  ctx.fillRect(0, currentY, width, 1.5);

  if (isTruncated) {
    ctx.fillStyle = '#fffbeb';
    ctx.fillRect(0, currentY + 1.5, width, 22);
    ctx.fillStyle = '#92400e';
    ctx.font = 'bold 11.5px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(
      `Mostrando los primeros ${MAX_IMAGE_ROWS} de ${packages.length} bultos — Usa "Descargar Reporte PDF" para ver el listado completo`,
      width / 2,
      currentY + 16
    );
    ctx.fillStyle = '#fde68a';
    ctx.fillRect(0, currentY + 23.5, width, 1);
  }

  const footerTextY = isTruncated ? currentY + 46 : currentY + 28;
  ctx.fillStyle = '#64748b';
  ctx.font = '600 12px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('Sistema AMEX Courier • Consulta en tiempo real de almacén', 24, footerTextY);

  ctx.textAlign = 'right';
  ctx.fillText(
    isTruncated
      ? `Mostrando ${MAX_IMAGE_ROWS} de ${packages.length} paquete(s)`
      : `Mostrando ${packages.length} paquete(s)`,
    width - 24,
    footerTextY
  );

  // Borde externo completo alrededor de la tarjeta
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(0, 0, width, height);

  return canvas;
}

let cachedLogoImage: HTMLImageElement | null | undefined = undefined;
let logoLoadPromise: Promise<HTMLImageElement | null> | null = null;

/**
 * Precarga y almacena en caché el logo oficial para evitar demoras que rompan
 * el gesto de usuario / foco al escribir en el portapapeles.
 */
export function preloadPackagesTableLogo(): Promise<HTMLImageElement | null> {
  if (cachedLogoImage !== undefined) {
    return Promise.resolve(cachedLogoImage);
  }
  if (logoLoadPromise) {
    return logoLoadPromise;
  }
  logoLoadPromise = loadLogoImage(OFFICIAL_LOGO_PATH).then((img) => {
    cachedLogoImage = img;
    logoLoadPromise = null;
    return img;
  });
  return logoLoadPromise;
}

function loadLogoImage(src: string): Promise<HTMLImageElement | null> {
  if (typeof window === 'undefined' || typeof Image === 'undefined') {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timer = window.setTimeout(() => resolve(null), 2500);
    img.onload = () => {
      window.clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      resolve(null);
    };
    img.src = src;
  });
}

function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise<Blob>((resolve, reject) => {
    if (typeof canvas.toBlob !== 'function') {
      reject(new Error('toBlob no está disponible en este entorno.'));
      return;
    }
    canvas.toBlob((b) => {
      if (b) resolve(b);
      else reject(new Error('No se pudo generar la imagen a partir del canvas.'));
    }, 'image/png');
  });
}

function isDocumentFocused(): boolean {
  if (typeof document === 'undefined' || typeof document.hasFocus !== 'function') {
    return true;
  }
  return document.hasFocus();
}

/**
 * Copia directamente la tabla de paquetes renderizada como imagen PNG al portapapeles.
 * Preserva el gesto de usuario / foco usando caché del logo y descarga PNG como respaldo seguro.
 */
export async function copyPackagesTableAsImage(packages: Paquete[]): Promise<{
  success: boolean;
  count: number;
  truncated?: boolean;
  fallbackDownloaded?: boolean;
  error?: string;
}> {
  if (!packages || packages.length === 0) {
    return { success: false, count: 0, error: 'No hay paquetes seleccionados o filtrados para copiar.' };
  }

  const isTruncated = packages.length > MAX_IMAGE_ROWS;
  const shownCount = Math.min(packages.length, MAX_IMAGE_ROWS);
  let renderedCanvas: HTMLCanvasElement | null = null;
  let renderedBlob: Blob | null = null;

  try {
    const hasClipboardApi =
      typeof navigator !== 'undefined' &&
      Boolean(navigator.clipboard?.write) &&
      typeof ClipboardItem !== 'undefined';

    // Si el logo aún no está en caché, lo precargamos antes (si no, es síncrono)
    const logoImage =
      cachedLogoImage !== undefined ? cachedLogoImage : await preloadPackagesTableLogo();

    renderedCanvas = renderPackagesTableCanvas(packages, { logoImage });
    if (!renderedCanvas) {
      throw new Error('Canvas no está disponible en este entorno.');
    }

    if (hasClipboardApi && isDocumentFocused()) {
      const blobPromise = canvasToPngBlob(renderedCanvas).then((b) => {
        renderedBlob = b;
        return b;
      });

      try {
        // Pasamos la promesa directamente a ClipboardItem para mantener activo el gesto de usuario
        const item = new ClipboardItem({ 'image/png': blobPromise });
        await navigator.clipboard.write([item]);
        return { success: true, count: shownCount, truncated: isTruncated };
      } catch (clipErr: unknown) {
        // Algunos navegadores no admiten Promise en ClipboardItem; reintentamos con el Blob resuelto solo si sigue enfocado
        const blob = renderedBlob ?? (await blobPromise);
        renderedBlob = blob;

        const isFocusOrPermissionError =
          clipErr instanceof Error &&
          (clipErr.name === 'NotAllowedError' || clipErr.message.toLowerCase().includes('not focused'));

        if (!isFocusOrPermissionError && isDocumentFocused()) {
          const item = new ClipboardItem({ 'image/png': blob });
          await navigator.clipboard.write([item]);
          return { success: true, count: shownCount, truncated: isTruncated };
        }

        // Respaldo limpio sin lanzar consola en rojo en el overlay de desarrollo
        console.warn('Portapapeles no disponible o documento sin foco; descargando imagen PNG.');
        downloadBlob(blob, `amex-paquetes-${Date.now()}.png`);
        return {
          success: true,
          count: shownCount,
          truncated: isTruncated,
          fallbackDownloaded: true,
          error: 'La pestaña no tenía foco para copiar directo; se descargó como imagen PNG.'
        };
      }
    }

    // Si la API no está disponible o el documento perdió el foco, descargamos directamente sin disparar NotAllowedError
    const blob = await canvasToPngBlob(renderedCanvas);
    downloadBlob(blob, `amex-paquetes-${Date.now()}.png`);
    return {
      success: true,
      count: shownCount,
      truncated: isTruncated,
      fallbackDownloaded: true,
      error: !isDocumentFocused()
        ? 'La ventana no estaba enfocada para copiar directo; se descargó como imagen PNG.'
        : 'El navegador no permitió copiar directo; se descargó como imagen PNG.'
    };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Error desconocido';
    console.warn('No se pudo copiar imagen al portapapeles; intentando descarga PNG:', msg);

    // Fallback secundario de descarga sin volver a esperar red
    try {
      const canvas = renderedCanvas ?? renderPackagesTableCanvas(packages, { logoImage: cachedLogoImage ?? null });
      if (canvas) {
        if (renderedBlob) {
          downloadBlob(renderedBlob, `amex-paquetes-${Date.now()}.png`);
        } else {
          const dataUrl = canvas.toDataURL('image/png');
          const a = document.createElement('a');
          a.href = dataUrl;
          a.download = `amex-paquetes-${Date.now()}.png`;
          a.click();
        }
        return {
          success: true,
          count: shownCount,
          truncated: isTruncated,
          fallbackDownloaded: true,
          error: 'No se pudo copiar al portapapeles directamente; se descargó como imagen PNG.'
        };
      }
      return { success: false, count: packages.length, error: msg };
    } catch {
      return { success: false, count: packages.length, error: msg };
    }
  }
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
