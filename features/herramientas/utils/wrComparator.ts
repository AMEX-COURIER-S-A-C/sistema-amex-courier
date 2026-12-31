/**
 * Utilidades puras (100% cliente) para el Comparador de WRs del Módulo 19 (Herramientas).
 *
 * Reutiliza el parser RFC-4180/TSV y cálculo de duplicados de `wrSeparator.ts`.
 * No realiza llamadas de red ni modifica la base de datos.
 */

import { computeDuplicates, parseDelimitedRows, type DuplicateEntry } from './wrSeparator';

export type ComparisonMode = 'wr-smart' | 'exact';

export type ComparisonResultFilter = 'only-col2' | 'only-col1' | 'in-both' | 'both-sides';

export interface ComparisonOptions {
  mode: ComparisonMode;
  /** En modo `wr-smart`, autocompleta números de 4 a 9 dígitos (ej. 512739 -> WR000512739). */
  autocompleteShortWr: boolean;
  /** En modo `exact`, ignora diferencias entre mayúsculas y minúsculas al comparar. */
  ignoreCase: boolean;
}

export const DEFAULT_COMPARISON_OPTIONS: ComparisonOptions = {
  mode: 'wr-smart',
  autocompleteShortWr: true,
  ignoreCase: true,
};

export interface ParsedListResult {
  /** Valores únicos en orden de primera aparición (listos para mostrar/exportar). */
  uniqueItems: string[];
  /** Total de códigos extraídos antes de deduplicar. */
  rawCount: number;
  /** Códigos repetidos dentro de la misma lista. */
  duplicates: DuplicateEntry[];
  /** Cantidad de ocurrencias extra (duplicadas). */
  duplicateOccurrences: number;
  /** Entradas/líneas que no contenían ningún código reconocible en modo `wr-smart`. */
  ignoredLines: string[];
}

export interface ComparisonResult {
  col1: ParsedListResult;
  col2: ParsedListResult;
  /** Códigos presentes en Columna 2 que NO están en Columna 1 (vista por defecto). */
  onlyInCol2: string[];
  /** Códigos presentes en Columna 1 que NO están en Columna 2. */
  onlyInCol1: string[];
  /** Códigos que coinciden en ambas columnas. */
  inBoth: string[];
}

const WR_TOKEN_REGEX = /\bWR\s*(\d{4,12})\b/gi;
const SHORT_WR_SPLIT_REGEX = /[\s,;/|()]+/;

function normalizeWrDigits(digits: string, padToNine: boolean): string {
  if (padToNine && digits.length <= 9) {
    return `WR${digits.padStart(9, '0')}`;
  }
  return `WR${digits}`;
}

function stripOuterQuotes(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function extractCodesFromEntry(entryText: string, options: ComparisonOptions): string[] {
  const clean = entryText.trim();
  if (!clean) return [];

  if (options.mode === 'exact') {
    const val = stripOuterQuotes(clean);
    return val ? [val] : [];
  }

  // Modo WRs inteligente: primero extraer tokens WR explícitos (WR + dígitos)
  const extracted: string[] = [];
  WR_TOKEN_REGEX.lastIndex = 0;
  let masked = clean;
  let match: RegExpExecArray | null;
  while ((match = WR_TOKEN_REGEX.exec(clean)) !== null) {
    extracted.push(normalizeWrDigits(match[1], options.autocompleteShortWr));
  }
  masked = masked.replace(WR_TOKEN_REGEX, ' ');

  // Si está activo el autocompletado de cortos, aceptar números aislados de 4 a 9 dígitos
  if (options.autocompleteShortWr) {
    const parts = masked.split(SHORT_WR_SPLIT_REGEX);
    for (const part of parts) {
      const token = stripOuterQuotes(part).replace(/^-+|-+$/g, '').trim();
      if (!token) continue;
      if (/^\d{4,9}$/.test(token)) {
        extracted.push(normalizeWrDigits(token, true));
      }
    }
  }

  return extracted;
}

/**
 * Extrae y deduplica una columna de códigos desde texto pegado (Excel, WhatsApp o manual).
 */
export function parseComparisonList(rawText: string, options: ComparisonOptions): ParsedListResult {
  if (!rawText || !rawText.trim()) {
    return {
      uniqueItems: [],
      rawCount: 0,
      duplicates: [],
      duplicateOccurrences: 0,
      ignoredLines: [],
    };
  }

  const rawItems: string[] = [];
  const rawPositions: number[] = [];
  const ignoredLines: string[] = [];

  if (options.mode === 'exact') {
    const lines = rawText.split(/\r?\n/);
    lines.forEach((line, idx) => {
      const clean = stripOuterQuotes(line);
      if (!clean) return;
      rawItems.push(clean);
      rawPositions.push(idx + 1);
    });
  } else {
    const rows = parseDelimitedRows(rawText, '\t');
    rows.forEach((row, idx) => {
      const entryText = row.join(' ').trim();
      if (!entryText) return;
      const found = extractCodesFromEntry(entryText, options);
      if (found.length === 0) {
        const preview = entryText.length > 60 ? `${entryText.slice(0, 60)}…` : entryText;
        ignoredLines.push(preview);
        return;
      }
      for (const code of found) {
        rawItems.push(code);
        rawPositions.push(idx + 1);
      }
    });
  }

  if (options.mode === 'exact' && options.ignoreCase) {
    // Mantener la primera grafía vista pero deduplicar case-insensitive
    const seenKeys = new Map<string, string>();
    const keyedItems: string[] = [];
    for (const item of rawItems) {
      const key = item.toUpperCase();
      if (!seenKeys.has(key)) seenKeys.set(key, item);
      keyedItems.push(key);
    }
    const dupStats = computeDuplicates(keyedItems, rawPositions);
    return {
      uniqueItems: dupStats.uniqueItems.map((k) => seenKeys.get(k) || k),
      rawCount: rawItems.length,
      duplicates: dupStats.duplicates.map((d) => ({
        ...d,
        value: seenKeys.get(d.value) || d.value,
      })),
      duplicateOccurrences: dupStats.duplicateOccurrences,
      ignoredLines,
    };
  }

  const dupStats = computeDuplicates(rawItems, rawPositions);
  return {
    uniqueItems: dupStats.uniqueItems,
    rawCount: rawItems.length,
    duplicates: dupStats.duplicates,
    duplicateOccurrences: dupStats.duplicateOccurrences,
    ignoredLines,
  };
}

function getComparisonKey(value: string, options: ComparisonOptions): string {
  if (options.mode === 'wr-smart' || options.ignoreCase) {
    return value.toUpperCase();
  }
  return value;
}

/**
 * Compara Lista 1 (referencia) vs Lista 2 (comparación) y retorna las diferencias y coincidencias.
 */
export function compareWrLists(
  rawCol1: string,
  rawCol2: string,
  options: ComparisonOptions = DEFAULT_COMPARISON_OPTIONS
): ComparisonResult {
  const col1 = parseComparisonList(rawCol1, options);
  const col2 = parseComparisonList(rawCol2, options);

  const set1 = new Set(col1.uniqueItems.map((item) => getComparisonKey(item, options)));
  const set2 = new Set(col2.uniqueItems.map((item) => getComparisonKey(item, options)));

  const onlyInCol2: string[] = [];
  const inBoth: string[] = [];
  const onlyInCol1: string[] = [];

  for (const item of col2.uniqueItems) {
    if (set1.has(getComparisonKey(item, options))) {
      inBoth.push(item);
    } else {
      onlyInCol2.push(item);
    }
  }

  for (const item of col1.uniqueItems) {
    if (!set2.has(getComparisonKey(item, options))) {
      onlyInCol1.push(item);
    }
  }

  return {
    col1,
    col2,
    onlyInCol2,
    onlyInCol1,
    inBoth,
  };
}

/**
 * Obtiene la etiqueta legible del filtro seleccionado para la Columna 3.
 */
export function getResultFilterLabel(
  filter: ComparisonResultFilter,
  labelCol1: string,
  labelCol2: string
): string {
  const l1 = labelCol1.trim() || 'Lista 1';
  const l2 = labelCol2.trim() || 'Lista 2';
  switch (filter) {
    case 'only-col2':
      return `En ${l2} pero NO en ${l1}`;
    case 'only-col1':
      return `En ${l1} pero NO en ${l2}`;
    case 'in-both':
      return `Coinciden (${l1} y ${l2})`;
    case 'both-sides':
      return `Diferencias (ambos lados)`;
  }
}

function getActiveResultList(
  result: ComparisonResult,
  filter: ComparisonResultFilter
): string[] {
  if (filter === 'only-col2') return result.onlyInCol2;
  if (filter === 'only-col1') return result.onlyInCol1;
  if (filter === 'in-both') return result.inBoth;
  return result.onlyInCol2;
}

/**
 * Genera TSV de 3 columnas (listo para pegar directo en Excel).
 */
export function buildThreeColumnTsv(
  result: ComparisonResult,
  labelCol1: string,
  labelCol2: string,
  filter: ComparisonResultFilter
): string {
  const h1 = labelCol1.trim() || 'Lista 1 (Referencia)';
  const h2 = labelCol2.trim() || 'Lista 2 (Comparación)';

  if (filter === 'both-sides') {
    const h3 = `Solo en ${h2}`;
    const h4 = `Solo en ${h1}`;
    const maxLen = Math.max(
      result.col1.uniqueItems.length,
      result.col2.uniqueItems.length,
      result.onlyInCol2.length,
      result.onlyInCol1.length
    );
    const lines = [`${h1}\t${h2}\t${h3}\t${h4}`];
    for (let i = 0; i < maxLen; i++) {
      lines.push(
        [
          result.col1.uniqueItems[i] || '',
          result.col2.uniqueItems[i] || '',
          result.onlyInCol2[i] || '',
          result.onlyInCol1[i] || '',
        ].join('\t')
      );
    }
    return lines.join('\n');
  }

  const col3 = getActiveResultList(result, filter);
  const h3 = getResultFilterLabel(filter, h1, h2);
  const maxLen = Math.max(result.col1.uniqueItems.length, result.col2.uniqueItems.length, col3.length);
  const lines = [`${h1}\t${h2}\t${h3}`];
  for (let i = 0; i < maxLen; i++) {
    lines.push(
      [
        result.col1.uniqueItems[i] || '',
        result.col2.uniqueItems[i] || '',
        col3[i] || '',
      ].join('\t')
    );
  }
  return lines.join('\n');
}

/**
 * Genera filas estructuradas para `exportToExcel` (.xlsx).
 */
export function buildComparisonExcelRows(
  result: ComparisonResult,
  labelCol1: string,
  labelCol2: string
): Record<string, string | number>[] {
  const h1 = labelCol1.trim() || 'Lista 1 (Referencia)';
  const h2 = labelCol2.trim() || 'Lista 2 (Comparación)';
  const h3 = `Solo en ${h2} (NO en ${h1})`;
  const h4 = `Solo en ${h1} (NO en ${h2})`;
  const h5 = `Coinciden (en ambas)`;

  const maxLen = Math.max(
    result.col1.uniqueItems.length,
    result.col2.uniqueItems.length,
    result.onlyInCol2.length,
    result.onlyInCol1.length,
    result.inBoth.length
  );

  if (maxLen === 0) return [];

  const rows: Record<string, string | number>[] = [];
  for (let i = 0; i < maxLen; i++) {
    rows.push({
      '#': i + 1,
      [h1]: result.col1.uniqueItems[i] || '',
      [h2]: result.col2.uniqueItems[i] || '',
      [h3]: result.onlyInCol2[i] || '',
      [h4]: result.onlyInCol1[i] || '',
      [h5]: result.inBoth[i] || '',
    });
  }
  return rows;
}
