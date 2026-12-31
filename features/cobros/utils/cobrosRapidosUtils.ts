import writeXlsxFile, { type SheetData } from 'write-excel-file/browser';
import { parseMoneyOrZero, roundMoney } from '@/lib/utils/money';
import { extractAndNormalizeWrsFromCell, cleanTrackingValue } from '../services/wr-matching';

export interface QuickCobroRow {
  id: string;
  wr: string;
  /** Nombre efectivo mostrado en la columna CONSIGNATARIO (puede ser Cuenta Portal si está agrupado) */
  consignatario: string;
  /** Nombre literal original proveniente de TIB */
  consignatarioTib: string;
  /** Cuenta Portal asociada si existe */
  cuentaPortal?: string;
  peso: number | null;
  precio: number | null;
  tracking: string;
  tipo: string;
  encontrado: boolean;
  /** Tarifa $/kg aplicada recientemente (solo referencia visual) */
  tarifaAplicada?: number;
}

export interface ParsedQuickWrsResult {
  wrs: string[];
  totalTokens: number;
  duplicatesRemoved: number;
  normalizedCount: number;
}

export interface QuickCobroTotals {
  count: number;
  encontrados: number;
  noEncontrados: number;
  pesoTotal: number;
  precioTotal: number;
}

/**
 * Extrae, normaliza y deduplica códigos WR pegados en texto libre, por línea o desde Excel.
 * Soporta códigos cortos sin prefijo (ej. "453115" -> "WR000453115").
 */
export function parseQuickCobroWrs(rawText: string): ParsedQuickWrsResult {
  const input = String(rawText || '').trim();
  if (!input) {
    return { wrs: [], totalTokens: 0, duplicatesRemoved: 0, normalizedCount: 0 };
  }

  const extracted = extractAndNormalizeWrsFromCell(input);
  const seen = new Set<string>();
  const wrs: string[] = [];

  for (const token of extracted.wrs) {
    const clean = token.trim().toUpperCase();
    if (!clean) continue;
    if (seen.has(clean)) continue;
    seen.add(clean);
    wrs.push(clean);
  }

  return {
    wrs,
    totalTokens: extracted.wrs.length,
    duplicatesRemoved: Math.max(0, extracted.wrs.length - wrs.length),
    normalizedCount: extracted.normalizedItems.length,
  };
}

/**
 * Devuelve el nombre efectivo de cliente según si está activa la agrupación por Cuenta Portal.
 */
export function resolveEffectiveConsignatario(
  row: Pick<QuickCobroRow, 'consignatario' | 'consignatarioTib' | 'cuentaPortal'>,
  groupByPortal: boolean
): string {
  if (groupByPortal && row.cuentaPortal) {
    return row.cuentaPortal;
  }
  return row.consignatario || row.consignatarioTib || 'SIN NOMBRE';
}

/**
 * Ordena las filas por cliente efectivo (A-Z) y luego por WR ascendente,
 * manteniendo 1 fila independiente por WR (sin celdas combinadas).
 */
export function sortAndGroupQuickCobroRows(
  rows: ReadonlyArray<QuickCobroRow>,
  groupByPortal: boolean
): QuickCobroRow[] {
  return [...rows]
    .map((r) => ({
      ...r,
      consignatario: groupByPortal && r.cuentaPortal ? r.cuentaPortal : (r.consignatarioTib || r.consignatario),
    }))
    .sort((a, b) => {
      const cliA = (a.consignatario || '').trim().toUpperCase();
      const cliB = (b.consignatario || '').trim().toUpperCase();
      if (!cliA && cliB) return 1;
      if (cliA && !cliB) return -1;
      const cmpCli = cliA.localeCompare(cliB, 'es', { sensitivity: 'base' });
      if (cmpCli !== 0) return cmpCli;
      return (a.wr || '').localeCompare(b.wr || '', 'es', { numeric: true, sensitivity: 'base' });
    });
}

/**
 * Calcula los totales de bultos, peso (kg) y monto ($).
 */
export function calculateQuickCobroTotals(rows: ReadonlyArray<QuickCobroRow>): QuickCobroTotals {
  let pesoTotal = 0;
  let precioTotal = 0;
  let encontrados = 0;

  for (const r of rows) {
    if (r.encontrado) encontrados++;
    if (typeof r.peso === 'number' && Number.isFinite(r.peso)) {
      pesoTotal += r.peso;
    }
    if (typeof r.precio === 'number' && Number.isFinite(r.precio)) {
      precioTotal += r.precio;
    }
  }

  return {
    count: rows.length,
    encontrados,
    noEncontrados: rows.length - encontrados,
    pesoTotal: roundMoney(pesoTotal),
    precioTotal: roundMoney(precioTotal),
  };
}

/**
 * Aplica una tarifa fija $/kg a todas las filas o solo a las que no tienen precio asignado.
 */
export function applyTarifaPerKg(
  rows: ReadonlyArray<QuickCobroRow>,
  tarifaPerKg: number,
  options?: { onlyMissing?: boolean }
): QuickCobroRow[] {
  const rate = parseMoneyOrZero(tarifaPerKg);
  if (rate <= 0) return [...rows];
  const onlyMissing = Boolean(options?.onlyMissing);

  return rows.map((r) => {
    if (onlyMissing && r.precio !== null && r.precio > 0) return r;
    if (r.peso === null || !Number.isFinite(r.peso) || r.peso <= 0) return r;
    return {
      ...r,
      precio: roundMoney(r.peso * rate),
      tarifaAplicada: rate,
    };
  });
}

/**
 * Aplica la tarifa personalizada de cada cliente usando el resolver de Cobros.
 */
export function applyClientTarifas(
  rows: ReadonlyArray<QuickCobroRow>,
  getTarifaCliente: (clienteNombre: string) => { tarifa: number; personalizada: boolean }
): QuickCobroRow[] {
  return rows.map((r) => {
    if (r.peso === null || !Number.isFinite(r.peso) || r.peso <= 0) return r;
    const targetName = r.consignatario || r.consignatarioTib;
    if (!targetName) return r;
    const info = getTarifaCliente(targetName);
    const rate = parseMoneyOrZero(info?.tarifa);
    if (rate <= 0) return r;
    return {
      ...r,
      precio: roundMoney(r.peso * rate),
      tarifaAplicada: rate,
    };
  });
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatNum(value: number | null | undefined): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '';
  return value.toFixed(2);
}

/**
 * Construye el texto TSV (5 columnas exactas + TOTAL) para pegar directamente en Excel / Sheets.
 */
export function buildQuickCobroTsv(rows: ReadonlyArray<QuickCobroRow>): string {
  const totals = calculateQuickCobroTotals(rows);
  const lines: string[] = ['CONSIGNATARIO\tPESO\tPRECIO $\twr\tTRACKING'];

  for (const r of rows) {
    lines.push(
      [
        (r.consignatario || '').replace(/\t|\r|\n/g, ' ').trim(),
        formatNum(r.peso),
        formatNum(r.precio),
        (r.wr || '').replace(/\t|\r|\n/g, ' ').trim(),
        cleanTrackingValue(r.tracking || '').replace(/\t|\r|\n/g, ' ').trim(),
      ].join('\t')
    );
  }

  lines.push(['TOTAL', formatNum(totals.pesoTotal), formatNum(totals.precioTotal), '', ''].join('\t'));
  return lines.join('\n');
}

/**
 * Construye tabla HTML estilizada (5 columnas exactas + TOTAL) con paleta pastel AMEX
 * para pegado enriquecido en Excel (mantiene 1 celda por fila para no romper filtros/orden).
 */
export function buildQuickCobroHtmlTable(rows: ReadonlyArray<QuickCobroRow>): string {
  const totals = calculateQuickCobroTotals(rows);
  const thStyle =
    'background:#335CA8;color:#ffffff;font-weight:bold;border:1px solid #1e3a8a;padding:6px 10px;text-align:center;font-family:Calibri,Arial,sans-serif;font-size:11pt;';
  const tdBase =
    'border:1px solid #64748b;padding:5px 8px;font-family:Calibri,Arial,sans-serif;font-size:10.5pt;color:#0f172a;';
  const tdTotal =
    'background:#ffffff;color:#0f172a;font-weight:bold;border:1px solid #1e3a8a;border-top:2px solid #1e3a8a;border-bottom:2px solid #1e3a8a;padding:6px 10px;font-family:Calibri,Arial,sans-serif;font-size:11pt;';

  const bodyRows = rows
    .map((r) => {
      return (
        `<tr>` +
        `<td style="${tdBase}background:#e7f0dc;text-align:left;font-weight:600;">${escapeHtml(r.consignatario || '')}</td>` +
        `<td style="${tdBase}background:#e0e9f8;text-align:right;mso-number-format:'0.00';">${formatNum(r.peso)}</td>` +
        `<td style="${tdBase}background:#cde8fb;text-align:right;mso-number-format:'&quot;$&quot; #,##0.00';">${formatNum(r.precio)}</td>` +
        `<td style="${tdBase}background:#e7f0dc;text-align:center;font-family:Consolas,monospace;">${escapeHtml(r.wr || '')}</td>` +
        `<td style="${tdBase}background:#e0e9f8;text-align:left;font-family:Consolas,monospace;">${escapeHtml(cleanTrackingValue(r.tracking || ''))}</td>` +
        `</tr>`
      );
    })
    .join('');

  return (
    `<table style="border-collapse:collapse;border:2px solid #1e3a8a;">` +
    `<thead><tr>` +
    `<th style="${thStyle}">CONSIGNATARIO</th>` +
    `<th style="${thStyle}">PESO</th>` +
    `<th style="${thStyle}">PRECIO $</th>` +
    `<th style="${thStyle}">wr</th>` +
    `<th style="${thStyle}">TRACKING</th>` +
    `</tr></thead>` +
    `<tbody>${bodyRows}</tbody>` +
    `<tfoot><tr>` +
    `<td style="${tdTotal}text-align:left;">TOTAL (${totals.count} ${totals.count === 1 ? 'bulto' : 'bultos'})</td>` +
    `<td style="${tdTotal}text-align:right;mso-number-format:'0.00';">${formatNum(totals.pesoTotal)}</td>` +
    `<td style="${tdTotal}text-align:right;mso-number-format:'&quot;$&quot; #,##0.00';">${formatNum(totals.precioTotal)}</td>` +
    `<td style="${tdTotal}"></td>` +
    `<td style="${tdTotal}"></td>` +
    `</tr></tfoot>` +
    `</table>`
  );
}

/**
 * Copia la tabla de 5 columnas al portapapeles como HTML + TSV para pegar limpio en Excel.
 */
export async function copyQuickCobroForExcel(rows: ReadonlyArray<QuickCobroRow>): Promise<void> {
  const tsv = buildQuickCobroTsv(rows);
  const html = buildQuickCobroHtmlTable(rows);

  if (typeof navigator !== 'undefined' && navigator.clipboard) {
    if (typeof ClipboardItem !== 'undefined' && navigator.clipboard.write) {
      try {
        const item = new ClipboardItem({
          'text/html': new Blob([html], { type: 'text/html' }),
          'text/plain': new Blob([tsv], { type: 'text/plain' }),
        });
        await navigator.clipboard.write([item]);
        return;
      } catch {
        // fallback a writeText
      }
    }
    if (navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(tsv);
      return;
    }
  }

  throw new Error('Tu navegador no permite acceso al portapapeles.');
}

function truncateCanvasText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  const clean = String(text || '').trim();
  if (!clean) return '—';
  if (ctx.measureText(clean).width <= maxWidth) return clean;
  let cut = clean;
  while (cut.length > 1 && ctx.measureText(`${cut}…`).width > maxWidth) {
    cut = cut.slice(0, -1);
  }
  return `${cut.trimEnd()}…`;
}

function formatUsdAmount(value: number): string {
  return value.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function wrapCanvasLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines = 4
): string[] {
  const words = String(text || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return ['—'];

  const lines: string[] = [];
  let current = words[0];

  for (let i = 1; i < words.length; i++) {
    const next = `${current} ${words[i]}`;
    if (ctx.measureText(next).width <= maxWidth) {
      current = next;
    } else {
      lines.push(current);
      if (lines.length === maxLines - 1) {
        current = words.slice(i).join(' ');
        break;
      }
      current = words[i];
    }
  }
  lines.push(truncateCanvasText(ctx, current, maxWidth));
  return lines;
}

interface ClientVisualSpan {
  name: string;
  startIdx: number;
  endIdx: number;
  count: number;
  pesoSum: number;
  precioSum: number;
}

function buildClientVisualSpans(rows: ReadonlyArray<QuickCobroRow>): ClientVisualSpan[] {
  const spans: ClientVisualSpan[] = [];
  for (let i = 0; i < rows.length; i++) {
    const name = (rows[i].consignatario || 'SIN NOMBRE').trim().toUpperCase();
    const peso = typeof rows[i].peso === 'number' && Number.isFinite(rows[i].peso) ? rows[i].peso! : 0;
    const precio = typeof rows[i].precio === 'number' && Number.isFinite(rows[i].precio) ? rows[i].precio! : 0;
    const last = spans[spans.length - 1];
    if (last && last.name === name) {
      last.endIdx = i;
      last.count += 1;
      last.pesoSum += peso;
      last.precioSum += precio;
    } else {
      spans.push({ name, startIdx: i, endIdx: i, count: 1, pesoSum: peso, precioSum: precio });
    }
  }
  return spans;
}

/**
 * Genera un Canvas Ultra-HD (3x Retina) con el diseño pastel clásico de AMEX
 * (verde salvia, azul lavanda y celeste contable con "$ " alineado a la izquierda y monto a la derecha),
 * fusionando visualmente el bloque CONSIGNATARIO para clientes con varios bultos.
 */
export function renderQuickCobroCanvas(
  rows: ReadonlyArray<QuickCobroRow>,
  options?: { title?: string }
): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;

  const canvas = document.createElement('canvas');
  const dpr = 3; // 3x Ultra-HD para máxima nitidez al hacer zoom en WhatsApp
  const width = 1040;
  const outerPad = 14;
  const tableX = outerPad;
  const tableW = width - outerPad * 2; // 1012
  const brandBarHeight = 56;
  const colHeaderHeight = 36;
  const rowHeight = 31;
  const footerHeight = 40;
  const visibleRows = rows.slice(0, 120);
  const rowsCount = Math.max(visibleRows.length, 1);
  const hasOverflowNote = rows.length > 120;
  const bottomNoteHeight = hasOverflowNote ? 24 : 0;
  const tableHeight = colHeaderHeight + rowsCount * rowHeight + footerHeight;
  const height = outerPad + brandBarHeight + tableHeight + bottomNoteHeight + outerPad;

  canvas.width = width * dpr;
  canvas.height = height * dpr;
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;

  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  ctx.scale(dpr, dpr);
  if ('imageSmoothingEnabled' in ctx) {
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
  }

  const totals = calculateQuickCobroTotals(rows);
  const spans = buildClientVisualSpans(visibleRows);

  // Paleta fiel al formato clásico AMEX, optimizada para contraste y legibilidad
  const COL_BG = {
    nombre: '#E7F1DC',
    peso: '#E0EAFA',
    precio: '#CBE7FA',
    wr: '#E7F1DC',
    tracking: '#E0EAFA',
  };
  const GRID_INNER = '#64748B';
  const GRID_STRONG = '#1E3A8A';

  // Fondo general blanco
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);

  // Banda superior corporativa limpia (AMEX COURIER + subtítulo opcional + badge centrado)
  const brandY = outerPad;
  const brandH = brandBarHeight;
  const brandGrad = ctx.createLinearGradient(tableX, brandY, tableX + tableW, brandY);
  brandGrad.addColorStop(0, '#0F172A');
  brandGrad.addColorStop(0.65, '#1E3A8A');
  brandGrad.addColorStop(1, '#2B53A3');
  ctx.fillStyle = brandGrad;
  ctx.beginPath();
  ctx.roundRect(tableX, brandY, tableW, brandH, [10, 10, 0, 0]);
  ctx.fill();

  const customSubtitle = (options?.title || '').trim();
  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 20px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('AMEX COURIER', tableX + 20, customSubtitle ? brandY + 26 : brandY + 35);

  if (customSubtitle) {
    ctx.fillStyle = '#BFDBFE';
    ctx.font = '600 12px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    ctx.fillText(customSubtitle, tableX + 20, brandY + 44);
  }

  const badgeText = `${totals.count} ${totals.count === 1 ? 'bulto' : 'bultos'}  ·  ${totals.pesoTotal.toFixed(2)} kg  ·  $ ${formatUsdAmount(totals.precioTotal)}`;
  ctx.font = 'bold 12px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  const badgeW = ctx.measureText(badgeText).width + 22;
  const badgeH = 26;
  const badgeX = tableX + tableW - 18 - badgeW;
  const badgeY = brandY + (brandH - badgeH) / 2;
  ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.strokeStyle = 'rgba(191, 219, 254, 0.45)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(badgeX, badgeY, badgeW, badgeH, 7);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#FFFFFF';
  ctx.textAlign = 'center';
  ctx.fillText(badgeText, badgeX + badgeW / 2, badgeY + 17.5);

  // Definición exacta de las 5 columnas (suma = 1012)
  const cols = [
    { key: 'consignatario', label: 'CONSIGNATARIO', x: tableX, w: 300 },
    { key: 'peso', label: 'PESO', x: tableX + 300, w: 100 },
    { key: 'precio', label: 'PRECIO $', x: tableX + 400, w: 140 },
    { key: 'wr', label: 'wr', x: tableX + 540, w: 172 },
    { key: 'tracking', label: 'TRACKING', x: tableX + 712, w: 300 },
  ];

  const colHeaderY = brandY + brandH;
  const dataStartY = colHeaderY + colHeaderHeight;

  // Header de columnas (Azul real clásico)
  const hdrGrad = ctx.createLinearGradient(tableX, colHeaderY, tableX, colHeaderY + colHeaderHeight);
  hdrGrad.addColorStop(0, '#3C69BA');
  hdrGrad.addColorStop(1, '#2E5499');
  ctx.fillStyle = hdrGrad;
  ctx.fillRect(tableX, colHeaderY, tableW, colHeaderHeight);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 12.5px "Segoe UI", -apple-system, BlinkMacSystemFont, Roboto, sans-serif';
  ctx.textAlign = 'center';
  for (const col of cols) {
    ctx.fillText(col.label, col.x + col.w / 2, colHeaderY + 23);
  }

  // Pintar fondos de columnas 2..5 por fila (pastel fiel a la referencia + micro-contraste)
  visibleRows.forEach((row, idx) => {
    const ry = dataStartY + idx * rowHeight;
    const missing = !row.encontrado;
    const stripe = idx % 2 === 1;

    // Col 2: PESO
    ctx.fillStyle = missing ? '#FEE2E2' : stripe ? '#D6E3F7' : COL_BG.peso;
    ctx.fillRect(cols[1].x, ry, cols[1].w, rowHeight);
    // Col 3: PRECIO $
    ctx.fillStyle = missing ? '#FEE2E2' : stripe ? '#BFE1F8' : COL_BG.precio;
    ctx.fillRect(cols[2].x, ry, cols[2].w, rowHeight);
    // Col 4: wr
    ctx.fillStyle = missing ? '#FEE2E2' : stripe ? '#DCE9CE' : COL_BG.wr;
    ctx.fillRect(cols[3].x, ry, cols[3].w, rowHeight);
    // Col 5: TRACKING
    ctx.fillStyle = missing ? '#FEE2E2' : stripe ? '#D6E3F7' : COL_BG.tracking;
    ctx.fillRect(cols[4].x, ry, cols[4].w, rowHeight);

    // Texto PESO (derecha)
    ctx.fillStyle = '#0F172A';
    ctx.font = '600 13px "Segoe UI", -apple-system, Consolas, monospace';
    ctx.textAlign = 'right';
    ctx.fillText(row.peso !== null ? row.peso.toFixed(2) : '—', cols[1].x + cols[1].w - 12, ry + 20.5);

    // Texto PRECIO $ (formato contable: "$" a la izquierda y monto a la derecha)
    if (row.precio !== null) {
      ctx.fillStyle = '#0F172A';
      ctx.font = '600 13px "Segoe UI", -apple-system, Consolas, monospace';
      ctx.textAlign = 'left';
      ctx.fillText('$', cols[2].x + 12, ry + 20.5);
      ctx.textAlign = 'right';
      ctx.fillText(formatUsdAmount(row.precio), cols[2].x + cols[2].w - 12, ry + 20.5);
    } else {
      ctx.fillStyle = '#64748B';
      ctx.font = '600 13px "Segoe UI", -apple-system, Consolas, monospace';
      ctx.textAlign = 'right';
      ctx.fillText('—', cols[2].x + cols[2].w - 12, ry + 20.5);
    }

    // Texto WR (centrado)
    ctx.fillStyle = '#0F172A';
    ctx.font = '600 12.5px "Segoe UI", "JetBrains Mono", Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(row.wr || '—', cols[3].x + cols[3].w / 2, ry + 20.5);

    // Texto TRACKING (izquierda)
    ctx.fillStyle = '#0F172A';
    ctx.font = '500 12px "Segoe UI", "JetBrains Mono", Consolas, monospace';
    ctx.textAlign = 'left';
    ctx.fillText(
      truncateCanvasText(ctx, cleanTrackingValue(row.tracking || ''), cols[4].w - 20),
      cols[4].x + 12,
      ry + 20.5
    );
  });

  // Pintar bloques fusionados de CONSIGNATARIO (exacto a la referencia, con subtotal si hay 2+ bultos)
  for (const span of spans) {
    const sy = dataStartY + span.startIdx * rowHeight;
    const sh = (span.endIdx - span.startIdx + 1) * rowHeight;
    ctx.fillStyle = COL_BG.nombre;
    ctx.fillRect(cols[0].x, sy, cols[0].w, sh);

    const centerX = cols[0].x + cols[0].w / 2;
    const centerY = sy + sh / 2;

    ctx.fillStyle = '#0F172A';
    ctx.textAlign = 'center';
    const maxLines = span.count === 1 ? 2 : 4;
    ctx.font = 'bold 13.5px "Segoe UI", -apple-system, BlinkMacSystemFont, Roboto, sans-serif';
    const lines = wrapCanvasLines(ctx, span.name, cols[0].w - 24, maxLines);
    const lineHeight = 17;
    const blockH = lines.length * lineHeight;
    let ty = centerY - blockH / 2 + 12.5;

    for (const line of lines) {
      ctx.fillText(line, centerX, ty);
      ty += lineHeight;
    }
  }

  // Líneas de cuadrícula horizontales (fila a fila en columnas 2..5, y línea fuerte al cerrar cada cliente)
  ctx.strokeStyle = GRID_INNER;
  ctx.lineWidth = 1;
  for (let i = 1; i < visibleRows.length; i++) {
    const ly = dataStartY + i * rowHeight;
    const isGroupBoundary = spans.some((s) => s.startIdx === i);
    ctx.beginPath();
    ctx.strokeStyle = isGroupBoundary ? GRID_STRONG : GRID_INNER;
    ctx.lineWidth = isGroupBoundary ? 1.6 : 0.9;
    ctx.moveTo(isGroupBoundary ? tableX : cols[1].x, ly);
    ctx.lineTo(tableX + tableW, ly);
    ctx.stroke();
  }

  // Líneas de cuadrícula verticales de la tabla
  ctx.strokeStyle = GRID_INNER;
  ctx.lineWidth = 1;
  for (let c = 1; c < cols.length; c++) {
    ctx.beginPath();
    ctx.moveTo(cols[c].x, colHeaderY);
    ctx.lineTo(cols[c].x, dataStartY + rowsCount * rowHeight + footerHeight);
    ctx.stroke();
  }

  // Fila TOTAL (fondo blanco nítido con tipografía bold y formato contable "$  1,356.42")
  const footerY = dataStartY + rowsCount * rowHeight;
  ctx.fillStyle = '#F8FAFC';
  ctx.fillRect(tableX, footerY, tableW, footerHeight);

  // Tintes suaves en celdas de totales para lectura inmediata
  ctx.fillStyle = '#EDF4FF';
  ctx.fillRect(cols[1].x, footerY, cols[1].w, footerHeight);
  ctx.fillStyle = '#D9EEFC';
  ctx.fillRect(cols[2].x, footerY, cols[2].w, footerHeight);

  // Líneas divisorias verticales del footer
  ctx.strokeStyle = GRID_INNER;
  ctx.lineWidth = 1;
  for (let c = 1; c < cols.length; c++) {
    ctx.beginPath();
    ctx.moveTo(cols[c].x, footerY);
    ctx.lineTo(cols[c].x, footerY + footerHeight);
    ctx.stroke();
  }

  // Borde superior e inferior de TOTAL
  ctx.strokeStyle = GRID_STRONG;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(tableX, footerY);
  ctx.lineTo(tableX + tableW, footerY);
  ctx.moveTo(tableX, footerY + footerHeight);
  ctx.lineTo(tableX + tableW, footerY + footerHeight);
  ctx.stroke();

  // Textos del TOTAL
  ctx.fillStyle = '#0F172A';
  ctx.font = 'bold 13.5px "Segoe UI", -apple-system, BlinkMacSystemFont, Roboto, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(`TOTAL`, cols[0].x + 14, footerY + 25);

  ctx.fillStyle = '#475569';
  ctx.font = '600 11.5px "Segoe UI", -apple-system, BlinkMacSystemFont, Roboto, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(`${totals.count} ${totals.count === 1 ? 'bulto' : 'bultos'}`, cols[0].x + cols[0].w - 12, footerY + 25);

  ctx.fillStyle = '#0F172A';
  ctx.font = 'bold 13.5px "Segoe UI", -apple-system, Consolas, monospace';
  ctx.textAlign = 'right';
  ctx.fillText(totals.pesoTotal.toFixed(2), cols[1].x + cols[1].w - 12, footerY + 25);

  // Precio TOTAL en formato contable exacto
  ctx.fillStyle = '#0F172A';
  ctx.font = 'bold 14px "Segoe UI", -apple-system, Consolas, monospace';
  ctx.textAlign = 'left';
  ctx.fillText('$', cols[2].x + 12, footerY + 25);
  ctx.textAlign = 'right';
  ctx.fillText(formatUsdAmount(totals.precioTotal), cols[2].x + cols[2].w - 12, footerY + 25);

  // Marco exterior nítido azul marino
  ctx.strokeStyle = GRID_STRONG;
  ctx.lineWidth = 2;
  ctx.strokeRect(tableX, colHeaderY, tableW, colHeaderHeight + rowsCount * rowHeight + footerHeight);

  if (hasOverflowNote) {
    ctx.fillStyle = '#64748B';
    ctx.font = '500 11px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(
      `Mostrando 120 de ${rows.length} bultos en imagen. Descarga el Excel (.xlsx) para la lista completa.`,
      tableX + 2,
      footerY + footerHeight + 17
    );
  }

  return canvas;
}

/**
 * Copia la imagen PNG Ultra-HD directamente al portapapeles para pegar en WhatsApp (Ctrl+V).
 */
export async function copyQuickCobroImageToClipboard(
  rows: ReadonlyArray<QuickCobroRow>,
  options?: { title?: string }
): Promise<void> {
  const canvas = renderQuickCobroCanvas(rows, options);
  if (!canvas) {
    throw new Error('No se pudo generar la imagen.');
  }

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) {
    throw new Error('No se pudo codificar la imagen PNG.');
  }

  if (typeof navigator !== 'undefined' && navigator.clipboard && typeof ClipboardItem !== 'undefined') {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    return;
  }

  throw new Error('Tu navegador no soporta copiar imágenes directamente al portapapeles. Usa "Descargar PNG".');
}

/**
 * Descarga la imagen PNG Ultra-HD del cobro rápido.
 */
export function downloadQuickCobroPng(
  rows: ReadonlyArray<QuickCobroRow>,
  options?: { title?: string; fileName?: string }
): void {
  const canvas = renderQuickCobroCanvas(rows, options);
  if (!canvas) return;
  const link = document.createElement('a');
  const fecha = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(new Date());
  link.download = options?.fileName || `Cobro_Rapido_AMEX_${fecha}.png`;
  link.href = canvas.toDataURL('image/png');
  link.click();
}

/**
 * Exporta un archivo .xlsx limpio con las 5 columnas exactas y fórmulas SUM reales.
 */
export async function exportQuickCobroXlsx(
  rows: ReadonlyArray<QuickCobroRow>,
  options?: { fileName?: string }
): Promise<void> {
  const headerStyle = {
    fontWeight: 'bold' as const,
    fontSize: 10.5,
    backgroundColor: '#335CA8',
    textColor: '#FFFFFF',
    align: 'center' as const,
    alignVertical: 'center' as const,
    borderColor: '#1E3A8A',
    borderStyle: 'thin' as const,
    height: 24,
  };

  const data: SheetData = [
    [
      { value: 'CONSIGNATARIO', type: String, ...headerStyle },
      { value: 'PESO', type: String, ...headerStyle },
      { value: 'PRECIO $', type: String, ...headerStyle },
      { value: 'wr', type: String, ...headerStyle },
      { value: 'TRACKING', type: String, ...headerStyle },
    ],
  ];

  rows.forEach((r, idx) => {
    const stripe = idx % 2 === 1;
    const baseCell = {
      borderColor: '#64748B',
      borderStyle: 'thin' as const,
      alignVertical: 'center' as const,
      height: 20,
    };

    data.push([
      {
        value: r.consignatario || '',
        type: String,
        ...baseCell,
        backgroundColor: '#E7F1DC',
        fontWeight: 'bold' as const,
        align: 'left' as const,
      },
      r.peso !== null
        ? {
            value: r.peso,
            type: Number,
            format: '0.00',
            ...baseCell,
            backgroundColor: stripe ? '#D6E3F7' : '#E0EAFA',
            align: 'right' as const,
          }
        : {
            value: '',
            type: String,
            ...baseCell,
            backgroundColor: stripe ? '#D6E3F7' : '#E0EAFA',
            align: 'right' as const,
          },
      r.precio !== null
        ? {
            value: r.precio,
            type: Number,
            format: '"$" #,##0.00',
            ...baseCell,
            backgroundColor: stripe ? '#BFE1F8' : '#CBE7FA',
            align: 'right' as const,
          }
        : {
            value: '',
            type: String,
            ...baseCell,
            backgroundColor: stripe ? '#BFE1F8' : '#CBE7FA',
            align: 'right' as const,
          },
      {
        value: r.wr || '',
        type: String,
        ...baseCell,
        backgroundColor: stripe ? '#DCE9CE' : '#E7F1DC',
        align: 'center' as const,
      },
      {
        value: cleanTrackingValue(r.tracking || ''),
        type: String,
        ...baseCell,
        backgroundColor: stripe ? '#D6E3F7' : '#E0EAFA',
        align: 'left' as const,
      },
    ]);
  });

  const firstDataRow = 2;
  const lastDataRow = rows.length + 1;
  const totalStyle = {
    fontWeight: 'bold' as const,
    backgroundColor: '#F8FAFC',
    textColor: '#0F172A',
    borderColor: '#1E3A8A',
    borderStyle: 'thin' as const,
    topBorderStyle: 'medium' as const,
    bottomBorderStyle: 'medium' as const,
    alignVertical: 'center' as const,
    height: 23,
  };

  data.push([
    {
      value: `TOTAL (${rows.length} ${rows.length === 1 ? 'bulto' : 'bultos'})`,
      type: String,
      ...totalStyle,
      align: 'left' as const,
    },
    rows.length > 0
      ? {
          value: `=SUM(B${firstDataRow}:B${lastDataRow})`,
          type: 'Formula' as const,
          format: '0.00',
          ...totalStyle,
          backgroundColor: '#EDF4FF',
          align: 'right' as const,
        }
      : { value: 0, type: Number, format: '0.00', ...totalStyle, backgroundColor: '#EDF4FF', align: 'right' as const },
    rows.length > 0
      ? {
          value: `=SUM(C${firstDataRow}:C${lastDataRow})`,
          type: 'Formula' as const,
          format: '"$" #,##0.00',
          ...totalStyle,
          backgroundColor: '#D9EEFC',
          align: 'right' as const,
        }
      : { value: 0, type: Number, format: '"$" #,##0.00', ...totalStyle, backgroundColor: '#D9EEFC', align: 'right' as const },
    { value: '', type: String, ...totalStyle },
    { value: '', type: String, ...totalStyle },
  ]);

  const fecha = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(new Date());
  const fileName = options?.fileName || `Cobro_Rapido_AMEX_${fecha}.xlsx`;
  await writeXlsxFile([
    {
      sheet: 'COBRO RAPIDO',
      data,
      columns: [{ width: 34 }, { width: 12 }, { width: 14 }, { width: 18 }, { width: 26 }],
    },
  ]).toFile(fileName);
}
