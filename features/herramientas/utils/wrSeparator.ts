/**
 * Utilidades puras (100% cliente) para el Separador de WRs del Módulo 19 (Herramientas).
 *
 * Soporta:
 * - Celdas multilínea entre comillas copiadas directamente desde Excel (TSV / RFC-4180).
 * - Textos copiados de WhatsApp con ruido, líneas divisorias, fechas/horas y barras "/".
 * - Modo "WRs inteligente" (detecta WR + dígitos y normaliza a mayúsculas sin espacios internos).
 * - Modo "Separador libre" con delimitadores configurables (coma, slash, guion, ;, espacio, etc.).
 * - Expansión (explode) de tablas multi-columna repitiendo los valores de columnas vecinas.
 */

export type DetectionMode = 'wr-smart' | 'free-delimiter';

export interface DelimiterOptions {
  comma: boolean;
  slash: boolean;
  hyphen: boolean;
  semicolon: boolean;
  space: boolean;
  newline: boolean;
  pipe: boolean;
  tab: boolean;
}

export const DEFAULT_DELIMITERS: DelimiterOptions = {
  comma: true,
  slash: true,
  hyphen: true,
  semicolon: true,
  space: true,
  newline: true,
  pipe: true,
  tab: true,
};

export interface ExtractionOptions {
  mode: DetectionMode;
  delimiters: DelimiterOptions;
  deduplicate: boolean;
  uppercase: boolean;
}

export interface DuplicateEntry {
  value: string;
  count: number;
  /** Números de celda/línea (modo columna única) o fila de origen (modo tabla) donde aparece. */
  sourcePositions: number[];
}

export interface SingleEntryDetail {
  sourceIndex: number;
  sourcePreview: string;
  extracted: string[];
  ignored: boolean;
}

export interface SingleColumnResult {
  /** Lista final lista para copiar (deduplicada si options.deduplicate === true). */
  items: string[];
  /** Total extraído en orden original (antes de deduplicar). */
  rawItems: string[];
  /** Códigos que aparecieron 2 o más veces en el input. */
  duplicates: DuplicateEntry[];
  /** Estadísticas para los contadores de la UI. */
  stats: {
    sourceEntries: number;
    entriesWithMultiple: number;
    extractedCount: number;
    uniqueCount: number;
    duplicateOccurrences: number;
    ignoredEntries: number;
  };
  /** Detalle por celda/línea original. */
  details: SingleEntryDetail[];
}

export interface ExplodedTableRow {
  /** Fila completa con la columna WR reemplazada por el WR individual (o vacío). */
  cells: string[];
  wrValue: string;
  isEmptyWr: boolean;
  isDuplicate: boolean;
  sourceRowNumber: number;
}

export interface TableExplosionOptions extends ExtractionOptions {
  hasHeader: boolean;
  /** Índice de columna manual (si es null/undefined, usa la columna autodetectada). */
  targetColumnIndex?: number | null;
  omitEmptyRows: boolean;
}

export interface TableExplosionResult {
  headers: string[];
  columnCount: number;
  detectedWrCol: number;
  activeWrCol: number;
  rows: ExplodedTableRow[];
  /** Lista plana de WRs resultantes (excluyendo vacíos). */
  flatWrItems: string[];
  duplicates: DuplicateEntry[];
  stats: {
    sourceRows: number;
    expandedRows: number;
    extractedCount: number;
    uniqueCount: number;
    duplicateOccurrences: number;
    emptyWrRows: number;
    multiWrSourceRows: number;
  };
}

const WR_SMART_REGEX = /(?<![A-Z])WR(?:[ \t]*|[-:])(\d{4,12})/gi;
const WR_HEADER_REGEX = /\b(wr|warehouse|recibo)\b/i;

/**
 * Parsea texto TSV respetando celdas entre comillas dobles con saltos de línea internos
 * (formato estándar que usa Microsoft Excel / Google Sheets al copiar columnas).
 */
export function parseDelimitedRows(rawText: string, fieldDelimiter: string = '\t'): string[][] {
  if (!rawText) return [];

  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;

  const len = rawText.length;
  for (let i = 0; i < len; i++) {
    const ch = rawText[i];

    if (inQuotes) {
      if (ch === '"') {
        if (i + 1 < len && rawText[i + 1] === '"') {
          currentField += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        currentField += ch;
      }
      continue;
    }

    // Fuera de comillas
    if (ch === '"' && currentField.length === 0) {
      inQuotes = true;
      continue;
    }

    if (ch === fieldDelimiter) {
      currentRow.push(currentField);
      currentField = '';
      continue;
    }

    if (ch === '\r') {
      if (i + 1 < len && rawText[i + 1] === '\n') {
        i++;
      }
      currentRow.push(currentField);
      rows.push(currentRow);
      currentRow = [];
      currentField = '';
      continue;
    }

    if (ch === '\n') {
      currentRow.push(currentField);
      rows.push(currentRow);
      currentRow = [];
      currentField = '';
      continue;
    }

    currentField += ch;
  }

  // Último campo/fila si hay contenido pendiente
  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField);
    rows.push(currentRow);
  }

  // Eliminar filas completamente vacías al final (Excel suele agregar un \r\n final)
  while (
    rows.length > 0 &&
    rows[rows.length - 1].every((cell) => cell.trim() === '')
  ) {
    rows.pop();
  }

  return rows;
}

/**
 * Normaliza las filas para que todas tengan el mismo número de columnas.
 */
export function normalizeTableWidth(rows: string[][]): { rows: string[][]; columnCount: number } {
  let maxCols = 0;
  for (const row of rows) {
    if (row.length > maxCols) maxCols = row.length;
  }
  if (maxCols === 0) return { rows: [], columnCount: 0 };
  return {
    columnCount: maxCols,
    rows: rows.map((row) => {
      if (row.length >= maxCols) return row;
      return [...row, ...Array(maxCols - row.length).fill('')];
    }),
  };
}

/**
 * Detecta si el texto pegado parece ser una tabla multi-columna de Excel (TSV).
 */
export function detectMultiColumnPaste(rawText: string): { isMultiColumn: boolean; columnCount: number; rowCount: number } {
  if (!rawText || !rawText.includes('\t')) {
    return { isMultiColumn: false, columnCount: rawText.trim() ? 1 : 0, rowCount: 0 };
  }
  const parsed = parseDelimitedRows(rawText, '\t');
  const { columnCount } = normalizeTableWidth(parsed);
  return {
    isMultiColumn: columnCount >= 2,
    columnCount,
    rowCount: parsed.length,
  };
}

/**
 * Construye una expresión regular de separación para el modo "Separador libre".
 */
function buildFreeDelimiterRegex(delimiters: DelimiterOptions): RegExp | null {
  const parts: string[] = [];
  if (delimiters.comma) parts.push(',');
  if (delimiters.slash) parts.push('/');
  if (delimiters.hyphen) parts.push('-');
  if (delimiters.semicolon) parts.push(';');
  if (delimiters.pipe) parts.push('\\|');
  if (delimiters.newline) parts.push('\\r?\\n');
  if (delimiters.tab) parts.push('\\t');
  if (delimiters.space) parts.push('[ \\u00A0]+');

  if (parts.length === 0) return null;
  return new RegExp(`(?:${parts.join('|')})+`, 'g');
}

/**
 * Extrae tokens de una celda o línea de texto según el modo configurado.
 */
export function extractTokensFromCell(
  cellText: string,
  options: Pick<ExtractionOptions, 'mode' | 'delimiters' | 'uppercase'>
): string[] {
  if (!cellText || !cellText.trim()) return [];

  if (options.mode === 'wr-smart') {
    const matches: string[] = [];
    WR_SMART_REGEX.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = WR_SMART_REGEX.exec(cellText)) !== null) {
      const normalized = `WR${m[1]}`;
      matches.push(normalized);
    }
    return matches;
  }

  // Modo separador libre
  const splitRegex = buildFreeDelimiterRegex(options.delimiters);
  const rawTokens = splitRegex ? cellText.split(splitRegex) : [cellText];
  const result: string[] = [];
  for (const token of rawTokens) {
    let clean = token.trim();
    // Limpiar comillas envolventes residuales si vienen pegadas
    if (clean.length >= 2 && clean.startsWith('"') && clean.endsWith('"')) {
      clean = clean.slice(1, -1).trim();
    }
    if (!clean) continue;
    result.push(options.uppercase ? clean.toUpperCase() : clean);
  }
  return result;
}

/**
 * Calcula estadísticas de duplicados respetando orden de primera aparición.
 */
export function computeDuplicates(
  items: string[],
  sourcePositions?: number[]
): {
  duplicates: DuplicateEntry[];
  uniqueItems: string[];
  duplicateOccurrences: number;
} {
  const counts = new Map<string, number>();
  const positionsMap = new Map<string, number[]>();
  const order: string[] = [];

  items.forEach((item, idx) => {
    const pos = sourcePositions?.[idx];
    if (!counts.has(item)) {
      counts.set(item, 1);
      positionsMap.set(item, typeof pos === 'number' ? [pos] : []);
      order.push(item);
    } else {
      counts.set(item, (counts.get(item) || 0) + 1);
      if (typeof pos === 'number') {
        const list = positionsMap.get(item)!;
        if (!list.includes(pos)) list.push(pos);
      }
    }
  });

  const duplicates: DuplicateEntry[] = [];
  let duplicateOccurrences = 0;
  for (const key of order) {
    const count = counts.get(key) || 0;
    if (count > 1) {
      duplicates.push({
        value: key,
        count,
        sourcePositions: positionsMap.get(key) || [],
      });
      duplicateOccurrences += count - 1;
    }
  }

  duplicates.sort((a, b) => b.count - a.count);

  return {
    duplicates,
    uniqueItems: order,
    duplicateOccurrences,
  };
}

function makePreview(raw: string, maxLen = 72): string {
  const compact = raw.replace(/\s+/g, ' ').trim();
  if (compact.length <= maxLen) return compact;
  return `${compact.slice(0, maxLen)}…`;
}

/**
 * Procesa entrada de una sola columna (Excel con celdas multilínea o texto de WhatsApp).
 */
export function processSingleColumnInput(
  rawText: string,
  options: ExtractionOptions
): SingleColumnResult {
  if (!rawText || !rawText.trim()) {
    return {
      items: [],
      rawItems: [],
      duplicates: [],
      stats: {
        sourceEntries: 0,
        entriesWithMultiple: 0,
        extractedCount: 0,
        uniqueCount: 0,
        duplicateOccurrences: 0,
        ignoredEntries: 0,
      },
      details: [],
    };
  }

  // Parseamos respetando comillas de Excel (una sola columna o texto plano)
  const parsedRows = parseDelimitedRows(rawText, '\t');
  const rawItems: string[] = [];
  const rawPositions: number[] = [];
  const details: SingleEntryDetail[] = [];

  let sourceEntries = 0;
  let entriesWithMultiple = 0;
  let ignoredEntries = 0;

  parsedRows.forEach((row, idx) => {
    const entryText = row.join(' ');
    if (!entryText.trim()) return;

    const sourceIndex = idx + 1;
    sourceEntries++;
    const extracted = extractTokensFromCell(entryText, options);

    if (extracted.length === 0) {
      ignoredEntries++;
      details.push({
        sourceIndex,
        sourcePreview: makePreview(entryText),
        extracted: [],
        ignored: true,
      });
      return;
    }

    if (extracted.length > 1) {
      entriesWithMultiple++;
    }

    for (const code of extracted) {
      rawItems.push(code);
      rawPositions.push(sourceIndex);
    }
    details.push({
      sourceIndex,
      sourcePreview: makePreview(entryText),
      extracted,
      ignored: false,
    });
  });

  const { duplicates, uniqueItems, duplicateOccurrences } = computeDuplicates(rawItems, rawPositions);
  const items = options.deduplicate ? uniqueItems : rawItems;

  return {
    items,
    rawItems,
    duplicates,
    stats: {
      sourceEntries,
      entriesWithMultiple,
      extractedCount: rawItems.length,
      uniqueCount: uniqueItems.length,
      duplicateOccurrences,
      ignoredEntries,
    },
    details,
  };
}

/**
 * Autodetecta qué columna contiene los WRs dentro de una tabla TSV.
 */
export function detectWrColumnIndex(
  dataRows: string[][],
  columnCount: number,
  headers?: string[]
): number {
  if (columnCount <= 1) return 0;

  let bestCol = 0;
  let bestScore = -1;

  for (let col = 0; col < columnCount; col++) {
    let totalWrs = 0;
    let multiWrCells = 0;

    for (const row of dataRows) {
      const cell = row[col] || '';
      const found = extractTokensFromCell(cell, {
        mode: 'wr-smart',
        delimiters: DEFAULT_DELIMITERS,
        uppercase: true,
      });
      if (found.length > 0) {
        totalWrs += found.length;
        if (found.length > 1) multiWrCells++;
      }
    }

    let score = totalWrs * 10 + multiWrCells * 5;
    if (headers && headers[col] && WR_HEADER_REGEX.test(headers[col].trim())) {
      score += 25;
    }

    if (score > bestScore) {
      bestScore = score;
      bestCol = col;
    }
  }

  return bestCol;
}

/**
 * Procesa una tabla multi-columna de Excel (TSV) y expande ("explota") cada fila
 * repitiendo las columnas vecinas por cada WR detectado en la columna objetivo.
 */
export function processTableInput(
  rawText: string,
  options: TableExplosionOptions
): TableExplosionResult {
  if (!rawText || !rawText.trim()) {
    return {
      headers: [],
      columnCount: 0,
      detectedWrCol: 0,
      activeWrCol: 0,
      rows: [],
      flatWrItems: [],
      duplicates: [],
      stats: {
        sourceRows: 0,
        expandedRows: 0,
        extractedCount: 0,
        uniqueCount: 0,
        duplicateOccurrences: 0,
        emptyWrRows: 0,
        multiWrSourceRows: 0,
      },
    };
  }

  const parsed = parseDelimitedRows(rawText, '\t');
  const { rows: normalizedRows, columnCount } = normalizeTableWidth(parsed);

  if (columnCount === 0 || normalizedRows.length === 0) {
    return {
      headers: [],
      columnCount: 0,
      detectedWrCol: 0,
      activeWrCol: 0,
      rows: [],
      flatWrItems: [],
      duplicates: [],
      stats: {
        sourceRows: 0,
        expandedRows: 0,
        extractedCount: 0,
        uniqueCount: 0,
        duplicateOccurrences: 0,
        emptyWrRows: 0,
        multiWrSourceRows: 0,
      },
    };
  }

  const hasHeader = options.hasHeader && normalizedRows.length > 0;
  const headers = hasHeader
    ? normalizedRows[0].map((h, i) => h.trim() || `Columna ${i + 1}`)
    : Array.from({ length: columnCount }, (_, i) => `Columna ${i + 1}`);

  const dataRows = hasHeader ? normalizedRows.slice(1) : normalizedRows;
  const detectedWrCol = detectWrColumnIndex(dataRows, columnCount, hasHeader ? headers : undefined);

  const activeWrCol =
    typeof options.targetColumnIndex === 'number' &&
    options.targetColumnIndex >= 0 &&
    options.targetColumnIndex < columnCount
      ? options.targetColumnIndex
      : detectedWrCol;

  const allExtractedWrs: string[] = [];
  const allWrSourceRows: number[] = [];
  const expandedRows: ExplodedTableRow[] = [];
  const seenWrs = new Set<string>();

  let emptyWrRows = 0;
  let multiWrSourceRows = 0;

  dataRows.forEach((row, idx) => {
    const sourceRowNumber = hasHeader ? idx + 2 : idx + 1;
    const rawTarget = row[activeWrCol] || '';
    const extracted = extractTokensFromCell(rawTarget, options);

    // Limpiar saltos de línea internos en columnas vecinas para pegar limpio en Excel
    const baseCells = row.map((cell) => cell.replace(/\r?\n/g, ' ').trim());

    if (extracted.length === 0) {
      emptyWrRows++;
      if (!options.omitEmptyRows) {
        const emptyCells = [...baseCells];
        emptyCells[activeWrCol] = '';
        expandedRows.push({
          cells: emptyCells,
          wrValue: '',
          isEmptyWr: true,
          isDuplicate: false,
          sourceRowNumber,
        });
      }
      return;
    }

    if (extracted.length > 1) {
      multiWrSourceRows++;
    }

    for (const wr of extracted) {
      allExtractedWrs.push(wr);
      allWrSourceRows.push(sourceRowNumber);
      const isDuplicate = seenWrs.has(wr);
      seenWrs.add(wr);

      if (options.deduplicate && isDuplicate) {
        continue;
      }

      const newCells = [...baseCells];
      newCells[activeWrCol] = wr;
      expandedRows.push({
        cells: newCells,
        wrValue: wr,
        isEmptyWr: false,
        isDuplicate,
        sourceRowNumber,
      });
    }
  });

  const { duplicates, uniqueItems, duplicateOccurrences } = computeDuplicates(allExtractedWrs, allWrSourceRows);
  const flatWrItems = expandedRows.filter((r) => !r.isEmptyWr).map((r) => r.wrValue);

  return {
    headers,
    columnCount,
    detectedWrCol,
    activeWrCol,
    rows: expandedRows,
    flatWrItems,
    duplicates,
    stats: {
      sourceRows: dataRows.length,
      expandedRows: expandedRows.length,
      extractedCount: allExtractedWrs.length,
      uniqueCount: uniqueItems.length,
      duplicateOccurrences,
      emptyWrRows,
      multiWrSourceRows,
    },
  };
}

function escapeTsvCell(value: string): string {
  if (/[\t\r\n"]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

function escapeCsvCell(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

/**
 * Formatea una tabla expandida en TSV listo para pegar directamente en Excel.
 */
export function tableResultToTsv(result: TableExplosionResult, includeHeader: boolean): string {
  const lines: string[] = [];
  if (includeHeader && result.headers.length > 0) {
    lines.push(result.headers.map(escapeTsvCell).join('\t'));
  }
  for (const row of result.rows) {
    lines.push(row.cells.map(escapeTsvCell).join('\t'));
  }
  return lines.join('\n');
}

/**
 * Formatea una lista simple o tabla a CSV UTF-8 con BOM para Excel.
 */
export function toCsvBlobContent(headers: string[], rows: string[][]): string {
  const lines: string[] = [];
  if (headers.length > 0) {
    lines.push(headers.map(escapeCsvCell).join(','));
  }
  for (const row of rows) {
    lines.push(row.map(escapeCsvCell).join(','));
  }
  return `\uFEFF${lines.join('\r\n')}`;
}
