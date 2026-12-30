import jsPDF from 'jspdf';
import { ActaEntregaData } from '../types';
import {
  calculateActaTotals,
  formatPesoKg,
  getResolvedActaItems,
  resolveActaCargoText,
} from '../utils/actaPackages';
import { buildActaPrintMeta, type ActaPrintMeta } from '../utils/actaPrintMeta';

/**
 * Carga una imagen como DataURL de forma segura en el navegador
 */
async function getBase64ImageFromUrl(imageUrl: string): Promise<string | null> {
  if (typeof window === 'undefined') return null;
  try {
    const res = await fetch(imageUrl);
    const blob = await res.blob();
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(reader.result as string);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch (err) {
    console.warn('No se pudo cargar el logo para el PDF:', err);
    return null;
  }
}

/**
 * Sanitiza texto para evitar problemas con codificación WinAnsi en jsPDF
 */
function sanitizeText(text: string | undefined | null): string {
  if (!text) return '';
  return text
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[\u2022\u2023\u25E6\u2043\u2219]/g, '-')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, '')
    .trim();
}

/**
 * Divide un texto en líneas garantizando que ninguna supere `maxWidth`
 * (incluso códigos tracking largos sin espacios).
 */
function wrapTextStrict(doc: jsPDF, text: string, maxWidth: number): string[] {
  const clean = sanitizeText(text);
  if (!clean) return ['-'];

  const initialLines = doc.splitTextToSize(clean, maxWidth) as string[];
  const result: string[] = [];

  for (const line of initialLines) {
    if (doc.getTextWidth(line) <= maxWidth) {
      result.push(line);
      continue;
    }
    // Corte duro por carácter si un token continuo supera el ancho de la celda
    let current = '';
    for (const ch of line) {
      const candidate = current + ch;
      if (current && doc.getTextWidth(candidate) > maxWidth) {
        result.push(current);
        current = ch;
      } else {
        current = candidate;
      }
    }
    if (current) result.push(current);
  }

  return result.length > 0 ? result : ['-'];
}

interface PdfColDef {
  key: 'idx' | 'wr' | 'consignatario' | 'tracking' | 'tipo' | 'peso';
  label: string;
  width: number;
  align: 'left' | 'center' | 'right';
}

const PDF_COLUMNS: PdfColDef[] = [
  { key: 'idx', label: '#', width: 9, align: 'center' },
  { key: 'wr', label: 'CÓDIGO WAREHOUSE', width: 41, align: 'left' },
  { key: 'tracking', label: 'TRACKING', width: 39, align: 'left' },
  { key: 'consignatario', label: 'CONSIGNATARIO', width: 51, align: 'left' },
  { key: 'tipo', label: 'TIPO', width: 18, align: 'center' },
  { key: 'peso', label: 'PESO (KG)', width: 24, align: 'right' },
]; // Suma exacta: 182 mm (210 - 2 * 14 mm)

/**
 * Construye el documento jsPDF A4 vertical multipágina (reutilizado por
 * descarga PDF e impresión directa sin encabezados del navegador).
 */
async function buildActaEntregaPdfDoc(
  data: ActaEntregaData,
  printMeta?: ActaPrintMeta
): Promise<jsPDF> {
  const meta = printMeta || buildActaPrintMeta();
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4', // 210 x 297 mm
  });

  const marginX = 14;
  const marginTop = 16;
  const pageWidth = 210;
  const pageHeight = 297;
  const contentWidth = pageWidth - marginX * 2; // 182 mm
  const pageBottomLimit = pageHeight - 16; // 281 mm (reserva para pie de página)
  let currentY = marginTop;

  const items = getResolvedActaItems(data);
  const totals = calculateActaTotals(items);
  const countLabel = `${totals.totalPaquetes} ${totals.totalPaquetes === 1 ? 'PAQUETE' : 'PAQUETES'}`;

  // 1. Encabezado: Logo Oficial de AMEX COURIER + Título
  const logoUrl =
    data.logoStyle === 'original'
      ? '/logo-amex.jpg'
      : data.logoStyle === 'badge'
        ? '/images/logo-amex-badge.jpg'
        : '/images/logo-amex-clean.png';

  const logoBase64 = await getBase64ImageFromUrl(logoUrl);

  if (logoBase64) {
    try {
      if (data.logoStyle === 'clean') {
        doc.addImage(logoBase64, 'PNG', marginX, currentY - 2, 46, 15);
      } else {
        doc.addImage(logoBase64, 'JPEG', marginX, currentY - 4, 43, 17);
      }
    } catch {
      // Continuar sin logo si ocurre algún error
    }
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(17);
  doc.setTextColor(15, 23, 42);
  const titleX = logoBase64 ? marginX + 52 : marginX;
  doc.text('ACTA DE ENTREGA', titleX, currentY + 8);

  currentY += 20;

  // 2. Tabla Superior de Datos (Fecha, Remitente, Destinatario)
  const labelColWidth = 38;
  const metaRowHeight = 9.5;

  const tableFields = [
    { label: 'Fecha:', value: sanitizeText(data.fecha) || '-' },
    { label: 'Remitente:', value: sanitizeText(data.remitente || 'AMEX COURIER') },
    { label: 'Destinatario:', value: sanitizeText(data.destinatario).toUpperCase() || '' },
  ];

  tableFields.forEach((field, index) => {
    const rowY = currentY + index * metaRowHeight;

    doc.setFillColor(241, 245, 249);
    doc.rect(marginX, rowY, labelColWidth, metaRowHeight, 'F');

    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.3);
    doc.rect(marginX, rowY, contentWidth, metaRowHeight, 'S');
    doc.line(marginX + labelColWidth, rowY, marginX + labelColWidth, rowY + metaRowHeight);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(30, 41, 59);
    doc.text(field.label, marginX + 3.5, rowY + 6.3);

    doc.setFont('helvetica', index === 2 ? 'bold' : 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(15, 23, 42);
    doc.text(field.value, marginX + labelColWidth + 4, rowY + 6.3);
  });

  currentY += tableFields.length * metaRowHeight + 7;

  // 3. Tabla Detallada de 6 Columnas con repetición automática de encabezados por página
  const headerHeight = 7.5;

  const drawTableHeader = (y: number) => {
    doc.setFillColor(241, 245, 249);
    doc.rect(marginX, y, contentWidth, headerHeight, 'F');
    doc.setDrawColor(51, 65, 85);
    doc.setLineWidth(0.35);
    doc.rect(marginX, y, contentWidth, headerHeight, 'S');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.6);
    doc.setTextColor(15, 23, 42);

    let colX = marginX;
    for (let ci = 0; ci < PDF_COLUMNS.length; ci++) {
      const col = PDF_COLUMNS[ci];
      const textY = y + 5.1;
      if (col.align === 'center') {
        doc.text(col.label, colX + col.width / 2, textY, { align: 'center' });
      } else if (col.align === 'right') {
        doc.text(col.label, colX + col.width - 2, textY, { align: 'right' });
      } else {
        doc.text(col.label, colX + 2, textY);
      }
      colX += col.width;
      if (ci < PDF_COLUMNS.length - 1) {
        doc.setDrawColor(148, 163, 184);
        doc.line(colX, y, colX, y + headerHeight);
      }
    }

    return y + headerHeight;
  };

  currentY = drawTableHeader(currentY);

  if (items.length === 0) {
    const emptyH = 14;
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.3);
    doc.rect(marginX, currentY, contentWidth, emptyH, 'S');
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(9);
    doc.setTextColor(148, 163, 184);
    doc.text('[Sin paquetes agregados]', marginX + contentWidth / 2, currentY + 8.5, {
      align: 'center',
    });
    currentY += emptyH + 8;
  } else {
    const lineStep = 3.3;

    items.forEach((item, idx) => {
      // Calcular líneas envueltas de Tracking (col 3) y Consignatario (col 4)
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.0);
      const trackingLines = wrapTextStrict(doc, item.tracking || '-', PDF_COLUMNS[2].width - 3.2);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.8);
      const consignatarioLines = wrapTextStrict(doc, item.consignatario || '-', PDF_COLUMNS[3].width - 3.2);

      const maxLines = Math.max(1, trackingLines.length, consignatarioLines.length);
      const rowH = Math.max(6.8, maxLines * lineStep + 2.8);

      // Salto de página automático antes de dibujar una fila que no cabe
      if (currentY + rowH > pageBottomLimit) {
        doc.addPage();
        currentY = drawTableHeader(marginTop);
      }

      // Fondo cebra suave en filas pares
      if (idx % 2 === 1) {
        doc.setFillColor(248, 250, 252);
        doc.rect(marginX, currentY, contentWidth, rowH, 'F');
      }

      // Bordes de fila y divisores verticales
      doc.setDrawColor(203, 213, 225);
      doc.setLineWidth(0.25);
      doc.rect(marginX, currentY, contentWidth, rowH, 'S');

      let x = marginX;
      const singleLineY = currentY + rowH / 2 + 1.2;

      // Col 1: #
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.6);
      doc.setTextColor(71, 85, 105);
      doc.text(String(idx + 1), x + PDF_COLUMNS[0].width / 2, singleLineY, { align: 'center' });
      x += PDF_COLUMNS[0].width;
      doc.line(x, currentY, x, currentY + rowH);

      // Col 2: Código Warehouse (negrita clara y legible)
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.3);
      doc.setTextColor(15, 23, 42);
      doc.text(sanitizeText(item.wr) || '-', x + 1.8, singleLineY);
      x += PDF_COLUMNS[1].width;
      doc.line(x, currentY, x, currentY + rowH);

      // Col 3: Tracking (sans-serif nítida de alto contraste)
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.0);
      doc.setTextColor(15, 23, 42);
      const trkStartY = currentY + (rowH - trackingLines.length * lineStep) / 2 + 2.4;
      trackingLines.forEach((line, li) => {
        doc.text(line, x + 1.8, trkStartY + li * lineStep);
      });
      x += PDF_COLUMNS[2].width;
      doc.line(x, currentY, x, currentY + rowH);

      // Col 4: Consignatario (multilínea)
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.8);
      doc.setTextColor(15, 23, 42);
      const consStartY = currentY + (rowH - consignatarioLines.length * lineStep) / 2 + 2.4;
      consignatarioLines.forEach((line, li) => {
        doc.text(line, x + 1.8, consStartY + li * lineStep);
      });
      x += PDF_COLUMNS[3].width;
      doc.line(x, currentY, x, currentY + rowH);

      // Col 5: Tipo
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.4);
      doc.setTextColor(30, 41, 59);
      doc.text(sanitizeText(item.tipo) || '-', x + PDF_COLUMNS[4].width / 2, singleLineY, {
        align: 'center',
      });
      x += PDF_COLUMNS[4].width;
      doc.line(x, currentY, x, currentY + rowH);

      // Col 6: Peso (kg)
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.0);
      doc.setTextColor(15, 23, 42);
      const pesoTxt = item.pesoKg !== null && item.pesoKg !== undefined ? formatPesoKg(item.pesoKg) : '-';
      doc.text(pesoTxt, x + PDF_COLUMNS[5].width - 2, singleLineY, { align: 'right' });

      currentY += rowH;
    });

    // Fila de Totales al pie de la tabla
    const totalRowH = 8.2;
    if (currentY + totalRowH > pageBottomLimit) {
      doc.addPage();
      currentY = drawTableHeader(marginTop);
    }

    doc.setFillColor(241, 245, 249);
    doc.rect(marginX, currentY, contentWidth, totalRowH, 'F');
    doc.setDrawColor(51, 65, 85);
    doc.setLineWidth(0.4);
    doc.rect(marginX, currentY, contentWidth, totalRowH, 'S');

    const leftSpanW = PDF_COLUMNS[0].width + PDF_COLUMNS[1].width + PDF_COLUMNS[2].width + PDF_COLUMNS[3].width;
    const tipoX = marginX + leftSpanW;
    const pesoX = tipoX + PDF_COLUMNS[4].width;

    doc.line(tipoX, currentY, tipoX, currentY + totalRowH);
    doc.line(pesoX, currentY, pesoX, currentY + totalRowH);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    doc.setTextColor(15, 23, 42);
    doc.text(`TOTAL ENTREGADO: ${countLabel}`, marginX + 2.5, currentY + 5.5);

    doc.setFontSize(7.2);
    doc.setTextColor(51, 65, 85);
    doc.text('PESO TOTAL', tipoX + PDF_COLUMNS[4].width / 2, currentY + 5.4, { align: 'center' });

    doc.setFontSize(8.2);
    doc.setTextColor(15, 23, 42);
    const totalWeightLabel =
      totals.conPesoCount > 0 ? `${totals.totalPesoKg.toFixed(2)} kg` : '-';
    doc.text(totalWeightLabel, marginX + contentWidth - 2, currentY + 5.5, { align: 'right' });

    currentY += totalRowH + 9;
  }

  // 4. Bloque Final Íntegro (CARGO + Recibido por + Firma)
  // Altura requerida aproximada: 92 mm. Si no cabe, pasar a la siguiente página para no cortarlo.
  const footerBlockHeight = 104;
  if (currentY + footerBlockHeight > pageBottomLimit) {
    doc.addPage();
    currentY = marginTop + 4;
  }

  // Cláusula de Cargo (Centrado horizontal, usando cargoTexto editable)
  const cargoText = sanitizeText(resolveActaCargoText(data.cargoTexto));
  if (cargoText) {
    const tagText = 'CARGO: ';
    doc.setFontSize(9.2);
    doc.setFont('helvetica', 'bold');
    const tagWidth = doc.getTextWidth(tagText);

    doc.setFont('helvetica', 'normal');
    const maxCargoWidth = contentWidth - 18;
    const lines = doc.splitTextToSize(`${tagText}${cargoText}`, maxCargoWidth) as string[];
    const centerX = marginX + contentWidth / 2;

    doc.setDrawColor(15, 23, 42);
    doc.setLineWidth(0.35);

    lines.forEach((line, li) => {
      if (li === 0 && line.startsWith(tagText)) {
        const bodyPart = line.slice(tagText.length);
        doc.setFont('helvetica', 'normal');
        const bodyW = doc.getTextWidth(bodyPart);
        const totalW = tagWidth + bodyW;
        const startX = centerX - totalW / 2;

        doc.setFont('helvetica', 'bold');
        doc.setTextColor(15, 23, 42);
        doc.text(tagText, startX, currentY);

        doc.setFont('helvetica', 'normal');
        doc.text(bodyPart, startX + tagWidth, currentY);
        if (bodyW > 0) {
          doc.line(startX + tagWidth, currentY + 0.8, startX + totalW, currentY + 0.8);
        }
      } else {
        doc.setFont('helvetica', 'normal');
        doc.setTextColor(15, 23, 42);
        const lineW = doc.getTextWidth(line);
        const startX = centerX - lineW / 2;
        doc.text(line, startX, currentY);
        doc.line(startX, currentY + 0.8, startX + lineW, currentY + 0.8);
      }
      currentY += 5.0;
    });

    currentY += 6;
  }

  // Sección Recibido Por
  doc.setFillColor(241, 245, 249);
  doc.rect(marginX, currentY, contentWidth, 8.5, 'F');
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.3);
  doc.rect(marginX, currentY, contentWidth, 8.5, 'S');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.8);
  doc.setTextColor(30, 41, 59);
  doc.text('Recibido por', marginX + 4, currentY + 5.8);

  currentY += 8.5;

  const rowRecibidoHeight = 10;
  const recibidoFields = [
    { label: 'Nombre:', value: sanitizeText(data.recibidoPorNombre) },
    { label: 'DNI, CE:', value: sanitizeText(data.recibidoPorDni || '') },
    { label: 'Fecha:', value: sanitizeText(data.recibidoPorFecha) },
    { label: 'Hora:', value: sanitizeText(data.recibidoPorHora) },
  ];

  recibidoFields.forEach((item, index) => {
    const rowY = currentY + index * rowRecibidoHeight;

    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.3);
    doc.rect(marginX, rowY, contentWidth, rowRecibidoHeight, 'S');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(30, 41, 59);
    doc.text(item.label, marginX + 4, rowY + 6.8);

    if (item.value) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9.5);
      doc.setTextColor(15, 23, 42);
      doc.text(item.value, marginX + 28, rowY + 6.8);
    }
  });

  currentY += recibidoFields.length * rowRecibidoHeight + 32;

  // Sección de Firma Amplia
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(30, 41, 59);
  doc.text('Firma:', marginX + 4, currentY);

  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.55);
  doc.line(marginX + 19, currentY, marginX + 135, currentY);

  // Pie de página en TODAS las hojas (incluso si es 1 sola página):
  // Izquierda: Emitido por [PrimerNombre] · DD/MM/AAAA HH:mm:ss
  // Derecha: Página X de Y
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.25);
    doc.line(marginX, pageHeight - 12, marginX + contentWidth, pageHeight - 12);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `Emitido por ${meta.operatorName} · ${meta.timestamp}`,
      marginX,
      pageHeight - 7.5,
      { align: 'left' }
    );
    doc.text(
      `Página ${p} de ${totalPages}`,
      marginX + contentWidth,
      pageHeight - 7.5,
      { align: 'right' }
    );
  }

  return doc;
}

/**
 * Genera y descarga el archivo PDF en tamaño A4 vertical multipágina
 * con tabla de 6 columnas, totales al pie y firma íntegra al final.
 */
export async function generateActaEntregaPdf(
  data: ActaEntregaData,
  filename?: string,
  printMeta?: ActaPrintMeta
): Promise<void> {
  const doc = await buildActaEntregaPdfDoc(data, printMeta);
  const safeClient = sanitizeText(data.destinatario).replace(/[^a-zA-Z0-9_-]/g, '_') || 'Cliente';
  const finalName = filename || `Acta_Entrega_${safeClient}_${Date.now()}.pdf`;
  doc.save(finalName);
}

/**
 * Imprime el mismo PDF vectorial A4 directamente desde un iframe oculto
 * (con respaldo a nueva pestaña) para eliminar al 100% los encabezados y
 * pies automáticos del navegador en cualquier PC.
 */
export async function printActaEntregaPdf(
  data: ActaEntregaData,
  printMeta?: ActaPrintMeta
): Promise<void> {
  const doc = await buildActaEntregaPdfDoc(data, printMeta);
  const blob = doc.output('blob');
  const blobUrl = URL.createObjectURL(blob);

  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.setAttribute('aria-hidden', 'true');

  const cleanup = () => {
    window.setTimeout(() => {
      try {
        iframe.remove();
      } catch {}
      try {
        URL.revokeObjectURL(blobUrl);
      } catch {}
    }, 60_000);
  };

  iframe.onload = () => {
    try {
      const win = iframe.contentWindow;
      if (win) {
        win.focus();
        win.print();
        cleanup();
        return;
      }
    } catch {
      // Fallback abajo si el navegador bloquea print() desde iframe
    }
    window.open(blobUrl, '_blank', 'noopener,noreferrer');
    cleanup();
  };

  iframe.src = blobUrl;
  document.body.appendChild(iframe);
}
