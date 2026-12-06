import jsPDF from 'jspdf';
import saveAs from 'file-saver';

export type RotuloModalidad = 'TERRESTRE' | 'AEREO' | '';

export interface RotuloSlotData {
  id: number; // 1 a 5
  nombre: string;
  dni: string;
  celular: string;
  agencia: 'SHALOM' | 'CRUZ DEL SUR' | 'OLVA' | 'MARVISUR' | 'MÓVIL BUS' | 'FLORES' | 'CIVA' | 'ANTEZANA' | 'OTRA' | string;
  agenciaOtra?: string;
  destino: string;
  modalidad?: RotuloModalidad;
  remitente?: string;
  observacion?: string;
  totalRotulos?: number;
  totalCajas?: string | number;
  cajasPorBulto?: string | number;
  numeroRotulo?: number;
  siglas?: string;
  groupId?: string;
  fechaImpresion?: string;
  usuarioImpresion?: string;
}

export function formatCelularDisplay(raw?: string | null): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length === 9 && digits.startsWith('9')) {
    return `${digits.slice(0, 3)} ${digits.slice(3, 6)} ${digits.slice(6, 9)}`;
  }
  return trimmed;
}

export function sanitizePdfText(text: string | undefined | null): string {
  if (!text) return '';
  return text
    // Reemplazar comillas y guiones tipográficos por estándar
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    // Normalizar viñetas
    .replace(/[\u2022\u2023\u25E6\u2043\u2219]/g, '•')
    // Eliminar emojis y caracteres no mapeables por WinAnsi en Helvetica
    .replace(/[^\x20-\x7E\xA0-\xFF\u2022]/g, '')
    .trim();
}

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
    console.warn('No se pudo cargar el logo de AMEX Courier:', err);
    return null;
  }
}

/**
 * Genera un archivo PDF en tamaño físico A4 (210 mm x 297 mm)
 * dividido exactamente en 5 franjas de 59.4 mm de alto cada una.
 */
export async function generateRotulosA4Pdf(
  slots: RotuloSlotData[],
  sheetTitle: string = 'Rotulos_Agencias_A4',
  operadorNombre?: string
): Promise<void> {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4' // 210 x 297 mm
  });

  // Cargar logo oficial de AMEX COURIER en negro puro (alto contraste B&N) una sola vez
  const logoBase64 =
    (await getBase64ImageFromUrl('/images/logo-amex-print-bw.png')) ||
    (await getBase64ImageFromUrl('/images/logo-amex-clean.png'));

  const stripHeight = 59.4; // 297 mm / 5 = 59.4 mm
  const pageWidth = 210.0;  // 210 mm
  const marginX = 7.0;      // 7 mm por lado (seguro para impresoras Epson/HP/Brother y +10 mm de ancho útil)
  const totalSheets = Math.max(1, Math.ceil(slots.length / 5));

  for (let pageIdx = 0; pageIdx < totalSheets; pageIdx++) {
    if (pageIdx > 0) {
      doc.addPage('a4', 'portrait');
    }

    const pageSlots = slots.slice(pageIdx * 5, pageIdx * 5 + 5);

    for (let i = 0; i < 5; i++) {
      const slot = pageSlots[i] || {
        id: pageIdx * 5 + i + 1,
        nombre: '',
        dni: '',
        celular: '',
        agencia: 'SHALOM',
        destino: ''
      };

      const yStart = i * stripHeight;
      const yEnd = yStart + stripHeight;

      // Solo dibujar contenido si la franja tiene datos
      const hasData = Boolean(
        slot.nombre?.trim() ||
        slot.dni?.trim() ||
        slot.celular?.trim() ||
        slot.destino?.trim()
      );

      if (hasData) {
        // 1. Cabecera pequeña de la franja (Solo Logo oficial y bulto/embalaje)
        let headerLeftOffset = marginX;
        if (logoBase64) {
          try {
            // Logo oficial AMEX Courier en negro puro (relación de aspecto 3.819 -> 32.5 mm x 8.5 mm)
            const logoW = 32.5;
            const logoH = 8.5;
            doc.addImage(logoBase64, 'PNG', marginX, yStart + 1.3, logoW, logoH);
            headerLeftOffset = marginX + logoW;
          } catch {
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(9.8);
            doc.setTextColor(0, 0, 0);
            const remitenteText = 'AMEX COURIER PERÚ';
            doc.text(remitenteText, marginX, yStart + 7.5);
            headerLeftOffset = marginX + doc.getTextWidth(remitenteText);
          }
        } else {
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(9.8);
          doc.setTextColor(0, 0, 0);
          const remitenteText = 'AMEX COURIER PERÚ';
          doc.text(remitenteText, marginX, yStart + 7.5);
          headerLeftOffset = marginX + doc.getTextWidth(remitenteText);
        }

        const bNum = slot.numeroRotulo || 1;
        const bTotR = slot.totalRotulos || 1;
        const bTotC = slot.totalCajas || '1';
        const obsRaw = (
          slot.observacion?.trim() ||
          `RÓTULO ${bNum} DE ${bTotR} • TOTAL: ${bTotC} ${Number(bTotC) === 1 ? 'CAJA' : 'CAJAS'}`
        ).toUpperCase();
        const obsText = sanitizePdfText(obsRaw);

        doc.setFont('helvetica', 'bold');
        let obsFontSize = 8.8;
        doc.setFontSize(obsFontSize);
        doc.setTextColor(0, 0, 0); // Negro puro 100% para láser B&N
        const maxObsWidth = pageWidth - marginX - (headerLeftOffset + 8);
        while (doc.getTextWidth(obsText) > maxObsWidth && obsFontSize > 6.0) {
          obsFontSize -= 0.5;
          doc.setFontSize(obsFontSize);
        }
        const obsWidth = doc.getTextWidth(obsText);
        const obsBoxW = obsWidth + 5;
        const obsBoxX = pageWidth - marginX - obsBoxW;
        doc.setDrawColor(0, 0, 0);
        doc.setFillColor(255, 255, 255);
        doc.setLineWidth(0.38);
        doc.roundedRect(obsBoxX, yStart + 2.2, obsBoxW, 6.2, 0.9, 0.9, 'FD');
        doc.text(obsText, obsBoxX + obsBoxW / 2, yStart + 6.4, { align: 'center' });

        // Estampa de Fecha y Hora de emisión (a la izquierda del badge de bultos)
        const now = new Date();
        const pad = (n: number) => n.toString().padStart(2, '0');
        const timestampText = slot.fechaImpresion || `${pad(now.getDate())}/${pad(now.getMonth() + 1)}/${now.getFullYear()} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.2);
        doc.setTextColor(0, 0, 0); // Negro puro
        const timeWidth = doc.getTextWidth(timestampText);
        const timeBoxX = obsBoxX - 2.5 - (timeWidth + 4);

        // Pastilla nítida en negro puro
        doc.setDrawColor(0, 0, 0);
        doc.setFillColor(255, 255, 255);
        doc.setLineWidth(0.28);
        doc.roundedRect(timeBoxX, yStart + 2.5, timeWidth + 4, 5.6, 0.8, 0.8, 'FD');
        doc.text(timestampText, timeBoxX + 2, yStart + 6.4);

        // Estampa del usuario / operador que imprime (a la izquierda de la estampa de tiempo)
        const userDisplayName = (slot.usuarioImpresion || operadorNombre || '').trim();
        if (userDisplayName) {
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(7.2);
          doc.setTextColor(0, 0, 0); // Negro puro
          const userWidth = doc.getTextWidth(userDisplayName);
          const userBoxX = timeBoxX - 2.2 - (userWidth + 4);

          doc.setDrawColor(0, 0, 0);
          doc.setFillColor(255, 255, 255);
          doc.setLineWidth(0.28);
          doc.roundedRect(userBoxX, yStart + 2.5, userWidth + 4, 5.6, 0.8, 0.8, 'FD');
          doc.text(userDisplayName, userBoxX + 2, yStart + 6.4);
        }

        // Siglas / Código de envío (alineado a la derecha junto al destinatario)
        if (slot.siglas?.trim()) {
          const siglasText = sanitizePdfText(slot.siglas.trim()).toUpperCase();
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(14);
          doc.setTextColor(0, 0, 0); // Negro puro
          const siglaWidth = Math.max(24, doc.getTextWidth(siglasText) + 8);
          doc.setFillColor(255, 255, 255);
          doc.setDrawColor(0, 0, 0);
          doc.setLineWidth(0.5);
          doc.roundedRect(pageWidth - marginX - siglaWidth, yStart + 13.5, siglaWidth, 8, 1.2, 1.2, 'FD');
          doc.text(siglasText, pageWidth - marginX - (siglaWidth / 2), yStart + 19.2, { align: 'center' });
        }

        // 2. Destinatario (Nombres y Apellidos en grande y negrita)
        doc.setFont('helvetica', 'bold');
        let nombreFontSize = 19;
        doc.setFontSize(nombreFontSize);
        doc.setTextColor(0, 0, 0); // Negro puro 100%
        const nombreText = sanitizePdfText(slot.nombre || 'NOMBRE Y APELLIDO').toUpperCase();
        const maxNombreWidth = slot.siglas?.trim()
          ? pageWidth - marginX * 2 - 40
          : pageWidth - marginX * 2;
        while (doc.getTextWidth(nombreText) > maxNombreWidth && nombreFontSize > 13) {
          nombreFontSize -= 0.5;
          doc.setFontSize(nombreFontSize);
        }
        doc.text(nombreText, marginX, yStart + 19.5);

        // Preparar nombre y ancho unificado de columna izquierda (Agencia + Modalidad alineadas verticalmente)
        const rawAgencyName = slot.agencia === 'OTRA' && slot.agenciaOtra?.trim()
          ? slot.agenciaOtra.trim()
          : (slot.agencia || '').trim();
        const agencyName = sanitizePdfText(rawAgencyName || 'SHALOM').toUpperCase();
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(10.5);
        const badgeWidth = Math.max(34, doc.getTextWidth(agencyName) + 10);

        // 3. Pastilla dedicada de Modalidad (a la izquierda, sobre Agencia) + DNI / RUC y CELULAR alineados con DESTINO
        const modUpper = String(slot.modalidad || '').trim().toUpperCase();
        const hasModalidad = modUpper === 'AEREO' || modUpper === 'TERRESTRE';
        let docsStartX = marginX;

        if (hasModalidad) {
          const isAereo = modUpper === 'AEREO';
          const modLabel = isAereo ? 'AÉREO' : 'TERRESTRE';
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(9.5);
          const modWidth = badgeWidth;
          const modX = marginX;
          const modY = yStart + 26.2;
          const modH = 6.8;

          if (isAereo) {
            doc.setFillColor(0, 0, 0);       // Negro puro sólido (alto contraste B&N)
            doc.setDrawColor(0, 0, 0);
            doc.setTextColor(255, 255, 255); // Blanco puro
          } else {
            doc.setFillColor(255, 255, 255); // Fondo blanco limpio
            doc.setDrawColor(0, 0, 0);       // Borde negro puro grueso
            doc.setTextColor(0, 0, 0);       // Texto negro puro
          }
          doc.setLineWidth(0.55);
          doc.roundedRect(modX, modY, modWidth, modH, 1.2, 1.2, 'FD');
          doc.text(modLabel, modX + modWidth / 2, modY + 4.7, { align: 'center' });
          docsStartX = marginX + badgeWidth + 4;
        }

        const dniLabel = 'DNI / RUC:';
        const dniVal = slot.dni ? sanitizePdfText(slot.dni) : '—';
        const celLabel = 'CEL:';
        const celVal = slot.celular ? sanitizePdfText(formatCelularDisplay(slot.celular)) : '—';

        let docLabelSize = 11;
        let docValSize = 16.5;
        const labelValGap = 2.0;
        const pairGap = hasModalidad ? 7.5 : 10;
        const maxDocsWidth = pageWidth - marginX - docsStartX;

        const measureDocsRow = (lblSz: number, valSz: number) => {
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(lblSz);
          const wDniLbl = doc.getTextWidth(dniLabel);
          const wCelLbl = doc.getTextWidth(celLabel);
          doc.setFontSize(valSz);
          const wDniVal = doc.getTextWidth(dniVal);
          const wCelVal = doc.getTextWidth(celVal);
          const total = wDniLbl + labelValGap + wDniVal + pairGap + wCelLbl + labelValGap + wCelVal;
          return { wDniLbl, wCelLbl, wDniVal, total };
        };

        let metrics = measureDocsRow(docLabelSize, docValSize);
        while (metrics.total > maxDocsWidth && docValSize > 13) {
          docValSize -= 0.5;
          if (docValSize < 15 && docLabelSize > 10) docLabelSize -= 0.5;
          metrics = measureDocsRow(docLabelSize, docValSize);
        }

        const row3BaselineY = yStart + 31.8;
        let cursorX = docsStartX;

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(docLabelSize);
        doc.setTextColor(0, 0, 0); // Negro puro 100%
        doc.text(dniLabel, cursorX, row3BaselineY);
        cursorX += metrics.wDniLbl + labelValGap;

        doc.setFontSize(docValSize);
        doc.setTextColor(0, 0, 0);
        doc.text(dniVal, cursorX, row3BaselineY);
        cursorX += metrics.wDniVal + pairGap;

        doc.setFontSize(docLabelSize);
        doc.setTextColor(0, 0, 0);
        doc.text(celLabel, cursorX, row3BaselineY);
        cursorX += metrics.wCelLbl + labelValGap;

        doc.setFontSize(docValSize);
        doc.setTextColor(0, 0, 0);
        doc.text(celVal, cursorX, row3BaselineY);

        // 4. Recuadro destacado para la Agencia y el Destino (Alto contraste B&N puro)
        doc.setFillColor(0, 0, 0);
        doc.setDrawColor(0, 0, 0);
        doc.setLineWidth(0.4);
        doc.roundedRect(marginX, yStart + 42, badgeWidth, 9.5, 1.5, 1.5, 'FD');

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(10.5);
        doc.setTextColor(255, 255, 255);
        doc.text(agencyName, marginX + badgeWidth / 2, yStart + 48.2, { align: 'center' });

        // Texto del Destino / Agencia de Entrega (tipografía adaptativa 13 pt -> 8.5 pt, hasta 3 líneas para 220 caracteres)
        const destStartX = marginX + badgeWidth + 4;
        const maxDestWidth = pageWidth - marginX - destStartX;
        const destinoRaw = slot.destino?.trim() ? sanitizePdfText(slot.destino.trim()).toUpperCase() : 'DESTINO NO ESPECIFICADO';
        const fullDestText = `DESTINO: ${destinoRaw}`;

        doc.setFont('helvetica', 'bold');
        doc.setTextColor(0, 0, 0); // Negro puro 100%

        let chosenFontSize = 13.0;
        let chosenLines: string[] = [];

        // Tramo 1: 1 línea grande (13 pt)
        doc.setFontSize(13.0);
        if (doc.getTextWidth(fullDestText) <= maxDestWidth) {
          chosenFontSize = 13.0;
          chosenLines = [fullDestText];
        } else {
          // Tramo 2: 2 líneas (11.5 pt -> 10.0 pt)
          for (const sz of [11.5, 11.0, 10.5, 10.0]) {
            doc.setFontSize(sz);
            const candidate = doc.splitTextToSize(fullDestText, maxDestWidth) as string[];
            if (candidate.length <= 2) {
              chosenFontSize = sz;
              chosenLines = candidate;
              break;
            }
          }

          // Tramo 3: 3 líneas (9.8 pt -> 7.5 pt) para destinos largos/XL hasta 220 chars con referencias completas
          if (chosenLines.length === 0) {
            for (const sz of [9.8, 9.4, 9.0, 8.5, 8.0, 7.5]) {
              doc.setFontSize(sz);
              const candidate = doc.splitTextToSize(fullDestText, maxDestWidth) as string[];
              if (candidate.length <= 3) {
                chosenFontSize = sz;
                chosenLines = candidate;
                break;
              }
            }
          }

          // Fallback extremo (texto sin espacios > 220 chars)
          if (chosenLines.length === 0) {
            chosenFontSize = 7.5;
            doc.setFontSize(chosenFontSize);
            chosenLines = (doc.splitTextToSize(fullDestText, maxDestWidth) as string[]).slice(0, 3);
          }
        }

        doc.setFontSize(chosenFontSize);
        if (chosenLines.length === 1) {
          doc.text(chosenLines[0], destStartX, yStart + 48.2);
        } else if (chosenLines.length === 2) {
          doc.text(chosenLines[0], destStartX, yStart + 45.2);
          doc.text(chosenLines[1], destStartX, yStart + 50.2);
        } else {
          const lineStep = chosenFontSize >= 9.4 ? 4.0 : 3.7;
          doc.text(chosenLines[0], destStartX, yStart + 42.6);
          doc.text(chosenLines[1], destStartX, yStart + 42.6 + lineStep);
          doc.text(chosenLines[2], destStartX, yStart + 42.6 + lineStep * 2);
        }

    } else {
      // Franja vacía: marca de agua tenue
      const sheetNum = pageIdx + 1;
      const slotInSheet = i + 1;
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(9.5);
      doc.setTextColor(203, 213, 225); // Slate-300
      doc.text(`[ Hoja ${sheetNum} — Espacio #${slotInSheet} libre ]`, pageWidth / 2, yStart + 29.7, { align: 'center' });
    }

    // 6. Línea de corte punteada entre franjas (solo las rayas, sin textos)
    if (i < 4) {
      doc.setDrawColor(80, 80, 80);
      doc.setLineWidth(0.35);
      doc.setLineDashPattern([2.5, 2.5], 0);
      doc.line(6, yEnd, pageWidth - 6, yEnd);
      doc.setLineDashPattern([], 0); // Restaurar línea sólida
    }
  }
  }

  // Descarga del PDF
  const dateStr = new Date().toISOString().slice(0, 10);
  const cleanTitle = sheetTitle.replace(/[\\/:*?"<>|]/g, '_').trim();
  const filename = `${cleanTitle}_${totalSheets}Hojas_${dateStr}.pdf`;

  const pdfBlob = doc.output('blob');
  saveAs(pdfBlob, filename);
}
