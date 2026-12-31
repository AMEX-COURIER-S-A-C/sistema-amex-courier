import writeXlsxFile, { type SheetData } from 'write-excel-file/browser';
import { parseMoneyOrZero, roundMoney } from '@/lib/utils/money';
import { extractAndNormalizeWrsFromCell, cleanTrackingValue } from '../services/wr-matching';

export const QUICK_COBRO_LOGO_SRC = '/images/logo-amex-clean.png';
export const QUICK_COBRO_DEFAULT_TITLE = 'RESUMEN DE COBRO';

let cachedQuickCobroLogo: HTMLImageElement | null = null;
let loadingQuickCobroLogoPromise: Promise<HTMLImageElement | null> | null = null;

/**
 * Precarga y memoriza el logotipo oficial de Amex Courier para dibujarlo sin parpadeos en el Canvas Ultra-HD.
 */
export function loadQuickCobroBrandLogo(): Promise<HTMLImageElement | null> {
  if (typeof window === 'undefined' || typeof Image === 'undefined') {
    return Promise.resolve(null);
  }
  if (cachedQuickCobroLogo && cachedQuickCobroLogo.complete && cachedQuickCobroLogo.naturalWidth > 0) {
    return Promise.resolve(cachedQuickCobroLogo);
  }
  if (loadingQuickCobroLogoPromise) {
    return loadingQuickCobroLogoPromise;
  }

  loadingQuickCobroLogoPromise = new Promise<HTMLImageElement | null>((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      cachedQuickCobroLogo = img;
      resolve(img);
    };
    img.onerror = () => {
      loadingQuickCobroLogoPromise = null;
      resolve(null);
    };
    img.src = QUICK_COBRO_LOGO_SRC;
  });

  return loadingQuickCobroLogoPromise;
}

/**
 * Resuelve el título principal fijo ("RESUMEN DE COBRO") y el subtítulo (texto personalizado o fecha actual en Lima).
 */
export function resolveQuickCobroHeaderMeta(
  customSubtitle?: string,
  now: Date = new Date()
): { mainTitle: string; subtitle: string } {
  const cleanCustom = String(customSubtitle || '').trim();
  if (cleanCustom) {
    return { mainTitle: QUICK_COBRO_DEFAULT_TITLE, subtitle: cleanCustom };
  }
  const fechaLima = new Intl.DateTimeFormat('es-PE', {
    timeZone: 'America/Lima',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(now);
  return {
    mainTitle: QUICK_COBRO_DEFAULT_TITLE,
    subtitle: `Fecha: ${fechaLima}`,
  };
}

export type QuickCobroBuiltinColumnKey = 'consignatario' | 'peso' | 'precio' | 'wr' | 'tracking';

export interface QuickCobroColumnConfig {
  key: string;
  label: string;
  visible: boolean;
  isCustom?: boolean;
  align?: 'left' | 'center' | 'right';
  weight?: number;
}

export const DEFAULT_QUICK_COBRO_COLUMNS: ReadonlyArray<QuickCobroColumnConfig> = [
  { key: 'consignatario', label: 'CONSIGNATARIO', visible: true, align: 'left', weight: 288 },
  { key: 'peso', label: 'PESO (KG)', visible: true, align: 'right', weight: 108 },
  { key: 'precio', label: 'PRECIO $', visible: true, align: 'right', weight: 138 },
  { key: 'wr', label: 'CODIGO WAREHOUSE', visible: true, align: 'center', weight: 192 },
  { key: 'tracking', label: 'TRACKING', visible: true, align: 'left', weight: 306 },
];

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
  /** Indica si tarifaAplicada proviene de una tarifa personalizada del cliente en Cobros */
  tarifaPersonalizada?: boolean;
  /** Valores para columnas personalizadas creadas por el usuario (key -> texto) */
  customValues?: Record<string, string>;
  /** Filas originales fusionadas cuando esta fila agrupa 2 o más WRs (permite desagrupar sin pérdida). */
  groupedRows?: QuickCobroRow[];
}

/**
 * Normaliza una configuración de columnas asegurando que existan las 5 base y al menos 1 visible.
 */
export function normalizeQuickCobroColumns(
  columns?: ReadonlyArray<QuickCobroColumnConfig> | null
): QuickCobroColumnConfig[] {
  if (!Array.isArray(columns) || columns.length === 0) {
    return DEFAULT_QUICK_COBRO_COLUMNS.map((c) => ({ ...c }));
  }

  const byKey = new Map<string, QuickCobroColumnConfig>();
  const ordered: QuickCobroColumnConfig[] = [];

  for (const col of columns) {
    if (!col || typeof col.key !== 'string' || !col.key.trim()) continue;
    const key = col.key.trim();
    if (byKey.has(key)) continue;
    const builtin = DEFAULT_QUICK_COBRO_COLUMNS.find((d) => d.key === key);
    const normalized: QuickCobroColumnConfig = {
      key,
      label: typeof col.label === 'string' && col.label.trim() ? col.label.trim() : builtin?.label || key.toUpperCase(),
      visible: col.visible !== false,
      isCustom: builtin ? false : true,
      align: col.align || builtin?.align || 'left',
      weight: typeof col.weight === 'number' && col.weight > 0 ? col.weight : builtin?.weight || 175,
    };
    byKey.set(key, normalized);
    ordered.push(normalized);
  }

  // Asegurar presencia de las 5 columnas base aunque un borrador antiguo no las incluya
  for (const builtin of DEFAULT_QUICK_COBRO_COLUMNS) {
    if (!byKey.has(builtin.key)) {
      ordered.push({ ...builtin });
    }
  }

  if (!ordered.some((c) => c.visible)) {
    ordered[0] = { ...ordered[0], visible: true };
  }

  return ordered;
}

export function getVisibleQuickCobroColumns(
  columns?: ReadonlyArray<QuickCobroColumnConfig> | null
): QuickCobroColumnConfig[] {
  const normalized = normalizeQuickCobroColumns(columns);
  const visible = normalized.filter((c) => c.visible);
  return visible.length > 0 ? visible : [{ ...DEFAULT_QUICK_COBRO_COLUMNS[0] }];
}

export function createCustomQuickCobroColumn(label: string): QuickCobroColumnConfig {
  const cleanLabel = String(label || '').trim().toUpperCase() || 'EXTRA';
  const slug = cleanLabel
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 20);
  const uniqueSuffix = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
  return {
    key: `custom_${slug || 'col'}_${uniqueSuffix}`,
    label: cleanLabel,
    visible: true,
    isCustom: true,
    align: 'left',
    weight: 180,
  };
}

/**
 * Parsea texto numérico en vivo permitiendo escribir decimales parciales ("6.", "6,5", "")
 * sin bloquear el cursor ni borrar el valor por caracteres transitorios.
 */
export function parseEditableDecimalInput(rawValue: string): { valid: boolean; value: number | null } {
  const normalized = String(rawValue ?? '')
    .replace(',', '.')
    .trim();
  if (normalized === '') {
    return { valid: true, value: null };
  }
  if (!/^\d*\.?\d*$/.test(normalized)) {
    return { valid: false, value: null };
  }
  if (normalized === '.') {
    return { valid: true, value: null };
  }
  const parsed = Number(normalized);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return { valid: false, value: null };
  }
  return { valid: true, value: parsed };
}

/**
 * Actualiza una celda (base o personalizada) de una fila con recálculo automático en vivo:
 * - Editar PESO recalcula PRECIO $ si la fila tiene tarifaAplicada o existe tarifa global > 0.
 * - Editar PRECIO $ actualiza el monto directamente reflejándose al instante en totales e imagen.
 * - Editar CONSIGNATARIO aplica automáticamente la tarifa personalizada del cliente si existe en Cobros;
 *   si no tiene tarifa personalizada, conserva la tarifa global $/kg o el precio actual de la fila.
 */
export function updateQuickCobroRowField(
  rows: ReadonlyArray<QuickCobroRow>,
  id: string,
  field: string,
  rawValue: string,
  options?: {
    fallbackRate?: number;
    getTarifaCliente?: (clienteNombre: string) => { tarifa: number; personalizada: boolean };
  }
): { rows: QuickCobroRow[]; recalculatedPrice: boolean } {
  let recalculatedPrice = false;
  const fallbackRate = parseMoneyOrZero(options?.fallbackRate ?? 0);

  const nextRows = rows.map((r) => {
    if (r.id !== id) return r;

    if (field === 'peso') {
      const parsed = parseEditableDecimalInput(rawValue);
      if (!parsed.valid) return r;
      const nextPeso = parsed.value;
      const effectiveRate = parseMoneyOrZero(r.tarifaAplicada ?? 0) || fallbackRate;
      if (effectiveRate > 0) {
        recalculatedPrice = true;
        return {
          ...r,
          peso: nextPeso,
          precio: nextPeso !== null && nextPeso > 0 ? roundMoney(nextPeso * effectiveRate) : null,
          tarifaAplicada: effectiveRate,
        };
      }
      return { ...r, peso: nextPeso };
    }

    if (field === 'precio') {
      const parsed = parseEditableDecimalInput(rawValue);
      if (!parsed.valid) return r;
      return {
        ...r,
        precio: parsed.value,
      };
    }

    if (field === 'consignatario') {
      const trimmedName = rawValue.trim();
      const baseUpdated: QuickCobroRow = {
        ...r,
        consignatario: rawValue,
        consignatarioTib: rawValue,
        cuentaPortal: undefined,
      };

      const hasPeso = typeof r.peso === 'number' && Number.isFinite(r.peso) && r.peso > 0;
      const clientTarifaInfo = trimmedName && options?.getTarifaCliente ? options.getTarifaCliente(trimmedName) : null;
      const customRate = clientTarifaInfo?.personalizada ? parseMoneyOrZero(clientTarifaInfo.tarifa) : 0;

      if (customRate > 0) {
        if (hasPeso) {
          recalculatedPrice = true;
          return {
            ...baseUpdated,
            precio: roundMoney(r.peso! * customRate),
            tarifaAplicada: customRate,
            tarifaPersonalizada: true,
          };
        }
        return {
          ...baseUpdated,
          tarifaAplicada: customRate,
          tarifaPersonalizada: true,
        };
      }

      // Si antes tenía tarifa personalizada de otro cliente y hay tarifa global $/kg, restaurar la global
      if (r.tarifaPersonalizada && fallbackRate > 0) {
        if (hasPeso) {
          recalculatedPrice = true;
          return {
            ...baseUpdated,
            precio: roundMoney(r.peso! * fallbackRate),
            tarifaAplicada: fallbackRate,
            tarifaPersonalizada: false,
          };
        }
        return {
          ...baseUpdated,
          tarifaAplicada: fallbackRate,
          tarifaPersonalizada: false,
        };
      }

      // Si no tenía precio asignado aún pero existe tarifa global $/kg y peso válido, calcularlo
      if (r.precio === null && fallbackRate > 0 && hasPeso) {
        recalculatedPrice = true;
        return {
          ...baseUpdated,
          precio: roundMoney(r.peso! * fallbackRate),
          tarifaAplicada: fallbackRate,
          tarifaPersonalizada: false,
        };
      }

      return {
        ...baseUpdated,
        tarifaPersonalizada: false,
      };
    }

    if (field === 'wr') {
      return { ...r, wr: rawValue.toUpperCase() };
    }

    if (field === 'tracking') {
      return { ...r, tracking: rawValue.toUpperCase() };
    }

    return {
      ...r,
      customValues: {
        ...(r.customValues || {}),
        [field]: rawValue,
      },
    };
  });

  return { rows: nextRows, recalculatedPrice };
}

/**
 * Agrupa todas las filas del mismo consignatario (sin distinguir mayúsculas ni espacios)
 * conservando el orden de primera aparición de cada cliente y el orden interno de sus filas.
 */
export function groupQuickCobroRowsByClientPreservingOrder(
  rows: ReadonlyArray<QuickCobroRow>
): QuickCobroRow[] {
  const buckets = new Map<string, QuickCobroRow[]>();
  const order: string[] = [];

  for (const row of rows) {
    const key = (row.consignatario || 'SIN NOMBRE').trim().toUpperCase();
    let list = buckets.get(key);
    if (!list) {
      list = [];
      buckets.set(key, list);
      order.push(key);
    }
    list.push(row);
  }

  const grouped: QuickCobroRow[] = [];
  for (const key of order) {
    const list = buckets.get(key);
    if (list) grouped.push(...list);
  }
  return grouped;
}

export function moveQuickCobroRow(
  rows: ReadonlyArray<QuickCobroRow>,
  id: string,
  direction: 'up' | 'down'
): QuickCobroRow[] {
  const index = rows.findIndex((r) => r.id === id);
  if (index === -1) return [...rows];
  const targetIndex = direction === 'up' ? index - 1 : index + 1;
  if (targetIndex < 0 || targetIndex >= rows.length) return [...rows];
  const copy = [...rows];
  const [item] = copy.splice(index, 1);
  copy.splice(targetIndex, 0, item);
  return copy;
}

export function getQuickCobroRowBultoCount(row: QuickCobroRow): number {
  return Array.isArray(row.groupedRows) && row.groupedRows.length > 0 ? row.groupedRows.length : 1;
}

function joinUniqueSeparated(values: ReadonlyArray<string>, separator = ' / '): string {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of values) {
    const clean = String(raw || '').trim();
    if (!clean || clean === '-' || clean === '—') continue;
    const key = clean.toUpperCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
  }
  return out.join(separator);
}

function flattenSourceRows(rows: ReadonlyArray<QuickCobroRow>): QuickCobroRow[] {
  const out: QuickCobroRow[] = [];
  for (const r of rows) {
    if (Array.isArray(r.groupedRows) && r.groupedRows.length > 0) {
      out.push(
        ...r.groupedRows.map((sub) => ({
          ...sub,
          customValues: sub.customValues ? { ...sub.customValues } : undefined,
        }))
      );
    } else {
      out.push({
        ...r,
        groupedRows: undefined,
        customValues: r.customValues ? { ...r.customValues } : undefined,
      });
    }
  }
  return out;
}

function buildMergedQuickCobroRow(
  targetRows: ReadonlyArray<QuickCobroRow>,
  fallbackTarifa?: number
): QuickCobroRow {
  const sourceRows = flattenSourceRows(targetRows);
  const first = targetRows[0];

  const wrJoined = joinUniqueSeparated(
    sourceRows.flatMap((r) => String(r.wr || '').split(/\s*\/\s*/))
  );
  const trackingJoined = joinUniqueSeparated(
    sourceRows.flatMap((r) =>
      String(r.tracking || '')
        .split(/\s*\/\s*/)
        .map((t) => cleanTrackingValue(t))
    )
  );
  const tipoJoined = joinUniqueSeparated(sourceRows.map((r) => r.tipo || ''));

  const numericPesos = sourceRows
    .map((r) => r.peso)
    .filter((p): p is number => typeof p === 'number' && Number.isFinite(p));
  const pesoSum = numericPesos.length > 0 ? roundMoney(numericPesos.reduce((acc, p) => acc + p, 0)) : null;

  const appliedRateRow = targetRows.find(
    (r) => typeof r.tarifaAplicada === 'number' && Number.isFinite(r.tarifaAplicada) && r.tarifaAplicada > 0
  );
  const effectiveRate =
    appliedRateRow?.tarifaAplicada ??
    (typeof fallbackTarifa === 'number' && Number.isFinite(fallbackTarifa) && fallbackTarifa > 0
      ? fallbackTarifa
      : undefined);

  const numericPrecios = targetRows
    .map((r) => r.precio)
    .filter((p): p is number => typeof p === 'number' && Number.isFinite(p));

  let mergedPrecio: number | null = null;
  if (effectiveRate && pesoSum !== null && pesoSum > 0) {
    mergedPrecio = roundMoney(pesoSum * effectiveRate);
  } else if (numericPrecios.length > 0) {
    mergedPrecio = roundMoney(numericPrecios.reduce((acc, p) => acc + p, 0));
  }

  const allCustomKeys = new Set<string>();
  for (const r of sourceRows) {
    if (r.customValues) {
      for (const k of Object.keys(r.customValues)) allCustomKeys.add(k);
    }
  }
  const mergedCustomValues: Record<string, string> = {};
  for (const key of allCustomKeys) {
    const joined = joinUniqueSeparated(sourceRows.map((r) => r.customValues?.[key] || ''));
    if (joined) mergedCustomValues[key] = joined;
  }

  return {
    id: `grp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    wr: wrJoined || first.wr,
    consignatario: first.consignatario,
    consignatarioTib: first.consignatarioTib,
    cuentaPortal: first.cuentaPortal,
    peso: pesoSum,
    precio: mergedPrecio,
    tracking: trackingJoined,
    tipo: tipoJoined || first.tipo || 'CAJA',
    encontrado: sourceRows.every((r) => r.encontrado),
    tarifaAplicada: effectiveRate,
    tarifaPersonalizada: appliedRateRow?.tarifaPersonalizada,
    customValues: Object.keys(mergedCustomValues).length > 0 ? mergedCustomValues : undefined,
    groupedRows: sourceRows,
  };
}

/**
 * Agrupa 2 o más filas seleccionadas en una sola fila consolidada sumando sus pesos,
 * uniendo WRs y Trackings con " / " y recalculando el precio.
 */
export function mergeQuickCobroRows(
  rows: ReadonlyArray<QuickCobroRow>,
  selectedIds: ReadonlyArray<string>,
  options?: { fallbackTarifa?: number }
): QuickCobroRow[] {
  const selectedSet = new Set(selectedIds);
  const selectedRows = rows.filter((r) => selectedSet.has(r.id));
  if (selectedRows.length < 2) return [...rows];

  const merged = buildMergedQuickCobroRow(selectedRows, options?.fallbackTarifa);
  const firstId = selectedRows[0].id;
  const result: QuickCobroRow[] = [];

  for (const r of rows) {
    if (r.id === firstId) {
      result.push(merged);
    } else if (!selectedSet.has(r.id)) {
      result.push(r);
    }
  }

  return result;
}

/**
 * Cuenta cuántas filas individuales (< maxWeightKg) son elegibles para auto-agruparse por cliente.
 */
export function countAutoGroupEligibleRows(
  rows: ReadonlyArray<QuickCobroRow>,
  maxWeightKg = 1
): { eligibleRows: number; eligibleClients: number } {
  const byClient = new Map<string, number>();
  for (const r of rows) {
    if (Array.isArray(r.groupedRows) && r.groupedRows.length > 1) continue;
    if (typeof r.peso !== 'number' || !Number.isFinite(r.peso) || r.peso <= 0 || r.peso >= maxWeightKg) continue;
    const key = (r.consignatario || r.consignatarioTib || '').trim().toUpperCase();
    if (!key) continue;
    byClient.set(key, (byClient.get(key) || 0) + 1);
  }
  let eligibleRows = 0;
  let eligibleClients = 0;
  for (const cnt of byClient.values()) {
    if (cnt >= 2) {
      eligibleClients++;
      eligibleRows += cnt;
    }
  }
  return { eligibleRows, eligibleClients };
}

/**
 * Agrupa automáticamente por cliente todas las filas individuales con peso < maxWeightKg (default 1 kg)
 * en una sola fila consolidada por cliente (solo cuando el cliente tiene 2 o más paquetes < 1 kg).
 */
export function autoGroupSmallQuickCobroRows(
  rows: ReadonlyArray<QuickCobroRow>,
  options?: { maxWeightKg?: number; fallbackTarifa?: number }
): { rows: QuickCobroRow[]; groupsCreated: number; rowsMerged: number } {
  const maxWeightKg = options?.maxWeightKg ?? 1;
  const clientGroups = new Map<string, QuickCobroRow[]>();

  for (const r of rows) {
    if (Array.isArray(r.groupedRows) && r.groupedRows.length > 1) continue;
    if (typeof r.peso !== 'number' || !Number.isFinite(r.peso) || r.peso <= 0 || r.peso >= maxWeightKg) continue;
    const key = (r.consignatario || r.consignatarioTib || '').trim().toUpperCase();
    if (!key) continue;
    const list = clientGroups.get(key) || [];
    list.push(r);
    clientGroups.set(key, list);
  }

  const firstIdToMerged = new Map<string, QuickCobroRow>();
  const skipIds = new Set<string>();
  let groupsCreated = 0;
  let rowsMerged = 0;

  for (const list of clientGroups.values()) {
    if (list.length < 2) continue;
    const merged = buildMergedQuickCobroRow(list, options?.fallbackTarifa);
    firstIdToMerged.set(list[0].id, merged);
    for (let i = 1; i < list.length; i++) {
      skipIds.add(list[i].id);
    }
    groupsCreated++;
    rowsMerged += list.length;
  }

  if (groupsCreated === 0) {
    return { rows: [...rows], groupsCreated: 0, rowsMerged: 0 };
  }

  const nextRows: QuickCobroRow[] = [];
  for (const r of rows) {
    if (firstIdToMerged.has(r.id)) {
      nextRows.push(firstIdToMerged.get(r.id)!);
    } else if (!skipIds.has(r.id)) {
      nextRows.push(r);
    }
  }

  return { rows: nextRows, groupsCreated, rowsMerged };
}

/**
 * Desagrupa una fila consolidada restaurando sus filas originales en la misma posición.
 */
export function unmergeQuickCobroRow(
  rows: ReadonlyArray<QuickCobroRow>,
  rowId: string
): QuickCobroRow[] {
  const result: QuickCobroRow[] = [];
  const usedIds = new Set(rows.map((r) => r.id));

  for (const r of rows) {
    if (r.id === rowId && Array.isArray(r.groupedRows) && r.groupedRows.length > 0) {
      r.groupedRows.forEach((sub, idx) => {
        const nextId = usedIds.has(sub.id) ? `${sub.id}-u${Date.now()}-${idx}` : sub.id;
        usedIds.add(nextId);
        result.push({
          ...sub,
          id: nextId,
          groupedRows: undefined,
          customValues: sub.customValues ? { ...sub.customValues } : undefined,
        });
      });
    } else {
      result.push(r);
    }
  }
  return result;
}

/**
 * Desagrupa todas las filas consolidadas de la tabla.
 */
export function unmergeAllQuickCobroRows(rows: ReadonlyArray<QuickCobroRow>): QuickCobroRow[] {
  let current = [...rows];
  const groupedIds = rows
    .filter((r) => Array.isArray(r.groupedRows) && r.groupedRows.length > 0)
    .map((r) => r.id);
  for (const id of groupedIds) {
    current = unmergeQuickCobroRow(current, id);
  }
  return current;
}

export function duplicateQuickCobroRow(rows: ReadonlyArray<QuickCobroRow>, id: string): QuickCobroRow[] {
  const index = rows.findIndex((r) => r.id === id);
  if (index === -1) return [...rows];
  const original = rows[index];
  const clone: QuickCobroRow = {
    ...original,
    id: `dup-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    customValues: original.customValues ? { ...original.customValues } : undefined,
    groupedRows: original.groupedRows
      ? original.groupedRows.map((sub, i) => ({
          ...sub,
          id: `${sub.id}-c${Date.now()}-${i}`,
          customValues: sub.customValues ? { ...sub.customValues } : undefined,
        }))
      : undefined,
  };
  const copy = [...rows];
  copy.splice(index + 1, 0, clone);
  return copy;
}

export function getQuickCobroCellRawText(row: QuickCobroRow, colKey: string): string {
  switch (colKey) {
    case 'consignatario':
      return row.consignatario || '';
    case 'peso':
      return formatNum(row.peso);
    case 'precio':
      return formatNum(row.precio);
    case 'wr':
      return row.wr || '';
    case 'tracking':
      return cleanTrackingValue(row.tracking || '');
    default:
      return row.customValues?.[colKey] || '';
  }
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
  let count = 0;

  for (const r of rows) {
    const subRows = Array.isArray(r.groupedRows) && r.groupedRows.length > 0 ? r.groupedRows : null;
    if (subRows) {
      count += subRows.length;
      encontrados += subRows.filter((s) => s.encontrado).length;
    } else {
      count += 1;
      if (r.encontrado) encontrados++;
    }
    if (typeof r.peso === 'number' && Number.isFinite(r.peso)) {
      pesoTotal += r.peso;
    }
    if (typeof r.precio === 'number' && Number.isFinite(r.precio)) {
      precioTotal += r.precio;
    }
  }

  return {
    count,
    encontrados,
    noEncontrados: count - encontrados,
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
      tarifaPersonalizada: false,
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
      tarifaPersonalizada: Boolean(info?.personalizada),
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
 * Construye el texto TSV (columnas visibles configuradas + TOTAL) para pegar directamente en Excel / Sheets.
 */
export function buildQuickCobroTsv(
  rows: ReadonlyArray<QuickCobroRow>,
  options?: { columns?: ReadonlyArray<QuickCobroColumnConfig> }
): string {
  const totals = calculateQuickCobroTotals(rows);
  const visibleCols = getVisibleQuickCobroColumns(options?.columns);
  const lines: string[] = [visibleCols.map((c) => c.label.replace(/\t|\r|\n/g, ' ').trim()).join('\t')];

  for (const r of rows) {
    lines.push(
      visibleCols
        .map((c) => getQuickCobroCellRawText(r, c.key).replace(/\t|\r|\n/g, ' ').trim())
        .join('\t')
    );
  }

  lines.push(
    visibleCols
      .map((c, idx) => {
        if (c.key === 'peso') return formatNum(totals.pesoTotal);
        if (c.key === 'precio') return formatNum(totals.precioTotal);
        if (idx === 0) return 'TOTAL';
        return '';
      })
      .join('\t')
  );
  return lines.join('\n');
}

/**
 * Construye tabla HTML estilizada con estética ejecutiva AMEX (columnas visibles + TOTAL)
 * para pegado enriquecido en Excel (mantiene 1 celda por fila para no romper filtros/orden).
 */
export function buildQuickCobroHtmlTable(
  rows: ReadonlyArray<QuickCobroRow>,
  options?: { columns?: ReadonlyArray<QuickCobroColumnConfig> }
): string {
  const totals = calculateQuickCobroTotals(rows);
  const visibleCols = getVisibleQuickCobroColumns(options?.columns);
  const hasPrices = rows.some((r) => typeof r.precio === 'number' && Number.isFinite(r.precio) && r.precio > 0);
  const thStyle =
    'background:#0F172A;color:#F8FAFC;font-weight:bold;border:1px solid #1E293B;border-bottom:2px solid #F59E0B;padding:7px 10px;text-align:center;font-family:Calibri,Arial,sans-serif;font-size:10.5pt;';
  const tdBase =
    'border:1px solid #CBD5E1;padding:6px 8px;font-family:Calibri,Arial,sans-serif;font-size:10.5pt;color:#0F172A;';
  const tdTotal =
    'background:#F1F5F9;color:#0F172A;font-weight:bold;border:1px solid #CBD5E1;border-top:2px solid #0F172A;border-bottom:2px solid #0F172A;padding:7px 10px;font-family:Calibri,Arial,sans-serif;font-size:11pt;';

  const bodyRows = rows
    .map((r, idx) => {
      const rowBg = idx % 2 === 1 ? '#F8FAFC' : '#FFFFFF';
      const priceBg = idx % 2 === 1 ? '#E8F2FF' : '#F0F7FF';
      const cells = visibleCols
        .map((col) => {
          if (col.key === 'consignatario') {
            return `<td style="${tdBase}background:${rowBg};text-align:left;font-weight:600;">${escapeHtml(r.consignatario || '')}</td>`;
          }
          if (col.key === 'peso') {
            return `<td style="${tdBase}background:${rowBg};text-align:right;mso-number-format:'0.00';">${formatNum(r.peso)}</td>`;
          }
          if (col.key === 'precio') {
            return `<td style="${tdBase}background:${priceBg};text-align:right;font-weight:600;mso-number-format:'&quot;$&quot; #,##0.00';">${formatNum(r.precio)}</td>`;
          }
          if (col.key === 'wr') {
            return `<td style="${tdBase}background:${rowBg};text-align:center;font-family:Consolas,monospace;">${escapeHtml(r.wr || '')}</td>`;
          }
          if (col.key === 'tracking') {
            return `<td style="${tdBase}background:${rowBg};text-align:left;font-family:Consolas,monospace;color:#334155;">${escapeHtml(cleanTrackingValue(r.tracking || ''))}</td>`;
          }
          return `<td style="${tdBase}background:${rowBg};text-align:left;">${escapeHtml(r.customValues?.[col.key] || '')}</td>`;
        })
        .join('');
      return `<tr>${cells}</tr>`;
    })
    .join('');

  const pesoIdx = visibleCols.findIndex((c) => c.key === 'peso');
  const precioIdx = visibleCols.findIndex((c) => c.key === 'precio');
  const lastNumericIdx = Math.max(pesoIdx, precioIdx);
  const footerCells: string[] = [];

  for (let i = 0; i < visibleCols.length; i++) {
    const col = visibleCols[i];
    if (lastNumericIdx >= 0 && i > lastNumericIdx) {
      const remaining = visibleCols.length - i;
      const spanAttr = remaining > 1 ? ` colspan="${remaining}"` : '';
      footerCells.push(
        `<td${spanAttr} style="${tdTotal}text-align:right;font-weight:normal;font-size:9.5pt;color:#64748B;">${hasPrices ? 'Montos expresados en USD ($)' : 'AMEX COURIER S.A.C.'}</td>`
      );
      break;
    }
    if (col.key === 'peso') {
      footerCells.push(
        `<td style="${tdTotal}text-align:right;mso-number-format:'0.00';">${formatNum(totals.pesoTotal)}</td>`
      );
    } else if (col.key === 'precio') {
      footerCells.push(
        `<td style="${tdTotal}background:${hasPrices ? '#E0EEFF' : '#F1F5F9'};text-align:right;mso-number-format:'&quot;$&quot; #,##0.00';">${hasPrices ? formatNum(totals.precioTotal) : ''}</td>`
      );
    } else if (i === 0) {
      footerCells.push(
        `<td style="${tdTotal}text-align:left;">TOTAL (${totals.count} ${totals.count === 1 ? 'bulto' : 'bultos'})</td>`
      );
    } else {
      footerCells.push(`<td style="${tdTotal}"></td>`);
    }
  }

  return (
    `<table style="border-collapse:collapse;border:1px solid #0F172A;">` +
    `<thead><tr>${visibleCols.map((c) => `<th style="${thStyle}">${escapeHtml(c.label)}</th>`).join('')}</tr></thead>` +
    `<tbody>${bodyRows}</tbody>` +
    `<tfoot><tr>${footerCells.join('')}</tr></tfoot>` +
    `</table>`
  );
}

/**
 * Copia la tabla configurada al portapapeles como HTML + TSV para pegar limpio en Excel.
 */
export async function copyQuickCobroForExcel(
  rows: ReadonlyArray<QuickCobroRow>,
  options?: { columns?: ReadonlyArray<QuickCobroColumnConfig> }
): Promise<void> {
  const tsv = buildQuickCobroTsv(rows, options);
  const html = buildQuickCobroHtmlTable(rows, options);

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
    const bultos = getQuickCobroRowBultoCount(rows[i]);
    const last = spans[spans.length - 1];
    if (last && last.name === name) {
      last.endIdx = i;
      last.count += bultos;
      last.pesoSum += peso;
      last.precioSum += precio;
    } else {
      spans.push({ name, startIdx: i, endIdx: i, count: bultos, pesoSum: peso, precioSum: precio });
    }
  }
  return spans;
}

interface CanvasColumnLayout extends QuickCobroColumnConfig {
  x: number;
  w: number;
}

export function computeQuickCobroCanvasColumns(
  visibleCols: ReadonlyArray<QuickCobroColumnConfig>,
  tableX: number,
  tableW: number
): CanvasColumnLayout[] {
  const totalWeight = visibleCols.reduce((acc, col) => acc + (col.weight && col.weight > 0 ? col.weight : 175), 0);
  let cursorX = tableX;
  return visibleCols.map((col, idx) => {
    const isLast = idx === visibleCols.length - 1;
    const w = isLast
      ? tableX + tableW - cursorX
      : Math.max(88, Math.round(((col.weight && col.weight > 0 ? col.weight : 175) / Math.max(totalWeight, 1)) * tableW));
    const layout: CanvasColumnLayout = { ...col, x: cursorX, w };
    cursorX += w;
    return layout;
  });
}

function excelColumnLetter(zeroBasedIndex: number): string {
  let n = zeroBasedIndex + 1;
  let result = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    result = String.fromCharCode(65 + rem) + result;
    n = Math.floor((n - 1) / 26);
  }
  return result;
}

/**
 * Genera un Canvas Ultra-HD (3x Retina) con estética ejecutiva corporativa AMEX:
 * cabecera blanca con logotipo oficial, bloque TOTAL A PAGAR a la derecha, encabezado azul marino
 * con línea de acento ámbar AMEX, columnas dinámicas (visibles, renombradas y personalizadas) y pie corporativo discreto.
 */
export function renderQuickCobroCanvas(
  rows: ReadonlyArray<QuickCobroRow>,
  options?: {
    title?: string;
    logoImage?: HTMLImageElement | null;
    columns?: ReadonlyArray<QuickCobroColumnConfig>;
  }
): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;

  const visibleCols = getVisibleQuickCobroColumns(options?.columns);
  const extraColsCount = Math.max(0, visibleCols.length - 5);

  const canvas = document.createElement('canvas');
  const dpr = 3; // 3x Ultra-HD para máxima nitidez al hacer zoom en WhatsApp
  const width = 1080 + extraColsCount * 150;
  const topAccentH = 5;
  const outerPadX = 24;
  const topPad = 18;
  const bottomPad = 18;
  const tableX = outerPadX;
  const tableW = width - outerPadX * 2;
  const brandBarHeight = 76;
  const headerGap = 16;
  const colHeaderHeight = 40;
  const baseRowHeight = 35;
  const cellLineHeight = 16.5;
  const footerHeight = 44;
  const corporateFooterH = 30;
  const visibleRows = rows.slice(0, 120);
  const hasOverflowNote = rows.length > 120;

  const FONT_SANS = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  const FONT_MONO = '"Segoe UI", "JetBrains Mono", Consolas, monospace';

  // Columnas dinámicas distribuidas proporcionalmente sobre tableW (necesarias para medir wrap por fila)
  const cols = computeQuickCobroCanvasColumns(visibleCols, tableX, tableW);
  const measureCtx = canvas.getContext('2d');

  const rowCellLines: Array<Record<string, string[]>> = [];
  const rowHeights: number[] = [];
  const rowOffsets: number[] = [];
  let bodyTotalHeight = 0;

  for (const row of visibleRows) {
    const linesMap: Record<string, string[]> = {};
    let maxLines = 1;
    if (measureCtx) {
      for (const col of cols) {
        if (col.key === 'wr') {
          const text = row.wr || '—';
          measureCtx.font = `600 12.5px ${FONT_MONO}`;
          const lines = text.includes(' / ')
            ? wrapCanvasLines(measureCtx, text, col.w - 16, 6)
            : [truncateCanvasText(measureCtx, text, col.w - 16)];
          linesMap[col.key] = lines;
          if (lines.length > maxLines) maxLines = lines.length;
        } else if (col.key === 'tracking') {
          const text = cleanTrackingValue(row.tracking || '');
          measureCtx.font = `500 12px ${FONT_MONO}`;
          const lines = text.includes(' / ')
            ? wrapCanvasLines(measureCtx, text, col.w - 24, 6)
            : [truncateCanvasText(measureCtx, text, col.w - 24)];
          linesMap[col.key] = lines;
          if (lines.length > maxLines) maxLines = lines.length;
        } else if (col.key !== 'consignatario' && col.key !== 'peso' && col.key !== 'precio') {
          const text = row.customValues?.[col.key] || '—';
          measureCtx.font = `500 12px ${FONT_SANS}`;
          const lines = text.includes(' / ')
            ? wrapCanvasLines(measureCtx, text, col.w - 22, 4)
            : [truncateCanvasText(measureCtx, text, col.w - 22)];
          linesMap[col.key] = lines;
          if (lines.length > maxLines) maxLines = lines.length;
        }
      }
    }
    const computedH = maxLines > 1 ? Math.max(baseRowHeight, Math.ceil(maxLines * cellLineHeight + 16)) : baseRowHeight;
    rowOffsets.push(bodyTotalHeight);
    rowHeights.push(computedH);
    rowCellLines.push(linesMap);
    bodyTotalHeight += computedH;
  }

  const effectiveBodyHeight = Math.max(bodyTotalHeight, baseRowHeight);
  const tableHeight = colHeaderHeight + effectiveBodyHeight + footerHeight;
  const height =
    topAccentH +
    topPad +
    brandBarHeight +
    headerGap +
    tableHeight +
    corporateFooterH +
    bottomPad;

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
  const hasPrices = rows.some((r) => typeof r.precio === 'number' && Number.isFinite(r.precio) && r.precio > 0);
  const spans = buildClientVisualSpans(visibleRows);
  const bultoLabel = totals.count === 1 ? 'bulto' : 'bultos';

  const GRID_HAIRLINE = '#E2E8F0';
  const GRID_GROUP = '#CBD5E1';
  const INK_PRIMARY = '#0F172A';
  const INK_SECONDARY = '#334155';
  const INK_MUTED = '#64748B';

  // Fondo general blanco puro
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);

  // Franja superior corporativa sutil (azul marino ejecutivo -> ámbar oficial AMEX)
  const topGrad = ctx.createLinearGradient(0, 0, width, 0);
  topGrad.addColorStop(0, '#0F172A');
  topGrad.addColorStop(0.68, '#1E3A8A');
  topGrad.addColorStop(0.84, '#EA8800');
  topGrad.addColorStop(1, '#F59E0B');
  ctx.fillStyle = topGrad;
  ctx.fillRect(0, 0, width, topAccentH);

  // Cabecera blanca ejecutiva: Logo oficial AMEX + RESUMEN DE COBRO + bloque KPI a la derecha
  const brandY = topAccentH + topPad;
  const brandH = brandBarHeight;

  const logoImg =
    options?.logoImage && options.logoImage.complete && options.logoImage.naturalWidth > 0
      ? options.logoImage
      : cachedQuickCobroLogo && cachedQuickCobroLogo.complete && cachedQuickCobroLogo.naturalWidth > 0
      ? cachedQuickCobroLogo
      : null;

  let textStartX = tableX + 4;
  if (logoImg) {
    const logoH = 50;
    const ratio = logoImg.naturalWidth / Math.max(logoImg.naturalHeight, 1);
    const logoW = Math.round(logoH * ratio);
    const logoX = tableX;
    const logoY = brandY + (brandH - logoH) / 2;
    ctx.drawImage(logoImg, logoX, logoY, logoW, logoH);

    // Separador vertical fino entre logotipo y título
    const dividerX = logoX + logoW + 18;
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(dividerX, brandY + 12);
    ctx.lineTo(dividerX, brandY + brandH - 12);
    ctx.stroke();

    textStartX = dividerX + 18;
  } else {
    ctx.fillStyle = '#EA8800';
    ctx.font = `italic 800 22px ${FONT_SANS}`;
    ctx.textAlign = 'left';
    ctx.fillText('Amex COURIER', tableX, brandY + 45);
    textStartX = tableX + 190;
  }

  // Bloque ejecutivo a la derecha (TOTAL A PAGAR destacado o RESUMEN DE CARGA si aún no hay precios)
  const kpiEyebrow = hasPrices ? 'TOTAL A PAGAR' : 'RESUMEN DE CARGA';
  const kpiPrimary = hasPrices ? `$ ${formatUsdAmount(totals.precioTotal)}` : `${totals.pesoTotal.toFixed(2)} kg`;
  const kpiMeta = hasPrices
    ? `${totals.count} ${bultoLabel}  ·  ${totals.pesoTotal.toFixed(2)} kg`
    : `${totals.count} ${bultoLabel}  ·  Precio pendiente`;

  ctx.font = `800 21px ${FONT_SANS}`;
  const primaryW = ctx.measureText(kpiPrimary).width;
  ctx.font = `600 11.5px ${FONT_SANS}`;
  const metaW = ctx.measureText(kpiMeta).width;
  const kpiBoxW = Math.max(198, Math.ceil(Math.max(primaryW, metaW)) + 34);
  const kpiBoxH = 66;
  const kpiBoxX = tableX + tableW - kpiBoxW;
  const kpiBoxY = brandY + (brandH - kpiBoxH) / 2;

  ctx.save();
  ctx.beginPath();
  ctx.roundRect(kpiBoxX, kpiBoxY, kpiBoxW, kpiBoxH, 10);
  ctx.fillStyle = '#F8FAFC';
  ctx.fill();
  ctx.clip();
  ctx.fillStyle = hasPrices ? '#EA8800' : '#1E3A8A';
  ctx.fillRect(kpiBoxX, kpiBoxY, 4, kpiBoxH);
  ctx.restore();

  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(kpiBoxX, kpiBoxY, kpiBoxW, kpiBoxH, 10);
  ctx.stroke();

  const kpiRightX = kpiBoxX + kpiBoxW - 14;
  ctx.textAlign = 'right';
  ctx.fillStyle = INK_MUTED;
  ctx.font = `700 9.5px ${FONT_SANS}`;
  ctx.fillText(kpiEyebrow, kpiRightX, kpiBoxY + 17);

  ctx.fillStyle = INK_PRIMARY;
  ctx.font = `800 21px ${FONT_SANS}`;
  ctx.fillText(kpiPrimary, kpiRightX, kpiBoxY + 41);

  ctx.fillStyle = '#475569';
  ctx.font = `600 11px ${FONT_SANS}`;
  ctx.fillText(kpiMeta, kpiRightX, kpiBoxY + 57);

  // Título y subtítulo a la izquierda del bloque KPI
  const { mainTitle, subtitle } = resolveQuickCobroHeaderMeta(options?.title);
  const maxTitleWidth = Math.max(140, kpiBoxX - textStartX - 20);

  ctx.fillStyle = INK_PRIMARY;
  ctx.font = `800 20px ${FONT_SANS}`;
  ctx.textAlign = 'left';
  ctx.fillText(truncateCanvasText(ctx, mainTitle, maxTitleWidth), textStartX, brandY + 34);

  ctx.fillStyle = INK_MUTED;
  ctx.font = `600 12.5px ${FONT_SANS}`;
  ctx.fillText(truncateCanvasText(ctx, subtitle, maxTitleWidth), textStartX, brandY + 54);

  const consignatarioIdx = cols.findIndex((c) => c.key === 'consignatario');
  const pesoIdx = cols.findIndex((c) => c.key === 'peso');
  const precioIdx = cols.findIndex((c) => c.key === 'precio');

  const colHeaderY = brandY + brandH + headerGap;
  const dataStartY = colHeaderY + colHeaderHeight;
  const footerY = dataStartY + effectiveBodyHeight;

  // Clip redondeado de toda la tarjeta de tabla para acabado ejecutivo
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(tableX, colHeaderY, tableW, tableHeight, 10);
  ctx.clip();

  // Header de columnas (Azul marino ejecutivo + línea de acento ámbar AMEX)
  const hdrGrad = ctx.createLinearGradient(tableX, colHeaderY, tableX, colHeaderY + colHeaderHeight);
  hdrGrad.addColorStop(0, '#0F172A');
  hdrGrad.addColorStop(1, '#1E293B');
  ctx.fillStyle = hdrGrad;
  ctx.fillRect(tableX, colHeaderY, tableW, colHeaderHeight);

  // Línea de acento dorado AMEX bajo el header
  ctx.fillStyle = '#F59E0B';
  ctx.fillRect(tableX, colHeaderY + colHeaderHeight - 2.5, tableW, 2.5);

  // Separadores sutiles en el header
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
  ctx.lineWidth = 1;
  for (let c = 1; c < cols.length; c++) {
    ctx.beginPath();
    ctx.moveTo(cols[c].x, colHeaderY + 9);
    ctx.lineTo(cols[c].x, colHeaderY + colHeaderHeight - 10);
    ctx.stroke();
  }

  ctx.fillStyle = '#F8FAFC';
  ctx.font = `700 11.5px ${FONT_SANS}`;
  ctx.textAlign = 'center';
  for (const col of cols) {
    ctx.fillText(truncateCanvasText(ctx, col.label.toUpperCase(), col.w - 14), col.x + col.w / 2, colHeaderY + 23.5);
  }

  // Pintar celdas de cada fila (excepto CONSIGNATARIO que se pinta fusionado por cliente)
  visibleRows.forEach((row, idx) => {
    const ry = dataStartY + rowOffsets[idx];
    const rh = rowHeights[idx];
    const missing = !row.encontrado;
    const stripe = idx % 2 === 1;
    const baseRowBg = missing ? '#FEF2F2' : stripe ? '#F8FAFC' : '#FFFFFF';
    const priceBg = missing ? '#FEE2E2' : stripe ? '#E8F2FF' : '#F0F7FF';
    const textY = ry + rh / 2 + 4.5;
    const linesMap = rowCellLines[idx] || {};

    for (const col of cols) {
      if (col.key === 'consignatario') continue;

      ctx.fillStyle = col.key === 'precio' ? priceBg : baseRowBg;
      ctx.fillRect(col.x, ry, col.w, rh);

      if (col.key === 'peso') {
        ctx.fillStyle = INK_SECONDARY;
        ctx.font = `600 13px ${FONT_MONO}`;
        ctx.textAlign = 'right';
        ctx.fillText(row.peso !== null ? row.peso.toFixed(2) : '—', col.x + col.w - 14, textY);
      } else if (col.key === 'precio') {
        if (row.precio !== null) {
          ctx.fillStyle = INK_MUTED;
          ctx.font = `600 12.5px ${FONT_MONO}`;
          ctx.textAlign = 'left';
          ctx.fillText('$', col.x + 14, textY);
          ctx.fillStyle = INK_PRIMARY;
          ctx.font = `700 13px ${FONT_MONO}`;
          ctx.textAlign = 'right';
          ctx.fillText(formatUsdAmount(row.precio), col.x + col.w - 14, textY);
        } else {
          ctx.fillStyle = '#94A3B8';
          ctx.font = `600 13px ${FONT_MONO}`;
          ctx.textAlign = 'right';
          ctx.fillText('—', col.x + col.w - 14, textY);
        }
      } else if (col.key === 'wr') {
        ctx.fillStyle = INK_PRIMARY;
        ctx.font = `600 12.5px ${FONT_MONO}`;
        ctx.textAlign = 'center';
        const lines = linesMap[col.key] || [truncateCanvasText(ctx, row.wr || '—', col.w - 16)];
        const blockH = lines.length * cellLineHeight;
        let lineY = ry + (rh - blockH) / 2 + 12.5;
        for (const ln of lines) {
          ctx.fillText(ln, col.x + col.w / 2, lineY);
          lineY += cellLineHeight;
        }
      } else if (col.key === 'tracking') {
        ctx.fillStyle = INK_SECONDARY;
        ctx.font = `500 12px ${FONT_MONO}`;
        ctx.textAlign = 'left';
        const lines = linesMap[col.key] || [truncateCanvasText(ctx, cleanTrackingValue(row.tracking || ''), col.w - 24)];
        const blockH = lines.length * cellLineHeight;
        let lineY = ry + (rh - blockH) / 2 + 12.5;
        for (const ln of lines) {
          ctx.fillText(ln, col.x + 14, lineY);
          lineY += cellLineHeight;
        }
      } else {
        const customText = row.customValues?.[col.key] || '';
        ctx.fillStyle = customText ? INK_SECONDARY : '#94A3B8';
        ctx.font = `500 12px ${FONT_SANS}`;
        ctx.textAlign = 'left';
        const lines = linesMap[col.key] || [truncateCanvasText(ctx, customText || '—', col.w - 22)];
        const blockH = lines.length * cellLineHeight;
        let lineY = ry + (rh - blockH) / 2 + 12.5;
        for (const ln of lines) {
          ctx.fillText(ln, col.x + 12, lineY);
          lineY += cellLineHeight;
        }
      }
    }
  });

  // Pintar bloques fusionados de CONSIGNATARIO si está visible
  if (consignatarioIdx >= 0) {
    const consCol = cols[consignatarioIdx];
    spans.forEach((span, spanIdx) => {
      const sy = dataStartY + rowOffsets[span.startIdx];
      let sh = 0;
      for (let rIdx = span.startIdx; rIdx <= span.endIdx; rIdx++) {
        sh += rowHeights[rIdx];
      }
      ctx.fillStyle = spanIdx % 2 === 1 ? '#FAFBFC' : '#FFFFFF';
      ctx.fillRect(consCol.x, sy, consCol.w, sh);

      const centerX = consCol.x + consCol.w / 2;
      const centerY = sy + sh / 2;

      ctx.fillStyle = INK_PRIMARY;
      ctx.textAlign = 'center';
      const spanRowCount = span.endIdx - span.startIdx + 1;
      const maxLines = spanRowCount === 1 && sh < 50 ? 2 : 3;
      ctx.font = `700 13.5px ${FONT_SANS}`;
      const lines = wrapCanvasLines(ctx, span.name, consCol.w - 28, maxLines);
      const lineHeight = 18;
      const showClientMeta = span.count >= 2 && sh >= 48;
      const metaHeight = showClientMeta ? 18 : 0;
      const totalBlockH = lines.length * lineHeight + metaHeight;
      let ty = centerY - totalBlockH / 2 + 13;

      for (const line of lines) {
        ctx.fillText(line, centerX, ty);
        ty += lineHeight;
      }

      if (showClientMeta) {
        const clientMetaText =
          spans.length > 1 && span.precioSum > 0
            ? `${span.count} bultos · ${span.pesoSum.toFixed(2)} kg · $ ${formatUsdAmount(span.precioSum)}`
            : `${span.count} bultos · ${span.pesoSum.toFixed(2)} kg`;
        ctx.fillStyle = INK_MUTED;
        ctx.font = `600 11px ${FONT_SANS}`;
        ctx.fillText(truncateCanvasText(ctx, clientMetaText, consCol.w - 24), centerX, ty + 3);
      }
    });
  }

  // Líneas de cuadrícula horizontales finas (sin atravesar el bloque fusionado de CONSIGNATARIO)
  for (let i = 1; i < visibleRows.length; i++) {
    const ly = dataStartY + rowOffsets[i];
    const isGroupBoundary = consignatarioIdx >= 0 && spans.some((s) => s.startIdx === i);
    ctx.strokeStyle = isGroupBoundary ? GRID_GROUP : GRID_HAIRLINE;
    ctx.lineWidth = isGroupBoundary ? 1.5 : 0.9;

    if (isGroupBoundary || consignatarioIdx === -1) {
      ctx.beginPath();
      ctx.moveTo(tableX, ly);
      ctx.lineTo(tableX + tableW, ly);
      ctx.stroke();
    } else {
      const consCol = cols[consignatarioIdx];
      if (consCol.x > tableX) {
        ctx.beginPath();
        ctx.moveTo(tableX, ly);
        ctx.lineTo(consCol.x, ly);
        ctx.stroke();
      }
      if (consCol.x + consCol.w < tableX + tableW) {
        ctx.beginPath();
        ctx.moveTo(consCol.x + consCol.w, ly);
        ctx.lineTo(tableX + tableW, ly);
        ctx.stroke();
      }
    }
  }

  // Líneas verticales sutiles solo en el cuerpo de datos
  ctx.strokeStyle = GRID_HAIRLINE;
  ctx.lineWidth = 0.9;
  for (let c = 1; c < cols.length; c++) {
    ctx.beginPath();
    ctx.moveTo(cols[c].x, dataStartY);
    ctx.lineTo(cols[c].x, footerY);
    ctx.stroke();
  }

  // Fila TOTAL ejecutiva (sin cajas vacías a la derecha)
  ctx.fillStyle = '#F1F5F9';
  ctx.fillRect(tableX, footerY, tableW, footerHeight);

  if (precioIdx >= 0 && hasPrices) {
    ctx.fillStyle = '#E0EEFF';
    ctx.fillRect(cols[precioIdx].x, footerY, cols[precioIdx].w, footerHeight);
  }

  // Separadores verticales en la fila TOTAL únicamente alrededor de PESO y PRECIO $
  const totalDividers = new Set<number>();
  if (pesoIdx >= 0) {
    if (pesoIdx > 0) totalDividers.add(cols[pesoIdx].x);
    if (pesoIdx < cols.length - 1) totalDividers.add(cols[pesoIdx].x + cols[pesoIdx].w);
  }
  if (precioIdx >= 0) {
    if (precioIdx > 0) totalDividers.add(cols[precioIdx].x);
    if (precioIdx < cols.length - 1) totalDividers.add(cols[precioIdx].x + cols[precioIdx].w);
  }
  ctx.strokeStyle = GRID_GROUP;
  ctx.lineWidth = 0.9;
  for (const x of totalDividers) {
    ctx.beginPath();
    ctx.moveTo(x, footerY);
    ctx.lineTo(x, footerY + footerHeight);
    ctx.stroke();
  }

  // Línea superior firme de cierre del cuerpo
  ctx.strokeStyle = INK_PRIMARY;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(tableX, footerY);
  ctx.lineTo(tableX + tableW, footerY);
  ctx.stroke();

  const totalTextY = footerY + footerHeight / 2 + 5;

  // Etiqueta TOTAL en la primera columna si no es numérica
  if (cols[0].key !== 'peso' && cols[0].key !== 'precio') {
    ctx.fillStyle = INK_PRIMARY;
    ctx.font = `800 13.5px ${FONT_SANS}`;
    ctx.textAlign = 'left';
    ctx.fillText('TOTAL', cols[0].x + 16, totalTextY);

    if (cols[0].w >= 150) {
      ctx.fillStyle = '#475569';
      ctx.font = `600 11.5px ${FONT_SANS}`;
      ctx.textAlign = 'right';
      ctx.fillText(`${totals.count} ${bultoLabel}`, cols[0].x + cols[0].w - 14, totalTextY);
    }
  }

  if (pesoIdx >= 0) {
    const pesoCol = cols[pesoIdx];
    ctx.fillStyle = INK_PRIMARY;
    ctx.font = `800 13.5px ${FONT_MONO}`;
    ctx.textAlign = 'right';
    ctx.fillText(totals.pesoTotal.toFixed(2), pesoCol.x + pesoCol.w - 14, totalTextY);
  }

  if (precioIdx >= 0) {
    const precioCol = cols[precioIdx];
    if (hasPrices) {
      ctx.fillStyle = '#1E3A8A';
      ctx.font = `700 13.5px ${FONT_MONO}`;
      ctx.textAlign = 'left';
      ctx.fillText('$', precioCol.x + 14, totalTextY);
      ctx.fillStyle = INK_PRIMARY;
      ctx.font = `800 14.5px ${FONT_MONO}`;
      ctx.textAlign = 'right';
      ctx.fillText(formatUsdAmount(totals.precioTotal), precioCol.x + precioCol.w - 14, totalTextY);
    } else {
      ctx.fillStyle = INK_MUTED;
      ctx.font = `700 13.5px ${FONT_MONO}`;
      ctx.textAlign = 'right';
      ctx.fillText('—', precioCol.x + precioCol.w - 14, totalTextY);
    }
  }

  // Área derecha unificada de la fila TOTAL si sobra espacio tras las columnas numéricas
  const lastNumericIdx = Math.max(pesoIdx, precioIdx);
  if (lastNumericIdx < cols.length - 1) {
    const rightSpaceStart = lastNumericIdx >= 0 ? cols[lastNumericIdx].x + cols[lastNumericIdx].w : cols[0].x + cols[0].w;
    const rightSpaceW = tableX + tableW - rightSpaceStart;
    if (rightSpaceW >= 180) {
      ctx.fillStyle = INK_MUTED;
      ctx.font = `500 11.5px ${FONT_SANS}`;
      ctx.textAlign = 'right';
      ctx.fillText(
        truncateCanvasText(
          ctx,
          hasPrices ? 'Montos expresados en USD ($)' : 'Tarifa pendiente por asignar',
          rightSpaceW - 24
        ),
        tableX + tableW - 16,
        totalTextY
      );
    }
  }

  // Cerrar clip y dibujar contorno redondeado ejecutivo de la tabla
  ctx.restore();
  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.roundRect(tableX, colHeaderY, tableW, tableHeight, 10);
  ctx.stroke();

  // Pie corporativo discreto debajo de la tabla
  const footerMetaY = footerY + footerHeight + 21;
  ctx.fillStyle = INK_MUTED;
  ctx.font = `600 11px ${FONT_SANS}`;
  ctx.textAlign = 'left';
  ctx.fillText('AMEX COURIER S.A.C.', tableX + 2, footerMetaY);

  ctx.fillStyle = '#94A3B8';
  ctx.font = `500 11px ${FONT_SANS}`;
  ctx.textAlign = 'right';
  if (hasOverflowNote) {
    ctx.fillText(
      `Mostrando 120 de ${rows.length} bultos · Descarga Excel (.xlsx) para lista completa`,
      tableX + tableW - 2,
      footerMetaY
    );
  } else {
    const fechaLima = new Intl.DateTimeFormat('es-PE', {
      timeZone: 'America/Lima',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    }).format(new Date());
    ctx.fillText(`Emitido el ${fechaLima}`, tableX + tableW - 2, footerMetaY);
  }

  return canvas;
}

/**
 * Copia la imagen PNG Ultra-HD directamente al portapapeles para pegar en WhatsApp (Ctrl+V).
 */
export async function copyQuickCobroImageToClipboard(
  rows: ReadonlyArray<QuickCobroRow>,
  options?: {
    title?: string;
    logoImage?: HTMLImageElement | null;
    columns?: ReadonlyArray<QuickCobroColumnConfig>;
  }
): Promise<void> {
  const logoImage = options?.logoImage ?? (await loadQuickCobroBrandLogo());
  const canvas = renderQuickCobroCanvas(rows, { ...options, logoImage });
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
export async function downloadQuickCobroPng(
  rows: ReadonlyArray<QuickCobroRow>,
  options?: {
    title?: string;
    fileName?: string;
    logoImage?: HTMLImageElement | null;
    columns?: ReadonlyArray<QuickCobroColumnConfig>;
  }
): Promise<void> {
  const logoImage = options?.logoImage ?? (await loadQuickCobroBrandLogo());
  const canvas = renderQuickCobroCanvas(rows, { ...options, logoImage });
  if (!canvas) return;
  const link = document.createElement('a');
  const fecha = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(new Date());
  link.download = options?.fileName || `Cobro_Rapido_AMEX_${fecha}.png`;
  link.href = canvas.toDataURL('image/png');
  link.click();
}

/**
 * Exporta un archivo .xlsx limpio con las columnas visibles configuradas y fórmulas SUM reales.
 */
export async function exportQuickCobroXlsx(
  rows: ReadonlyArray<QuickCobroRow>,
  options?: { fileName?: string; columns?: ReadonlyArray<QuickCobroColumnConfig> }
): Promise<void> {
  const visibleCols = getVisibleQuickCobroColumns(options?.columns);
  const headerStyle = {
    fontWeight: 'bold' as const,
    fontSize: 10.5,
    backgroundColor: '#0F172A',
    textColor: '#F8FAFC',
    align: 'center' as const,
    alignVertical: 'center' as const,
    borderColor: '#1E293B',
    borderStyle: 'thin' as const,
    bottomBorderColor: '#F59E0B',
    bottomBorderStyle: 'medium' as const,
    height: 26,
  };

  const data: SheetData = [
    visibleCols.map((col) => ({ value: col.label, type: String, ...headerStyle })),
  ];

  rows.forEach((r, idx) => {
    const stripe = idx % 2 === 1;
    const rowBg = stripe ? '#F8FAFC' : '#FFFFFF';
    const priceBg = stripe ? '#E8F2FF' : '#F0F7FF';
    const baseCell = {
      borderColor: '#CBD5E1',
      borderStyle: 'thin' as const,
      alignVertical: 'center' as const,
      textColor: '#0F172A',
      height: 22,
    };

    data.push(
      visibleCols.map((col) => {
        if (col.key === 'consignatario') {
          return {
            value: r.consignatario || '',
            type: String,
            ...baseCell,
            backgroundColor: rowBg,
            fontWeight: 'bold' as const,
            align: 'left' as const,
          };
        }
        if (col.key === 'peso') {
          return r.peso !== null
            ? {
                value: r.peso,
                type: Number,
                format: '0.00',
                ...baseCell,
                backgroundColor: rowBg,
                align: 'right' as const,
              }
            : {
                value: '',
                type: String,
                ...baseCell,
                backgroundColor: rowBg,
                align: 'right' as const,
              };
        }
        if (col.key === 'precio') {
          return r.precio !== null
            ? {
                value: r.precio,
                type: Number,
                format: '"$" #,##0.00',
                ...baseCell,
                backgroundColor: priceBg,
                fontWeight: 'bold' as const,
                align: 'right' as const,
              }
            : {
                value: '',
                type: String,
                ...baseCell,
                backgroundColor: priceBg,
                align: 'right' as const,
              };
        }
        if (col.key === 'wr') {
          return {
            value: r.wr || '',
            type: String,
            ...baseCell,
            backgroundColor: rowBg,
            align: 'center' as const,
          };
        }
        if (col.key === 'tracking') {
          return {
            value: cleanTrackingValue(r.tracking || ''),
            type: String,
            ...baseCell,
            backgroundColor: rowBg,
            textColor: '#334155',
            align: 'left' as const,
          };
        }
        return {
          value: r.customValues?.[col.key] || '',
          type: String,
          ...baseCell,
          backgroundColor: rowBg,
          align: 'left' as const,
        };
      })
    );
  });

  const firstDataRow = 2;
  const lastDataRow = rows.length + 1;
  const totalStyle = {
    fontWeight: 'bold' as const,
    backgroundColor: '#F1F5F9',
    textColor: '#0F172A',
    borderColor: '#CBD5E1',
    borderStyle: 'thin' as const,
    topBorderColor: '#0F172A',
    topBorderStyle: 'medium' as const,
    bottomBorderColor: '#0F172A',
    bottomBorderStyle: 'medium' as const,
    alignVertical: 'center' as const,
    height: 25,
  };

  const pesoIdx = visibleCols.findIndex((c) => c.key === 'peso');
  const precioIdx = visibleCols.findIndex((c) => c.key === 'precio');
  const lastNumericIdx = Math.max(pesoIdx, precioIdx);
  const footerRow: SheetData[number] = [];

  for (let i = 0; i < visibleCols.length; i++) {
    const col = visibleCols[i];
    if (lastNumericIdx >= 0 && i > lastNumericIdx) {
      const remaining = visibleCols.length - i;
      footerRow.push({
        value: 'AMEX COURIER S.A.C. · Montos en USD ($)',
        type: String,
        ...totalStyle,
        fontWeight: undefined,
        fontSize: 9.5,
        textColor: '#64748B',
        align: 'right' as const,
        ...(remaining > 1 ? { columnSpan: remaining } : {}),
      });
      for (let pad = 1; pad < remaining; pad++) {
        footerRow.push(null);
      }
      break;
    }

    if (col.key === 'peso') {
      const colLetter = excelColumnLetter(i);
      footerRow.push(
        rows.length > 0
          ? {
              value: `=SUM(${colLetter}${firstDataRow}:${colLetter}${lastDataRow})`,
              type: 'Formula' as const,
              format: '0.00',
              ...totalStyle,
              align: 'right' as const,
            }
          : { value: 0, type: Number, format: '0.00', ...totalStyle, align: 'right' as const }
      );
    } else if (col.key === 'precio') {
      const colLetter = excelColumnLetter(i);
      footerRow.push(
        rows.length > 0
          ? {
              value: `=SUM(${colLetter}${firstDataRow}:${colLetter}${lastDataRow})`,
              type: 'Formula' as const,
              format: '"$" #,##0.00',
              ...totalStyle,
              backgroundColor: '#E0EEFF',
              align: 'right' as const,
            }
          : {
              value: 0,
              type: Number,
              format: '"$" #,##0.00',
              ...totalStyle,
              backgroundColor: '#E0EEFF',
              align: 'right' as const,
            }
      );
    } else if (i === 0) {
      footerRow.push({
        value: `TOTAL (${rows.length} ${rows.length === 1 ? 'bulto' : 'bultos'})`,
        type: String,
        ...totalStyle,
        align: 'left' as const,
      });
    } else {
      footerRow.push({ value: '', type: String, ...totalStyle });
    }
  }

  data.push(footerRow);

  const colWidths = visibleCols.map((col) => {
    switch (col.key) {
      case 'consignatario':
        return { width: 34 };
      case 'peso':
        return { width: 13 };
      case 'precio':
        return { width: 15 };
      case 'wr':
        return { width: 22 };
      case 'tracking':
        return { width: 28 };
      default:
        return { width: 22 };
    }
  });

  const fecha = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(new Date());
  const fileName = options?.fileName || `Cobro_Rapido_AMEX_${fecha}.xlsx`;
  await writeXlsxFile([
    {
      sheet: 'COBRO RAPIDO',
      data,
      columns: colWidths,
    },
  ]).toFile(fileName);
}
