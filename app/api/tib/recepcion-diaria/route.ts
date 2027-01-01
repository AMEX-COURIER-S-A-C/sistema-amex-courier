import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { authorizeUser } from '@/lib/auth/guards';
import { createCargoSystemClient, isTibV2Configured } from '@/lib/tib/cargoSystemClient';
import {
  CARGO_SYNC_STATUSES,
  cleanNullableText,
  formatCargoCanonicalWr,
  formatDateYmdLima,
  mapCargoStatusToTibStatus,
  parseCargoDatePartsLima,
  resolveDisplayTicketUrl,
  resolveLegacyTibMediaUrl,
  splitPhotoUrls,
  buildCargoTicketReference,
} from '@/lib/tib/cargoSystemHelpers';
import { normalizeTibWr } from '@/lib/tib/apiClient';

const LEGACY_TIB_API_URL = 'https://www.tibcourier.com/global-courier/ajax/readListaWarehouse.php';
const LEGACY_TIB_BASE_URL = 'https://www.tibcourier.com/global-courier/ajax/';
const DEFAULT_PORTAL_URL = 'https://zftkbolgcnnkkdfzmtix.supabase.co';
const MAX_RANGE_DAYS = 90;
const RANGE_CACHE_TTL_MS = 3 * 60 * 1000;

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export interface RadarFeedItem {
  id: string;
  wr: string;
  rawWr: string;
  cliente: string;
  tracking: string;
  peso: number;
  tipoEmpaque: string;
  rackMiami: string;
  postal: string;
  fechaRegistro: string;
  horaRegistro: string;
  timestampCompleto: string;
  operador: string;
  fotoUrl: string | null;
  fotos: string[];
  ticketUrl: string | null;
  estado: string;
  source: 'tib_v2' | 'tib_v1' | 'portal_mirror';
}

interface CacheEntry {
  expiresAt: number;
  items: RadarFeedItem[];
  source: string;
}

const rangeCache = new Map<string, CacheEntry>();

function isValidYmd(v: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(v);
}

function addDaysYmd(ymd: string, deltaDays: number): string {
  const base = new Date(`${ymd}T12:00:00Z`);
  if (Number.isNaN(base.getTime())) return formatDateYmdLima();
  base.setUTCDate(base.getUTCDate() + deltaDays);
  return base.toISOString().slice(0, 10);
}

function diffDaysInclusive(startYmd: string, endYmd: string): number {
  const s = Date.parse(`${startYmd}T12:00:00Z`);
  const e = Date.parse(`${endYmd}T12:00:00Z`);
  if (Number.isNaN(s) || Number.isNaN(e) || e < s) return 1;
  return Math.round((e - s) / (24 * 60 * 60 * 1000)) + 1;
}

function getPortalSupabaseAdmin() {
  const url = (
    process.env.PORTAL_SUPABASE_URL ||
    process.env.NEXT_PUBLIC_PORTAL_SUPABASE_URL ||
    DEFAULT_PORTAL_URL
  ).trim();
  const key = (process.env.PORTAL_SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

async function fetchPortalMirrorRange(
  startDate: string,
  endDate: string,
  clientFilter: string
): Promise<RadarFeedItem[]> {
  const portal = getPortalSupabaseAdmin();
  if (!portal) return [];

  // Ampliar +-1 día en UTC para cubrir completamente la zona horaria America/Lima (UTC-5)
  const fromIso = `${addDaysYmd(startDate, -1)}T00:00:00.000Z`;
  const toIso = `${addDaysYmd(endDate, 1)}T23:59:59.999Z`;

  const collected: RadarFeedItem[] = [];
  const PAGE_SIZE = 1000;
  let offset = 0;

  while (offset < 10000) {
    let query = portal
      .from('paquetes_portal')
      .select(
        'numero_recibo_bodega, tracking, nombre_consignatario, tipo_empaque, peso_kg, estado_tib, tib_imagen_url, tib_ticket_pdf_url, ubicacion_almacen, creado_en'
      )
      .gte('creado_en', fromIso)
      .lte('creado_en', toIso);

    if (clientFilter && clientFilter !== 'ALL') {
      const safeToken = clientFilter.replace(/[%_,]/g, '').trim();
      if (safeToken) {
        query = query.ilike('nombre_consignatario', `%${safeToken}%`);
      }
    }

    const { data, error } = await query
      .order('creado_en', { ascending: true })
      .range(offset, offset + PAGE_SIZE - 1);

    if (error || !data || data.length === 0) break;

    for (const row of data) {
      const wr = normalizeTibWr(row.numero_recibo_bodega);
      if (!wr) continue;

      const dateParts = parseCargoDatePartsLima(row.creado_en);
      if (!dateParts.date) continue;

      const pesoNum = Number(row.peso_kg ?? 0);
      const peso = Number.isFinite(pesoNum) && pesoNum > 0 ? Math.round(pesoNum * 100) / 100 : 0;
      const fotos = splitPhotoUrls(row.tib_imagen_url);
      const numericId = wr.replace(/^WR0*/i, '') || wr;
      const numericIdNum = /^\d+$/.test(numericId) ? Number(numericId) : null;
      const rawTicket = cleanNullableText(row.tib_ticket_pdf_url);

      collected.push({
        id: String(numericId),
        wr,
        rawWr: String(numericId),
        cliente: cleanNullableText(row.nombre_consignatario) || 'AMEX COURIER',
        tracking: cleanNullableText(row.tracking) || '—',
        peso,
        tipoEmpaque: (cleanNullableText(row.tipo_empaque) || 'CAJA').toUpperCase(),
        rackMiami: cleanNullableText(row.ubicacion_almacen) || 'S/U',
        postal: 'COURIER',
        fechaRegistro: dateParts.date,
        horaRegistro: dateParts.time,
        timestampCompleto: dateParts.full || String(row.creado_en || ''),
        operador: '',
        fotoUrl: fotos[0] || null,
        fotos,
        ticketUrl: resolveDisplayTicketUrl(
          rawTicket || (numericIdNum !== null ? buildCargoTicketReference(numericIdNum) : null),
          wr
        ),
        estado: String(row.estado_tib || 'RECIBIDO').trim().toUpperCase(),
        source: 'portal_mirror',
      });
    }

    if (data.length < PAGE_SIZE) break;
    offset += PAGE_SIZE;
  }

  return collected;
}

async function fetchRadarFeedV2(
  startDate: string,
  endDate: string,
  timeoutMs = 15000
): Promise<RadarFeedItem[]> {
  if (!isTibV2Configured()) return [];

  // Consultar únicamente la ventana solicitada (+-1 día por zona horaria Lima),
  // nunca expandir hasta "hoy" cuando el usuario pide un mes pasado como noviembre.
  const queryStart = addDaysYmd(startDate, -1);
  const queryEnd = addDaysYmd(endDate, 1);

  const client = createCargoSystemClient({ timeoutMs, maxRetries: 1 });
  const rawItems = await client.fetchMultipleStatuses(CARGO_SYNC_STATUSES, {
    startDate: queryStart,
    endDate: queryEnd,
  });

  const list: RadarFeedItem[] = [];
  for (const item of rawItems) {
    const idInfo = formatCargoCanonicalWr(item?.id);
    if (!idInfo) continue;

    const dateParts = parseCargoDatePartsLima(item.dateRegister);
    const cliente =
      cleanNullableText(item.nameClient) ||
      cleanNullableText(item.nameConsignee) ||
      'AMEX COURIER';
    const rawWeight = cleanNullableText(item.weight);
    const pesoParsed = rawWeight !== null ? Number(rawWeight.replace(',', '.')) : 0;
    const peso = Number.isFinite(pesoParsed) && pesoParsed > 0 ? Math.round(pesoParsed * 100) / 100 : 0;
    const fotos = splitPhotoUrls(item.photoUrl);
    const ticketRef = buildCargoTicketReference(idInfo.numericId);

    list.push({
      id: String(idInfo.numericId),
      wr: idInfo.canonicalWr,
      rawWr: String(idInfo.numericId),
      cliente,
      tracking: cleanNullableText(item.tracking) || cleanNullableText(item.secondTracking) || '—',
      peso,
      tipoEmpaque: (cleanNullableText(item.container) || cleanNullableText(item.description) || 'CAJA').toUpperCase(),
      rackMiami: cleanNullableText(item.rack) || 'S/U',
      postal: cleanNullableText(item.postalService) || 'COURIER',
      fechaRegistro: dateParts.date,
      horaRegistro: dateParts.time,
      timestampCompleto: dateParts.full || cleanNullableText(item.dateRegister) || '',
      operador: '',
      fotoUrl: fotos[0] || null,
      fotos,
      ticketUrl: resolveDisplayTicketUrl(ticketRef, idInfo.canonicalWr),
      estado: mapCargoStatusToTibStatus(item.status || item._fetchedStatus),
      source: 'tib_v2',
    });
  }
  return list;
}

async function fetchRadarFeedV1(): Promise<RadarFeedItem[]> {
  try {
    const tibResponse = await fetch(LEGACY_TIB_API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
      },
      body: JSON.stringify({}),
      signal: AbortSignal.timeout(12000),
      cache: 'no-store',
    });

    if (!tibResponse.ok) return [];
    const rawData = await tibResponse.json();
    if (!Array.isArray(rawData)) return [];

    const list: RadarFeedItem[] = [];
    for (let idx = 0; idx < rawData.length; idx++) {
      const item = rawData[idx] as Record<string, unknown>;
      const rawWr = String(item.wr || item.seqwr || '').trim();
      const canonicalWr = normalizeTibWr(rawWr);
      if (!canonicalWr) continue;

      const fecRegister = String(item.fecRegister || '').trim();
      const [fechaRegistro = '', horaRegistro = ''] = fecRegister.split(' ');
      const pesoVal = Number(String(item.weight || 0).replace(',', '.'));
      const peso = Number.isFinite(pesoVal) && pesoVal > 0 ? Math.round(pesoVal * 100) / 100 : 0;
      const fotoUrl = resolveLegacyTibMediaUrl(item.img, LEGACY_TIB_BASE_URL);
      const ticketUrl = resolveLegacyTibMediaUrl(item.ticket, LEGACY_TIB_BASE_URL);

      list.push({
        id: String(item.seqwr || idx),
        wr: canonicalWr,
        rawWr,
        cliente: String(item.nclient || 'AMEX COURIER').trim(),
        tracking: String(item.tracking || '—').trim() || '—',
        peso,
        tipoEmpaque: String(item.container || 'CAJA').trim().toUpperCase() || 'CAJA',
        rackMiami: String(item.rack || 'S/U').trim() || 'S/U',
        postal: String(item.postal || 'COURIER').trim() || 'COURIER',
        fechaRegistro,
        horaRegistro,
        timestampCompleto: fecRegister,
        operador: String(item.seqUser || item.Usuario || '').trim(),
        fotoUrl,
        fotos: fotoUrl ? [fotoUrl] : [],
        ticketUrl,
        estado: String(item.status || 'RECIBIDO').trim().toUpperCase(),
        source: 'tib_v1',
      });
    }
    return list;
  } catch {
    return [];
  }
}

export async function GET(req: NextRequest) {
  try {
    const auth = await authorizeUser();
    if (!auth.ok) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }

    const { searchParams } = new URL(req.url);
    const clientFilter = (searchParams.get('client') || 'AMEX').trim().toUpperCase();
    const forceRefresh = searchParams.get('force') === '1' || searchParams.get('force') === 'true';

    const todayLima = formatDateYmdLima();
    const legacyDate = (searchParams.get('date') || '').trim();
    let startDate = (searchParams.get('startDate') || '').trim();
    let endDate = (searchParams.get('endDate') || '').trim();

    if (startDate && endDate) {
      if (!isValidYmd(startDate) || !isValidYmd(endDate)) {
        return NextResponse.json(
          { error: 'Formato de fecha inválido (esperado YYYY-MM-DD).' },
          { status: 400 }
        );
      }
      if (startDate > endDate) {
        const tmp = startDate;
        startDate = endDate;
        endDate = tmp;
      }
    } else if (legacyDate) {
      if (!isValidYmd(legacyDate)) {
        return NextResponse.json(
          { error: 'Formato de fecha inválido (esperado YYYY-MM-DD).' },
          { status: 400 }
        );
      }
      startDate = legacyDate;
      endDate = legacyDate;
    } else {
      const yesterday = addDaysYmd(todayLima, -1);
      startDate = yesterday;
      endDate = yesterday;
    }

    const daysSpan = diffDaysInclusive(startDate, endDate);
    if (daysSpan > MAX_RANGE_DAYS) {
      return NextResponse.json(
        { error: `El rango máximo permitido es de ${MAX_RANGE_DAYS} días.` },
        { status: 400 }
      );
    }

    // Estrategia híbrida inteligente:
    // - <= 3 días: TIB v2 en vivo (solo ventana solicitada) + v1 fallback + espejo fallback
    // - > 3 días: espejo Supabase paquetes_portal primero (~0.3s) y solo consulta TIB v2 en vivo
    //   para los últimos 2 días (si el rango toca hoy/ayer) o como fallback si el espejo viene vacío.
    const cacheKey = `${startDate}|${endDate}|${clientFilter}`;
    const now = Date.now();
    const cachedEntry = !forceRefresh && daysSpan > 3 ? rangeCache.get(cacheKey) : undefined;

    let unifiedFeed: RadarFeedItem[] = [];
    let resolvedSource = 'tib_v2';
    let fromCache = false;

    if (cachedEntry && cachedEntry.expiresAt > now) {
      unifiedFeed = cachedEntry.items;
      resolvedSource = cachedEntry.source;
      fromCache = true;
    } else {
      let v2Items: RadarFeedItem[] = [];
      let v1Items: RadarFeedItem[] = [];
      let mirrorItems: RadarFeedItem[] = [];
      let v2Error: unknown = null;

      if (daysSpan <= 3) {
        const [v2Res, v1Res] = await Promise.all([
          fetchRadarFeedV2(startDate, endDate, 15000).catch((err) => {
            v2Error = err;
            console.warn('[recepcion-diaria] Aviso TIB v2:', err instanceof Error ? err.message : err);
            return [] as RadarFeedItem[];
          }),
          fetchRadarFeedV1(),
        ]);
        v2Items = v2Res;
        v1Items = v1Res;

        if (v2Items.length === 0 && v1Items.length === 0) {
          mirrorItems = await fetchPortalMirrorRange(startDate, endDate, clientFilter).catch(() => []);
        }
      } else {
        const recentThreshold = addDaysYmd(todayLima, -2);
        const touchesRecent = endDate >= recentThreshold;
        const recentStart = startDate > recentThreshold ? startDate : recentThreshold;

        const tasks: Promise<unknown>[] = [
          fetchPortalMirrorRange(startDate, endDate, clientFilter)
            .then((rows) => {
              mirrorItems = rows;
            })
            .catch((err) => {
              console.warn('[recepcion-diaria] Aviso espejo portal:', err instanceof Error ? err.message : err);
            }),
        ];

        // Si el rango incluye los últimos días, complementar con TIB v2 solo para esa ventana corta
        if (touchesRecent) {
          tasks.push(
            fetchRadarFeedV2(recentStart, endDate, 12000)
              .then((rows) => {
                v2Items = rows;
              })
              .catch((err) => {
                v2Error = err;
                console.warn('[recepcion-diaria] Aviso TIB v2 (recientes):', err instanceof Error ? err.message : err);
              })
          );
        }

        await Promise.all(tasks);

        // Fallback solo si el espejo no devolvió registros (ej. env no configurada)
        if (mirrorItems.length === 0 && v2Items.length === 0) {
          const [v2Fb, v1Fb] = await Promise.all([
            fetchRadarFeedV2(startDate, endDate, 18000).catch((err) => {
              v2Error = err;
              console.warn('[recepcion-diaria] Aviso TIB v2 (fallback):', err instanceof Error ? err.message : err);
              return [] as RadarFeedItem[];
            }),
            fetchRadarFeedV1(),
          ]);
          v2Items = v2Fb;
          v1Items = v1Fb;
        }
      }

      if (v2Items.length === 0 && v1Items.length === 0 && mirrorItems.length === 0 && v2Error) {
        return NextResponse.json(
          { error: `Error al consultar TIB: ${v2Error instanceof Error ? v2Error.message : 'Sin respuesta'}` },
          { status: 502 }
        );
      }

      // Fusión con prioridad: TIB v2 (más fresco) > Espejo Supabase > TIB v1 legacy
      const mergedByWr = new Map<string, RadarFeedItem>();
      for (const item of v2Items) {
        if (!mergedByWr.has(item.wr)) mergedByWr.set(item.wr, item);
      }
      for (const item of mirrorItems) {
        if (!mergedByWr.has(item.wr)) mergedByWr.set(item.wr, item);
      }
      for (const item of v1Items) {
        if (!mergedByWr.has(item.wr)) mergedByWr.set(item.wr, item);
      }
      unifiedFeed = Array.from(mergedByWr.values());

      const sources: string[] = [];
      if (v2Items.length > 0) sources.push('tib_v2');
      if (mirrorItems.length > 0) sources.push('espejo');
      if (v1Items.length > 0) sources.push('tib_v1');
      resolvedSource = sources.length > 0 ? sources.join('+') : 'empty';

      if (daysSpan > 3 && unifiedFeed.length > 0) {
        // Evitar crecimiento indefinido del caché
        if (rangeCache.size > 24) {
          const oldestKey = rangeCache.keys().next().value;
          if (oldestKey) rangeCache.delete(oldestKey);
        }
        rangeCache.set(cacheKey, {
          expiresAt: now + RANGE_CACHE_TTL_MS,
          items: unifiedFeed,
          source: resolvedSource,
        });
      }
    }

    // Fechas disponibles para accesos rápidos
    const dateCountsMap = new Map<string, { amexCount: number; totalCount: number }>();
    for (const item of unifiedFeed) {
      const d = item.fechaRegistro;
      if (d && isValidYmd(d)) {
        const isAmex =
          clientFilter === 'ALL' || item.cliente.toUpperCase().includes(clientFilter);
        const curr = dateCountsMap.get(d) || { amexCount: 0, totalCount: 0 };
        curr.totalCount++;
        if (isAmex) curr.amexCount++;
        dateCountsMap.set(d, curr);
      }
    }

    const fechasDisponibles = Array.from(dateCountsMap.entries())
      .map(([date, counts]) => ({
        date,
        amexCount: counts.amexCount,
        totalCount: counts.totalCount,
      }))
      .sort((a, b) => b.date.localeCompare(a.date));

    // Filtrar por rango de fechas [startDate, endDate] y cliente
    const filtered = unifiedFeed.filter((item) => {
      if (item.fechaRegistro < startDate || item.fechaRegistro > endDate) return false;
      if (clientFilter === 'ALL') return true;
      return item.cliente.toUpperCase().includes(clientFilter);
    });

    // Orden cronológico (más reciente arriba en rangos multi-día, o ascendente en 1 día)
    if (daysSpan === 1) {
      filtered.sort((a, b) => a.timestampCompleto.localeCompare(b.timestampCompleto));
    } else {
      filtered.sort((a, b) => b.timestampCompleto.localeCompare(a.timestampCompleto));
    }

    let totalPeso = 0;
    const operatorsSet = new Set<string>();
    const paquetes = filtered.map((item, idx) => {
      totalPeso += item.peso;
      if (item.operador) operatorsSet.add(item.operador);
      return {
        index: idx + 1,
        ...item,
      };
    });

    const sortedByTime = [...paquetes].sort((a, b) =>
      a.horaRegistro.localeCompare(b.horaRegistro)
    );
    const primeraHora = sortedByTime.length > 0 ? sortedByTime[0].horaRegistro : null;
    const ultimaHora = sortedByTime.length > 0 ? sortedByTime[sortedByTime.length - 1].horaRegistro : null;

    return NextResponse.json({
      success: true,
      source: resolvedSource,
      cached: fromCache,
      fechaConsultada: endDate,
      startDate,
      endDate,
      daysSpan,
      filtroCliente: clientFilter,
      metricas: {
        totalPaquetes: paquetes.length,
        totalPeso: Number(totalPeso.toFixed(2)),
        primeraHora,
        ultimaHora,
        operadores: Array.from(operatorsSet),
      },
      fechasDisponibles,
      paquetes,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Error interno al consultar TIB';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
