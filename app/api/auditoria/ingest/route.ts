import { NextRequest, NextResponse } from 'next/server';
import { authorizeUser, getUserDisplayName } from '@/lib/auth/guards';
import { getSupabaseAdmin } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';

interface IncomingEvent {
  modulo?: string;
  accion?: string;
  categoria?: string;
  severidad?: string;
  registroId?: string;
  detalles?: string;
  metadata?: Record<string, unknown>;
  duracionMs?: number;
  ts?: string;
}

// Solo acciones de telemetría de cliente: LOGIN/LOGOUT/PERMISOS/RESTAURAR/ELIMINAR_SOFT
// deben registrarse exclusivamente desde endpoints de servidor.
const ALLOWED_ACTIONS = new Set([
  'VER_MODULO',
  'BUSCAR',
  'EXPORTAR',
  'IMPRIMIR',
  'ESCANEAR',
]);

function getClientIp(req: NextRequest): string {
  const xff = req.headers.get('x-forwarded-for');
  if (xff) return xff.split(',')[0].trim();
  return req.headers.get('x-real-ip') || req.headers.get('cf-connecting-ip') || 'desconocida';
}

function summarizeDevice(userAgent: string): string {
  const ua = userAgent || '';
  const isMobile = /Android|iPhone|iPad|Mobile/i.test(ua);
  const os = /Windows/i.test(ua)
    ? 'Windows'
    : /Android/i.test(ua)
      ? 'Android'
      : /iPhone|iPad/i.test(ua)
        ? 'iOS'
        : /Mac OS/i.test(ua)
          ? 'macOS'
          : /Linux/i.test(ua)
            ? 'Linux'
            : 'Equipo';
  const browser = /Edg\//i.test(ua)
    ? 'Edge'
    : /Chrome\//i.test(ua)
      ? 'Chrome'
      : /Safari\//i.test(ua)
        ? 'Safari'
        : /Firefox\//i.test(ua)
          ? 'Firefox'
          : 'Web';
  return `${browser} • ${os}${isMobile ? ' (Móvil)' : ''}`;
}

function isOffHoursLima(date = new Date()): boolean {
  try {
    const hourStr = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Lima',
      hour: 'numeric',
      hour12: false,
    }).format(date);
    const hour = Number(hourStr);
    return hour >= 23 || hour < 6;
  } catch {
    return false;
  }
}

function todayLimaIsoDate(): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Lima',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

/**
 * POST /api/auditoria/ingest
 * Ingesta asíncrona por lotes (0 ms de impacto en UI) de actividad, búsquedas,
 * exportaciones, sesiones y segundos activos reales por usuario.
 */
export async function POST(req: NextRequest) {
  try {
    const auth = await authorizeUser();
    if (!auth.ok) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }

    const body = (await req.json().catch(() => ({}))) as {
      events?: IncomingEvent[];
      activeSeconds?: number;
      moduleSeconds?: Record<string, number>;
      activeModule?: string;
      sessionIncrement?: number;
    };

    const rawEvents = Array.isArray(body.events) ? body.events.slice(0, 50) : [];
    const activeSeconds = Math.max(0, Math.min(300, Math.round(Number(body.activeSeconds || 0))));
    const sessionInc = Math.max(0, Math.min(5, Math.round(Number(body.sessionIncrement || 0))));
    const activeModule = String(body.activeModule || 'PANEL_OPERATIVO').slice(0, 48).toUpperCase();
    const rawModuleSeconds =
      body.moduleSeconds && typeof body.moduleSeconds === 'object' ? body.moduleSeconds : {};

    const ip = getClientIp(req);
    const ua = String(req.headers.get('user-agent') || '').slice(0, 300);
    const device = summarizeDevice(ua);
    const displayName = getUserDisplayName(auth.user);
    const email = (auth.user.email || '').toLowerCase().trim();
    const offHours = isOffHoursLima();

    const admin = getSupabaseAdmin();

    // 1. Preparar filas compactas para auditoria_sistema (timestamp y severidad controlados por servidor)
    const serverNowIso = new Date().toISOString();
    const auditRows = rawEvents
      .map((ev) => {
        const accion = String(ev.accion || '').toUpperCase().trim();
        if (!ALLOWED_ACTIONS.has(accion)) return null;
        const modulo = String(ev.modulo || activeModule).toUpperCase().trim().slice(0, 48);
        const detalles = String(ev.detalles || '').slice(0, 360) || `${accion} en ${modulo}`;
        const rawMeta = ev.metadata && typeof ev.metadata === 'object' && !Array.isArray(ev.metadata)
          ? ev.metadata
          : null;
        const serializedMeta = rawMeta ? JSON.stringify(rawMeta) : '';
        const safeMeta = rawMeta && serializedMeta.length <= 2048 ? rawMeta : null;

        return {
          usuario_id: auth.user.id,
          usuario_nombre: displayName,
          usuario_email: email,
          modulo,
          accion,
          categoria: String(ev.categoria || 'NAVEGACION').toUpperCase().slice(0, 24),
          severidad: offHours ? 'MEDIA' : 'INFO',
          registro_id: ev.registroId ? String(ev.registroId).slice(0, 120) : null,
          detalles,
          ip_origen: ip,
          user_agent: ua,
          duracion_ms: typeof ev.duracionMs === 'number' && Number.isFinite(ev.duracionMs)
            ? Math.max(0, Math.min(3_600_000, Math.round(ev.duracionMs)))
            : null,
          metadata: safeMeta,
          es_lote: false,
          cantidad_afectada: 1,
          creado_en: serverNowIso,
        };
      })
      .filter((r): r is NonNullable<typeof r> => r !== null);

    if (auditRows.length > 0) {
      const { error: insertErr } = await admin.from('auditoria_sistema').insert(auditRows);
      if (insertErr) {
        console.error('[POST /api/auditoria/ingest] Error insertando auditoria_sistema:', insertErr);
        return NextResponse.json({ ok: false, error: 'Error registrando telemetría.' }, { status: 500 });
      }
    }

    // 2. Actualizar contadores diarios compactos en productividad_usuarios_diaria
    const busquedasInc = auditRows.filter((r) => r.accion === 'BUSCAR').length;
    const exportacionesInc = auditRows.filter((r) => r.accion === 'EXPORTAR').length;
    const impresionesInc = auditRows.filter((r) => r.accion === 'IMPRIMIR').length;
    const escaneosInc = auditRows.filter((r) => r.accion === 'ESCANEAR').length;
    const accionesInc = auditRows.filter((r) => r.accion !== 'VER_MODULO').length;

    if (
      activeSeconds > 0 ||
      sessionInc > 0 ||
      accionesInc > 0 ||
      busquedasInc > 0 ||
      exportacionesInc > 0 ||
      impresionesInc > 0 ||
      escaneosInc > 0
    ) {
      const fecha = todayLimaIsoDate();
      const { data: existing } = await admin
        .from('productividad_usuarios_diaria')
        .select(
          'segundos_activos, sesiones_count, acciones_totales, busquedas_count, exportaciones_count, impresiones_count, escaneos_count, modulos_segundos'
        )
        .eq('fecha', fecha)
        .eq('usuario_id', auth.user.id)
        .maybeSingle();

      const prevModSec =
        existing?.modulos_segundos && typeof existing.modulos_segundos === 'object'
          ? (existing.modulos_segundos as Record<string, number>)
          : {};
      const mergedModSec: Record<string, number> = { ...prevModSec };
      for (const [k, v] of Object.entries(rawModuleSeconds)) {
        const cleanKey = String(k).toUpperCase().slice(0, 40);
        const add = Math.max(0, Math.min(300, Math.round(Number(v || 0))));
        if (add > 0) mergedModSec[cleanKey] = (Number(mergedModSec[cleanKey]) || 0) + add;
      }

      const { error: prodErr } = await admin.from('productividad_usuarios_diaria').upsert(
        {
          fecha,
          usuario_id: auth.user.id,
          usuario_nombre: displayName,
          usuario_email: email,
          segundos_activos: (existing?.segundos_activos || 0) + activeSeconds,
          sesiones_count: (existing?.sesiones_count || 0) + sessionInc,
          acciones_totales: (existing?.acciones_totales || 0) + accionesInc,
          busquedas_count: (existing?.busquedas_count || 0) + busquedasInc,
          exportaciones_count: (existing?.exportaciones_count || 0) + exportacionesInc,
          impresiones_count: (existing?.impresiones_count || 0) + impresionesInc,
          escaneos_count: (existing?.escaneos_count || 0) + escaneosInc,
          modulos_segundos: mergedModSec,
          ultimo_modulo: activeModule,
          ultima_ip: ip,
          ultimo_dispositivo: device,
          ultima_actividad_en: new Date().toISOString(),
        },
        { onConflict: 'fecha,usuario_id' }
      );
      if (prodErr) {
        console.warn('[POST /api/auditoria/ingest] Error productividad diaria:', prodErr.message);
      }
    }

    return NextResponse.json({ ok: true, ingested: auditRows.length });
  } catch (err) {
    console.warn('[POST /api/auditoria/ingest]:', err);
    return NextResponse.json({ ok: false, error: 'Error procesando telemetría.' }, { status: 500 });
  }
}
