import jsPDF from 'jspdf';
import { Paquete } from '@/types';
import { parseWarehouseLocation } from '@/lib/validations/locations';

export interface LocationPackageGroup {
  location: string;
  packages: Paquete[];
  totalWeightKg: number;
}

export interface ZoneFilterOption {
  key: string;
  label: string;
  count: number;
  weightKg: number;
  isRackSummary?: boolean;
}

const PRIORITY_ZONE_ORDER: readonly string[] = [
  'DSP-Z1',
  'DSP-Z2',
  'PAS-Z1',
  'PAS-Z2',
  'OFI',
  'TRANSITO',
];

/**
 * Sanitiza texto para compatibilidad WinAnsi en fuentes estándar de jsPDF
 * (conserva letras latinas y tildes/ñ en español; reemplaza caracteres fuera de Latin-1).
 */
function sanitizePdfText(value: unknown): string {
  return String(value ?? '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/[–—]/g, '-')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[^\x20-\xFF]/g, '')
    .trim();
}

/**
 * Separa una Guía WR en prefijo tenue + dígitos finales en negrita
 * para acelerar la lectura visual del operario (ej. "WR000" + "499628").
 */
export function splitWrForVisualEmphasis(wr: string): { prefix: string; highlight: string } {
  const clean = sanitizePdfText(wr);
  if (!clean) return { prefix: '', highlight: '-' };

  const zeroPrefixed = clean.match(/^(WR0+)(\d{4,})$/i);
  if (zeroPrefixed) {
    return {
      prefix: zeroPrefixed[1].toUpperCase(),
      highlight: zeroPrefixed[2],
    };
  }

  const wrPrefixed = clean.match(/^(WR)(\d+)$/i);
  if (wrPrefixed) {
    return {
      prefix: wrPrefixed[1].toUpperCase(),
      highlight: wrPrefixed[2],
    };
  }

  return { prefix: '', highlight: clean };
}

/**
 * Filtra únicamente bultos físicamente EN ALMACÉN (excluyendo Entregados y En Ruta).
 */
export function filterActiveInWarehousePackages(paquetes: Paquete[]): Paquete[] {
  return paquetes.filter((p) => {
    const est = String(p.estadoAmex || '').trim().toLowerCase();
    const ubi = String(p.ubicacionActual || '').trim().toLowerCase();
    if (est === 'entregado' || ubi === 'entregado') return false;
    if (est === 'en_ruta' || est === 'enruta') return false;
    return true;
  });
}

function resolveCanonicalLocation(pkg: Paquete): string {
  const raw =
    pkg.posicionEstante ||
    (pkg.anaquel && pkg.piso ? `${pkg.anaquel}-${pkg.piso}` : pkg.anaquel || 'OFI');
  return parseWarehouseLocation(raw).posicionEstante;
}

function compareLocations(a: string, b: string): number {
  const idxA = PRIORITY_ZONE_ORDER.indexOf(a);
  const idxB = PRIORITY_ZONE_ORDER.indexOf(b);
  if (idxA !== -1 && idxB !== -1) return idxA - idxB;
  if (idxA !== -1) return -1;
  if (idxB !== -1) return 1;
  return a.localeCompare(b, 'es', { numeric: true, sensitivity: 'base' });
}

/**
 * Agrupa y ordena los paquetes activos EN ALMACÉN por ubicación física canónica
 * y dentro de cada zona por Cliente (A-Z) y Guía WR ascendente.
 */
export function groupActivePackagesByLocation(paquetes: Paquete[]): LocationPackageGroup[] {
  const active = filterActiveInWarehousePackages(paquetes);
  const map = new Map<string, Paquete[]>();

  for (const pkg of active) {
    const loc = resolveCanonicalLocation(pkg);
    const list = map.get(loc) || [];
    list.push(pkg);
    map.set(loc, list);
  }

  return Array.from(map.entries())
    .sort(([locA], [locB]) => compareLocations(locA, locB))
    .map(([location, list]) => {
      const sorted = [...list].sort((a, b) => {
        const cliA = (a.nombreConsignatario || '').trim().toUpperCase();
        const cliB = (b.nombreConsignatario || '').trim().toUpperCase();
        const cliCmp = cliA.localeCompare(cliB, 'es');
        if (cliCmp !== 0) return cliCmp;
        return (a.numeroReciboBodega || '').localeCompare(b.numeroReciboBodega || '', 'es', {
          numeric: true,
        });
      });

      const totalWeightKg = sorted.reduce((acc, p) => acc + (Number(p.pesoKg) || 0), 0);
      return {
        location,
        packages: sorted,
        totalWeightKg: Number(totalWeightKg.toFixed(2)),
      };
    });
}

/**
 * Normaliza uno o varios filtros de ubicación/anaquel en un arreglo único en mayúsculas.
 */
export function normalizeZoneFilters(
  zoneFilter?: string | string[],
  zoneFilters?: string[]
): string[] {
  const rawList: string[] = [];
  if (Array.isArray(zoneFilter)) {
    rawList.push(...zoneFilter);
  } else if (zoneFilter) {
    rawList.push(zoneFilter);
  }
  if (Array.isArray(zoneFilters)) {
    rawList.push(...zoneFilters);
  }

  const seen = new Set<string>();
  const normalized: string[] = [];
  for (const item of rawList) {
    const val = String(item || '').trim().toUpperCase();
    if (!val || val === 'ALL') continue;
    if (!seen.has(val)) {
      seen.add(val);
      normalized.push(val);
    }
  }
  return normalized;
}

/**
 * Filtra grupos por ubicación exacta (ej. "DSP-Z1", "A1-P2"), por anaquel completo (ej. "A1")
 * o por un arreglo de múltiples ubicaciones/anaqueles sin duplicar resultados.
 */
export function filterGroupsByZone(
  groups: LocationPackageGroup[],
  zoneFilter?: string | string[]
): LocationPackageGroup[] {
  const normalizedList = normalizeZoneFilters(zoneFilter);
  if (normalizedList.length === 0) return groups;

  return groups.filter((g) => {
    const loc = g.location.toUpperCase();
    return normalizedList.some(
      (target) => loc === target || loc.startsWith(`${target}-`)
    );
  });
}

/**
 * Genera el listado ordenado de zonas disponibles para el menú desplegable del botón PDF.
 * Incluye resúmenes de anaquel completo (ej. "Anaquel A1") cuando un anaquel tiene 2+ pisos activos.
 */
export function getZoneFilterOptions(paquetes: Paquete[]): {
  totalPackages: number;
  totalWeightKg: number;
  zones: ZoneFilterOption[];
} {
  const groups = groupActivePackagesByLocation(paquetes);
  const totalPackages = groups.reduce((acc, g) => acc + g.packages.length, 0);
  const totalWeightKg = Number(
    groups.reduce((acc, g) => acc + g.totalWeightKg, 0).toFixed(2)
  );

  const rackBuckets = new Map<string, LocationPackageGroup[]>();
  for (const g of groups) {
    const rackMatch = g.location.match(/^([A-Z0-9]+)-P\d+$/i);
    if (rackMatch) {
      const rack = rackMatch[1].toUpperCase();
      const arr = rackBuckets.get(rack) || [];
      arr.push(g);
      rackBuckets.set(rack, arr);
    }
  }

  const emittedRackHeaders = new Set<string>();
  const zones: ZoneFilterOption[] = [];

  for (const g of groups) {
    const rackMatch = g.location.match(/^([A-Z0-9]+)-P\d+$/i);
    if (rackMatch) {
      const rack = rackMatch[1].toUpperCase();
      const siblings = rackBuckets.get(rack) || [];
      if (siblings.length >= 2 && !emittedRackHeaders.has(rack)) {
        emittedRackHeaders.add(rack);
        zones.push({
          key: rack,
          label: `Anaquel ${rack} (todos los pisos)`,
          count: siblings.reduce((acc, s) => acc + s.packages.length, 0),
          weightKg: Number(siblings.reduce((acc, s) => acc + s.totalWeightKg, 0).toFixed(2)),
          isRackSummary: true,
        });
      }
    }

    zones.push({
      key: g.location,
      label: g.location,
      count: g.packages.length,
      weightKg: g.totalWeightKg,
    });
  }

  return { totalPackages, totalWeightKg, zones };
}

function truncateToWidth(doc: jsPDF, text: string, maxWidthMm: number): string {
  const clean = sanitizePdfText(text);
  if (!clean) return '-';
  if (doc.getTextWidth(clean) <= maxWidthMm) return clean;
  let cut = clean;
  while (cut.length > 1 && doc.getTextWidth(`${cut}...`) > maxWidthMm) {
    cut = cut.slice(0, -1);
  }
  return `${cut.trimEnd()}...`;
}

function formatLimaDateTime(date: Date): { dateStr: string; timeStr: string; fileDate: string } {
  const dateStr = new Intl.DateTimeFormat('es-PE', {
    timeZone: 'America/Lima',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(date);
  const timeStr = new Intl.DateTimeFormat('es-PE', {
    timeZone: 'America/Lima',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
  const fileDate = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Lima',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
  return { dateStr, timeStr, fileDate };
}

interface AnnotatedRow {
  pkg: Paquete;
  clientKey: string;
  clientGroupIndex: number;
  clientGroupSize: number;
  isFirstInClientGroup: boolean;
  isLastInClientGroup: boolean;
}

function annotateClientGroups(packages: Paquete[]): AnnotatedRow[] {
  const runs: Array<{ clientKey: string; items: Paquete[] }> = [];
  for (const pkg of packages) {
    const clientKey = sanitizePdfText(pkg.nombreConsignatario || '-').toUpperCase();
    const last = runs[runs.length - 1];
    if (last && last.clientKey === clientKey) {
      last.items.push(pkg);
    } else {
      runs.push({ clientKey, items: [pkg] });
    }
  }

  const rows: AnnotatedRow[] = [];
  runs.forEach((run, groupIdx) => {
    run.items.forEach((pkg, itemIdx) => {
      rows.push({
        pkg,
        clientKey: run.clientKey,
        clientGroupIndex: groupIdx,
        clientGroupSize: run.items.length,
        isFirstInClientGroup: itemIdx === 0,
        isLastInClientGroup: itemIdx === run.items.length - 1,
      });
    });
  });

  return rows;
}

function formatCompactWeight(weightKg: unknown): string {
  const num = Number(weightKg) || 0;
  if (num >= 100) return `${num.toFixed(0)}k`;
  if (num >= 10) return `${num.toFixed(1)}k`;
  return `${num.toFixed(2)}k`;
}

/**
 * Construye el documento jsPDF A4 Vertical de alta densidad (2 columnas equilibradas por hoja):
 * - ~75-85 bultos por hoja A4 (~2 hojas para ~160 bultos)
 * - Banner de ubicación a todo lo ancho + 2 columnas de 96mm (baja izquierda, luego derecha)
 * - Dentro de cada columna: [ ] (3.8mm) | WR000+499628 | CLIENTE (55.5mm + badge xN) | PESO
 * - Estilo ahorra-tinta B&N nítido para impresora láser
 */
export function buildPhysicalInventoryPdfDocument(
  paquetes: Paquete[],
  options?: { emittedAt?: Date; zoneFilter?: string; zoneFilters?: string[] }
): { doc: jsPDF; filename: string; totalPackages: number; totalZones: number } {
  const allGroups = groupActivePackagesByLocation(paquetes);
  const selectedZones = normalizeZoneFilters(options?.zoneFilter, options?.zoneFilters);
  const isZoneFiltered = selectedZones.length > 0;
  const groups = filterGroupsByZone(allGroups, selectedZones);

  const selectedLabelFull = selectedZones.join(', ');
  const selectedTitleTag =
    selectedZones.length === 1
      ? selectedZones[0]
      : selectedZones.length <= 3
      ? selectedLabelFull
      : `${selectedZones.length} ZONAS`;
  const selectedSubtitleLabel =
    selectedZones.length === 1
      ? `Zona ${selectedZones[0]}`
      : selectedZones.length <= 3
      ? `Zonas ${selectedLabelFull}`
      : `${selectedZones.length} zonas (${selectedLabelFull})`;

  const totalPackages = groups.reduce((acc, g) => acc + g.packages.length, 0);
  const totalWeightKg = groups.reduce((acc, g) => acc + g.totalWeightKg, 0);
  const emittedAt = options?.emittedAt || new Date();
  const { dateStr, timeStr, fileDate } = formatLimaDateTime(emittedAt);

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const PAGE_W = 210;
  const PAGE_H = 297;
  const MARGIN_X = 7;
  const CONTENT_W = PAGE_W - MARGIN_X * 2; // 196mm
  const GUTTER = 4;
  const HALF_W = (CONTENT_W - GUTTER) / 2; // 96mm por columna
  const LEFT_X = MARGIN_X; // 7mm
  const RIGHT_X = MARGIN_X + HALF_W + GUTTER; // 107mm
  const BOTTOM_SAFE_Y = PAGE_H - 10.5; // 286.5mm

  // Sub-columnas dentro de cada mitad de 96mm (7 + 21.5 + 55.5 + 12 = 96mm)
  const SUB_W = {
    ok: 7,
    wr: 21.5,
    cliente: 55.5,
    peso: 12,
  };
  const SUB_OFF = {
    ok: 0,
    wr: 7,
    cliente: 28.5,
    peso: 84,
  };

  const ZONE_BANNER_H = 6.2;
  const COL_HEADER_H = 4.8;
  const ROW_H = 5.6;

  let y = 7.5;

  // --- Encabezado compacto ahorra-tinta (B&N nítido, Página 1) ---
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.35);
  doc.rect(MARGIN_X, y, CONTENT_W, 13.5, 'FD');

  doc.setFillColor(15, 23, 42);
  doc.rect(MARGIN_X, y, CONTENT_W, 1.2, 'F');

  doc.setTextColor(0, 0, 0);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text(
    isZoneFiltered
      ? truncateToWidth(doc, `AMEX COURIER SAC - INVENTARIO FISICO (${selectedTitleTag})`, CONTENT_W - 62)
      : 'AMEX COURIER SAC - HOJA DE INVENTARIO FISICO',
    MARGIN_X + 3,
    y + 6.2
  );

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.4);
  doc.setTextColor(71, 85, 105);
  doc.text(
    isZoneFiltered
      ? truncateToWidth(
          doc,
          `Almacen Central Lince  |  ${selectedSubtitleLabel} (2 columnas, ordenado por Cliente A-Z)`,
          CONTENT_W - 62
        )
      : 'Almacen Central Lince  |  Bultos EN ALMACEN por Ubicacion y Cliente A-Z (formato compacto 2 columnas)',
    MARGIN_X + 3,
    y + 10.8
  );

  doc.setTextColor(0, 0, 0);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text(
    `${totalPackages} BULTOS  |  ${totalWeightKg.toFixed(2)} kg  |  ${groups.length} ${groups.length === 1 ? 'ZONA' : 'ZONAS'}`,
    MARGIN_X + CONTENT_W - 3,
    y + 6.2,
    { align: 'right' }
  );
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.4);
  doc.setTextColor(71, 85, 105);
  doc.text(`Emitido: ${dateStr} ${timeStr}`, MARGIN_X + CONTENT_W - 3, y + 10.8, {
    align: 'right',
  });

  y += 14.8;

  // Banda compacta de datos manuales
  doc.setLineWidth(0.22);
  doc.setDrawColor(148, 163, 184);
  doc.setFillColor(248, 250, 252);
  doc.rect(MARGIN_X, y, CONTENT_W, 6.8, 'FD');

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.4);
  doc.text('Responsable:', MARGIN_X + 2.5, y + 4.7);
  doc.line(MARGIN_X + 22, y + 5.1, MARGIN_X + 86, y + 5.1);

  doc.text('Fecha:', MARGIN_X + 91, y + 4.7);
  doc.line(MARGIN_X + 102, y + 5.1, MARGIN_X + 135, y + 5.1);

  doc.text('Hora Inicio / Fin:', MARGIN_X + 140, y + 4.7);
  doc.line(MARGIN_X + 164, y + 5.1, MARGIN_X + 193, y + 5.1);

  y += 8.2;

  // Mini-leyenda visual de marcado rápido (una sola línea limpia)
  const legendBoxY = y + 0.1;
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.28);
  doc.rect(MARGIN_X + 0.5, legendBoxY, 2.9, 2.9, 'S');
  doc.setLineWidth(0.38);
  doc.line(MARGIN_X + 1.0, legendBoxY + 1.5, MARGIN_X + 1.6, legendBoxY + 2.2);
  doc.line(MARGIN_X + 1.6, legendBoxY + 2.2, MARGIN_X + 2.9, legendBoxY + 0.7);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7);
  doc.setTextColor(30, 41, 59);
  doc.text('Encontrado', MARGIN_X + 4.5, y + 2.5);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(71, 85, 105);
  doc.text(
    '  |  En blanco o "X" = Faltante  |  [xN] = Cajas del cliente en esa zona  |  Lectura: bajar col. izquierda, luego derecha  |  Sobrantes al final',
    MARGIN_X + 19.5,
    y + 2.5
  );

  y += 4.3;

  const drawContinuationHeader = () => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(0, 0, 0);
    doc.text(
      isZoneFiltered
        ? truncateToWidth(
            doc,
            `AMEX COURIER SAC - INVENTARIO FISICO (${selectedTitleTag} - CONTINUACION)`,
            CONTENT_W - 38
          )
        : 'AMEX COURIER SAC - HOJA DE INVENTARIO FISICO (CONTINUACION)',
      MARGIN_X,
      9.2
    );
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(71, 85, 105);
    doc.text(`Emitido: ${dateStr} ${timeStr}`, MARGIN_X + CONTENT_W, 9.2, { align: 'right' });
    doc.setDrawColor(148, 163, 184);
    doc.setLineWidth(0.22);
    doc.line(MARGIN_X, 10.8, MARGIN_X + CONTENT_W, 10.8);
    y = 12.6;
  };

  const drawZoneBanner = (group: LocationPackageGroup, continued = false) => {
    doc.setFillColor(241, 245, 249);
    doc.setDrawColor(15, 23, 42);
    doc.setLineWidth(0.32);
    doc.rect(MARGIN_X, y, CONTENT_W, ZONE_BANNER_H, 'FD');

    doc.setFillColor(15, 23, 42);
    doc.rect(MARGIN_X, y, 2, ZONE_BANNER_H, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.8);
    doc.setTextColor(0, 0, 0);
    const title = continued
      ? `UBICACION: ${group.location} (continuacion)`
      : `UBICACION: ${group.location}`;
    doc.text(title, MARGIN_X + 4, y + 4.3);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.8);
    doc.setTextColor(30, 41, 59);
    doc.text(
      `${group.packages.length} bulto${group.packages.length === 1 ? '' : 's'}  |  ${group.totalWeightKg.toFixed(2)} kg  |  Contados: ______`,
      MARGIN_X + CONTENT_W - 2.5,
      y + 4.3,
      { align: 'right' }
    );

    y += ZONE_BANNER_H;
  };

  const drawHalfColumnHeader = (baseX: number, headerY: number) => {
    doc.setFillColor(241, 245, 249);
    doc.setDrawColor(71, 85, 105);
    doc.setLineWidth(0.25);
    doc.rect(baseX, headerY, HALF_W, COL_HEADER_H, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.8);
    doc.setTextColor(15, 23, 42);

    const textY = headerY + 3.4;
    doc.text('OK', baseX + SUB_OFF.ok + SUB_W.ok / 2, textY, { align: 'center' });
    doc.text('GUIA WR', baseX + SUB_OFF.wr + 1.2, textY);
    doc.text('CLIENTE / CONSIGNATARIO', baseX + SUB_OFF.cliente + 1.2, textY);
    doc.text('PESO', baseX + SUB_OFF.peso + SUB_W.peso - 1.2, textY, { align: 'right' });

    doc.setDrawColor(148, 163, 184);
    doc.setLineWidth(0.18);
    for (const off of [SUB_OFF.wr, SUB_OFF.cliente, SUB_OFF.peso]) {
      doc.line(baseX + off, headerY, baseX + off, headerY + COL_HEADER_H);
    }
  };

  const drawCompactRow = (
    row: AnnotatedRow,
    baseX: number,
    rowY: number,
    isBottomOfColumn: boolean
  ) => {
    const pkg = row.pkg;

    // Sombreado alterno por grupo de cliente
    if (row.clientGroupIndex % 2 === 1) {
      doc.setFillColor(243, 244, 246);
      doc.rect(baseX, rowY, HALF_W, ROW_H, 'F');
    }

    // Bordes verticales de la sub-tabla
    doc.setDrawColor(148, 163, 184);
    doc.setLineWidth(0.18);
    doc.line(baseX, rowY, baseX, rowY + ROW_H);
    doc.line(baseX + HALF_W, rowY, baseX + HALF_W, rowY + ROW_H);
    for (const off of [SUB_OFF.wr, SUB_OFF.cliente, SUB_OFF.peso]) {
      doc.line(baseX + off, rowY, baseX + off, rowY + ROW_H);
    }

    // Borde inferior: más nítido al cambiar de cliente o al cierre de columna
    if (row.isLastInClientGroup || isBottomOfColumn) {
      doc.setDrawColor(100, 116, 139);
      doc.setLineWidth(0.28);
    } else {
      doc.setDrawColor(203, 213, 225);
      doc.setLineWidth(0.14);
    }
    doc.line(baseX, rowY + ROW_H, baseX + HALF_W, rowY + ROW_H);

    // Casilla [ ] de 3.8mm pegada al borde izquierdo junto a la WR
    const boxSize = 3.8;
    const boxX = baseX + SUB_OFF.ok + (SUB_W.ok - boxSize) / 2;
    const boxY = rowY + (ROW_H - boxSize) / 2;
    doc.setDrawColor(15, 23, 42);
    doc.setLineWidth(0.32);
    doc.setFillColor(255, 255, 255);
    doc.rect(boxX, boxY, boxSize, boxSize, 'FD');

    const textY = rowY + 3.85;

    // Guía WR (prefijo tenue + 6 dígitos finales en negrita grande)
    const { prefix, highlight } = splitWrForVisualEmphasis(pkg.numeroReciboBodega || '-');
    let wrCursorX = baseX + SUB_OFF.wr + 1.1;
    if (prefix) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.3);
      doc.setTextColor(100, 116, 139);
      doc.text(prefix, wrCursorX, textY);
      wrCursorX += doc.getTextWidth(prefix);
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    doc.setTextColor(0, 0, 0);
    const remainingWrW = SUB_W.wr - (wrCursorX - (baseX + SUB_OFF.wr)) - 1;
    doc.text(truncateToWidth(doc, highlight, Math.max(6, remainingWrW)), wrCursorX, textY);

    // Cliente / Consignatario (55.5mm) + badge [xN] en primera fila de clientes con 2+ bultos
    const showMultiBadge = row.clientGroupSize >= 2 && row.isFirstInClientGroup;
    const badgeReserve = showMultiBadge ? 8.5 : 1.5;
    doc.setFont('helvetica', row.isFirstInClientGroup ? 'bold' : 'normal');
    doc.setFontSize(6.8);
    doc.setTextColor(
      row.isFirstInClientGroup ? 15 : 51,
      row.isFirstInClientGroup ? 23 : 65,
      row.isFirstInClientGroup ? 42 : 85
    );
    doc.text(
      truncateToWidth(doc, row.clientKey, SUB_W.cliente - 1.8 - badgeReserve),
      baseX + SUB_OFF.cliente + 1.2,
      textY
    );

    if (showMultiBadge) {
      const badgeText = `x${row.clientGroupSize}`;
      const badgeW = Math.max(6.4, doc.getTextWidth(badgeText) + 2.4);
      const badgeH = 3.5;
      const badgeX = baseX + SUB_OFF.cliente + SUB_W.cliente - badgeW - 1;
      const badgeY = rowY + (ROW_H - badgeH) / 2;
      doc.setFillColor(255, 255, 255);
      doc.setDrawColor(15, 23, 42);
      doc.setLineWidth(0.25);
      doc.roundedRect(badgeX, badgeY, badgeW, badgeH, 0.8, 0.8, 'FD');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.4);
      doc.setTextColor(0, 0, 0);
      doc.text(badgeText, badgeX + badgeW / 2, badgeY + 2.55, { align: 'center' });
    }

    // Peso compacto alineado a la derecha (ej. 2.20k)
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.7);
    doc.setTextColor(30, 41, 59);
    doc.text(
      formatCompactWeight(pkg.pesoKg),
      baseX + SUB_OFF.peso + SUB_W.peso - 1.2,
      textY,
      { align: 'right' }
    );
  };

  if (groups.length === 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(71, 85, 105);
    doc.text(
      isZoneFiltered
        ? truncateToWidth(
            doc,
            `No se encontraron bultos activos EN ALMACEN en ${selectedSubtitleLabel}.`,
            CONTENT_W
          )
        : 'No se encontraron paquetes activos EN ALMACEN al momento de generar el reporte.',
      MARGIN_X,
      y + 8
    );
    y += 14;
  } else {
    for (const group of groups) {
      const annotatedRows = annotateClientGroups(group.packages);
      let offset = 0;

      while (offset < annotatedRows.length) {
        const availableRowsHere = Math.floor(
          (BOTTOM_SAFE_Y - (y + ZONE_BANNER_H + COL_HEADER_H)) / ROW_H
        );
        const minRowsNeeded = Math.min(2, Math.ceil((annotatedRows.length - offset) / 2));

        if (availableRowsHere < Math.max(1, minRowsNeeded)) {
          doc.addPage();
          drawContinuationHeader();
        }

        const maxRowsThisPage = Math.max(
          1,
          Math.floor((BOTTOM_SAFE_Y - (y + ZONE_BANNER_H + COL_HEADER_H)) / ROW_H)
        );
        const remaining = annotatedRows.length - offset;
        const chunkCount = Math.min(remaining, maxRowsThisPage * 2);
        const rowsInChunk = Math.ceil(chunkCount / 2);

        const chunk = annotatedRows.slice(offset, offset + chunkCount);
        const leftRows = chunk.slice(0, rowsInChunk);
        const rightRows = chunk.slice(rowsInChunk);

        drawZoneBanner(group, offset > 0);
        const headerY = y;
        drawHalfColumnHeader(LEFT_X, headerY);
        if (rightRows.length > 0) {
          drawHalfColumnHeader(RIGHT_X, headerY);
        }
        y += COL_HEADER_H;

        for (let r = 0; r < leftRows.length; r++) {
          drawCompactRow(leftRows[r], LEFT_X, y + r * ROW_H, r === leftRows.length - 1);
        }
        for (let r = 0; r < rightRows.length; r++) {
          drawCompactRow(rightRows[r], RIGHT_X, y + r * ROW_H, r === rightRows.length - 1);
        }

        y += rowsInChunk * ROW_H;
        offset += chunkCount;

        if (offset < annotatedRows.length) {
          doc.addPage();
          drawContinuationHeader();
        }
      }

      y += 2.6; // Respiro compacto entre zonas
    }
  }

  // --- Sección Final Compacta: Sobrantes / Cambios de Ubicación + Resumen y Firmas ---
  const SURPLUS_ROWS = 5;
  const SURPLUS_ROW_H = 6.2;
  const FINAL_BLOCK_HEIGHT = 6 + 5 + SURPLUS_ROWS * SURPLUS_ROW_H + 23;

  if (y + FINAL_BLOCK_HEIGHT > BOTTOM_SAFE_Y) {
    doc.addPage();
    drawContinuationHeader();
  } else {
    y += 1.5;
  }

  doc.setFillColor(241, 245, 249);
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.32);
  doc.rect(MARGIN_X, y, CONTENT_W, 6, 'FD');
  doc.setFillColor(15, 23, 42);
  doc.rect(MARGIN_X, y, 2, 6, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(0, 0, 0);
  doc.text(
    'BULTOS SOBRANTES, MOVIDOS DE UBICACION O INCIDENCIAS (ANOTAR A MANO)',
    MARGIN_X + 4,
    y + 4.1
  );
  y += 6;

  // Cabecera sobrantes (suma = 196mm)
  const S_COL = {
    idx: MARGIN_X, // 8mm
    wr: MARGIN_X + 8, // 32mm
    loc: MARGIN_X + 40, // 28mm
    cli: MARGIN_X + 68, // 64mm
    obs: MARGIN_X + 132, // 64mm
  };

  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(100, 116, 139);
  doc.setLineWidth(0.22);
  doc.rect(MARGIN_X, y, CONTENT_W, 5, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7);
  doc.setTextColor(15, 23, 42);
  doc.text('#', S_COL.idx + 4, y + 3.5, { align: 'center' });
  doc.text('GUIA WR', S_COL.wr + 1.5, y + 3.5);
  doc.text('UBICACION REAL', S_COL.loc + 1.5, y + 3.5);
  doc.text('CLIENTE / REFERENCIA', S_COL.cli + 1.5, y + 3.5);
  doc.text('OBSERVACION / NOVEDAD', S_COL.obs + 1.5, y + 3.5);
  for (const x of [S_COL.wr, S_COL.loc, S_COL.cli, S_COL.obs]) {
    doc.line(x, y, x, y + 5);
  }
  y += 5;

  for (let r = 1; r <= SURPLUS_ROWS; r++) {
    doc.setDrawColor(148, 163, 184);
    doc.setLineWidth(0.18);
    doc.rect(MARGIN_X, y, CONTENT_W, SURPLUS_ROW_H, 'S');
    for (const x of [S_COL.wr, S_COL.loc, S_COL.cli, S_COL.obs]) {
      doc.line(x, y, x, y + SURPLUS_ROW_H);
    }
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(100, 116, 139);
    doc.text(String(r), S_COL.idx + 4, y + 4.3, { align: 'center' });
    y += SURPLUS_ROW_H;
  }

  y += 3.5;

  // Resumen de cierre + Firmas (compacto 19.5mm)
  doc.setDrawColor(71, 85, 105);
  doc.setLineWidth(0.28);
  doc.setFillColor(255, 255, 255);
  doc.rect(MARGIN_X, y, CONTENT_W, 19.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.8);
  doc.setTextColor(0, 0, 0);
  doc.text(
    `RESUMEN FINAL:   Esperados: ${totalPackages}     |     OK: _________     |     Faltantes: _________     |     Sobrantes: _________`,
    MARGIN_X + 4,
    y + 5.3
  );

  doc.setDrawColor(51, 65, 85);
  doc.setLineWidth(0.25);
  doc.line(MARGIN_X + 14, y + 14, MARGIN_X + 84, y + 14);
  doc.line(MARGIN_X + 112, y + 14, MARGIN_X + 182, y + 14);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.2);
  doc.setTextColor(51, 65, 85);
  doc.text('Firma Responsable del Conteo / Fecha', MARGIN_X + 49, y + 17.5, { align: 'center' });
  doc.text('V°B° Supervisor / Administracion', MARGIN_X + 147, y + 17.5, { align: 'center' });

  // --- Numeración de páginas en pie de página ---
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.2);
    doc.line(MARGIN_X, PAGE_H - 8.5, MARGIN_X + CONTENT_W, PAGE_H - 8.5);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(71, 85, 105);
    doc.text(
      isZoneFiltered
        ? truncateToWidth(
            doc,
            `AMEX COURIER SAC - Inventario Fisico (${selectedTitleTag} - ${dateStr} ${timeStr})`,
            CONTENT_W - 28
          )
        : `AMEX COURIER SAC - Inventario Fisico Manual 2 Col. (${dateStr} ${timeStr})`,
      MARGIN_X,
      PAGE_H - 5.2
    );
    doc.text(`Pagina ${p} de ${totalPages}`, MARGIN_X + CONTENT_W, PAGE_H - 5.2, { align: 'right' });
  }

  const safeZoneSlug =
    selectedZones.length <= 3
      ? selectedZones
          .map((z) => z.replace(/[^A-Z0-9_-]/g, ''))
          .filter(Boolean)
          .join('_')
      : `${selectedZones.length}zonas`;
  const filename = isZoneFiltered
    ? `Inventario_Fisico_AMEX_${safeZoneSlug}_${fileDate}.pdf`
    : `Inventario_Fisico_AMEX_${fileDate}.pdf`;

  return {
    doc,
    filename,
    totalPackages,
    totalZones: groups.length,
  };
}

/**
 * Descarga directamente el PDF de Inventario Físico en el navegador (todo el almacén o una/varias zonas puntuales).
 */
export function downloadPhysicalInventoryPdf(
  paquetes: Paquete[],
  options?: { zoneFilter?: string; zoneFilters?: string[] }
): {
  filename: string;
  totalPackages: number;
  totalZones: number;
} {
  const { doc, filename, totalPackages, totalZones } = buildPhysicalInventoryPdfDocument(
    paquetes,
    options
  );
  doc.save(filename);
  return { filename, totalPackages, totalZones };
}
