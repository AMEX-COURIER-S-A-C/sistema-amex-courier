import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { getPortalAdmin } from '@/lib/supabase/portal-admin';
import type { NormalizedTibItem, TibApiStatus } from '@/lib/tib/apiClient';

export type TibCatalogSourceItem = Pick<NormalizedTibItem, 'wr' | 'cliente'> & {
  fecRegister?: string | null;
  fecModify?: string | null;
  iclient?: string | number | null;
};

export interface ConsignatarioTibRecord {
  nombre: string;
  iclient: string | null;
  total_paquetes: number;
  recibidos: number;
  enviados: number;
  entregados: number;
  ultimo_wr: string | null;
  ultima_fecha: string | null;
  fuente: 'portal_mirror' | 'tib_incremental';
  synced_at: string;
  actualizado_en: string;
}

export interface SyncConsignatariosResult {
  ok: boolean;
  source: 'portal_mirror' | 'tib_incremental';
  syncedCount: number;
  durationMs: number;
  lastSyncedAt: string;
}

interface RawPortalCatalogRow {
  nombre?: string | null;
  iclient?: string | number | null;
  total_paquetes?: number | null;
  recibidos?: number | null;
  enviados?: number | null;
  entregados?: number | null;
  ultimo_wr?: string | null;
  ultima_fecha?: string | null;
}

export function normalizeConsignatarioName(raw: unknown): string {
  return String(raw ?? '')
    .trim()
    .replace(/\s+/g, ' ')
    .toUpperCase();
}

export function normalizeIclientId(raw: unknown): string | null {
  const cleaned = String(raw ?? '')
    .trim()
    .replace(/^#+/, '')
    .trim();
  if (!cleaned || cleaned.toLowerCase() === 'null' || cleaned.toLowerCase() === 'undefined') {
    return null;
  }
  return cleaned;
}

/**
 * Sanitiza términos de búsqueda multi-palabra evitando caracteres de sintaxis PostgREST.
 */
export function sanitizeSearchTerms(raw: string): string[] {
  return raw
    .trim()
    .split(/\s+/)
    .map((term) => term.replace(/[,()*%\\]/g, '').trim())
    .filter(Boolean)
    .slice(0, 8);
}

export function isNumericIdTerm(term: string): { isId: boolean; digits: string } {
  const stripped = term.replace(/^#+/, '');
  return {
    isId: /^\d+$/.test(stripped),
    digits: stripped,
  };
}

export function computePaginationMeta(total: number, page: number, pageSize: number) {
  const safePageSize = Math.min(Math.max(Math.floor(pageSize) || 15, 1), 100);
  const safeTotal = Math.max(Math.floor(total) || 0, 0);
  const totalPages = Math.max(1, Math.ceil(safeTotal / safePageSize));
  const safePage = Math.min(Math.max(Math.floor(page) || 1, 1), totalPages);
  const offset = (safePage - 1) * safePageSize;

  return {
    total: safeTotal,
    page: safePage,
    pageSize: safePageSize,
    totalPages,
    offset,
  };
}

/**
 * Agrupa paquetes devueltos por la API de TIB en estadísticas por consignatario.
 */
export function buildConsignatarioAggregatesFromTibItems(
  byStatus: Partial<Record<TibApiStatus, TibCatalogSourceItem[]>>,
  nowIso = new Date().toISOString()
): ConsignatarioTibRecord[] {
  const map = new Map<string, ConsignatarioTibRecord>();

  const statusOrder: Array<{ key: TibApiStatus; field: 'recibidos' | 'enviados' | 'entregados' }> = [
    { key: 'RECIBIDO', field: 'recibidos' },
    { key: 'ENVIADO', field: 'enviados' },
    { key: 'ENTREGADO', field: 'entregados' },
  ];

  const seenWrByConsignee = new Map<string, Set<string>>();

  for (const { key, field } of statusOrder) {
    const items = byStatus[key] || [];
    for (const item of items) {
      const nombre = normalizeConsignatarioName(item.cliente);
      if (!nombre) continue;

      let entry = map.get(nombre);
      if (!entry) {
        entry = {
          nombre,
          iclient: null,
          total_paquetes: 0,
          recibidos: 0,
          enviados: 0,
          entregados: 0,
          ultimo_wr: null,
          ultima_fecha: null,
          fuente: 'tib_incremental',
          synced_at: nowIso,
          actualizado_en: nowIso,
        };
        map.set(nombre, entry);
        seenWrByConsignee.set(nombre, new Set());
      }

      const seenWrs = seenWrByConsignee.get(nombre)!;
      const wr = String(item.wr || '').trim().toUpperCase();
      if (wr && seenWrs.has(wr)) continue;
      if (wr) seenWrs.add(wr);

      entry[field] += 1;
      entry.total_paquetes += 1;

      const iclient = normalizeIclientId(item.iclient);
      if (iclient && !entry.iclient) {
        entry.iclient = iclient;
      }

      if (wr && (!entry.ultimo_wr || wr > entry.ultimo_wr)) {
        entry.ultimo_wr = wr;
      }
      const fecha = item.fecRegister || item.fecModify || null;
      if (fecha && (!entry.ultima_fecha || fecha > entry.ultima_fecha)) {
        entry.ultima_fecha = fecha;
      }
    }
  }

  return Array.from(map.values()).sort(
    (a, b) => b.total_paquetes - a.total_paquetes || a.nombre.localeCompare(b.nombre)
  );
}

/**
 * Fusión segura para refresco incremental: nunca decrece los contadores históricos acumulados.
 */
export function mergeIncrementalConsignatario(
  existing: Pick<
    ConsignatarioTibRecord,
    'nombre' | 'iclient' | 'total_paquetes' | 'recibidos' | 'enviados' | 'entregados' | 'ultimo_wr' | 'ultima_fecha'
  > | null,
  incoming: ConsignatarioTibRecord
): ConsignatarioTibRecord {
  if (!existing) return incoming;

  const recibidos = Math.max(Number(existing.recibidos || 0), incoming.recibidos);
  const enviados = Math.max(Number(existing.enviados || 0), incoming.enviados);
  const entregados = Math.max(Number(existing.entregados || 0), incoming.entregados);
  const total_paquetes = Math.max(
    Number(existing.total_paquetes || 0),
    incoming.total_paquetes,
    recibidos + enviados + entregados
  );

  return {
    ...incoming,
    iclient: incoming.iclient || existing.iclient || null,
    total_paquetes,
    recibidos,
    enviados,
    entregados,
    ultimo_wr:
      incoming.ultimo_wr && (!existing.ultimo_wr || incoming.ultimo_wr > existing.ultimo_wr)
        ? incoming.ultimo_wr
        : existing.ultimo_wr || incoming.ultimo_wr || null,
    ultima_fecha:
      incoming.ultima_fecha && (!existing.ultima_fecha || incoming.ultima_fecha > existing.ultima_fecha)
        ? incoming.ultima_fecha
        : existing.ultima_fecha || incoming.ultima_fecha || null,
  };
}

/**
 * Fase A del Motor Dual:
 * Lee paginado de 1,000 en 1,000 desde amex_portal_clientes (Supabase del Portal)
 * y hace UPSERT por lotes de 500 en public.amex_consignatarios_tib (Supabase ERP).
 */
export async function syncConsignatariosFromPortalMirror(): Promise<SyncConsignatariosResult> {
  const start = Date.now();
  const portalAdmin = getPortalAdmin();
  const erpAdmin = getSupabaseAdmin();
  const nowIso = new Date().toISOString();

  const dedupMap = new Map<string, ConsignatarioTibRecord>();
  const READ_PAGE_SIZE = 1000;
  let from = 0;

  while (true) {
    const { data, error } = await portalAdmin
      .from('amex_portal_clientes')
      .select('nombre, iclient, total_paquetes, recibidos, enviados, entregados, ultimo_wr, ultima_fecha')
      .order('id', { ascending: true })
      .range(from, from + READ_PAGE_SIZE - 1);

    if (error) {
      throw new Error(`Error leyendo amex_portal_clientes del Portal: ${error.message}`);
    }

    const rows = (data || []) as RawPortalCatalogRow[];
    if (rows.length === 0) break;

    for (const row of rows) {
      const nombre = normalizeConsignatarioName(row.nombre);
      if (!nombre) continue;

      const recibidos = Math.max(0, Math.floor(Number(row.recibidos || 0)));
      const enviados = Math.max(0, Math.floor(Number(row.enviados || 0)));
      const entregados = Math.max(0, Math.floor(Number(row.entregados || 0)));
      const total = Math.max(0, Math.floor(Number(row.total_paquetes || 0)));

      const prev = dedupMap.get(nombre);
      if (!prev || total >= prev.total_paquetes) {
        dedupMap.set(nombre, {
          nombre,
          iclient: normalizeIclientId(row.iclient) || prev?.iclient || null,
          total_paquetes: total,
          recibidos,
          enviados,
          entregados,
          ultimo_wr: row.ultimo_wr ? String(row.ultimo_wr).trim() : prev?.ultimo_wr || null,
          ultima_fecha: row.ultima_fecha ? String(row.ultima_fecha).trim() : prev?.ultima_fecha || null,
          fuente: 'portal_mirror',
          synced_at: nowIso,
          actualizado_en: nowIso,
        });
      }
    }

    if (rows.length < READ_PAGE_SIZE) break;
    from += READ_PAGE_SIZE;
  }

  const allRecords = Array.from(dedupMap.values());
  const WRITE_CHUNK = 500;

  for (let i = 0; i < allRecords.length; i += WRITE_CHUNK) {
    const chunk = allRecords.slice(i, i + WRITE_CHUNK);
    const { error: upsertErr } = await erpAdmin
      .from('amex_consignatarios_tib')
      .upsert(chunk, { onConflict: 'nombre' });

    if (upsertErr) {
      throw new Error(`Error guardando lote en amex_consignatarios_tib: ${upsertErr.message}`);
    }
  }

  return {
    ok: true,
    source: 'portal_mirror',
    syncedCount: allRecords.length,
    durationMs: Date.now() - start,
    lastSyncedAt: nowIso,
  };
}

/**
 * Fase B del Motor Dual:
 * Registra o actualiza de forma aditiva consignatarios provenientes de un lote de la API TIB.
 * No decrece contadores históricos existentes.
 */
export async function syncConsignatariosIncrementalFromTib(
  byStatus: Partial<Record<TibApiStatus, TibCatalogSourceItem[]>>
): Promise<SyncConsignatariosResult> {
  const start = Date.now();
  const erpAdmin = getSupabaseAdmin();
  const nowIso = new Date().toISOString();

  const incoming = buildConsignatarioAggregatesFromTibItems(byStatus, nowIso);
  if (incoming.length === 0) {
    return {
      ok: true,
      source: 'tib_incremental',
      syncedCount: 0,
      durationMs: Date.now() - start,
      lastSyncedAt: nowIso,
    };
  }

  // Consultar existentes en bloques para fusionar sin perder histórico
  const existingMap = new Map<
    string,
    Pick<
      ConsignatarioTibRecord,
      'nombre' | 'iclient' | 'total_paquetes' | 'recibidos' | 'enviados' | 'entregados' | 'ultimo_wr' | 'ultima_fecha'
    >
  >();

  const QUERY_CHUNK = 300;
  for (let i = 0; i < incoming.length; i += QUERY_CHUNK) {
    const names = incoming.slice(i, i + QUERY_CHUNK).map((r) => r.nombre);
    const { data, error } = await erpAdmin
      .from('amex_consignatarios_tib')
      .select('nombre, iclient, total_paquetes, recibidos, enviados, entregados, ultimo_wr, ultima_fecha')
      .in('nombre', names);

    if (error) {
      throw new Error(`Error leyendo existentes en amex_consignatarios_tib: ${error.message}`);
    }
    for (const row of data || []) {
      existingMap.set(row.nombre, row);
    }
  }

  const merged = incoming.map((inc) =>
    mergeIncrementalConsignatario(existingMap.get(inc.nombre) || null, inc)
  );

  const WRITE_CHUNK = 500;
  for (let i = 0; i < merged.length; i += WRITE_CHUNK) {
    const chunk = merged.slice(i, i + WRITE_CHUNK);
    const { error: upsertErr } = await erpAdmin
      .from('amex_consignatarios_tib')
      .upsert(chunk, { onConflict: 'nombre' });

    if (upsertErr) {
      throw new Error(`Error haciendo upsert incremental en amex_consignatarios_tib: ${upsertErr.message}`);
    }
  }

  return {
    ok: true,
    source: 'tib_incremental',
    syncedCount: merged.length,
    durationMs: Date.now() - start,
    lastSyncedAt: nowIso,
  };
}
