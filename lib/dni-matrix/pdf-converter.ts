import JSZip from 'jszip';
import jsPDF from 'jspdf';
import { saveAs } from 'file-saver';
import { DniSlotData } from './db';
import { normalizeImage, DniPrintSize, DNI_SIZE_PRESETS } from './docx-exporter';
import { buildUniqueExportFilename, getLimaDateString, isUsableSlotImage } from './export-utils';

const BASE64_CHUNK_SIZE = 0x8000; // 32 KB por bloque (seguro bajo el límite de argumentos del stack)

/**
 * Convierte un `Uint8Array` a Base64 en bloques de 32 KB para evitar
 * concatenaciones byte a byte que saturan el GC de V8 en lotes grandes.
 */
export function uint8ArrayToBase64(bytes: Uint8Array): string {
  const len = bytes.byteLength;
  if (len === 0) return '';

  const chunks: string[] = [];
  for (let i = 0; i < len; i += BASE64_CHUNK_SIZE) {
    const end = Math.min(i + BASE64_CHUNK_SIZE, len);
    const slice = bytes.subarray(i, end);
    chunks.push(String.fromCharCode.apply(null, slice as unknown as number[]));
  }
  return btoa(chunks.join(''));
}

/**
 * Detecta el formato MIME y tipo jsPDF a partir del nombre de archivo dentro de `word/media/`.
 */
export function detectMediaImageFormat(mediaKey: string): { mime: string; pdfFormat: 'JPEG' | 'PNG' | 'WEBP' } {
  const lower = mediaKey.toLowerCase();
  if (lower.endsWith('.png')) {
    return { mime: 'image/png', pdfFormat: 'PNG' };
  }
  if (lower.endsWith('.webp')) {
    return { mime: 'image/webp', pdfFormat: 'WEBP' };
  }
  return { mime: 'image/jpeg', pdfFormat: 'JPEG' };
}

/**
 * Ordena claves de `word/media/` con orden numérico natural (image1, image2, ..., image10).
 */
export function sortDocxMediaKeys(keys: string[]): string[] {
  return [...keys].sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
}

function drawFittedImageOnPdfPage(
  doc: jsPDF,
  dataUrl: string,
  pdfFormat: 'JPEG' | 'PNG' | 'WEBP',
  boxX: number,
  boxY: number,
  boxW: number,
  boxH: number,
  knownDimensions?: { width: number; height: number }
): void {
  try {
    const props = knownDimensions || doc.getImageProperties(dataUrl);
    const imgRatio = props.width / Math.max(1, props.height);
    let drawW = boxW;
    let drawH = drawW / imgRatio;
    if (drawH > boxH) {
      drawH = boxH;
      drawW = drawH * imgRatio;
    }
    const drawX = boxX + (boxW - drawW) / 2;
    const drawY = boxY + (boxH - drawH) / 2;
    doc.addImage(dataUrl, pdfFormat, drawX, drawY, drawW, drawH);
  } catch {
    doc.addImage(dataUrl, pdfFormat, boxX, boxY, boxW, boxH);
  }
}

async function appendSlotPageToPdf(
  doc: jsPDF,
  slot: DniSlotData,
  sizePreset: DniPrintSize,
  addNewPage: boolean
): Promise<void> {
  const config = DNI_SIZE_PRESETS[sizePreset] || DNI_SIZE_PRESETS.xlarge;
  if (addNewPage) {
    doc.addPage('a4', 'portrait');
  }

  const x = config.pdfX;
  const w = config.widthMm;
  const h = config.heightMm;

  if (isUsableSlotImage(slot.anverso)) {
    const anversoImg = await normalizeImage(
      slot.anverso,
      slot.anversoRotation || 0,
      config.widthPx,
      config.heightPx
    );
    const anversoDataUrl = `data:image/jpeg;base64,${uint8ArrayToBase64(anversoImg.buffer)}`;
    drawFittedImageOnPdfPage(doc, anversoDataUrl, 'JPEG', x, config.pdfY1, w, h, {
      width: anversoImg.width,
      height: anversoImg.height
    });
  }

  if (isUsableSlotImage(slot.reverso)) {
    const reversoImg = await normalizeImage(
      slot.reverso,
      slot.reversoRotation || 0,
      config.widthPx,
      config.heightPx
    );
    const reversoDataUrl = `data:image/jpeg;base64,${uint8ArrayToBase64(reversoImg.buffer)}`;
    drawFittedImageOnPdfPage(doc, reversoDataUrl, 'JPEG', x, config.pdfY2, w, h, {
      width: reversoImg.width,
      height: reversoImg.height
    });
  }
}

/**
 * Convierte un archivo .docx (individual o Word Maestro multipágina) a un documento PDF A4
 * con medidas exactas, orden numérico natural de imágenes y detección de formato PNG/JPEG/WEBP.
 */
export async function convertDocxBufferToPdf(
  arrayBuffer: ArrayBuffer,
  sizePreset: DniPrintSize = 'xlarge'
): Promise<Blob> {
  const zip = await JSZip.loadAsync(arrayBuffer);
  const config = DNI_SIZE_PRESETS[sizePreset] || DNI_SIZE_PRESETS.xlarge;

  // Las imágenes del documento Word residen en word/media/
  const rawMediaKeys = Object.keys(zip.files).filter(
    (key) =>
      key.startsWith('word/media/') &&
      !zip.files[key].dir &&
      /\.(jpe?g|png|webp)$/i.test(key)
  );
  const mediaKeys = sortDocxMediaKeys(rawMediaKeys);

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4' // 210 x 297 mm
  });

  const x = config.pdfX;
  const w = config.widthMm;
  const h = config.heightMm;

  const totalPages = Math.max(1, Math.ceil(mediaKeys.length / 2));

  for (let pageIndex = 0; pageIndex < totalPages; pageIndex++) {
    if (pageIndex > 0) {
      doc.addPage('a4', 'portrait');
    }

    const anversoKey = mediaKeys[pageIndex * 2];
    const reversoKey = mediaKeys[pageIndex * 2 + 1];

    if (anversoKey) {
      const fmt = detectMediaImageFormat(anversoKey);
      const anversoB64 = await zip.files[anversoKey].async('base64');
      const anversoUrl = `data:${fmt.mime};base64,${anversoB64}`;
      drawFittedImageOnPdfPage(doc, anversoUrl, fmt.pdfFormat, x, config.pdfY1, w, h);
    }

    if (reversoKey) {
      const fmt = detectMediaImageFormat(reversoKey);
      const reversoB64 = await zip.files[reversoKey].async('base64');
      const reversoUrl = `data:${fmt.mime};base64,${reversoB64}`;
      drawFittedImageOnPdfPage(doc, reversoUrl, fmt.pdfFormat, x, config.pdfY2, w, h);
    }
  }

  return doc.output('blob');
}

/**
 * Convierte en lote todos los archivos .docx de una carpeta seleccionada
 * y escribe directamente los archivos .pdf resultantes en Windows,
 * creando automáticamente la carpeta "PDFs/" si se seleccionó esa opción.
 */
export async function convertDocxFolderToPdf(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  dirHandle: any,
  sameFolder = false,
  onProgress?: (current: number, total: number, filename: string) => void,
  sizePreset: DniPrintSize = 'xlarge'
): Promise<{ success: boolean; total: number; errors: number; destFolder: string }> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const docxEntries: { name: string; handle: any }[] = [];
  for await (const entry of dirHandle.values()) {
    if (
      entry.kind === 'file' &&
      entry.name.toLowerCase().endsWith('.docx') &&
      !entry.name.startsWith('~$')
    ) {
      docxEntries.push({ name: entry.name, handle: entry });
    }
  }

  if (docxEntries.length === 0) {
    throw new Error('No se encontraron archivos Word (.docx) válidos en la carpeta seleccionada.');
  }

  let targetDirHandle = dirHandle;
  let destName = dirHandle.name;
  if (!sameFolder) {
    targetDirHandle = await dirHandle.getDirectoryHandle('PDFs', { create: true });
    destName = `${dirHandle.name}/PDFs`;
  }

  let converted = 0;
  let errors = 0;

  for (let i = 0; i < docxEntries.length; i++) {
    const { name, handle } = docxEntries[i];
    onProgress?.(i + 1, docxEntries.length, name);

    try {
      const file = await handle.getFile();
      const arrayBuffer = await file.arrayBuffer();
      const pdfBlob = await convertDocxBufferToPdf(arrayBuffer, sizePreset);

      const baseName = name.replace(/\.docx$/i, '').toUpperCase();
      const pdfFilename = `${baseName}.pdf`;

      const pdfFileHandle = await targetDirHandle.getFileHandle(pdfFilename, { create: true });
      const writable = await pdfFileHandle.createWritable();
      await writable.write(pdfBlob);
      await writable.close();
      converted++;
    } catch (e) {
      console.error(`Error al convertir ${name}:`, e);
      errors++;
    }
  }

  return { success: true, total: converted, errors, destFolder: destName };
}

/**
 * Genera y descarga un PDF A4 individual para un slot
 */
export async function createPdfForSlot(
  slot: DniSlotData,
  sizePreset: DniPrintSize = 'xlarge'
): Promise<Blob> {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4'
  });

  await appendSlotPageToPdf(doc, slot, sizePreset, false);
  return doc.output('blob');
}

/**
 * EXPORTAR PDF MAESTRO ÚNICO (.PDF)
 * Genera un único documento PDF A4 multipágina (1 hoja exacta por expediente completo),
 * listo para impresión masiva en una sola orden.
 */
export async function exportMasterPdf(
  slots: DniSlotData[],
  onProgress?: (status: string) => void,
  sizePreset: DniPrintSize = 'xlarge'
): Promise<void> {
  const completeSlots = slots
    .filter((s) => isUsableSlotImage(s.anverso) && isUsableSlotImage(s.reverso))
    .sort((a, b) => a.id - b.id);

  if (completeSlots.length === 0) {
    throw new Error('No hay expedientes completos (con anverso y reverso) para exportar en PDF Maestro.');
  }

  onProgress?.('Preparando PDF Maestro A4...');
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4'
  });

  for (let i = 0; i < completeSlots.length; i++) {
    const slot = completeSlots[i];
    onProgress?.(`Maquetando hoja PDF ${i + 1} de ${completeSlots.length} (#${slot.id})...`);
    await appendSlotPageToPdf(doc, slot, sizePreset, i > 0);
  }

  onProgress?.('Generando archivo PDF Maestro final...');
  const pdfBlob = doc.output('blob');
  const dateStr = getLimaDateString();
  saveAs(pdfBlob, `DNI_Maestro_${completeSlots.length}_Expedientes_${dateStr}.pdf`);
  onProgress?.('¡Descarga de PDF Maestro completada!');
}

/**
 * Exporta todos los expedientes completos directamente a un archivo ZIP con PDFs
 */
export async function exportPdfZip(
  slots: DniSlotData[],
  onProgress?: (current: number, total: number) => void,
  sizePreset: DniPrintSize = 'xlarge'
): Promise<void> {
  const completeSlots = slots.filter((s) => isUsableSlotImage(s.anverso) && isUsableSlotImage(s.reverso));
  if (completeSlots.length === 0) {
    throw new Error('No hay expedientes completos para exportar en PDF.');
  }

  const zip = new JSZip();
  const usedNames = new Set<string>();

  for (let i = 0; i < completeSlots.length; i++) {
    const slot = completeSlots[i];
    onProgress?.(i + 1, completeSlots.length);

    const pdfBlob = await createPdfForSlot(slot, sizePreset);
    const filename = buildUniqueExportFilename(slot, 'pdf', usedNames);

    zip.file(filename, pdfBlob);
  }

  const zipBlob = await zip.generateAsync({ type: 'blob' });
  const dateStr = getLimaDateString();
  saveAs(zipBlob, `Lote_PDFs_${completeSlots.length}_Expedientes_${dateStr}.zip`);
}

/**
 * GUARDAR DIRECTAMENTE EN UNA CARPETA LOCAL LOS PDFs (SIN COMPRIMIR)
 * Usa la File System Access API nativa del navegador (showDirectoryPicker)
 */
export async function exportPdfToDirectoryFolder(
  slots: DniSlotData[],
  onProgress?: (msg: string, percent?: number) => void,
  sizePreset: DniPrintSize = 'xlarge'
): Promise<{ success: boolean; count: number; cancelled?: boolean }> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const w = window as any;
  if (!w.showDirectoryPicker) {
    throw new Error('Tu navegador no soporta la selección directa de carpetas. Usa Google Chrome o Microsoft Edge.');
  }

  const completeSlots = slots.filter((s) => isUsableSlotImage(s.anverso) && isUsableSlotImage(s.reverso));
  if (completeSlots.length === 0) {
    throw new Error('No hay expedientes completos para exportar en PDF.');
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let dirHandle: any;
  try {
    dirHandle = await w.showDirectoryPicker({
      id: 'dni_export_pdf_folder',
      mode: 'readwrite',
      startIn: 'documents'
    });
  } catch (err: unknown) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    if ((err as any)?.name === 'AbortError') {
      return { success: false, count: 0, cancelled: true };
    }
    throw err;
  }

  const total = completeSlots.length;
  const usedNames = new Set<string>();

  for (let i = 0; i < total; i++) {
    const slot = completeSlots[i];
    const percent = Math.round(((i + 1) / total) * 100);
    onProgress?.(`Generando y guardando PDF ${i + 1} de ${total}...`, percent);

    const pdfBlob = await createPdfForSlot(slot, sizePreset);
    const pdfName = buildUniqueExportFilename(slot, 'pdf', usedNames);

    const fileHandle = await dirHandle.getFileHandle(pdfName, { create: true });
    const writable = await fileHandle.createWritable();
    await writable.write(pdfBlob);
    await writable.close();
  }

  onProgress?.('¡Todos los archivos PDF han sido guardados con éxito!', 100);
  return { success: true, count: total };
}
