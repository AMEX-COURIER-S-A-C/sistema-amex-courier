import { NextRequest, NextResponse } from 'next/server';
import { gunzipSync } from 'node:zlib';
import { authorizeAdmin, getUserDisplayName } from '@/lib/auth/guards';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { getFileFromR2, R2_ROOT_FOLDER } from '@/lib/r2/client';

export const dynamic = 'force-dynamic';

type TrashTableKey =
  | 'AMEX_EXCEL'
  | 'AMEX_EXCEL_LOTE'
  | 'INVENTARIO'
  | 'ESTANTERIAS'
  | 'COBROS'
  | 'BOLETAS_SHALOM'
  | 'MANIFIESTOS_TIB'
  | 'DESPACHO_RUTAS'
  | 'INVOICES_USA'
  | 'FORMATO_ENTREGA'
  | 'ROTULOS'
  | 'CLIENTES';

interface TrashTableSpec {
  moduleKey: TrashTableKey;
  label: string;
  table: string;
  titleFields: string[];
  selectCols: string;
}

const SOFT_DELETE_SPECS: TrashTableSpec[] = [
  {
    moduleKey: 'AMEX_EXCEL',
    label: '2. AMEX Excel (Hojas)',
    table: 'hojas_cotejo',
    titleFields: ['titulo', 'nombre_hoja'],
    selectCols: 'id, titulo, nombre_hoja, total_items, libro_id, eliminado_en, eliminado_por_nombre, motivo_eliminacion',
  },
  {
    moduleKey: 'INVENTARIO',
    label: '3. Inventario (Paquetes)',
    table: 'paquetes',
    titleFields: ['numero_recibo_bodega', 'nombre_consignatario'],
    selectCols: 'id, numero_recibo_bodega, nombre_consignatario, ubicacion_actual, eliminado_en, eliminado_por_nombre, motivo_eliminacion',
  },
  {
    moduleKey: 'ESTANTERIAS',
    label: '3. Estanterías',
    table: 'estanterias_posiciones',
    titleFields: ['codigo_posicion', 'zona_tipo'],
    selectCols: 'id, codigo_posicion, zona_tipo, eliminado_en, eliminado_por_nombre, motivo_eliminacion',
  },
  {
    moduleKey: 'COBROS',
    label: '4. Cobros / Vouchers',
    table: 'cobros_vouchers',
    titleFields: ['codigo_cobro', 'cliente_nombre'],
    selectCols: 'id, codigo_cobro, cliente_nombre, monto, moneda, eliminado_en, eliminado_por_nombre, motivo_eliminacion',
  },
  {
    moduleKey: 'ROTULOS',
    label: '8. Rótulos Agencias',
    table: 'rotulos_historial',
    titleFields: ['destinatario_nombre', 'agencia'],
    selectCols: 'id, destinatario_nombre, agencia, destino, eliminado_en, eliminado_por_nombre, motivo_eliminacion',
  },
  {
    moduleKey: 'BOLETAS_SHALOM',
    label: '9. Boletas Shalom',
    table: 'boletas_shalom',
    titleFields: ['destinatario_nombre', 'destino'],
    selectCols: 'id, destinatario_nombre, destino, nro_orden, eliminado_en, eliminado_por_nombre, motivo_eliminacion',
  },
  {
    moduleKey: 'FORMATO_ENTREGA',
    label: '10. Formato de Entrega',
    table: 'actas_entrega_historial',
    titleFields: ['codigo_acta', 'destinatario'],
    selectCols: 'id, codigo_acta, destinatario, fecha, eliminado_en, eliminado_por_nombre, motivo_eliminacion',
  },
  {
    moduleKey: 'INVOICES_USA',
    label: '11. Invoices USA',
    table: 'invoices_historial',
    titleFields: ['invoice_number', 'consignee_name'],
    selectCols: 'id, invoice_number, consignee_name, total_value_fob, eliminado_en, eliminado_por_nombre, motivo_eliminacion',
  },
  {
    moduleKey: 'DESPACHO_RUTAS',
    label: '16. Rutas & Despacho',
    table: 'despachos_rutas',
    titleFields: ['codigo_ruta', 'nombre_ruta'],
    selectCols: 'id, codigo_ruta, nombre_ruta, chofer_nombre, total_paradas, eliminado_en, eliminado_por_nombre, motivo_eliminacion',
  },
  {
    moduleKey: 'MANIFIESTOS_TIB',
    label: '17. Manifiestos TIB',
    table: 'manifiestos_tib',
    titleFields: ['archivo_nombre', 'fecha_vuelo'],
    selectCols: 'id, archivo_nombre, fecha_vuelo, paquetes_extraidos, eliminado_en, eliminado_por_nombre, motivo_eliminacion',
  },
];

const SPEC_BY_KEY = new Map<string, TrashTableSpec>(SOFT_DELETE_SPECS.map((s) => [s.moduleKey, s]));

async function requireAdmin() {
  const auth = await authorizeAdmin();
  return auth.ok ? auth : NextResponse.json({ error: auth.error }, { status: auth.status });
}

function formatTrashTitle(row: Record<string, unknown>, spec: TrashTableSpec): string {
  const parts = spec.titleFields
    .map((f) => String(row[f] || '').trim())
    .filter(Boolean);
  return parts.join(' — ') || String(row.id || '');
}

function enumerateDatesBetween(startIso: string, endIso: string, maxDays = 7): string[] {
  const dates: string[] = [];
  const start = new Date(`${startIso.slice(0, 10)}T00:00:00Z`);
  const end = new Date(`${endIso.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return dates;

  const cursor = new Date(start);
  while (cursor <= end && dates.length < maxDays) {
    dates.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return dates;
}

async function readColdArchiveLogsFromR2(dateFrom: string, dateTo: string): Promise<Array<Record<string, unknown>>> {
  const thresholdMs = Date.now() - 55 * 24 * 60 * 60 * 1000;
  const startMs = new Date(`${dateFrom.slice(0, 10)}T00:00:00Z`).getTime();
  if (Number.isNaN(startMs) || startMs > thresholdMs) return [];

  const dates = enumerateDatesBetween(dateFrom, dateTo, 5);
  const out: Array<Record<string, unknown>> = [];

  for (const d of dates) {
    const [yyyy, mm, dd] = d.split('-');
    const key = `${R2_ROOT_FOLDER}/auditoria-archivo/${yyyy}/${mm}/${dd}.jsonl.gz`;
    try {
      const obj = await getFileFromR2(key);
      if (!obj.Body) continue;
      const bytes = await obj.Body.transformToByteArray();
      const text = gunzipSync(Buffer.from(bytes)).toString('utf8');
      for (const line of text.split('\n')) {
        if (!line.trim()) continue;
        try {
          out.push({ ...(JSON.parse(line) as Record<string, unknown>), _from_r2_archive: true });
        } catch {
          // ignorar línea malformada
        }
      }
    } catch {
      // No existe archivo para esa fecha en R2
    }
  }
  return out;
}

export async function GET(req: NextRequest) {
  try {
    const auth = await requireAdmin();
    if (auth instanceof NextResponse) return auth;

    const params = req.nextUrl.searchParams;
    const view = (params.get('view') || 'timeline').trim().toLowerCase();
    const admin = getSupabaseAdmin();

    // 1. Resumen rápido de alertas de riesgo (últimas 24h) para Badge en Header/Sidebar
    if (view === 'risk_summary') {
      const sinceIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      const { count: riskCount } = await admin
        .from('auditoria_sistema')
        .select('id', { count: 'exact', head: true })
        .in('severidad', ['ALTA', 'CRITICA'])
        .gte('creado_en', sinceIso);

      const { count: lotesCount } = await admin
        .from('papelera_lotes_datos')
        .select('id', { count: 'exact', head: true })
        .is('restaurado_en', null);

      return NextResponse.json({
        riskCount24h: riskCount || 0,
        pendingRowSnapshots: lotesCount || 0,
      });
    }

    // 2. Papelera Centralizada Universal (todos los módulos + snapshots de lotes de AMEX Excel)
    if (view === 'trash') {
      const items: Array<{
        id: string;
        modulo: TrashTableKey;
        moduloLabel: string;
        titulo: string;
        detalle: string;
        eliminadoEn: string;
        eliminadoPor: string;
        motivo: string;
        esLote?: boolean;
        cantidadFilas?: number;
      }> = [];

      const [softResults, lotesRes] = await Promise.all([
        Promise.all(
          SOFT_DELETE_SPECS.map(async (spec) => {
            try {
              const { data } = await admin
                .from(spec.table)
                .select(spec.selectCols)
                .not('eliminado_en', 'is', null)
                .order('eliminado_en', { ascending: false })
                .limit(40);
              return { spec, rows: (data || []) as unknown as Array<Record<string, unknown>> };
            } catch {
              return { spec, rows: [] as Array<Record<string, unknown>> };
            }
          })
        ),
        admin
          .from('papelera_lotes_datos')
          .select('id, modulo, contenedor_titulo, cantidad_filas, muestra_codigos, eliminado_por_nombre, motivo, creado_en')
          .is('restaurado_en', null)
          .order('creado_en', { ascending: false })
          .limit(50),
      ]);

      for (const group of softResults) {
        for (const row of group.rows) {
          const extraBits: string[] = [];
          if (typeof row.total_items === 'number') extraBits.push(`${row.total_items} ítems`);
          if (typeof row.paquetes_extraidos === 'number') extraBits.push(`${row.paquetes_extraidos} WRs`);
          if (typeof row.total_paradas === 'number') extraBits.push(`${row.total_paradas} paradas`);
          if (row.monto !== undefined && row.monto !== null) extraBits.push(`${row.moneda || 'PEN'} ${row.monto}`);
          if (row.total_value_fob !== undefined && row.total_value_fob !== null) extraBits.push(`FOB $${row.total_value_fob}`);

          items.push({
            id: String(row.id),
            modulo: group.spec.moduleKey,
            moduloLabel: group.spec.label,
            titulo: formatTrashTitle(row, group.spec),
            detalle: extraBits.join(' • ') || 'Registro completo protegido',
            eliminadoEn: String(row.eliminado_en || ''),
            eliminadoPor: String(row.eliminado_por_nombre || 'Operador AMEX'),
            motivo: String(row.motivo_eliminacion || 'Movido a la papelera'),
          });
        }
      }

      if (lotesRes.data) {
        for (const lote of lotesRes.data) {
          const codes = Array.isArray(lote.muestra_codigos) ? lote.muestra_codigos.slice(0, 4).join(', ') : '';
          items.push({
            id: String(lote.id),
            modulo: 'AMEX_EXCEL_LOTE',
            moduloLabel: '2. AMEX Excel (Filas Borradas)',
            titulo: `${lote.contenedor_titulo || 'Hoja de Cotejo'} (${lote.cantidad_filas} filas)`,
            detalle: codes ? `Muestra: ${codes}...` : `${lote.cantidad_filas} filas respaldadas`,
            eliminadoEn: String(lote.creado_en || ''),
            eliminadoPor: String(lote.eliminado_por_nombre || 'Operador AMEX'),
            motivo: String(lote.motivo || 'Filas eliminadas dentro de AMEX Excel'),
            esLote: true,
            cantidadFilas: Number(lote.cantidad_filas || 0),
          });
        }
      }

      items.sort((a, b) => new Date(b.eliminadoEn).getTime() - new Date(a.eliminadoEn).getTime());
      return NextResponse.json({ trash: items, total: items.length });
    }

    // 3. Panel de Productividad & Tiempo Activo por Usuario
    if (view === 'productivity') {
      const days = Math.min(Math.max(Number(params.get('days') || 7), 1), 90);
      const sinceDate = new Date(Date.now() - (days - 1) * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

      const { data: prodRows, error: prodErr } = await admin
        .from('productividad_usuarios_diaria')
        .select('*')
        .gte('fecha', sinceDate)
        .order('fecha', { ascending: false });

      if (prodErr) throw prodErr;

      const byUser = new Map<
        string,
        {
          usuario_id: string;
          usuario_nombre: string;
          usuario_email: string;
          segundos_activos: number;
          sesiones_count: number;
          acciones_totales: number;
          creaciones_count: number;
          ediciones_count: number;
          eliminaciones_count: number;
          busquedas_count: number;
          exportaciones_count: number;
          impresiones_count: number;
          escaneos_count: number;
          ultimo_modulo: string;
          ultimo_dispositivo: string;
          ultima_ip: string;
          ultima_actividad_en: string;
          modulos_segundos: Record<string, number>;
        }
      >();

      for (const r of prodRows || []) {
        const key = String(r.usuario_email || r.usuario_id);
        const existing = byUser.get(key);
        const modSec =
          r.modulos_segundos && typeof r.modulos_segundos === 'object'
            ? (r.modulos_segundos as Record<string, number>)
            : {};

        if (!existing) {
          byUser.set(key, {
            usuario_id: r.usuario_id,
            usuario_nombre: r.usuario_nombre,
            usuario_email: r.usuario_email,
            segundos_activos: Number(r.segundos_activos || 0),
            sesiones_count: Number(r.sesiones_count || 0),
            acciones_totales: Number(r.acciones_totales || 0),
            creaciones_count: Number(r.creaciones_count || 0),
            ediciones_count: Number(r.ediciones_count || 0),
            eliminaciones_count: Number(r.eliminaciones_count || 0),
            busquedas_count: Number(r.busquedas_count || 0),
            exportaciones_count: Number(r.exportaciones_count || 0),
            impresiones_count: Number(r.impresiones_count || 0),
            escaneos_count: Number(r.escaneos_count || 0),
            ultimo_modulo: String(r.ultimo_modulo || '—'),
            ultimo_dispositivo: String(r.ultimo_dispositivo || '—'),
            ultima_ip: String(r.ultima_ip || '—'),
            ultima_actividad_en: String(r.ultima_actividad_en || ''),
            modulos_segundos: { ...modSec },
          });
        } else {
          existing.segundos_activos += Number(r.segundos_activos || 0);
          existing.sesiones_count += Number(r.sesiones_count || 0);
          existing.acciones_totales += Number(r.acciones_totales || 0);
          existing.creaciones_count += Number(r.creaciones_count || 0);
          existing.ediciones_count += Number(r.ediciones_count || 0);
          existing.eliminaciones_count += Number(r.eliminaciones_count || 0);
          existing.busquedas_count += Number(r.busquedas_count || 0);
          existing.exportaciones_count += Number(r.exportaciones_count || 0);
          existing.impresiones_count += Number(r.impresiones_count || 0);
          existing.escaneos_count += Number(r.escaneos_count || 0);
          for (const [mKey, sec] of Object.entries(modSec)) {
            existing.modulos_segundos[mKey] = (existing.modulos_segundos[mKey] || 0) + Number(sec || 0);
          }
          if (new Date(r.ultima_actividad_en).getTime() > new Date(existing.ultima_actividad_en).getTime()) {
            existing.ultima_actividad_en = String(r.ultima_actividad_en || '');
            existing.ultimo_modulo = String(r.ultimo_modulo || existing.ultimo_modulo);
            existing.ultimo_dispositivo = String(r.ultimo_dispositivo || existing.ultimo_dispositivo);
            existing.ultima_ip = String(r.ultima_ip || existing.ultima_ip);
          }
        }
      }

      const usuarios = Array.from(byUser.values()).sort((a, b) => b.segundos_activos - a.segundos_activos);
      return NextResponse.json({ days, sinceDate, usuarios });
    }

    // 4. Timeline Forense Universal (Supabase caliente + Archivo frío R2 opcional)
    const modulo = params.get('modulo')?.trim();
    const accion = params.get('accion')?.trim();
    const usuario = params.get('usuario')?.trim();
    const severidad = params.get('severidad')?.trim();
    const dateFrom = params.get('dateFrom')?.trim();
    const dateTo = params.get('dateTo')?.trim();
    const limit = Math.min(Math.max(Number(params.get('limit') || 150), 1), 300);

    let query = admin
      .from('auditoria_sistema')
      .select('*')
      .order('creado_en', { ascending: false })
      .limit(limit);

    if (modulo && modulo !== 'TODOS') query = query.eq('modulo', modulo);
    if (accion && accion !== 'TODOS') query = query.eq('accion', accion);
    if (usuario && usuario !== 'TODOS') query = query.eq('usuario_email', usuario);
    if (severidad && severidad !== 'TODOS') query = query.eq('severidad', severidad);
    if (dateFrom) query = query.gte('creado_en', `${dateFrom}T00:00:00Z`);
    if (dateTo) query = query.lte('creado_en', `${dateTo}T23:59:59Z`);

    const { data, error } = await query;
    if (error) throw error;

    let logs = (data || []) as Array<Record<string, unknown>>;
    let includedR2Archive = false;

    if (dateFrom && dateTo) {
      const r2Logs = await readColdArchiveLogsFromR2(dateFrom, dateTo);
      if (r2Logs.length > 0) {
        includedR2Archive = true;
        const filteredR2 = r2Logs.filter((item) => {
          if (modulo && modulo !== 'TODOS' && item.modulo !== modulo) return false;
          if (accion && accion !== 'TODOS' && item.accion !== accion) return false;
          if (usuario && usuario !== 'TODOS' && item.usuario_email !== usuario) return false;
          if (severidad && severidad !== 'TODOS' && item.severidad !== severidad) return false;
          return true;
        });
        logs = [...logs, ...filteredR2]
          .sort((a, b) => new Date(String(b.creado_en || 0)).getTime() - new Date(String(a.creado_en || 0)).getTime())
          .slice(0, limit);
      }
    }

    return NextResponse.json({ logs, includedR2Archive });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Error al consultar la auditoría.';
    console.error('[GET /api/auditoria]', err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAdmin();
    if (auth instanceof NextResponse) return auth;

    const body = await req.json().catch(() => ({}));
    const modulo = String(body.modulo || '').trim().toUpperCase();
    const registroId = String(body.registro_id || '').trim();
    const auditLogId = String(body.audit_log_id || '').trim() || undefined;

    if (!registroId || registroId.length > 120) {
      return NextResponse.json({ error: 'Solicitud de restauración inválida.' }, { status: 400 });
    }

    const admin = getSupabaseAdmin();
    const nowIso = new Date().toISOString();

    // Caso especial: restaurar un lote completo de filas borradas en AMEX Excel
    if (modulo === 'AMEX_EXCEL_LOTE') {
      const { data: lote, error: fetchErr } = await admin
        .from('papelera_lotes_datos')
        .select('*')
        .eq('id', registroId)
        .maybeSingle();

      if (fetchErr) throw fetchErr;
      if (!lote) return NextResponse.json({ error: 'Snapshot de filas no encontrado.' }, { status: 404 });
      if (lote.restaurado_en) {
        return NextResponse.json({ error: 'Este lote de filas ya fue restaurado previamente.' }, { status: 409 });
      }

      const rawRows = Array.isArray(lote.filas_snapshot) ? (lote.filas_snapshot as Array<Record<string, unknown>>) : [];
      if (rawRows.length > 0) {
        const cleaned = rawRows.map((row) => ({
          hoja_id: row.hoja_id || lote.contenedor_id,
          codigo_wr: row.codigo_wr || null,
          tracking: row.tracking || null,
          casillero: row.casillero || null,
          consignatario: row.consignatario || null,
          peso_kg: row.peso_kg ?? 0,
          posicion_estante: row.posicion_estante || 'REC',
          notas: row.notas || null,
          estado: row.estado || 'PENDIENTE',
          escaneado_en: row.escaneado_en || null,
          escaneado_por: row.escaneado_por || null,
          veces_escaneado: row.veces_escaneado ?? 0,
          orden: row.orden ?? 1,
        }));

        const { error: restoreInsertErr } = await admin.from('hojas_cotejo_items').insert(cleaned);
        if (restoreInsertErr) throw restoreInsertErr;
      }

      await admin
        .from('papelera_lotes_datos')
        .update({ restaurado_en: nowIso, restaurado_por: auth.user.id })
        .eq('id', registroId);

      await admin.from('auditoria_sistema').insert({
        usuario_id: auth.user.id,
        usuario_nombre: getUserDisplayName(auth.user),
        usuario_email: auth.user.email || '',
        modulo: 'AMEX_EXCEL',
        accion: 'RESTAURAR',
        categoria: 'DATOS',
        severidad: 'INFO',
        tabla_afectada: 'hojas_cotejo_items',
        registro_id: String(lote.contenedor_id || registroId),
        detalles: `Restauradas ${rawRows.length} filas en "${lote.contenedor_titulo || 'Hoja Excel'}" desde Papelera.`,
        es_lote: true,
        cantidad_afectada: rawRows.length,
      });

      return NextResponse.json({ success: true, registro_id: registroId, restoredRows: rawRows.length });
    }

    const spec = SPEC_BY_KEY.get(modulo);
    if (!spec) {
      return NextResponse.json({ error: `Módulo no restaurable: ${modulo}` }, { status: 400 });
    }

    const clearPatch: Record<string, unknown> = {
      eliminado_en: null,
      eliminado_por: null,
      eliminado_por_nombre: null,
      motivo_eliminacion: null,
    };

    const { data, error } = await admin
      .from(spec.table)
      .update(clearPatch)
      .eq('id', registroId)
      .select('id')
      .maybeSingle();

    if (error) throw error;
    if (!data) return NextResponse.json({ error: 'Registro no encontrado en la papelera.' }, { status: 404 });

    // Si es un libro raíz de AMEX Excel, restaurar también sus sub-hojas
    if (modulo === 'AMEX_EXCEL') {
      await admin
        .from('hojas_cotejo')
        .update(clearPatch)
        .eq('libro_id', registroId)
        .not('eliminado_en', 'is', null);
    }

    // Registrar siempre la restauración en la bitácora forense
    await admin.from('auditoria_sistema').insert({
      usuario_id: auth.user.id,
      usuario_nombre: getUserDisplayName(auth.user),
      usuario_email: auth.user.email || '',
      modulo,
      accion: 'RESTAURAR',
      categoria: 'DATOS',
      severidad: 'INFO',
      tabla_afectada: spec.table,
      registro_id: registroId,
      detalles: auditLogId
        ? `Restauración ejecutada desde Papelera Centralizada (origen: ${auditLogId})`
        : 'Restauración ejecutada desde Papelera Centralizada',
      valores_anteriores: { audit_log_origen: auditLogId || null, eliminado: true },
      valores_nuevos: { restaurado: true, restaurado_en: nowIso },
    });

    return NextResponse.json({ success: true, registro_id: registroId });
  } catch (err: unknown) {
    console.error('[POST /api/auditoria]', err);
    const message =
      process.env.NODE_ENV === 'development' && err instanceof Error
        ? err.message
        : 'Error al restaurar el registro.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const auth = await requireAdmin();
    if (auth instanceof NextResponse) return auth;

    const { searchParams } = new URL(req.url);
    const modulo = String(searchParams.get('modulo') || '').trim().toUpperCase();
    const id = String(searchParams.get('id') || '').trim();

    if (!modulo || !id) {
      return NextResponse.json({ error: 'Faltan parámetros modulo e id.' }, { status: 400 });
    }

    const admin = getSupabaseAdmin();

    if (modulo === 'AMEX_EXCEL_LOTE') {
      const { error } = await admin.from('papelera_lotes_datos').delete().eq('id', id);
      if (error) throw error;
      await admin.from('auditoria_sistema').insert({
        usuario_id: auth.user.id,
        usuario_nombre: getUserDisplayName(auth.user),
        usuario_email: auth.user.email || '',
        modulo: 'AMEX_EXCEL_LOTE',
        accion: 'ELIMINAR_DEFINITIVO',
        categoria: 'SEGURIDAD',
        severidad: 'ALTA',
        tabla_afectada: 'papelera_lotes_datos',
        registro_id: id,
        detalles: 'Eliminación definitiva de lote desde Papelera Centralizada',
      });
      return NextResponse.json({ success: true });
    }

    const spec = SPEC_BY_KEY.get(modulo);
    if (!spec) {
      return NextResponse.json({ error: 'Módulo inválido.' }, { status: 400 });
    }

    // Solo permite eliminación definitiva si YA está en la Papelera (doble candado con trigger SQL)
    const { data, error } = await admin
      .from(spec.table)
      .delete()
      .eq('id', id)
      .not('eliminado_en', 'is', null)
      .select('id')
      .maybeSingle();

    if (error) throw error;
    if (!data) {
      return NextResponse.json(
        { error: 'Solo se pueden eliminar definitivamente registros que ya estén en la Papelera.' },
        { status: 409 }
      );
    }

    await admin.from('auditoria_sistema').insert({
      usuario_id: auth.user.id,
      usuario_nombre: getUserDisplayName(auth.user),
      usuario_email: auth.user.email || '',
      modulo,
      accion: 'ELIMINAR_DEFINITIVO',
      categoria: 'SEGURIDAD',
      severidad: 'ALTA',
      tabla_afectada: spec.table,
      registro_id: id,
      detalles: `Eliminación definitiva ejecutada desde Papelera Centralizada (${spec.table})`,
    });

    return NextResponse.json({ success: true, deletedId: id });
  } catch (err: unknown) {
    console.error('[DELETE /api/auditoria]', err);
    const message =
      process.env.NODE_ENV === 'development' && err instanceof Error
        ? err.message
        : 'Error eliminando definitivamente.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
