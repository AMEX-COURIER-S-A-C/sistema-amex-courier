import { getPortalAdmin } from '@/lib/supabase/portal-admin';

export type PortalBridgeModalidad = 'TERRESTRE' | 'AEREO' | '';

export interface PortalBridgeSlotData {
  nombre: string;
  dni: string;
  celular: string;
  agencia: string;
  agenciaOtra?: string;
  destino: string;
  siglas: string;
  modalidad?: PortalBridgeModalidad;
  totalCajas: string;
  totalRotulos: number;
}

export interface PortalBridgeRotuloItem {
  solicitudId: string;
  codigoSolicitud: string;
  clienteId: string;
  clienteNombre: string;
  referenciaCliente?: string | null;
  preparadoPorNombre?: string | null;
  preparadoEn?: string | null;
  importadoErpEn?: string | null;
  importadoErpPor?: string | null;
  erpLoteId?: string | null;
  slotData: PortalBridgeSlotData;
}

export interface PortalSolicitudRow {
  id: string;
  codigo_solicitud: string;
  cliente_id: string;
  cliente_nombre: string;
  agencia_carrier: string;
  agencia_otra?: string | null;
  shalom_agencia_nombre?: string | null;
  modalidad_envio?: string | null;
  departamento: string;
  provincia: string;
  distrito: string;
  direccion_agencia: string;
  destinatario_nombre: string;
  destinatario_dni: string;
  destinatario_celular: string;
  siglas?: string | null;
  cajas_estimadas: number;
  referencia_cliente?: string | null;
  preparado_por_nombre?: string | null;
  preparado_en?: string | null;
  importado_erp_en?: string | null;
  importado_erp_por?: string | null;
  erp_lote_id?: string | null;
}

function cleanDestinoSpaces(raw: string | null | undefined): string {
  return String(raw || '')
    .replace(/\u00A0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function buildUbigeoForRotulo(
  departamento?: string | null,
  provincia?: string | null,
  distrito?: string | null
): string {
  return [departamento, provincia, distrito]
    .map(cleanDestinoSpaces)
    .filter(Boolean)
    .join(' / ');
}

function trimToWordBoundary(text: string, maxLen: number): string {
  if (text.length <= maxLen) return text;
  let cut = text.slice(0, maxLen);
  const lastSpace = cut.lastIndexOf(' ');
  if (lastSpace > maxLen * 0.6) {
    cut = cut.slice(0, lastSpace);
  }
  return cut.replace(/[,;\-\u2013\u2014\s]+$/, '').trim();
}

export function formatPortalDestinoForModulo8(row: Pick<
  PortalSolicitudRow,
  | 'agencia_carrier'
  | 'shalom_agencia_nombre'
  | 'modalidad_envio'
  | 'departamento'
  | 'provincia'
  | 'distrito'
  | 'direccion_agencia'
>): string {
  const MAX_LEN = 220;
  const ubigeo = buildUbigeoForRotulo(row.departamento, row.provincia, row.distrito);
  const dir = cleanDestinoSpaces(row.direccion_agencia);

  if (row.agencia_carrier === 'SHALOM') {
    const sede = cleanDestinoSpaces(row.shalom_agencia_nombre);
    const lastGeo = ubigeo.split(' / ').pop() || '';
    const head =
      sede && sede.toUpperCase() !== lastGeo.toUpperCase()
        ? ubigeo
          ? `${ubigeo} - ${sede}`
          : sede
        : ubigeo;

    if (!dir) return trimToWordBoundary(head, MAX_LEN);
    const full = `${head} (${dir})`;
    if (full.length <= MAX_LEN) return full;

    const dirBudget = MAX_LEN - head.length - 3; // ' (' + ')'
    if (dirBudget < 12) return trimToWordBoundary(head, MAX_LEN);

    const trimmedDir = trimToWordBoundary(dir, dirBudget);
    return trimmedDir ? `${head} (${trimmedDir})` : trimToWordBoundary(head, MAX_LEN);
  }

  const full = [ubigeo, dir].filter(Boolean).join(' - ');
  return trimToWordBoundary(full, MAX_LEN);
}

export function normalizePortalModalidad(raw?: string | null): PortalBridgeModalidad {
  const upper = String(raw || '').trim().toUpperCase();
  if (upper === 'AEREO' || upper === 'AÉREO') return 'AEREO';
  if (upper === 'TERRESTRE') return 'TERRESTRE';
  return '';
}

export function mapPortalRowToBridgeItem(row: PortalSolicitudRow): PortalBridgeRotuloItem {
  const isOtra = row.agencia_carrier === 'OTRA';
  const agenciaMapped =
    row.agencia_carrier === 'CRUZ_DEL_SUR'
      ? 'CRUZ DEL SUR'
      : isOtra
        ? 'OTRA'
        : row.agencia_carrier;

  return {
    solicitudId: row.id,
    codigoSolicitud: row.codigo_solicitud,
    clienteId: row.cliente_id,
    clienteNombre: row.cliente_nombre,
    referenciaCliente: row.referencia_cliente ?? null,
    preparadoPorNombre: row.preparado_por_nombre ?? null,
    preparadoEn: row.preparado_en ?? null,
    importadoErpEn: row.importado_erp_en ?? null,
    importadoErpPor: row.importado_erp_por ?? null,
    erpLoteId: row.erp_lote_id ?? null,
    slotData: {
      nombre: row.destinatario_nombre,
      dni: row.destinatario_dni,
      celular: row.destinatario_celular,
      agencia: agenciaMapped,
      agenciaOtra: isOtra ? row.agencia_otra || undefined : undefined,
      destino: formatPortalDestinoForModulo8(row),
      siglas: row.siglas || '',
      modalidad: normalizePortalModalidad(row.modalidad_envio),
      totalCajas: String(row.cajas_estimadas || 1),
      totalRotulos: 1,
    },
  };
}

function getBridgeHttpConfig(): { baseUrl: string; secret: string } | null {
  const baseUrl = (process.env.PORTAL_CLIENTES_AMEX_URL || '').trim().replace(/\/$/, '');
  const secret = (process.env.AMEX_PORTAL_BRIDGE_SECRET || '').trim();
  if (!baseUrl || !secret) return null;
  return { baseUrl, secret };
}

/**
 * Obtiene los avisos del Portal de Clientes listos para rotular (estado = EN_PREPARACION).
 * Prioriza el Puente HTTP oficial del portal y usa conexión directa segura vía Portal Admin como respaldo.
 */
export async function fetchPendingRotulosFromPortal(params?: {
  onlyUnimported?: boolean;
  limit?: number;
}): Promise<{
  source: 'bridge' | 'direct';
  items: PortalBridgeRotuloItem[];
}> {
  const onlyUnimported = Boolean(params?.onlyUnimported);
  const limit = Math.min(100, Math.max(1, Number(params?.limit || 80) || 80));

  const bridgeCfg = getBridgeHttpConfig();
  if (bridgeCfg) {
    try {
      const qs = new URLSearchParams({ limit: String(limit) });
      if (onlyUnimported) qs.set('onlyUnimported', '1');

      const res = await fetch(`${bridgeCfg.baseUrl}/api/bridge/rotulos-pendientes?${qs.toString()}`, {
        method: 'GET',
        headers: {
          'x-amex-bridge-key': bridgeCfg.secret,
          Accept: 'application/json',
        },
        cache: 'no-store',
        signal: AbortSignal.timeout(6500),
      });

      if (res.ok) {
        const json = (await res.json()) as { ok?: boolean; items?: PortalBridgeRotuloItem[] };
        if (json?.ok && Array.isArray(json.items)) {
          return { source: 'bridge', items: json.items };
        }
      }
    } catch (err) {
      console.warn(
        '[portalBridge] Puente HTTP no disponible, usando respaldo directo Portal Admin:',
        err instanceof Error ? err.message : err
      );
    }
  }

  const portalAdmin = getPortalAdmin();
  let query = portalAdmin
    .from('solicitudes_rotulo_agencia')
    .select(
      'id, codigo_solicitud, cliente_id, cliente_nombre, agencia_carrier, agencia_otra, shalom_agencia_nombre, modalidad_envio, departamento, provincia, distrito, direccion_agencia, destinatario_nombre, destinatario_dni, destinatario_celular, siglas, cajas_estimadas, referencia_cliente, preparado_por_nombre, preparado_en, importado_erp_en, importado_erp_por, erp_lote_id'
    )
    .eq('estado', 'EN_PREPARACION')
    .order('preparado_en', { ascending: true, nullsFirst: false })
    .order('creado_en', { ascending: true })
    .limit(limit);

  if (onlyUnimported) {
    query = query.is('importado_erp_en', null);
  }

  const { data, error } = await query;
  if (error) {
    throw new Error(error.message || 'No se pudo consultar avisos En Preparación en el Portal.');
  }

  return {
    source: 'direct',
    items: ((data || []) as PortalSolicitudRow[]).map(mapPortalRowToBridgeItem),
  };
}

/**
 * Marca en el Portal los avisos importados al editor A4 del Módulo 8 para evitar doble impresión.
 */
export async function markPortalRotulosImported(params: {
  solicitudIds: string[];
  operadorNombre: string;
  operadorEmail?: string;
  erpLoteId?: string;
}): Promise<{
  source: 'bridge' | 'direct';
  markedIds: string[];
  failedIds: string[];
}> {
  const uniqueIds = Array.from(
    new Set(params.solicitudIds.map((id) => String(id || '').trim()).filter(Boolean))
  ).slice(0, 50);

  if (uniqueIds.length === 0) {
    return { source: 'direct', markedIds: [], failedIds: [] };
  }

  const bridgeCfg = getBridgeHttpConfig();
  if (bridgeCfg) {
    try {
      const results = await Promise.all(
        uniqueIds.map(async (id) => {
          const res = await fetch(
            `${bridgeCfg.baseUrl}/api/bridge/rotulos-pendientes/${encodeURIComponent(id)}/importado`,
            {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'x-amex-bridge-key': bridgeCfg.secret,
              },
              body: JSON.stringify({
                operadorNombre: params.operadorNombre,
                operadorEmail: params.operadorEmail,
                erpLoteId: params.erpLoteId,
              }),
              signal: AbortSignal.timeout(6500),
            }
          );
          return { id, ok: res.ok };
        })
      );

      const markedIds = results.filter((r) => r.ok).map((r) => r.id);
      const failedIds = results.filter((r) => !r.ok).map((r) => r.id);
      if (markedIds.length > 0 || failedIds.length === 0) {
        return { source: 'bridge', markedIds, failedIds };
      }
    } catch (err) {
      console.warn(
        '[portalBridge] Error marcando importación vía Puente HTTP, usando respaldo directo:',
        err instanceof Error ? err.message : err
      );
    }
  }

  const portalAdmin = getPortalAdmin();
  const nowIso = new Date().toISOString();
  const safeOperator = String(params.operadorNombre || params.operadorEmail || 'Módulo 8 AMEX')
    .trim()
    .slice(0, 100);
  const safeLote = params.erpLoteId ? String(params.erpLoteId).trim().slice(0, 80) : null;

  const { data: updatedRows, error } = await portalAdmin
    .from('solicitudes_rotulo_agencia')
    .update({
      importado_erp_en: nowIso,
      importado_erp_por: safeOperator,
      erp_lote_id: safeLote,
      actualizado_en: nowIso,
    })
    .in('id', uniqueIds)
    .eq('estado', 'EN_PREPARACION')
    .select('id, codigo_solicitud, cliente_nombre');

  if (error) {
    throw new Error(error.message || 'No se pudo marcar los avisos como importados.');
  }

  const updated = (updatedRows || []) as Array<{
    id: string;
    codigo_solicitud: string;
    cliente_nombre: string;
  }>;
  const markedSet = new Set(updated.map((r) => r.id));

  if (updated.length > 0) {
    await portalAdmin.from('portal_eventos_uso').insert(
      updated.map((u) => ({
        usuario_email: String(params.operadorEmail || 'modulo8@interno.amex.local').toLowerCase(),
        nombre_cliente: u.cliente_nombre,
        tipo_evento: 'IMPORTAR_MODULO_8',
        detalles: {
          solicitud_id: u.id,
          codigo_solicitud: u.codigo_solicitud,
          operador: safeOperator,
          erp_lote_id: safeLote,
        },
        dispositivo: 'ERP Modulo 8',
        navegador: 'Servidor Bridge',
        ip_anonimizada: null,
      }))
    );
  }

  return {
    source: 'direct',
    markedIds: uniqueIds.filter((id) => markedSet.has(id)),
    failedIds: uniqueIds.filter((id) => !markedSet.has(id)),
  };
}
