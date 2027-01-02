import jsPDF from 'jspdf';
import { Paquete } from '@/types';
import { parseWarehouseLocation } from '@/lib/validations/locations';

export type LocationReportScope = 'selected' | 'filtered' | 'all';

export interface LocationReportGroup {
  key: string;
  label: string;
  category: 'en_almacen' | 'en_ruta' | 'entregado';
  packages: Paquete[];
  totalWeightKg: number;
}

export interface LocationReportSummary {
  totalPackages: number;
  totalWeightKg: number;
  inWarehouseCount: number;
  deliveredCount: number;
  inTransitCount: number;
  singleClientName: string | null;
  groups: LocationReportGroup[];
}

export interface LocationReportOptions {
  scope?: LocationReportScope;
  emittedAt?: Date;
  logoBase64?: string | null;
}

export interface LocationReportResult {
  doc: jsPDF;
  filename: string;
  summary: LocationReportSummary;
  totalPages: number;
}

const WAREHOUSE_PRIORITY_ORDER: readonly string[] = [
  'A1-P1',
  'A1-P2',
  'A1-P3',
  'A1-P4',
  'A2-P1',
  'A2-P2',
  'A2-P3',
  'A2-P4',
  'DSP-Z1',
  'DSP-Z2',
  'DSP-Z3',
  'PAS-Z1',
  'PAS-Z2',
  'CS',
  'OFI',
  'TRANSITO',
];

const DEFAULT_LOGO_PATH = '/images/logo-amex-clean.png';

/**
 * Sanitiza texto para fuentes estándar WinAnsi de jsPDF
 * (preserva letras latinas, tildes y ñ en español).
 */
export function sanitizeLocationPdfText(value: unknown): string {
  return String(value ?? '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/[–—]/g, '-')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[^\x20-\xFF]/g, '')
    .trim();
}

function getPackageCategory(pkg: Paquete): 'en_almacen' | 'en_ruta' | 'entregado' {
  const est = String(pkg.estadoAmex || '').trim().toLowerCase();
  const ubi = String(pkg.ubicacionActual || '').trim().toLowerCase();
  if (est === 'entregado' || ubi === 'entregado') return 'entregado';
  if (est === 'en_ruta' || est === 'enruta') return 'en_ruta';
  return 'en_almacen';
}

function resolveDisplayPosition(pkg: Paquete): string {
  const raw =
    pkg.posicionEstante ||
    (pkg.anaquel && pkg.piso ? `${pkg.anaquel}-${pkg.piso}` : pkg.anaquel || 'OFI');
  return parseWarehouseLocation(raw).posicionEstante;
}

function compareWarehouseLocations(a: string, b: string): number {
  const idxA = WAREHOUSE_PRIORITY_ORDER.indexOf(a);
  const idxB = WAREHOUSE_PRIORITY_ORDER.indexOf(b);
  if (idxA !== -1 && idxB !== -1) return idxA - idxB;
  if (idxA !== -1) return -1;
  if (idxB !== -1) return 1;
  return a.localeCompare(b, 'es', { numeric: true, sensitivity: 'base' });
}

function sortPackagesInsideGroup(list: Paquete[]): Paquete[] {
  return [...list].sort((a, b) => {
    const cliA = (a.nombreConsignatario || '').trim().toUpperCase();
    const cliB = (b.nombreConsignatario || '').trim().toUpperCase();
    const cliCmp = cliA.localeCompare(cliB, 'es');
    if (cliCmp !== 0) return cliCmp;
    return (a.numeroReciboBodega || '').localeCompare(b.numeroReciboBodega || '', 'es', {
      numeric: true,
    });
  });
}

function normalizeClientKey(value?: string | null): string {
  return sanitizeLocationPdfText(value || '')
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Agrupa los paquetes por ubicación física (primero en almacén, luego en ruta y al final entregados)
 * y calcula el resumen ejecutivo para cabecera y banda de KPIs.
 */
export function buildLocationReportSummary(paquetes: Paquete[]): LocationReportSummary {
  const buckets = new Map<string, { label: string; category: 'en_almacen' | 'en_ruta' | 'entregado'; items: Paquete[] }>();

  let totalWeightKg = 0;
  let inWarehouseCount = 0;
  let deliveredCount = 0;
  let inTransitCount = 0;

  const clientSet = new Set<string>();
  let firstClientLabel = '';

  for (const pkg of paquetes) {
    const cat = getPackageCategory(pkg);
    const weight = Number(pkg.pesoKg);
    if (!Number.isNaN(weight) && weight > 0) {
      totalWeightKg += weight;
    }

    const clientKey = normalizeClientKey(pkg.nombreConsignatario);
    if (clientKey) {
      clientSet.add(clientKey);
      if (!firstClientLabel) firstClientLabel = clientKey;
    }

    if (cat === 'entregado') {
      deliveredCount++;
      const key = '__ENTREGADO__';
      const bucket = buckets.get(key) || { label: 'ENTREGADO', category: 'entregado', items: [] };
      bucket.items.push(pkg);
      buckets.set(key, bucket);
    } else if (cat === 'en_ruta') {
      inTransitCount++;
      const key = '__EN_RUTA__';
      const bucket = buckets.get(key) || { label: 'EN RUTA', category: 'en_ruta', items: [] };
      bucket.items.push(pkg);
      buckets.set(key, bucket);
    } else {
      inWarehouseCount++;
      const pos = resolveDisplayPosition(pkg);
      const bucket = buckets.get(pos) || { label: pos, category: 'en_almacen', items: [] };
      bucket.items.push(pkg);
      buckets.set(pos, bucket);
    }
  }

  const categoryOrder = { en_almacen: 0, en_ruta: 1, entregado: 2 };
  const groups: LocationReportGroup[] = Array.from(buckets.entries())
    .sort(([, a], [, b]) => {
      if (categoryOrder[a.category] !== categoryOrder[b.category]) {
        return categoryOrder[a.category] - categoryOrder[b.category];
      }
      return compareWarehouseLocations(a.label, b.label);
    })
    .map(([key, bucket]) => {
      const sorted = sortPackagesInsideGroup(bucket.items);
      const weightSum = sorted.reduce((acc, p) => {
        const w = Number(p.pesoKg);
        return acc + (!Number.isNaN(w) && w > 0 ? w : 0);
      }, 0);
      return {
        key,
        label: bucket.label,
        category: bucket.category,
        packages: sorted,
        totalWeightKg: Number(weightSum.toFixed(2)),
      };
    });

  return {
    totalPackages: paquetes.length,
    totalWeightKg: Number(totalWeightKg.toFixed(2)),
    inWarehouseCount,
    deliveredCount,
    inTransitCount,
    singleClientName: clientSet.size === 1 && firstClientLabel ? firstClientLabel : null,
    groups,
  };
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

function formatRegisteredDate(raw?: string | null): string {
  if (!raw) return '-';
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return sanitizeLocationPdfText(raw).slice(0, 16) || '-';
  const datePart = new Intl.DateTimeFormat('es-PE', {
    timeZone: 'America/Lima',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(parsed);
  const timePart = new Intl.DateTimeFormat('es-PE', {
    timeZone: 'America/Lima',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(parsed);
  return `${datePart} ${timePart}`;
}

function slugifyFilenameSegment(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 38);
}

/**
 * Construye un nombre de archivo inteligente según cliente único o alcance.
 */
export function buildLocationReportFilename(
  summary: LocationReportSummary,
  scope: LocationReportScope = 'filtered',
  emittedAt: Date = new Date()
): string {
  const { fileDate } = formatLimaDateTime(emittedAt);
  const countToken = `${summary.totalPackages}b`;

  if (summary.singleClientName) {
    const cleanClient = slugifyFilenameSegment(summary.singleClientName);
    if (cleanClient) {
      return `Reporte_Ubicacion_${cleanClient}_${countToken}_${fileDate}.pdf`;
    }
  }

  const scopeMap: Record<LocationReportScope, string> = {
    selected: 'Seleccion',
    filtered: 'Vista',
    all: 'Todo',
  };
  return `Reporte_Ubicacion_${scopeMap[scope]}_${countToken}_${fileDate}.pdf`;
}

function truncateToWidth(doc: jsPDF, text: string, maxWidthMm: number): string {
  const clean = sanitizeLocationPdfText(text);
  if (!clean) return '-';
  if (doc.getTextWidth(clean) <= maxWidthMm) return clean;
  let cut = clean;
  while (cut.length > 1 && doc.getTextWidth(`${cut}...`) > maxWidthMm) {
    cut = cut.slice(0, -1);
  }
  return `${cut.trimEnd()}...`;
}

interface PillPalette {
  bg: [number, number, number];
  text: [number, number, number];
  border: [number, number, number];
}

function getZonePalette(zoneLabel: string, category: 'en_almacen' | 'en_ruta' | 'entregado'): PillPalette {
  if (category === 'entregado') {
    return { bg: [240, 253, 244], text: [21, 128, 61], border: [187, 247, 208] };
  }
  if (category === 'en_ruta') {
    return { bg: [255, 247, 237], text: [194, 65, 12], border: [254, 215, 170] };
  }
  if (zoneLabel.startsWith('DSP')) {
    return { bg: [253, 242, 248], text: [157, 23, 77], border: [251, 207, 232] };
  }
  if (zoneLabel.startsWith('OFI')) {
    return { bg: [239, 246, 255], text: [29, 78, 216], border: [191, 219, 254] };
  }
  if (zoneLabel.startsWith('A1') || zoneLabel.startsWith('A2') || zoneLabel.startsWith('A3')) {
    return { bg: [240, 253, 244], text: [21, 128, 61], border: [187, 247, 208] };
  }
  if (zoneLabel.startsWith('PAS') || zoneLabel.startsWith('CS')) {
    return { bg: [245, 243, 255], text: [109, 40, 217], border: [221, 214, 254] };
  }
  if (zoneLabel.startsWith('REC') || zoneLabel.startsWith('TRANSITO')) {
    return { bg: [255, 251, 235], text: [180, 83, 9], border: [253, 230, 138] };
  }
  return { bg: [241, 245, 249], text: [51, 65, 85], border: [203, 213, 225] };
}

function getBoxTypePalette(rawType: string): PillPalette {
  const upper = rawType.toUpperCase();
  if (upper.includes('SOBRE')) {
    return { bg: [224, 231, 255], text: [55, 48, 163], border: [199, 210, 254] };
  }
  if (upper.includes('BOLSA')) {
    return { bg: [236, 253, 245], text: [6, 95, 70], border: [167, 243, 208] };
  }
  if (upper.includes('SACA')) {
    return { bg: [243, 232, 255], text: [107, 33, 168], border: [233, 213, 255] };
  }
  return { bg: [254, 243, 199], text: [146, 64, 14], border: [253, 230, 138] };
}

function getStatusDisplay(pkg: Paquete): { label: string; palette: PillPalette } {
  const cat = getPackageCategory(pkg);
  if (cat === 'entregado') {
    return {
      label: 'ENTREGADO',
      palette: { bg: [240, 253, 244], text: [21, 128, 61], border: [187, 247, 208] },
    };
  }
  if (cat === 'en_ruta') {
    return {
      label: 'EN RUTA',
      palette: { bg: [255, 247, 237], text: [194, 65, 12], border: [254, 215, 170] },
    };
  }
  return {
    label: 'EN ALMACÉN',
    palette: { bg: [250, 245, 255], text: [126, 34, 206], border: [233, 213, 255] },
  };
}

function drawRoundedPill(
  doc: jsPDF,
  x: number,
  y: number,
  w: number,
  h: number,
  label: string,
  palette: PillPalette,
  fontSize: number
) {
  doc.setFillColor(...palette.bg);
  doc.setDrawColor(...palette.border);
  doc.setLineWidth(0.22);
  doc.roundedRect(x, y, w, h, 1.1, 1.1, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(fontSize);
  doc.setTextColor(...palette.text);
  doc.text(label, x + w / 2, y + h / 2 + fontSize * 0.125, { align: 'center' });
}

function drawBrandLogo(
  doc: jsPDF,
  logoBase64: string | null | undefined,
  x: number,
  y: number,
  maxW: number,
  maxH: number
): number {
  if (logoBase64) {
    try {
      const props = doc.getImageProperties(logoBase64);
      const ratio = props.width > 0 && props.height > 0 ? props.width / props.height : 4.2;
      let drawH = maxH;
      let drawW = drawH * ratio;
      if (drawW > maxW) {
        drawW = maxW;
        drawH = drawW / ratio;
      }
      const offsetY = y + (maxH - drawH) / 2;
      doc.addImage(logoBase64, 'PNG', x, offsetY, drawW, drawH, undefined, 'FAST');
      return drawW;
    } catch {
      // Fallback limpio a tipografía corporativa
    }
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(245, 158, 11);
  doc.text('AMEX COURIER', x, y + maxH * 0.68);
  return 40;
}

/**
 * Carga el logo oficial de AMEX Courier como Data URL en entorno de navegador.
 */
async function loadOfficialLogoBase64(logoPath: string = DEFAULT_LOGO_PATH): Promise<string | null> {
  if (typeof window === 'undefined' || typeof fetch === 'undefined') return null;
  try {
    const res = await fetch(logoPath);
    if (!res.ok) return null;
    const blob = await res.blob();
    return await new Promise<string | null>((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

/**
 * Construye el documento jsPDF A4 Vertical (Portrait) corporativo a color
 * con resumen de ubicaciones, agrupación por ubicación y paginación automática sin límite de 100 filas.
 */
export function buildLocationReportPdfDocument(
  paquetes: Paquete[],
  options: LocationReportOptions = {}
): LocationReportResult {
  const scope: LocationReportScope = options.scope || 'filtered';
  const emittedAt = options.emittedAt || new Date();
  const { dateStr, timeStr } = formatLimaDateTime(emittedAt);
  const summary = buildLocationReportSummary(paquetes);
  const filename = buildLocationReportFilename(summary, scope, emittedAt);

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const PAGE_W = 210;
  const PAGE_H = 297;
  const MARGIN_X = 7;
  const CONTENT_W = PAGE_W - MARGIN_X * 2; // 196 mm
  const FOOTER_Y = PAGE_H - 9;
  const SAFE_BOTTOM_Y = PAGE_H - 12.5;

  // 9 columnas optimizadas para 196 mm totales en A4 Vertical (sin truncar WR, Tracking ni Fecha)
  const COL = {
    idx: { x: MARGIN_X, w: 7 },
    cliente: { x: MARGIN_X + 7, w: 43 },
    wr: { x: MARGIN_X + 50, w: 21.5 },
    tracking: { x: MARGIN_X + 71.5, w: 36.5 },
    tipo: { x: MARGIN_X + 108, w: 14.5 },
    peso: { x: MARGIN_X + 122.5, w: 13.5 },
    ubicacion: { x: MARGIN_X + 136, w: 17 },
    estado: { x: MARGIN_X + 153, w: 21 },
    registrado: { x: MARGIN_X + 174, w: 22 },
  };

  const TABLE_HEADER_H = 6.8;
  const GROUP_BANNER_H = 6.4;
  const ROW_H = 6.3;

  const drawMainHeader = (): number => {
    const headerH = 20;
    // Fondo azul marino AMEX (2 franjas sutiles simulando gradiente ejecutivo)
    doc.setFillColor(15, 23, 42);
    doc.rect(0, 0, PAGE_W, headerH, 'F');
    doc.setFillColor(30, 58, 138);
    doc.rect(PAGE_W * 0.44, 0, PAGE_W * 0.56, headerH, 'F');
    doc.setFillColor(245, 158, 11);
    doc.rect(0, headerH - 1, PAGE_W, 1, 'F');

    // Logo oficial AMEX
    const logoW = drawBrandLogo(doc, options.logoBase64, MARGIN_X, 3.6, 35, 11.8);

    // Separador vertical fino
    const textX = MARGIN_X + logoW + 4.2;
    doc.setDrawColor(71, 85, 105);
    doc.setLineWidth(0.28);
    doc.line(textX - 2.1, 4.2, textX - 2.1, headerH - 4.2);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.2);
    doc.setTextColor(255, 255, 255);
    doc.text('REPORTE DE BULTOS Y UBICACIÓN', textX, 8.8);

    const subtitleMaxW = Math.max(48, PAGE_W - MARGIN_X - textX - 48);
    const subtitle = summary.singleClientName
      ? `Almacén Central Lince  |  Cliente: ${truncateToWidth(doc, summary.singleClientName, subtitleMaxW - 36)}`
      : `Almacén Central Lince  |  Alcance: ${
          scope === 'selected' ? 'Selección manual' : scope === 'all' ? 'Inventario completo' : 'Vista filtrada'
        }`;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.1);
    doc.setTextColor(191, 219, 254);
    doc.text(truncateToWidth(doc, subtitle, subtitleMaxW), textX, 13.8);

    // Derecha: fecha y badge resumen
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.6);
    doc.setTextColor(203, 213, 225);
    doc.text(`Generado: ${dateStr} ${timeStr} (Lima)`, PAGE_W - MARGIN_X, 7.2, { align: 'right' });

    const badgeText = `${summary.totalPackages} ${summary.totalPackages === 1 ? 'BULTO' : 'BULTOS'}  |  ${summary.totalWeightKg.toFixed(2)} kg`;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.3);
    const badgeW = Math.max(38, doc.getTextWidth(badgeText) + 7.2);
    const badgeX = PAGE_W - MARGIN_X - badgeW;
    doc.setFillColor(37, 99, 235);
    doc.roundedRect(badgeX, 9.6, badgeW, 6.2, 1.3, 1.3, 'F');
    doc.setTextColor(255, 255, 255);
    doc.text(badgeText, badgeX + badgeW / 2, 13.65, { align: 'center' });

    return headerH + 3.2;
  };

  const drawContinuationHeader = (): number => {
    const h = 11;
    doc.setFillColor(15, 23, 42);
    doc.rect(0, 0, PAGE_W, h, 'F');
    doc.setFillColor(245, 158, 11);
    doc.rect(0, h - 0.75, PAGE_W, 0.75, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    doc.setTextColor(245, 158, 11);
    doc.text('AMEX COURIER', MARGIN_X, 6.8);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(226, 232, 240);
    const label = summary.singleClientName
      ? `Reporte de Ubicación - ${truncateToWidth(doc, summary.singleClientName, 86)} (cont.)`
      : 'Reporte de Bultos y Ubicación (cont.)';
    doc.text(label, MARGIN_X + 25, 6.8);

    doc.setTextColor(148, 163, 184);
    doc.setFontSize(6.6);
    doc.text(`Generado: ${dateStr} ${timeStr}`, PAGE_W - MARGIN_X, 6.8, { align: 'right' });
    return h + 3;
  };

  const drawSummaryStrip = (startY: number): number => {
    // Línea 1: 4 tarjetas KPI compactas (En almacén, Entregados, En ruta, Zonas)
    const kpiGap = 2.6;
    const kpiW = (CONTENT_W - kpiGap * 3) / 4; // ~47.05 mm
    const kpiH = 10.4;

    const kpis = [
      {
        title: 'EN ALMACÉN',
        value: `${summary.inWarehouseCount} ${summary.inWarehouseCount === 1 ? 'bulto' : 'bultos'}`,
        bg: [250, 245, 255] as [number, number, number],
        border: [216, 180, 254] as [number, number, number],
        accent: [126, 34, 206] as [number, number, number],
      },
      {
        title: 'ENTREGADOS',
        value: `${summary.deliveredCount} ${summary.deliveredCount === 1 ? 'bulto' : 'bultos'}`,
        bg: [240, 253, 244] as [number, number, number],
        border: [134, 239, 172] as [number, number, number],
        accent: [21, 128, 61] as [number, number, number],
      },
      {
        title: 'EN RUTA',
        value: `${summary.inTransitCount} ${summary.inTransitCount === 1 ? 'bulto' : 'bultos'}`,
        bg: [255, 247, 237] as [number, number, number],
        border: [253, 186, 116] as [number, number, number],
        accent: [194, 65, 12] as [number, number, number],
      },
      {
        title: 'UBICACIONES / PESO',
        value: `${summary.groups.length} ${summary.groups.length === 1 ? 'grupo' : 'grupos'} • ${summary.totalWeightKg.toFixed(2)} kg`,
        bg: [239, 246, 255] as [number, number, number],
        border: [147, 197, 253] as [number, number, number],
        accent: [29, 78, 216] as [number, number, number],
      },
    ];

    kpis.forEach((k, idx) => {
      const x = MARGIN_X + idx * (kpiW + kpiGap);
      doc.setFillColor(...k.bg);
      doc.setDrawColor(...k.border);
      doc.setLineWidth(0.26);
      doc.roundedRect(x, startY, kpiW, kpiH, 1.3, 1.3, 'FD');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(5.9);
      doc.setTextColor(...k.accent);
      doc.text(k.title, x + 2.6, startY + 3.7);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(idx === 3 ? 7.6 : 8.4);
      doc.setTextColor(15, 23, 42);
      doc.text(truncateToWidth(doc, k.value, kpiW - 4.5), x + 2.6, startY + 8.3);
    });

    let cursorY = startY + kpiH + 2.4;

    // Línea 2: Chips de conteo por ubicación (con salto de línea automático)
    if (summary.groups.length > 0) {
      let chipX = MARGIN_X;
      const chipH = 5;
      const chipGapX = 1.8;
      const chipGapY = 1.4;
      const maxX = PAGE_W - MARGIN_X;

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.1);
      doc.setTextColor(71, 85, 105);
      doc.text('RESUMEN:', chipX, cursorY + 3.4);
      chipX += doc.getTextWidth('RESUMEN:') + 2.2;

      for (const g of summary.groups) {
        const chipLabel = `${g.label}: ${g.packages.length}`;
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(6.1);
        const chipW = doc.getTextWidth(chipLabel) + 4.4;
        if (chipX + chipW > maxX) {
          chipX = MARGIN_X;
          cursorY += chipH + chipGapY;
        }
        const pal = getZonePalette(g.label, g.category);
        drawRoundedPill(doc, chipX, cursorY, chipW, chipH, chipLabel, pal, 6.1);
        chipX += chipW + chipGapX;
      }
      cursorY += chipH + 2.6;
    }

    return cursorY;
  };

  const drawTableHeader = (y: number): number => {
    doc.setFillColor(241, 245, 249);
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.25);
    doc.rect(MARGIN_X, y, CONTENT_W, TABLE_HEADER_H, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(5.9);
    doc.setTextColor(51, 65, 85);
    const ty = y + 4.4;

    doc.text('#', COL.idx.x + COL.idx.w / 2, ty, { align: 'center' });
    doc.text('CLIENTE / CONSIGNATARIO', COL.cliente.x + 1.4, ty);
    doc.text('GUÍA WR', COL.wr.x + 1.2, ty);
    doc.text('TRACKING', COL.tracking.x + 1.2, ty);
    doc.text('TIPO', COL.tipo.x + COL.tipo.w / 2, ty, { align: 'center' });
    doc.text('PESO', COL.peso.x + COL.peso.w - 1.4, ty, { align: 'right' });
    doc.text('UBIC.', COL.ubicacion.x + COL.ubicacion.w / 2, ty, { align: 'center' });
    doc.text('ESTADO', COL.estado.x + COL.estado.w / 2, ty, { align: 'center' });
    doc.text('REGISTRADO', COL.registrado.x + 1.2, ty);

    return y + TABLE_HEADER_H;
  };

  const drawGroupBanner = (group: LocationReportGroup, y: number, continued = false): number => {
    const pal = getZonePalette(group.label, group.category);
    doc.setFillColor(...pal.bg);
    doc.setDrawColor(...pal.border);
    doc.setLineWidth(0.25);
    doc.rect(MARGIN_X, y, CONTENT_W, GROUP_BANNER_H, 'FD');

    // Acento izquierdo grueso
    doc.setFillColor(...pal.text);
    doc.rect(MARGIN_X, y, 2, GROUP_BANNER_H, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.6);
    doc.setTextColor(...pal.text);
    const titlePrefix =
      group.category === 'entregado' || group.category === 'en_ruta'
        ? 'ESTADO: '
        : 'UBICACIÓN: ';
    const label = continued ? `${titlePrefix}${group.label} (continuación)` : `${titlePrefix}${group.label}`;
    doc.text(label, MARGIN_X + 4.2, y + 4.25);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.9);
    doc.setTextColor(30, 41, 59);
    const rightInfo = `${group.packages.length} ${group.packages.length === 1 ? 'bulto' : 'bultos'}  •  ${group.totalWeightKg.toFixed(2)} kg`;
    doc.text(rightInfo, PAGE_W - MARGIN_X - 2.4, y + 4.25, { align: 'right' });

    return y + GROUP_BANNER_H;
  };

  const drawDataRow = (pkg: Paquete, globalIndex: number, rowIndexInGroup: number, y: number): number => {
    // Alternado suave de filas
    doc.setFillColor(
      rowIndexInGroup % 2 === 0 ? 255 : 248,
      rowIndexInGroup % 2 === 0 ? 255 : 250,
      rowIndexInGroup % 2 === 0 ? 255 : 252
    );
    doc.rect(MARGIN_X, y, CONTENT_W, ROW_H, 'F');

    // Borde inferior fino
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.16);
    doc.line(MARGIN_X, y + ROW_H, MARGIN_X + CONTENT_W, y + ROW_H);

    const textY = y + 4.05;

    // 1. #
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.1);
    doc.setTextColor(100, 116, 139);
    doc.text(String(globalIndex), COL.idx.x + COL.idx.w / 2, textY, { align: 'center' });

    // 2. Cliente
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.3);
    doc.setTextColor(15, 23, 42);
    const cliente = truncateToWidth(doc, pkg.nombreConsignatario || 'CLIENTE AMEX', COL.cliente.w - 2.4);
    doc.text(cliente, COL.cliente.x + 1.4, textY);

    // 3. Guía WR
    doc.setFont('courier', 'bold');
    doc.setFontSize(6.7);
    doc.setTextColor(30, 58, 138);
    const wr = truncateToWidth(doc, pkg.numeroReciboBodega || 'S/N', COL.wr.w - 1.8);
    doc.text(wr, COL.wr.x + 1.2, textY);

    // 4. Tracking
    doc.setFont('courier', 'normal');
    doc.setFontSize(5.9);
    doc.setTextColor(51, 65, 85);
    const tracking = truncateToWidth(doc, pkg.tracking || '-', COL.tracking.w - 1.8);
    doc.text(tracking, COL.tracking.x + 1.2, textY);

    // 5. Tipo de Caja (píldora)
    const rawTipo = sanitizeLocationPdfText(pkg.tipoEmpaque || 'CAJA').toUpperCase() || 'CAJA';
    const tipoLabel = rawTipo.length > 8 ? `${rawTipo.slice(0, 7)}.` : rawTipo;
    const tipoPal = getBoxTypePalette(rawTipo);
    drawRoundedPill(doc, COL.tipo.x + 1, y + 1.15, COL.tipo.w - 2, 4, tipoLabel, tipoPal, 5.4);

    // 6. Peso
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.3);
    doc.setTextColor(15, 23, 42);
    const pesoNum = Number(pkg.pesoKg);
    const pesoStr = !Number.isNaN(pesoNum) && pesoNum > 0 ? `${pesoNum.toFixed(2)} kg` : '-';
    doc.text(pesoStr, COL.peso.x + COL.peso.w - 1.4, textY, { align: 'right' });

    // 7. Ubicación (píldora)
    const cat = getPackageCategory(pkg);
    const posLabel = cat === 'entregado' ? 'Entregado' : resolveDisplayPosition(pkg);
    const locPal = getZonePalette(posLabel, cat);
    drawRoundedPill(
      doc,
      COL.ubicacion.x + 1,
      y + 1.15,
      COL.ubicacion.w - 2,
      4,
      truncateToWidth(doc, posLabel, COL.ubicacion.w - 3.2),
      locPal,
      5.4
    );

    // 8. Estado AMEX (píldora)
    const status = getStatusDisplay(pkg);
    drawRoundedPill(doc, COL.estado.x + 1, y + 1.15, COL.estado.w - 2, 4, status.label, status.palette, 5.2);

    // 9. Registrado
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(5.8);
    doc.setTextColor(71, 85, 105);
    const regStr = formatRegisteredDate(pkg.creadoEn);
    doc.text(truncateToWidth(doc, regStr, COL.registrado.w - 1.6), COL.registrado.x + 1.2, textY);

    return y + ROW_H;
  };

  // --- Renderizado Principal ---
  let y = drawMainHeader();
  y = drawSummaryStrip(y);

  if (summary.groups.length === 0) {
    y = drawTableHeader(y);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(100, 116, 139);
    doc.text('No hay bultos disponibles para generar el reporte.', MARGIN_X + 3, y + 9);
  } else {
    y = drawTableHeader(y);
    let globalIndex = 0;

    for (let gIdx = 0; gIdx < summary.groups.length; gIdx++) {
      const group = summary.groups[gIdx];

      // Si no cabe el banner + al menos 1 fila, saltar de página
      if (y + GROUP_BANNER_H + ROW_H > SAFE_BOTTOM_Y) {
        doc.addPage('a4', 'portrait');
        y = drawContinuationHeader();
        y = drawTableHeader(y);
      }

      y = drawGroupBanner(group, y, false);

      for (let i = 0; i < group.packages.length; i++) {
        if (y + ROW_H > SAFE_BOTTOM_Y) {
          doc.addPage('a4', 'portrait');
          y = drawContinuationHeader();
          y = drawTableHeader(y);
          y = drawGroupBanner(group, y, true);
        }
        globalIndex++;
        y = drawDataRow(group.packages[i], globalIndex, i, y);
      }

      // Respiro sutil entre grupos
      if (gIdx < summary.groups.length - 1) {
        y += 2;
      }
    }
  }

  // --- Pie de página corporativo en todas las páginas ---
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.22);
    doc.line(MARGIN_X, FOOTER_Y - 1.5, PAGE_W - MARGIN_X, FOOTER_Y - 1.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.6);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `Sistema AMEX Courier  •  Reporte de Bultos y Ubicación (${summary.totalPackages} bultos, ${summary.totalWeightKg.toFixed(2)} kg)`,
      MARGIN_X,
      FOOTER_Y + 2.4
    );

    doc.setFont('helvetica', 'bold');
    doc.text(`Página ${p} de ${totalPages}`, PAGE_W - MARGIN_X, FOOTER_Y + 2.4, {
      align: 'right',
    });
  }

  return {
    doc,
    filename,
    summary,
    totalPages,
  };
}

/**
 * Descarga directamente en el navegador el PDF A4 Vertical de ubicación de bultos.
 */
export async function downloadLocationReportPdf(
  paquetes: Paquete[],
  options: Omit<LocationReportOptions, 'logoBase64'> = {}
): Promise<{
  success: boolean;
  count: number;
  pages: number;
  filename?: string;
  error?: string;
}> {
  if (!paquetes || paquetes.length === 0) {
    return {
      success: false,
      count: 0,
      pages: 0,
      error: 'No hay paquetes disponibles en la selección o vista actual para descargar el PDF.',
    };
  }

  try {
    const logoBase64 = await loadOfficialLogoBase64();
    const result = buildLocationReportPdfDocument(paquetes, {
      ...options,
      logoBase64,
    });
    result.doc.save(result.filename);
    return {
      success: true,
      count: result.summary.totalPackages,
      pages: result.totalPages,
      filename: result.filename,
    };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Error desconocido al generar PDF.';
    console.error('Error al generar Reporte PDF de ubicación:', err);
    return {
      success: false,
      count: 0,
      pages: 0,
      error: message,
    };
  }
}
