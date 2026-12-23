import type { FilaResultadoCobro } from '@/app/api/cobros/cruzar-planilla/route';

export interface GrupoDetalleItem {
  wr: string;
  tracking: string;
  cliente: string;
  tipo: string;
  peso: number | null;
  encontrado: boolean;
  /** Índice original dentro de la celda Multi-WR del instructivo (preservado al promover a Cobro). */
  origDetalleIndex?: number;
}

export interface GrupoDetalleClasificado extends GrupoDetalleItem {
  /** Nombre literal oficial proveniente de TIB (normalizado) */
  consignatarioTib: string;
  /** Clave de cliente efectiva para cobro (Cuenta Portal si aplica, o consignatario TIB) */
  clientKey: string;
  matchesSimple: boolean;
}

export type BillingClientNameResolver = (consignatarioTib: string) => string | null | undefined;

export type MultiWrGroupStatus = 'full-match' | 'partial-match' | 'pending';

export type MultiWrPromotionReason = 'simple-match' | 'portal-account' | 'multi-group';

export interface MultiWrGroupClassification {
  status: MultiWrGroupStatus;
  /** Motivo por el cual un grupo homogéneo fue promovido a full-match */
  promotionReason?: MultiWrPromotionReason;
  matchedCount: number;
  pendingCount: number;
  detalles: GrupoDetalleClasificado[];
  /** Fila única combinada cuando todo el grupo pertenece a la misma cuenta elegible. */
  combinedBillingRow: FilaResultadoCobro | null;
  /** Filas individuales extraídas cuando el grupo es mixto y solo parte coincide con WR simple. */
  extractedBillingRows: FilaResultadoCobro[];
}

export interface ClassifyMultiWrGroupOptions {
  /** Clientes/cuentas que aparecen 2 o más veces en Multi-WR (dentro del mismo grupo o en varios grupos) */
  recurringGroupClientKeys?: Set<string>;
  /** Devuelve true si el consignatario TIB pertenece a una Cuenta activa del Portal */
  isPortalMatch?: (consignatarioTib: string) => boolean;
}

export type WrNormalizationReason = 'sin-prefijo' | 'ceros-completados';

export interface NormalizedWrDetail {
  original: string;
  normalizado: string;
  motivo: WrNormalizationReason;
}

const INSTRUCTIVO_WR_TOKEN_RE = /(?:WR\d+|\b\d{6,9}\b)/gi;

/**
 * Normaliza un código WR individual.
 * - Si viene sin prefijo (6 a 9 dígitos, ej. "453115"), lo completa a "WR000453115".
 * - Si ya inicia con "WR" y tiene 6 a 9 dígitos, lo rellena con ceros a 9 dígitos.
 */
export function normalizeInstructivoWrToken(rawToken: string): string {
  const clean = String(rawToken || '').trim().replace(/\s+/g, '').toUpperCase();
  if (!clean) return '';

  if (/^\d{6,9}$/.test(clean)) {
    return `WR${clean.padStart(9, '0')}`;
  }

  const wrDigitsMatch = clean.match(/^WR(\d+)$/);
  if (wrDigitsMatch) {
    const digits = wrDigitsMatch[1];
    if (digits.length >= 6 && digits.length <= 9) {
      return `WR${digits.padStart(9, '0')}`;
    }
    return `WR${digits}`;
  }

  return clean;
}

/**
 * Extrae y normaliza todos los códigos WR presentes en una celda del instructivo,
 * aceptando tanto códigos con prefijo ("WR000452551") como numéricos de 6 a 9 dígitos ("453115"),
 * registrando cada código autocompletado o completado con ceros.
 */
export function extractAndNormalizeWrsFromCell(rawCell: string): {
  wrs: string[];
  hadBareNumber: boolean;
  wasNormalized: boolean;
  normalizedItems: NormalizedWrDetail[];
} {
  const text = String(rawCell || '').trim();
  const rawMatches = text.match(INSTRUCTIVO_WR_TOKEN_RE) || [];
  const wrs: string[] = [];
  const normalizedItems: NormalizedWrDetail[] = [];
  let hadBareNumber = false;

  for (const rawToken of rawMatches) {
    const tokenCleanUpper = rawToken.trim().toUpperCase();
    const normalized = normalizeInstructivoWrToken(tokenCleanUpper);
    if (!normalized) continue;
    wrs.push(normalized);

    if (!tokenCleanUpper.startsWith('WR')) {
      hadBareNumber = true;
      normalizedItems.push({
        original: rawToken.trim(),
        normalizado: normalized,
        motivo: 'sin-prefijo',
      });
    } else if (tokenCleanUpper !== normalized) {
      normalizedItems.push({
        original: rawToken.trim(),
        normalizado: normalized,
        motivo: 'ceros-completados',
      });
    }
  }

  return {
    wrs,
    hadBareNumber,
    wasNormalized: normalizedItems.length > 0,
    normalizedItems,
  };
}

/**
 * Obtiene el detalle de normalizaciones WR asociadas a una fila del cruce,
 * reconstruyéndolo desde `wrOriginal` si aún no estuviera hidratado.
 */
export function getRowNormalizedWrs(
  f: Pick<FilaResultadoCobro, 'wrOriginal' | 'wrsNormalizados'>
): NormalizedWrDetail[] {
  if (Array.isArray(f.wrsNormalizados) && f.wrsNormalizados.length > 0) {
    return f.wrsNormalizados;
  }
  if (f.wrOriginal) {
    return extractAndNormalizeWrsFromCell(f.wrOriginal).normalizedItems;
  }
  return [];
}

/**
 * Formatea una nota concisa de auditoría para la columna OBSERVACIONES del Excel.
 */
export function formatWrNormalizationNote(items: NormalizedWrDetail[]): string {
  if (!items || items.length === 0) return '';
  if (items.length === 1) {
    return `WR original: ${items[0].original} → ${items[0].normalizado}`;
  }
  return `WRs originales: ${items.map((i) => `${i.original} → ${i.normalizado}`).join(', ')}`;
}

/**
 * Normaliza el nombre del cliente colapsando espacios múltiples para comparaciones confiables.
 */
export function normalizeClientNameKey(name: string | null | undefined): string {
  return String(name || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toUpperCase();
}

export function cleanTrackingValue(tracking: string | null | undefined): string {
  const trimmed = String(tracking || '').trim();
  return trimmed === '-' ? '' : trimmed;
}

export function isGroupedWrRow(f: FilaResultadoCobro): boolean {
  if (f.esMultiWr) return true;
  if (Array.isArray(f.wrs) && f.wrs.length > 1) return true;
  const wrStr = String(f.wr || '').trim();
  if (wrStr.includes('-') || wrStr.includes('/') || wrStr.includes(',')) return true;
  const matches = wrStr.match(/WR\d+/gi);
  return Boolean(matches && matches.length > 1);
}

export function getGroupDetailsList(f: FilaResultadoCobro): GrupoDetalleItem[] {
  if (Array.isArray(f.detalles) && f.detalles.length > 0) {
    return f.detalles;
  }

  const wrList = f.wrs && f.wrs.length > 0 ? f.wrs : [f.wr];
  return wrList.map((w, idx) => ({
    wr: w,
    tracking: f.tracking ? f.tracking.split(/[-/]/)[idx]?.trim() || '' : '',
    cliente: f.cliente ? f.cliente.split(/[-/]/)[idx]?.trim() || f.cliente : 'SIN NOMBRE',
    tipo: f.tipo || 'CAJA',
    peso: null,
    encontrado: f.encontrado,
  }));
}

function isValidClientKey(clientKey: string): boolean {
  return Boolean(
    clientKey &&
    clientKey !== 'SIN NOMBRE' &&
    clientKey !== 'SIN CLIENTE'
  );
}

/**
 * Resuelve la clave de cuenta efectiva para cobro: si existe un resolver de Cuenta Portal
 * y encuentra coincidencia válida, devuelve la Cuenta del Portal; si no, el nombre TIB normalizado.
 */
export function resolveEffectiveBillingClientKey(
  consignatarioTib: string | null | undefined,
  resolveBillingName?: BillingClientNameResolver
): string {
  const tibKey = normalizeClientNameKey(consignatarioTib);
  if (!isValidClientKey(tibKey)) return tibKey;

  if (resolveBillingName) {
    const resolved = normalizeClientNameKey(resolveBillingName(tibKey));
    if (isValidClientKey(resolved)) {
      return resolved;
    }
  }
  return tibKey;
}

export function buildSimpleClientKeySet(
  filasSimples: FilaResultadoCobro[],
  resolveBillingName?: BillingClientNameResolver
): Set<string> {
  const keys = new Set<string>();
  for (const f of filasSimples) {
    const key = resolveEffectiveBillingClientKey(f.consignatarioTib || f.cliente, resolveBillingName);
    if (isValidClientKey(key)) {
      keys.add(key);
    }
  }
  return keys;
}

/**
 * Detecta las cuentas/clientes válidos que aparecen 2 o más veces en total
 * dentro de los grupos Multi-WR del instructivo (ya sea repetidos >= 2 veces
 * dentro de un mismo grupo Multi-WR — homogéneo o mixto — o repartidos en 2+ grupos).
 */
export function buildRepeatedMultiWrClientKeySet(
  filasAgrupadas: FilaResultadoCobro[],
  resolveBillingName?: BillingClientNameResolver
): Set<string> {
  const counts = new Map<string, number>();

  for (const f of filasAgrupadas) {
    const rawDetalles = getGroupDetailsList(f);
    for (const d of rawDetalles) {
      const tib = normalizeClientNameKey(d.cliente || (rawDetalles.length === 1 ? f.cliente : ''));
      const effectiveKey = resolveEffectiveBillingClientKey(tib, resolveBillingName);
      if (!isValidClientKey(effectiveKey)) continue;
      counts.set(effectiveKey, (counts.get(effectiveKey) || 0) + 1);
    }
  }

  const repeated = new Set<string>();
  for (const [key, count] of counts.entries()) {
    if (count >= 2) {
      repeated.add(key);
    }
  }
  return repeated;
}

/** Alias de compatibilidad hacia atrás para buildRepeatedMultiWrClientKeySet */
export const buildRecurringHomogeneousGroupClientKeySet = buildRepeatedMultiWrClientKeySet;

function buildCombinedRowFromDetails(
  parentRow: FilaResultadoCobro,
  clientKey: string,
  items: GrupoDetalleClasificado[]
): FilaResultadoCobro {
  const pesos = items.map((d) => (typeof d.peso === 'number' && Number.isFinite(d.peso) ? d.peso : 0));
  const totalPeso = Math.round(pesos.reduce((acc, p) => acc + p, 0) * 100) / 100;
  const wrCombined = items.map((d) => d.wr).filter(Boolean).join(' / ') || parentRow.wr;
  const trackings = items.map((d) => cleanTrackingValue(d.tracking)).filter(Boolean);
  const trackingCombined = trackings.join(' / ');
  const uniqueTibNames = Array.from(
    new Set(items.map((d) => d.consignatarioTib).filter(isValidClientKey))
  );
  const consignatarioTibCombined =
    uniqueTibNames.length > 0 ? uniqueTibNames.join(' / ') : clientKey;
  const tiposSet = new Set(items.map((d) => String(d.tipo || '').trim()).filter(Boolean));

  if (items.length === 1) {
    const d = items[0];
    const pesoNum = typeof d.peso === 'number' && Number.isFinite(d.peso) ? Math.round(d.peso * 100) / 100 : null;
    return {
      filaOriginal: parentRow.filaOriginal,
      wr: d.wr,
      wrs: [d.wr],
      esMultiWr: false,
      delimiter: '',
      cliente: clientKey,
      consignatarioTib: isValidClientKey(d.consignatarioTib) ? d.consignatarioTib : clientKey,
      pesoFormateado: pesoNum !== null ? pesoNum.toFixed(2) : '—',
      pesoTotal: pesoNum,
      tracking: cleanTrackingValue(d.tracking),
      tipo: d.tipo || parentRow.tipo || 'CAJA',
      observaciones: parentRow.observaciones || '',
      descripcion: parentRow.descripcion || '',
      dni: parentRow.dni || '',
      encontrado: d.encontrado,
      matchParcial: false,
      wrsEncontrados: d.encontrado ? 1 : 0,
      totalWrsFila: 1,
      detalles: [d],
    };
  }

  return {
    ...parentRow,
    wr: wrCombined,
    wrs: items.map((d) => d.wr),
    esMultiWr: true,
    delimiter: ' / ',
    cliente: clientKey,
    consignatarioTib: consignatarioTibCombined,
    pesoTotal: totalPeso > 0 ? totalPeso : null,
    pesoFormateado: totalPeso > 0 ? totalPeso.toFixed(2) : '—',
    tracking: trackingCombined,
    tipo: tiposSet.size > 0 ? Array.from(tiposSet).join(' / ') : (parentRow.tipo || 'CAJA'),
    encontrado: items.every((d) => d.encontrado),
    matchParcial: false,
    wrsEncontrados: items.filter((d) => d.encontrado).length,
    totalWrsFila: items.length,
    detalles: items,
  };
}

/**
 * Clasifica un grupo multi-WR con regla unificada de elegibilidad:
 * Un WR es elegible si su cuenta efectiva válida cumple al menos una:
 *   1. Tiene WR simple arriba (`simple-match`)
 *   2. Pertenece a una Cuenta activa del Portal (`portal-account`)
 *   3. Aparece >= 2 veces en Multi-WR en el instructivo (`multi-group`, dentro del mismo grupo o en varios grupos)
 *
 * - full-match: todos los WRs del grupo pertenecen a la misma cuenta elegible -> pasa como 1 fila combinada.
 * - partial-match: grupo mixto donde al menos 1 WR es elegible -> extrae los elegibles agrupando en 1 fila
 *   combinada cuando un cliente tiene 2+ WRs dentro de ese mismo grupo (o 1 fila individual si tiene 1 WR).
 * - pending: ningún WR cumple las 3 condiciones (ej. 1x + 1x desconocidos fuera del Portal).
 */
export function classifyMultiWrGroup(
  f: FilaResultadoCobro,
  simplesClientKeys: Set<string>,
  resolveBillingName?: BillingClientNameResolver,
  options?: ClassifyMultiWrGroupOptions
): MultiWrGroupClassification {
  const rawDetalles = getGroupDetailsList(f);

  const detalles: GrupoDetalleClasificado[] = rawDetalles.map((d, origDetalleIndex) => {
    const consignatarioTib = normalizeClientNameKey(d.cliente || (rawDetalles.length === 1 ? f.cliente : ''));
    const clientKey = resolveEffectiveBillingClientKey(consignatarioTib, resolveBillingName);
    const validKey = isValidClientKey(clientKey);
    const isSimple = validKey && simplesClientKeys.has(clientKey);
    const isPortal = validKey && Boolean(options?.isPortalMatch && options.isPortalMatch(consignatarioTib));
    const isRepeatedMulti = validKey && Boolean(options?.recurringGroupClientKeys?.has(clientKey));
    const matchesSimple = isSimple || isPortal || isRepeatedMulti;
    return {
      ...d,
      origDetalleIndex: d.origDetalleIndex ?? origDetalleIndex,
      consignatarioTib,
      clientKey,
      matchesSimple,
    };
  });

  const matchedCount = detalles.filter((d) => d.matchesSimple).length;
  const pendingCount = detalles.length - matchedCount;

  const uniqueValidKeys = new Set(detalles.map((d) => d.clientKey).filter(isValidClientKey));
  const allHaveSameValidClient =
    detalles.length > 0 &&
    uniqueValidKeys.size === 1 &&
    detalles.every((d) => isValidClientKey(d.clientKey));

  const singleClientKey = allHaveSameValidClient ? Array.from(uniqueValidKeys)[0] : '';
  const hasSimpleMatch = Boolean(allHaveSameValidClient && simplesClientKeys.has(singleClientKey));
  const isPortalHomogeneous = Boolean(
    allHaveSameValidClient &&
      options?.isPortalMatch &&
      detalles.every((d) => options.isPortalMatch!(d.consignatarioTib))
  );
  const isRecurringMultiGroup = Boolean(
    allHaveSameValidClient && options?.recurringGroupClientKeys?.has(singleClientKey)
  );
  const isFullMatch = hasSimpleMatch || isPortalHomogeneous || isRecurringMultiGroup;

  if (isFullMatch) {
    const promotionReason: MultiWrPromotionReason = hasSimpleMatch
      ? 'simple-match'
      : isPortalHomogeneous
        ? 'portal-account'
        : 'multi-group';

    const combinedBillingRow = buildCombinedRowFromDetails(f, singleClientKey, detalles);

    return {
      status: 'full-match',
      promotionReason,
      matchedCount: detalles.length,
      pendingCount: 0,
      detalles,
      combinedBillingRow,
      extractedBillingRows: [],
    };
  }

  if (matchedCount > 0) {
    // Agrupar los WRs elegibles por cliente dentro de este grupo mixto para combinar los >= 2x en 1 sola fila
    const matchedByClient = new Map<string, GrupoDetalleClasificado[]>();
    for (const d of detalles) {
      if (!d.matchesSimple) continue;
      const list = matchedByClient.get(d.clientKey);
      if (list) list.push(d);
      else matchedByClient.set(d.clientKey, [d]);
    }

    const extractedBillingRows: FilaResultadoCobro[] = [];
    for (const [clientKey, groupItems] of matchedByClient.entries()) {
      extractedBillingRows.push(buildCombinedRowFromDetails(f, clientKey, groupItems));
    }

    return {
      status: 'partial-match',
      matchedCount,
      pendingCount,
      detalles,
      combinedBillingRow: null,
      extractedBillingRows,
    };
  }

  return {
    status: 'pending',
    matchedCount: 0,
    pendingCount: detalles.length,
    detalles,
    combinedBillingRow: null,
    extractedBillingRows: [],
  };
}

/**
 * Recalcula estado agregado, cliente, peso y tracking de una fila tras enriquecer sus `detalles`.
 */
export function recalculateRowFromDetails(f: FilaResultadoCobro): void {
  const detalles = Array.isArray(f.detalles) ? f.detalles : [];
  if (detalles.length === 0) return;

  const wrsEncontrados = detalles.filter((d) => d.encontrado).length;
  f.wrsEncontrados = wrsEncontrados;
  f.totalWrsFila = detalles.length;
  f.encontrado = wrsEncontrados === detalles.length;
  f.matchParcial = wrsEncontrados > 0 && wrsEncontrados < detalles.length;

  const delimiter = f.delimiter || ' - ';
  const singleFallbackClient = detalles.length === 1 ? f.cliente : '';
  const nombresClientes = detalles.map((d) =>
    (d.cliente || singleFallbackClient || 'SIN CLIENTE').trim().toUpperCase()
  );
  f.cliente = detalles.length > 1 ? nombresClientes.join(delimiter) : (nombresClientes[0] || f.cliente);

  const pesosValidos = detalles
    .map((d) => (typeof d.peso === 'number' && Number.isFinite(d.peso) ? d.peso : null))
    .filter((p): p is number => p !== null);
  f.pesoTotal =
    pesosValidos.length > 0 ? Math.round(pesosValidos.reduce((a, b) => a + b, 0) * 100) / 100 : null;
  f.pesoFormateado = detalles
    .map((d) => (typeof d.peso === 'number' && Number.isFinite(d.peso) ? d.peso.toFixed(2) : '?'))
    .join(delimiter);
  f.tracking = detalles
    .map((d) => cleanTrackingValue(d.tracking))
    .filter(Boolean)
    .join(delimiter);

  const tiposSet = new Set(detalles.map((d) => String(d.tipo || '').trim()).filter(Boolean));
  if (tiposSet.size > 0) {
    f.tipo = Array.from(tiposSet).join(' / ');
  }
}

/**
 * Devuelve solo los códigos WR individuales que realmente quedaron sin match
 * (evitando listar celdas multi-WR completas cuando tuvieron coincidencia parcial).
 */
export function extractMissingWrCodes(filas: FilaResultadoCobro[]): string[] {
  const missing: string[] = [];

  for (const f of filas) {
    if (f.encontrado) continue;
    const detalles = Array.isArray(f.detalles) ? f.detalles : [];
    if (detalles.length > 0) {
      for (const d of detalles) {
        if (!d.encontrado && d.wr) {
          missing.push(d.wr);
        }
      }
    } else if (f.wr) {
      missing.push(f.wr);
    }
  }

  return Array.from(new Set(missing));
}

/**
 * Ordena las claves R2 multi-estado con la misma prioridad exacta del VPS Worker:
 * 1. sent (ENVIADO) -> 2. delivered (ENTREGADO) -> 3. received (RECIBIDO).
 */
export function orderMultiStateSourceKeys(
  fuentesMap: Partial<Record<'sent' | 'delivered' | 'received', string>>,
  enviadoKey?: string
): string[] {
  const keys: string[] = [];
  const primarySent = String(enviadoKey || '').trim() || String(fuentesMap.sent || '').trim();
  if (primarySent) keys.push(primarySent);
  if (fuentesMap.delivered) keys.push(fuentesMap.delivered.trim());
  if (fuentesMap.received) keys.push(fuentesMap.received.trim());
  return Array.from(new Set(keys.filter(Boolean)));
}

/**
 * Inserta una entrada en el índice multi-estado respetando prioridad first-hit wins
 * (las fuentes de mayor precedencia nunca son sobrescritas por fuentes secundarias).
 */
export function setIndexEntryIfAbsent<T>(
  indice: Record<string, T>,
  rawKey: string,
  normKey: string,
  item: T
): void {
  const upperRaw = String(rawKey || '').trim().toUpperCase();
  if (upperRaw && !Object.prototype.hasOwnProperty.call(indice, upperRaw)) {
    indice[upperRaw] = item;
  }
  const upperNorm = String(normKey || '').trim().toUpperCase();
  if (upperNorm && !Object.prototype.hasOwnProperty.call(indice, upperNorm)) {
    indice[upperNorm] = item;
  }
}

/**
 * Actualiza de forma inmutable una fila simple manteniendo sincronizado su detalle interno
 * y resolviendo `encontrado` si el operador completó manualmente cliente y peso válidos.
 */
export function updateSimpleRow(
  row: FilaResultadoCobro,
  patch: Partial<FilaResultadoCobro>
): FilaResultadoCobro {
  const next: FilaResultadoCobro = { ...row, ...patch };
  const detalles = Array.isArray(row.detalles) ? row.detalles.map((d) => ({ ...d })) : [];

  if (detalles.length === 1) {
    const d0 = detalles[0];
    if (patch.cliente !== undefined) d0.cliente = patch.cliente;
    if (patch.pesoTotal !== undefined) d0.peso = patch.pesoTotal;
    if (patch.tracking !== undefined) d0.tracking = patch.tracking;
    if (patch.tipo !== undefined) d0.tipo = patch.tipo;

    const hasValidManualData =
      isValidClientKey(normalizeClientNameKey(d0.cliente)) &&
      typeof d0.peso === 'number' &&
      Number.isFinite(d0.peso) &&
      d0.peso > 0;

    if (!d0.encontrado && hasValidManualData) {
      d0.encontrado = true;
      next.encontrado = true;
      next.matchParcial = false;
      next.wrsEncontrados = 1;
      next.totalWrsFila = 1;
    }
    next.detalles = detalles;
  } else if (!next.encontrado) {
    const hasValidManualData =
      isValidClientKey(normalizeClientNameKey(next.cliente)) &&
      typeof next.pesoTotal === 'number' &&
      Number.isFinite(next.pesoTotal) &&
      next.pesoTotal > 0;

    if (hasValidManualData) {
      next.encontrado = true;
      next.matchParcial = false;
      next.wrsEncontrados = next.totalWrsFila || 1;
    }
  }

  return next;
}

/**
 * Actualiza de forma inmutable una subfila hija dentro de un grupo Multi-WR
 * y recalcula peso total, cliente agregado, tracking y estado del grupo.
 */
export function updateMultiWrDetail(
  row: FilaResultadoCobro,
  detalleIndex: number,
  patch: Partial<Pick<GrupoDetalleItem, 'cliente' | 'peso' | 'tracking' | 'tipo'>>
): FilaResultadoCobro {
  const baseDetalles = getGroupDetailsList(row).map((d) => ({ ...d }));
  if (detalleIndex < 0 || detalleIndex >= baseDetalles.length) {
    return row;
  }

  const target = baseDetalles[detalleIndex];
  if (patch.cliente !== undefined) {
    target.cliente = patch.cliente.toUpperCase();
  }
  if (patch.peso !== undefined) {
    target.peso =
      typeof patch.peso === 'number' && Number.isFinite(patch.peso) && patch.peso > 0
        ? Math.round(patch.peso * 100) / 100
        : null;
  }
  if (patch.tracking !== undefined) {
    target.tracking = patch.tracking;
  }
  if (patch.tipo !== undefined) {
    target.tipo = patch.tipo;
  }

  const hasValidManualData =
    isValidClientKey(normalizeClientNameKey(target.cliente)) &&
    typeof target.peso === 'number' &&
    Number.isFinite(target.peso) &&
    target.peso > 0;

  if (!target.encontrado && hasValidManualData) {
    target.encontrado = true;
  }

  const nextRow: FilaResultadoCobro = {
    ...row,
    detalles: baseDetalles,
  };
  recalculateRowFromDetails(nextRow);
  return nextRow;
}

// =========================================================================
// Detección de WRs repetidos y deduplicación para hojas de Cobro
// =========================================================================

export interface DuplicateWrInputRow {
  filaOriginal: number;
  wr?: string;
  rawWr?: string;
  wrs?: string[];
  esMultiWr?: boolean;
  consignatario?: string;
  cliente?: string;
  detalles?: Array<{ wr: string; cliente?: string }>;
}

export interface DuplicateWrOccurrence {
  /** Código WR normalizado (ej: "WR000453115") */
  wr: string;
  filaOriginal: number;
  detalleIndex: number;
  /** 1 para la primera aparición, 2 para la segunda, etc. */
  occurrenceNumber: number;
  totalOccurrences: number;
  esMultiWr: boolean;
  /** True si este mismo WR se repite más de una vez dentro de la misma fila/celda */
  intraCelda: boolean;
  /** Otras filas del instructivo (distintas a filaOriginal) donde también aparece este WR */
  otrasFilas: number[];
  /** True cuando el WR tiene 2 o más apariciones en total */
  esRepetido: boolean;
}

export interface DuplicateWrGroup {
  wr: string;
  totalOcurrencias: number;
  filasOriginales: number[];
  tieneRepetidoIntraCelda: boolean;
  soloIntraCelda: boolean;
  ocurrencias: Array<{
    filaOriginal: number;
    detalleIndex: number;
    occurrenceNumber: number;
    esMultiWr: boolean;
    cliente: string;
  }>;
}

export interface DuplicateWrReport {
  totalWrsUnicosRepetidos: number;
  totalOcurrenciasExtra: number;
  grupos: DuplicateWrGroup[];
  byWr: Map<string, DuplicateWrGroup>;
  byOccurrenceKey: Map<string, DuplicateWrOccurrence>;
  affectedFilasOriginales: Set<number>;
}

export function makeWrOccurrenceKey(filaOriginal: number, detalleIndex = 0): string {
  return `${filaOriginal}::${detalleIndex}`;
}

function getNormalizedWrTokensForRow(
  row: DuplicateWrInputRow
): Array<{ wr: string; detalleIndex: number; cliente: string; esMultiWr: boolean }> {
  const rowCliente = normalizeClientNameKey(row.cliente || row.consignatario || '');

  if (Array.isArray(row.detalles) && row.detalles.length > 0) {
    const esMulti = Boolean(row.esMultiWr) || row.detalles.length > 1;
    return row.detalles
      .map((d, idx) => ({
        wr: normalizeInstructivoWrToken(d.wr),
        detalleIndex: idx,
        cliente: normalizeClientNameKey(d.cliente || rowCliente),
        esMultiWr: esMulti,
      }))
      .filter((t) => Boolean(t.wr));
  }

  if (Array.isArray(row.wrs) && row.wrs.length > 0) {
    const esMulti = Boolean(row.esMultiWr) || row.wrs.length > 1;
    return row.wrs
      .map((w, idx) => ({
        wr: normalizeInstructivoWrToken(w),
        detalleIndex: idx,
        cliente: rowCliente,
        esMultiWr: esMulti,
      }))
      .filter((t) => Boolean(t.wr));
  }

  const rawText = row.wr || row.rawWr || '';
  const extracted = extractAndNormalizeWrsFromCell(rawText).wrs;
  const esMulti = Boolean(row.esMultiWr) || extracted.length > 1;
  return extracted
    .map((w, idx) => ({
      wr: normalizeInstructivoWrToken(w),
      detalleIndex: idx,
      cliente: rowCliente,
      esMultiWr: esMulti,
    }))
    .filter((t) => Boolean(t.wr));
}

/**
 * Detecta todos los códigos WR repetidos comparando por código WR normalizado:
 * - Entre filas distintas (simple/simple, simple/multi-WR, multi-WR/multi-WR)
 * - Dentro de la misma celda multi-WR (ej: "WR0001-WR0001")
 *
 * No modifica ni elimina ninguna fila.
 */
export function detectDuplicateWrs(rows: ReadonlyArray<DuplicateWrInputRow>): DuplicateWrReport {
  const orderedRows = rows
    .map((row, inputIndex) => ({ row, inputIndex }))
    .sort((a, b) => {
      const fa = Number.isFinite(a.row.filaOriginal) ? a.row.filaOriginal : Number.MAX_SAFE_INTEGER;
      const fb = Number.isFinite(b.row.filaOriginal) ? b.row.filaOriginal : Number.MAX_SAFE_INTEGER;
      if (fa !== fb) return fa - fb;
      return a.inputIndex - b.inputIndex;
    });

  const occMap = new Map<
    string,
    Array<{ filaOriginal: number; detalleIndex: number; esMultiWr: boolean; cliente: string }>
  >();

  for (const { row } of orderedRows) {
    const tokens = getNormalizedWrTokensForRow(row);
    for (const token of tokens) {
      const list = occMap.get(token.wr);
      const entry = {
        filaOriginal: row.filaOriginal,
        detalleIndex: token.detalleIndex,
        esMultiWr: token.esMultiWr,
        cliente: token.cliente,
      };
      if (list) list.push(entry);
      else occMap.set(token.wr, [entry]);
    }
  }

  const grupos: DuplicateWrGroup[] = [];
  const byWr = new Map<string, DuplicateWrGroup>();
  const byOccurrenceKey = new Map<string, DuplicateWrOccurrence>();
  const affectedFilasOriginales = new Set<number>();
  let totalOcurrenciasExtra = 0;

  for (const [wr, list] of occMap.entries()) {
    if (list.length < 2) continue;

    const filasUnicasSet = new Set<number>(list.map((e) => e.filaOriginal));
    const filasOriginales = Array.from(filasUnicasSet).sort((a, b) => a - b);

    const countByFila = new Map<number, number>();
    for (const e of list) {
      countByFila.set(e.filaOriginal, (countByFila.get(e.filaOriginal) || 0) + 1);
    }
    const tieneRepetidoIntraCelda = Array.from(countByFila.values()).some((c) => c >= 2);
    const soloIntraCelda = filasOriginales.length === 1 && tieneRepetidoIntraCelda;

    const ocurrencias = list.map((e, idx) => {
      const occurrenceNumber = idx + 1;
      const otrasFilas = filasOriginales.filter((f) => f !== e.filaOriginal);
      const intraCelda = (countByFila.get(e.filaOriginal) || 0) >= 2;
      affectedFilasOriginales.add(e.filaOriginal);

      const occ: DuplicateWrOccurrence = {
        wr,
        filaOriginal: e.filaOriginal,
        detalleIndex: e.detalleIndex,
        occurrenceNumber,
        totalOccurrences: list.length,
        esMultiWr: e.esMultiWr,
        intraCelda,
        otrasFilas,
        esRepetido: true,
      };
      byOccurrenceKey.set(makeWrOccurrenceKey(e.filaOriginal, e.detalleIndex), occ);

      return {
        filaOriginal: e.filaOriginal,
        detalleIndex: e.detalleIndex,
        occurrenceNumber,
        esMultiWr: e.esMultiWr,
        cliente: e.cliente,
      };
    });

    const grupo: DuplicateWrGroup = {
      wr,
      totalOcurrencias: list.length,
      filasOriginales,
      tieneRepetidoIntraCelda,
      soloIntraCelda,
      ocurrencias,
    };
    grupos.push(grupo);
    byWr.set(wr, grupo);
    totalOcurrenciasExtra += list.length - 1;
  }

  grupos.sort((a, b) => {
    const fa = a.filasOriginales[0] ?? Number.MAX_SAFE_INTEGER;
    const fb = b.filasOriginales[0] ?? Number.MAX_SAFE_INTEGER;
    if (fa !== fb) return fa - fb;
    return a.wr.localeCompare(b.wr);
  });

  return {
    totalWrsUnicosRepetidos: grupos.length,
    totalOcurrenciasExtra,
    grupos,
    byWr,
    byOccurrenceKey,
    affectedFilasOriginales,
  };
}

/**
 * Formatea una nota concisa de auditoría para una ocurrencia de WR repetido.
 */
export function formatDuplicateWrNote(
  occ: DuplicateWrOccurrence,
  cobroStatus: 'kept' | 'omitted' | 'ineligible' = 'omitted'
): string {
  const otrasLabel =
    occ.otrasFilas.length > 0
      ? `fila${occ.otrasFilas.length > 1 ? 's' : ''} ${occ.otrasFilas.join(', ')}`
      : '';
  const whereParts: string[] = [];
  if (occ.intraCelda) whereParts.push('repetido en esta misma celda');
  if (otrasLabel) whereParts.push(`también en ${otrasLabel}`);
  const whereSuffix = whereParts.length > 0 ? ` (${whereParts.join(' · ')})` : '';

  if (cobroStatus === 'kept') {
    if (occ.occurrenceNumber === 1) {
      return `⚠ WR REPETIDO 1ª de ${occ.totalOccurrences}${whereSuffix} · Pasa a Cobro`;
    }
    return `⚠ WR REPETIDO #${occ.occurrenceNumber} de ${occ.totalOccurrences}${whereSuffix} · 1ª elegible en Cobro`;
  }
  if (cobroStatus === 'ineligible') {
    return `⚠ WR REPETIDO #${occ.occurrenceNumber} de ${occ.totalOccurrences}${whereSuffix} · No pasa a Cobro (pendiente)`;
  }
  return `⚠ WR REPETIDO #${occ.occurrenceNumber} de ${occ.totalOccurrences}${whereSuffix} · Omitido en Cobro`;
}

export interface DeduplicateBillingResult {
  rows: FilaResultadoCobro[];
  keptOccurrenceKeys: Set<string>;
  omittedOccurrenceKeys: Set<string>;
  omittedWrCount: number;
}

/**
 * Deduplica las filas elegibles para COBRO DD.MM y COBRO CONSOLIDADO por WR normalizado:
 * - Evalúa en orden original del instructivo (`filaOriginal`, y de izquierda a derecha en Multi-WR).
 * - Conserva únicamente la 1ª ocurrencia elegible de cada WR.
 * - Si una fila Multi-WR elegible contiene algún WR ya cobrado (o repetido dentro de la misma celda),
 *   elimina solo ese(os) WR(s) y recalcula peso, tracking, tipo y código WR con los restantes
 *   (omitiendo la fila completa si no queda ningún WR).
 */
export function deduplicateBillingRowsByWr(
  filasParaCobros: ReadonlyArray<FilaResultadoCobro>
): DeduplicateBillingResult {
  const ordered = filasParaCobros
    .map((row, idx) => ({ row, idx }))
    .sort((a, b) => {
      const fa = Number.isFinite(a.row.filaOriginal) ? a.row.filaOriginal : Number.MAX_SAFE_INTEGER;
      const fb = Number.isFinite(b.row.filaOriginal) ? b.row.filaOriginal : Number.MAX_SAFE_INTEGER;
      if (fa !== fb) return fa - fb;
      return a.idx - b.idx;
    });

  const seenWrs = new Set<string>();
  const keptOccurrenceKeys = new Set<string>();
  const omittedOccurrenceKeys = new Set<string>();
  const rows: FilaResultadoCobro[] = [];
  let omittedWrCount = 0;

  for (const { row } of ordered) {
    const rawDetalles =
      Array.isArray(row.detalles) && row.detalles.length > 0 ? row.detalles : null;
    const isMultiInput =
      Boolean(row.esMultiWr) ||
      (Array.isArray(row.wrs) && row.wrs.length > 1) ||
      Boolean(rawDetalles && rawDetalles.length > 1);

    if (!isMultiInput) {
      const singleWrRaw = rawDetalles?.[0]?.wr || row.wrs?.[0] || row.wr;
      const normWr = normalizeInstructivoWrToken(singleWrRaw);
      const origIdx = rawDetalles?.[0]?.origDetalleIndex ?? 0;
      const occKey = makeWrOccurrenceKey(row.filaOriginal, origIdx);

      if (normWr && seenWrs.has(normWr)) {
        omittedOccurrenceKeys.add(occKey);
        omittedWrCount++;
        continue;
      }
      if (normWr) seenWrs.add(normWr);
      keptOccurrenceKeys.add(occKey);
      rows.push(row);
      continue;
    }

    const baseDetalles: GrupoDetalleClasificado[] = getGroupDetailsList(row).map((d, fallbackIdx) => {
      const consignatarioTib = normalizeClientNameKey(
        (d as Partial<GrupoDetalleClasificado>).consignatarioTib || d.cliente || row.consignatarioTib || row.cliente
      );
      return {
        ...d,
        origDetalleIndex: d.origDetalleIndex ?? fallbackIdx,
        consignatarioTib,
        clientKey: normalizeClientNameKey(row.cliente) || consignatarioTib,
        matchesSimple: true,
      };
    });

    const keptItems: GrupoDetalleClasificado[] = [];
    for (const d of baseDetalles) {
      const normWr = normalizeInstructivoWrToken(d.wr);
      const occKey = makeWrOccurrenceKey(row.filaOriginal, d.origDetalleIndex ?? 0);
      if (normWr && seenWrs.has(normWr)) {
        omittedOccurrenceKeys.add(occKey);
        omittedWrCount++;
        continue;
      }
      if (normWr) seenWrs.add(normWr);
      keptOccurrenceKeys.add(occKey);
      keptItems.push(d);
    }

    if (keptItems.length === 0) {
      continue;
    }
    if (keptItems.length === baseDetalles.length) {
      rows.push(row);
      continue;
    }

    const clientKey = normalizeClientNameKey(row.cliente) || keptItems[0].clientKey;
    rows.push(buildCombinedRowFromDetails(row, clientKey, keptItems));
  }

  return {
    rows,
    keptOccurrenceKeys,
    omittedOccurrenceKeys,
    omittedWrCount,
  };
}
