import { NextRequest, NextResponse } from 'next/server';
import crypto from 'node:crypto';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { authorizeUser, getUserDisplayName, hasAdminRole } from '@/lib/auth/guards';
import { uploadFileToR2, deleteFileFromR2, deletePrefixFromR2, R2_ROOT_FOLDER } from '@/lib/r2/client';
import { generateInventoryExcelBufferFromDb, getDbInventoryCount } from '@/lib/inventory-jobs/exportDbInventory';
import { CreateInventarioJobSchema } from '@/lib/validations/inventario-jobs.schema';
import { validateBody } from '@/lib/api/validate';
import { withErrorHandler } from '@/lib/api/handler';

/**
 * POST /api/inventario-jobs — encola un trabajo para el worker del VPS Hostinger.
 * Soporta dos modos:
 *   1. origen_inventario: 'db' (Predeterminado) -> Extrae paquetes de la BD y genera Inventario.xlsx automáticamente.
 *   2. origen_inventario: 'file' -> Requiere inventario_key pre-subido a R2.
 * Body: { origen_inventario?, filtro_estado?, inventario_key?, entregado_key?, enviado_key?, recibido_key?,
 *         fuentes: ('delivered'|'sent'|'received')[], sincronizar_db?, user_nombre? }
 * GET /api/inventario-jobs — historial (últimos 20) + estadísticas de paquetes en BD.
 */
const VALID_SOURCES = new Set(['delivered', 'sent', 'received']);
const SOURCE_KEY_FIELD: Record<string, string> = {
  delivered: 'entregado_key',
  sent: 'enviado_key',
  received: 'recibido_key',
};

function isXlsxKey(key: string): boolean {
  return key.toLowerCase().endsWith('.xlsx') && !key.includes('..');
}

/**
 * Purga automáticamente trabajos ya sincronizados o huérfanos (> 10 min) tanto de R2 como de inventario_jobs
 */
async function purgeCompletedAndStaleJobs(admin: ReturnType<typeof getSupabaseAdmin>) {
  try {
    const cutoffIso = new Date(Date.now() - 10 * 60 * 1000).toISOString();
    const { data: staleJobs } = await admin
      .from('inventario_jobs')
      .select('id, estado, db_sincronizado, inventario_key, resultado_key, csv_key, creado_en')
      .or(`db_sincronizado.eq.true,estado.eq.error,creado_en.lt.${cutoffIso}`)
      .limit(50);

    if (!staleJobs || staleJobs.length === 0) return;

    const idsToDelete: string[] = [];
    for (const job of staleJobs) {
      idsToDelete.push(job.id);
      await Promise.all([
        deletePrefixFromR2(`${R2_ROOT_FOLDER}/inventario-jobs/${job.id}/`),
        job.inventario_key ? deleteFileFromR2(String(job.inventario_key)) : Promise.resolve(),
        job.resultado_key ? deleteFileFromR2(String(job.resultado_key)) : Promise.resolve(),
        job.csv_key ? deleteFileFromR2(String(job.csv_key)) : Promise.resolve(),
      ]);
    }

    if (idsToDelete.length > 0) {
      await admin.from('inventario_jobs').delete().in('id', idsToDelete);
    }
  } catch (err) {
    console.warn('[inventario-jobs] Advertencia en purga automática:', err);
  }
}


async function handlePost(req: NextRequest) {
  try {
    const auth = await authorizeUser();
    if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

    const validation = await validateBody(CreateInventarioJobSchema, req);
    if (!validation.ok) return validation.response;
    const body = validation.data;

    const admin = getSupabaseAdmin();
    void purgeCompletedAndStaleJobs(admin);
    const usarTibDiario = Boolean(body.usar_tib_diario);
    let fuentes: string[] = [];
    const tibKeys: Record<string, string> = {};

    if (usarTibDiario) {
      // Consultar archivos TIB activos más recientes
      const { data: tibRows, error: tibErr } = await admin
        .from('inventario_tib_diario')
        .select('tipo, r2_key, fecha')
        .eq('es_activo', true)
        .order('fecha', { ascending: false });

      if (tibErr || !tibRows || tibRows.length === 0) {
        return NextResponse.json(
          { error: 'No se encontraron archivos TIB activos guardados en el sistema. Por favor cárgalos primero.' },
          { status: 400 }
        );
      }

      for (const tRow of tibRows) {
        if (!tibKeys[tRow.tipo] && ['delivered', 'sent', 'received'].includes(tRow.tipo)) {
          tibKeys[tRow.tipo] = tRow.r2_key;
        }
      }

      const requestedFuentes: unknown[] = Array.isArray(body.fuentes) && body.fuentes.length > 0
        ? body.fuentes
        : ['delivered', 'sent', 'received'];
      fuentes = [...new Set(requestedFuentes.map((f) => String(f).trim()))].filter(
        (f) => VALID_SOURCES.has(f) && tibKeys[f]
      );

      if (fuentes.length === 0) {
        return NextResponse.json(
          { error: 'Ninguna de las fuentes TIB seleccionadas cuenta con archivo guardado en el sistema.' },
          { status: 400 }
        );
      }
    } else {
      const rawFuentes: unknown[] = Array.isArray(body.fuentes) ? body.fuentes : [];
      fuentes = [...new Set(rawFuentes.map((f) => String(f).trim()))].filter(
        (f) => VALID_SOURCES.has(f)
      );

      if (fuentes.length === 0) {
        return NextResponse.json(
          { error: 'Selecciona al menos una fuente TIB (Entregado, Enviado o Recibido).' },
          { status: 400 }
        );
      }
    }

    const origenInventario = body.origen_inventario === 'file' ? 'file' : 'db';
    let inventarioKey = String(body.inventario_key || '').trim();
    const jobId = crypto.randomUUID();
    let totalGuiasDb: number | null = null;

    if (origenInventario === 'db' || !inventarioKey) {
      // 1. Extraer paquetes activos de la base de datos oficial
      const filtroEstado = body.filtro_estado === 'todos' ? 'todos' : 'activos';
      const dbInventory = await generateInventoryExcelBufferFromDb({ filtroEstado });
      totalGuiasDb = dbInventory.count;

      // 2. Subir el inventario generado a Cloudflare R2
      const uploaded = await uploadFileToR2(
        dbInventory.buffer,
        `inventario-jobs/${jobId}/Inventario.xlsx`,
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      inventarioKey = uploaded.key;
    } else {
      if (!isXlsxKey(inventarioKey)) {
        return NextResponse.json(
          { error: 'El archivo de inventario manual subido a R2 no es un .xlsx válido.' },
          { status: 400 }
        );
      }
    }

    const sincronizarDb = body.sincronizar_db !== undefined ? Boolean(body.sincronizar_db) : true;

    const row: Record<string, unknown> = {
      id: jobId,
      usuario_id: auth.user.id,
      inventario_key: inventarioKey,
      fuentes,
      sincronizar_db: sincronizarDb,
      user_nombre: getUserDisplayName(auth.user).slice(0, 120),
      estado: 'queued',
      etapa: 'queued',
      mensaje: origenInventario === 'db'
        ? `En cola (${totalGuiasDb} paquetes de base de datos), esperando al procesador.`
        : 'En cola, esperando al worker.',
      progreso: 0,
    };

    for (const fuente of fuentes) {
      const field = SOURCE_KEY_FIELD[fuente];
      const key = (usarTibDiario ? tibKeys[fuente] : String((body as Record<string, unknown>)[field] || '')).trim();
      if (!key || !isXlsxKey(key)) {
        return NextResponse.json(
          { error: `Falta el archivo TIB de la fuente activada: ${fuente}.` },
          { status: 400 }
        );
      }
      row[field] = key;
    }

    const { data, error } = await admin
      .from('inventario_jobs')
      .insert(row)
      .select('id')
      .single();

    if (error || !data) {
      return NextResponse.json(
        { error: `No se pudo encolar el trabajo: ${error?.message || 'error desconocido'}` },
        { status: 500 }
      );
    }

    const vpsHost = process.env.VPS_HOST || '2.25.89.222';
    const workerPort = process.env.WORKER_PORT || '10000';
    const workerUrl = process.env.INVENTORY_WORKER_URL || process.env.WORKER_URL || `http://${vpsHost}:${workerPort}`;
    if (workerUrl) {
      const workerToken = process.env.WORKER_API_TOKEN;
      void fetch(`${workerUrl.replace(/\/+$/, '')}/trigger-job`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(workerToken ? { Authorization: `Bearer ${workerToken}` } : {}),
        },
        signal: AbortSignal.timeout(2000),
      }).catch(() => {
        // Fallback garantizado: si el worker no responde el webhook directo, lo tomará por polling
      });
    }

    return NextResponse.json({ id: (data as { id: string }).id });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Error al encolar el trabajo.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

async function handleGet() {
  try {
    const auth = await authorizeUser();
    if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

    const admin = getSupabaseAdmin();
    await purgeCompletedAndStaleJobs(admin);
    let query = admin
      .from('inventario_jobs')
      .select(
        'id,estado,etapa,mensaje,progreso,fuentes,resultado_key,csv_key,total_guias,coincidencias,sin_coincidencia,segundos,creado_en,terminado_en,sincronizar_db,db_sincronizado,db_actualizados,db_sincronizado_en'
      );

    if (!(await hasAdminRole(auth.user))) {
      query = query.eq('usuario_id', auth.user.id);
    }

    const { data, error } = await query.order('creado_en', { ascending: false }).limit(20);

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    const [dbActivos, dbTodos] = await Promise.all([
      getDbInventoryCount({ filtroEstado: 'activos' }),
      getDbInventoryCount({ filtroEstado: 'todos' })
    ]);

    return NextResponse.json({
      jobs: data || [],
      dbStats: {
        activos: dbActivos.count,
        todos: dbTodos.count
      }
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Error al leer el historial.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export const POST = withErrorHandler(handlePost, 'api-inventario-jobs-post');
export const GET = withErrorHandler(handleGet, 'api-inventario-jobs-get');
