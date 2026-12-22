/**
 * DNI MATRIX EXPRESS - MOTOR DE EXPORTACIÓN A MICROSOFT WORD (.DOCX) Y ZIP
 * 
 * Genera documentos Word con cuadre milimétrico en formato A4 estándar:
 * - Hoja A4: 21.0 x 29.7 cm
 * - Márgenes: 2.0 cm en los cuatro lados (1134 twips)
 * - Dimensiones DNI: Escalado exacto a 12.0 cm x 7.5 cm (o proporcional dentro de la caja)
 * - Anverso centrado en la mitad superior
 * - Reverso centrado en la mitad inferior
 * - Separación calculada de 2.5 cm que garantiza 1 sola página estricta por expediente.
 */

import { Document, Paragraph, ImageRun, AlignmentType, Packer, convertMillimetersToTwip } from 'docx';
import { saveAs } from 'file-saver';
import JSZip from 'jszip';
import { DniSlotData } from './db';
import { buildUniqueExportFilename, getLimaDateString, isUsableSlotImage } from './export-utils';

export type DniPrintSize = 'large' | 'xlarge' | 'standard';

export interface DniSizeConfig {
  id: DniPrintSize;
  name: string;
  widthCm: number;
  heightCm: number;
  widthMm: number;
  heightMm: number;
  widthPx: number;
  heightPx: number;
  spacingAfterTwips: number;
  marginMm: number;
  marginTwips: number;
  pdfX: number;
  pdfY1: number;
  pdfY2: number;
}

export const DNI_SIZE_PRESETS: Record<DniPrintSize, DniSizeConfig> = {
  xlarge: {
    id: 'xlarge',
    name: 'Extra Grande (17.5 × 11.0 cm) [Recomendado - Máximo Detalle]',
    widthCm: 17.5,
    heightCm: 11.0,
    widthMm: 175,
    heightMm: 110,
    widthPx: 661,
    heightPx: 416,
    spacingAfterTwips: 180, // ~0.9 cm
    marginMm: 15,
    marginTwips: convertMillimetersToTwip(15),
    pdfX: 17.5,
    pdfY1: 16,
    pdfY2: 140
  },
  large: {
    id: 'large',
    name: 'Grande (16.5 × 10.4 cm) [Ajustado]',
    widthCm: 16.5,
    heightCm: 10.4,
    widthMm: 165,
    heightMm: 104,
    widthPx: 624,
    heightPx: 393,
    spacingAfterTwips: 240, // ~1.2 cm
    marginMm: 18,
    marginTwips: convertMillimetersToTwip(18),
    pdfX: 22.5,
    pdfY1: 20,
    pdfY2: 138
  },
  standard: {
    id: 'standard',
    name: 'Estándar (12.0 × 7.5 cm) [Medida tradicional pequeña]',
    widthCm: 12.0,
    heightCm: 7.5,
    widthMm: 120,
    heightMm: 75,
    widthPx: 454,
    heightPx: 283,
    spacingAfterTwips: 360, // ~2.5 cm
    marginMm: 20,
    marginTwips: convertMillimetersToTwip(20),
    pdfX: 45,
    pdfY1: 25,
    pdfY2: 125
  }
};

/**
 * Tope máximo de lado largo (px) en canvas durante la exportación Word/PDF.
 * 1600 px ofrece ~230+ DPI en el tamaño máximo A4 (17.5 cm) reduciendo hasta
 * un 85 % el consumo de RAM frente a fotos 4K/12MP sin escalar.
 */
export const MAX_EXPORT_CANVAS_DIMENSION = 1600;

export interface CappedCanvasMetrics {
  boundW: number;
  boundH: number;
  canvasW: number;
  canvasH: number;
  scale: number;
}

/**
 * Calcula las dimensiones rotadas y el escalado acotado para evitar picos de
 * memoria en `<canvas>` cuando el usuario pega fotos de cámara de alta resolución.
 */
export function computeCappedCanvasDimensions(
  origW: number,
  origH: number,
  rotation = 0,
  maxDimension = MAX_EXPORT_CANVAS_DIMENSION
): CappedCanvasMetrics {
  const safeW = Math.max(1, Number.isFinite(origW) ? origW : 1);
  const safeH = Math.max(1, Number.isFinite(origH) ? origH : 1);
  const normalizedAngle = ((rotation % 360) + 360) % 360;
  const rad = (normalizedAngle * Math.PI) / 180;

  const boundW = Math.max(
    1,
    Math.round(Math.abs(safeW * Math.cos(rad)) + Math.abs(safeH * Math.sin(rad)))
  );
  const boundH = Math.max(
    1,
    Math.round(Math.abs(safeW * Math.sin(rad)) + Math.abs(safeH * Math.cos(rad)))
  );

  const longestSide = Math.max(boundW, boundH);
  const safeMax = Math.max(1, maxDimension);
  const scale = longestSide > safeMax ? safeMax / longestSide : 1;

  return {
    boundW,
    boundH,
    canvasW: Math.max(1, Math.round(boundW * scale)),
    canvasH: Math.max(1, Math.round(boundH * scale)),
    scale,
  };
}

/**
 * Libera inmediatamente el bitmap subyacente del `<canvas>` en GPU/CPU de Chrome.
 */
export function releaseCanvas(canvas: HTMLCanvasElement | null | undefined): void {
  if (!canvas) return;
  try {
    canvas.width = 0;
    canvas.height = 0;
  } catch {
    // Ignorar en entornos de prueba/canvas mockeados
  }
}

/**
 * Normaliza y procesa una imagen base64 aplicando rotación y ajustándola al tamaño objetivo.
 */
export async function normalizeImage(
  base64Data: string,
  rotation = 0,
  targetWidthPx = DNI_SIZE_PRESETS.xlarge.widthPx,
  targetHeightPx = DNI_SIZE_PRESETS.xlarge.heightPx
): Promise<{ buffer: Uint8Array; width: number; height: number }> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined') {
      reject(new Error('Canvas normalization requires browser environment'));
      return;
    }

    const img = new Image();
    if (/^https?:\/\//i.test(base64Data)) {
      img.crossOrigin = 'anonymous';
    }

    const detachImage = () => {
      img.onload = null;
      img.onerror = null;
      try {
        img.src = '';
      } catch {
        // Silencioso
      }
    };

    img.onload = () => {
      let canvas: HTMLCanvasElement | null = null;
      try {
        // Normalizar ángulo en rango [0, 360)
        const normalizedAngle = ((rotation % 360) + 360) % 360;
        const rad = (normalizedAngle * Math.PI) / 180;

        const origW = img.naturalWidth || img.width;
        const origH = img.naturalHeight || img.height;

        // Cálculo acotado de bounding box rotado para prevenir OOM en lotes grandes
        const { boundW, boundH, canvasW, canvasH, scale } = computeCappedCanvasDimensions(
          origW,
          origH,
          normalizedAngle,
          MAX_EXPORT_CANVAS_DIMENSION
        );

        const ratio = boundW / boundH;
        let finalW = targetWidthPx;
        let finalH = Math.round(finalW / ratio);

        if (finalH > targetHeightPx) {
          finalH = targetHeightPx;
          finalW = Math.round(finalH * ratio);
        }

        canvas = document.createElement('canvas');
        canvas.width = canvasW;
        canvas.height = canvasH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          releaseCanvas(canvas);
          detachImage();
          reject(new Error('Canvas context could not be created'));
          return;
        }

        // Configuración de renderizado de alta nitidez
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';

        // Fondo blanco sólido impecable
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        // Centrar, escalar al tope seguro y aplicar la rotación libre 360°
        ctx.save();
        ctx.translate(canvas.width / 2, canvas.height / 2);
        if (normalizedAngle !== 0) {
          ctx.rotate(rad);
        }
        if (scale < 1) {
          ctx.scale(scale, scale);
        }
        ctx.drawImage(img, -origW / 2, -origH / 2);
        ctx.restore();

        const targetCanvas = canvas;
        targetCanvas.toBlob(
          async (blob) => {
            releaseCanvas(targetCanvas);
            detachImage();
            if (!blob) {
              reject(new Error('Failed to convert canvas to blob'));
              return;
            }
            try {
              const arrayBuffer = await blob.arrayBuffer();
              resolve({
                buffer: new Uint8Array(arrayBuffer),
                width: finalW,
                height: finalH
              });
            } catch (err) {
              reject(err);
            }
          },
          'image/jpeg',
          0.9
        );
      } catch (err) {
        releaseCanvas(canvas);
        detachImage();
        reject(err);
      }
    };

    img.onerror = () => {
      detachImage();
      reject(new Error('Failed to load image for normalization'));
    };
    img.src = base64Data;
  });
}

/**
 * Crea las secciones / párrafos de un expediente dentro de Word con el tamaño seleccionado
 */
async function buildExpedienteChildren(
  slot: DniSlotData,
  sizePreset: DniPrintSize = 'xlarge'
): Promise<Paragraph[]> {
  const children: Paragraph[] = [];
  const config = DNI_SIZE_PRESETS[sizePreset] || DNI_SIZE_PRESETS.xlarge;

  // 1. ANVERSO (mitad superior)
  if (slot.anverso) {
    const anversoImg = await normalizeImage(
      slot.anverso,
      slot.anversoRotation || 0,
      config.widthPx,
      config.heightPx
    );
    children.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { after: config.spacingAfterTwips },
        children: [
          new ImageRun({
            data: anversoImg.buffer,
            transformation: {
              width: anversoImg.width,
              height: anversoImg.height
            },
            type: 'jpg'
          })
        ]
      })
    );
  }

  // 2. REVERSO (mitad inferior)
  if (slot.reverso) {
    const reversoImg = await normalizeImage(
      slot.reverso,
      slot.reversoRotation || 0,
      config.widthPx,
      config.heightPx
    );
    children.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        children: [
          new ImageRun({
            data: reversoImg.buffer,
            transformation: {
              width: reversoImg.width,
              height: reversoImg.height
            },
            type: 'jpg'
          })
        ]
      })
    );
  }

  return children;
}

/**
 * EXPORTAR DOCUMENTO WORD MAESTRO ÚNICO (.DOCX)
 * Contiene todas las páginas de los expedientes completos en un solo archivo.
 */
export async function exportMasterDocx(
  slots: DniSlotData[],
  onProgress?: (status: string) => void,
  sizePreset: DniPrintSize = 'xlarge'
): Promise<void> {
  const completeSlots = slots.filter((s) => isUsableSlotImage(s.anverso) && isUsableSlotImage(s.reverso));
  if (completeSlots.length === 0) {
    throw new Error('No hay expedientes completos (con anverso y reverso) para exportar.');
  }

  const config = DNI_SIZE_PRESETS[sizePreset] || DNI_SIZE_PRESETS.xlarge;
  onProgress?.('Preparando documento Word Maestro A4...');

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const sections: any[] = [];

  for (let i = 0; i < completeSlots.length; i++) {
    const slot = completeSlots[i];
    onProgress?.(`Procesando expediente ${i + 1} de ${completeSlots.length} (#${slot.id})...`);
    const children = await buildExpedienteChildren(slot, sizePreset);

    sections.push({
      properties: {
        page: {
          size: {
            width: convertMillimetersToTwip(210), // A4 210 mm
            height: convertMillimetersToTwip(297) // A4 297 mm
          },
          margin: {
            top: config.marginTwips,
            bottom: config.marginTwips,
            left: config.marginTwips,
            right: config.marginTwips
          }
        }
      },
      children
    });
  }

  onProgress?.('Generando archivo final (.docx)...');

  const doc = new Document({
    title: `Lote Procesador de DNI - ${completeSlots.length} Expedientes`,
    creator: 'SISTEMA AMEX COURIER - Procesador de DNI',
    sections
  });

  const blob = await Packer.toBlob(doc);
  const dateStr = getLimaDateString();
  const filename = `DNI_Procesador_${completeSlots.length}_Expedientes_${dateStr}.docx`;

  saveAs(blob, filename);
  onProgress?.('¡Descarga completada!');
}

/**
 * EXPORTAR LOTE COMPRIMIDO EN ZIP (.ZIP)
 * Genera archivos .docx individuales para cada expediente dentro de un archivo .zip.
 */
export async function exportZipDocx(
  slots: DniSlotData[],
  onProgress?: (current: number, total: number) => void,
  sizePreset: DniPrintSize = 'xlarge'
): Promise<void> {
  const completeSlots = slots.filter((s) => isUsableSlotImage(s.anverso) && isUsableSlotImage(s.reverso));
  if (completeSlots.length === 0) {
    throw new Error('No hay expedientes completos (con anverso y reverso) para exportar en ZIP.');
  }

  const config = DNI_SIZE_PRESETS[sizePreset] || DNI_SIZE_PRESETS.xlarge;
  const zip = new JSZip();
  const usedNames = new Set<string>();

  for (let i = 0; i < completeSlots.length; i++) {
    const slot = completeSlots[i];
    onProgress?.(i + 1, completeSlots.length);

    const children = await buildExpedienteChildren(slot, sizePreset);

    const doc = new Document({
      title: `Expediente #${slot.id}`,
      creator: 'SISTEMA AMEX COURIER - Procesador de DNI',
      sections: [
        {
          properties: {
            page: {
              size: {
                width: convertMillimetersToTwip(210),
                height: convertMillimetersToTwip(297)
              },
              margin: {
                top: config.marginTwips,
                bottom: config.marginTwips,
                left: config.marginTwips,
                right: config.marginTwips
              }
            }
          },
          children
        }
      ]
    });

    const docBlob = await Packer.toBlob(doc);
    const docxName = buildUniqueExportFilename(slot, 'docx', usedNames);

    zip.file(docxName, docBlob);
  }

  const dateStr = getLimaDateString();
  const zipBlob = await zip.generateAsync({ type: 'blob' });
  saveAs(zipBlob, `Lote_DNI_Matrix_${completeSlots.length}_Expedientes_${dateStr}.zip`);
}

/**
 * GUARDAR DIRECTAMENTE EN UNA CARPETA LOCAL (SIN COMPRIMIR)
 * Usa la File System Access API nativa del navegador (showDirectoryPicker)
 */
export async function exportToDirectoryFolder(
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
    throw new Error('No hay expedientes completos para exportar.');
  }

  const config = DNI_SIZE_PRESETS[sizePreset] || DNI_SIZE_PRESETS.xlarge;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let dirHandle: any;
  try {
    dirHandle = await w.showDirectoryPicker({
      id: 'dni_export_folder',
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
    onProgress?.(`Guardando expediente ${i + 1} de ${total}...`, percent);

    const children = await buildExpedienteChildren(slot, sizePreset);
    const doc = new Document({
      title: `Expediente #${slot.id}`,
      creator: 'SISTEMA AMEX COURIER - Procesador de DNI',
      sections: [
        {
          properties: {
            page: {
              size: {
                width: convertMillimetersToTwip(210),
                height: convertMillimetersToTwip(297)
              },
              margin: {
                top: config.marginTwips,
                bottom: config.marginTwips,
                left: config.marginTwips,
                right: config.marginTwips
              }
            }
          },
          children
        }
      ]
    });

    const docBlob = await Packer.toBlob(doc);
    const docxName = buildUniqueExportFilename(slot, 'docx', usedNames);

    const fileHandle = await dirHandle.getFileHandle(docxName, { create: true });
    const writable = await fileHandle.createWritable();
    await writable.write(docBlob);
    await writable.close();
  }

  onProgress?.('¡Todos los archivos Word han sido guardados con éxito!', 100);
  return { success: true, count: total };
}

