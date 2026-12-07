import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { authorizeUser, getUserDisplayName } from '@/lib/auth/guards';
import { validateBody } from '@/lib/api/validate';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { fetchAllTibWarehouseLists, normalizeTibWr, type NormalizedTibItem } from '@/lib/tib/apiClient';
import { fetchSingleLatestTibItem } from '@/lib/tib/hybridEnricher';
import {
  buildSelectiveTibUpdatePayload,
  computeTibPackageDiff,
  type DbPackageSnapshot,
  type TibPackageDiffItem,
} from '@/lib/tib/tibDiff';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

const SyncFieldsSchema = z.object({
  cliente: z.boolean().default(true),
  tracking: z.boolean().default(true),
  peso: z.boolean().default(false),
  empaque: z.boolean().default(false),
  estadoTib: z.boolean().default(false),
  imagenes: z.boolean().default(false),
});

const RequestSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('scan'),
  }),
  z.object({
    action: z.literal('apply'),
    selectedFields: SyncFieldsSchema,
    items: z
      .array(
        z.object({
          id: z.string().min(1),
          wr: z.string().min(1),
          posicionEstante: z.string().optional().default('OFI'),
          estadoAmex: z.string().optional().default('en_almacen'),
          tibSource: z.enum(['tib_v2', 'tib_v1']),
          fecModify: z.string().optional().default(''),
          changedFields: z.array(z.enum(['cliente', 'tracking', 'peso', 'empaque', 'estadoTib', 'imagenes'])),
          diffs: z.array(
            z.object({
              field: z.enum(['cliente', 'tracking', 'peso', 'empaque', 'estadoTib', 'imagenes']),
              label: z.string(),
              before: z.string(),
              after: z.string(),
            })
          ),
          nextValues: z.object({
            cliente: z.string().optional(),
            tracking: z.string().optional(),
            pesoKg: z.number().nullable().optional(),
            empaque: z.string().optional(),
            estadoTib: z.string().optional(),
            fotoUrl: z.string().nullable().optional(),
            ticketUrl: z.string().nullable().optional(),
          }),
        })
      )
      .min(1, 'Debes seleccionar al menos un paquete para aplicar cambios.'),
  }),
]);

async function fetchActiveInventoryPackages(): Promise<DbPackageSnapshot[]> {
  const admin = getSupabaseAdmin();
  const rows: DbPackageSnapshot[] = [];
  const pageSize = 1000;
  let from = 0;

  while (true) {
    const { data, error } = await admin
      .from('paquetes')
      .select(
        'id, numero_recibo_bodega, tracking, nombre_consignatario, peso_kg, tipo_empaque, estado_tib, tib_imagen_url, tib_ticket_pdf_url, ubicacion_actual, posicion_estante, estado_amex'
      )
      .is('eliminado_en', null)
      .neq('estado_amex', 'entregado')
      .neq('ubicacion_actual', 'Entregado')
      .order('creado_en', { ascending: false })
      .range(from, from + pageSize - 1);

    if (error) {
      throw new Error(`Error consultando inventario activo: ${error.message}`);
    }
    if (!data || data.length === 0) break;
    rows.push(...(data as DbPackageSnapshot[]));
    if (data.length < pageSize) break;
    from += pageSize;
  }

  return rows;
}

/**
 * POST /api/tib/detectar-cambios
 * - action: 'scan' -> Compara todo el inventario activo de Lince contra TIB v1 + TIB v2
 *   usando el fecModify más reciente (incluyendo consulta unitaria a históricos rezagados).
 * - action: 'apply' -> Aplica los campos seleccionados sobre `paquetes` sin modificar
 *   `estado_amex` ni la ubicación WMS en Lince, y registra `ACTUALIZACION_TIB` en `movimientos_kardex`.
 */
export async function POST(req: NextRequest) {
  try {
    const auth = await authorizeUser();
    if (!auth.ok) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }

    const validation = await validateBody(RequestSchema, req);
    if (!validation.ok) {
      return validation.response;
    }

    const body = validation.data;

    if (body.action === 'scan') {
      const t0 = Date.now();
      const [dbPackages, tibBulk] = await Promise.all([
        fetchActiveInventoryPackages(),
        fetchAllTibWarehouseLists(['RECIBIDO', 'ENVIADO', 'ENTREGADO'], {
          mergeStrategy: 'latest_timestamp',
        }),
      ]);

      const resolvedById = new Map<string, NormalizedTibItem>();
      const missingInBulk: Array<{ pkg: DbPackageSnapshot; canonicalWr: string }> = [];

      for (const pkg of dbPackages) {
        const canonicalWr = normalizeTibWr(pkg.numero_recibo_bodega);
        if (!canonicalWr) continue;
        const hit = tibBulk.lookup.get(canonicalWr);
        if (hit) {
          resolvedById.set(pkg.id, hit);
        } else {
          missingInBulk.push({ pkg, canonicalWr });
        }
      }

      // Fase 2: consulta unitaria en vivo (TIB v2 + TIB v1 en paralelo por fecModify más reciente)
      // para paquetes históricos o fuera del corte de listas masivas (ej. WR000455753)
      const UNIT_CONCURRENCY = 6;
      for (let i = 0; i < missingInBulk.length; i += UNIT_CONCURRENCY) {
        const chunk = missingInBulk.slice(i, i + UNIT_CONCURRENCY);
        const unitRes = await Promise.allSettled(
          chunk.map((item) => fetchSingleLatestTibItem(item.canonicalWr))
        );
        unitRes.forEach((res, idx) => {
          if (res.status === 'fulfilled' && res.value) {
            resolvedById.set(chunk[idx].pkg.id, res.value);
          }
        });
      }

      const changes: TibPackageDiffItem[] = [];
      let totalEncontradosEnTib = 0;
      let countV1 = 0;
      let countV2 = 0;

      for (const pkg of dbPackages) {
        const tib = resolvedById.get(pkg.id);
        if (!tib) continue;
        totalEncontradosEnTib++;
        if (tib.source === 'tib_v1') countV1++;
        else countV2++;

        const diff = computeTibPackageDiff(pkg, tib);
        if (diff) {
          changes.push(diff);
        }
      }

      return NextResponse.json({
        ok: true,
        totalEvaluados: dbPackages.length,
        totalEncontradosEnTib,
        consultadosUnitario: missingInBulk.length,
        totalConCambios: changes.length,
        fuentes: { tibV1: countV1, tibV2: countV2 },
        durationMs: Date.now() - t0,
        changes,
      });
    }

    // action === 'apply'
    const admin = getSupabaseAdmin();
    const userNombre = getUserDisplayName(auth.user);
    const userEmail = auth.user.email || null;
    const userId = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      auth.user.id
    )
      ? auth.user.id
      : null;

    const nowIso = new Date().toISOString();
    let totalActualizados = 0;
    const kardexRows: Array<Record<string, unknown>> = [];

    const DB_CHUNK = 25;
    for (let i = 0; i < body.items.length; i += DB_CHUNK) {
      const chunk = body.items.slice(i, i + DB_CHUNK);
      const pending = chunk
        .map((item) => {
          const { payload, appliedLabels } = buildSelectiveTibUpdatePayload(
            item as TibPackageDiffItem,
            body.selectedFields,
            nowIso
          );
          return { item, payload, appliedLabels };
        })
        .filter((entry) => entry.appliedLabels.length > 0);

      const results = await Promise.allSettled(
        pending.map(({ item, payload }) =>
          admin.from('paquetes').update(payload).eq('id', item.id)
        )
      );

      results.forEach((res, idx) => {
        if (res.status === 'fulfilled' && !res.value.error) {
          totalActualizados++;
          const { item, appliedLabels } = pending[idx];
          const clienteDiff = item.diffs.find((d) => d.field === 'cliente');
          const consignatarioFinal =
            (body.selectedFields.cliente && item.nextValues.cliente) ||
            clienteDiff?.before ||
            'Cliente AMEX';

          kardexRows.push({
            paquete_id: item.id,
            codigo_paquete: item.wr,
            consignatario: consignatarioFinal,
            origen_descripcion: `API TIB (${item.tibSource === 'tib_v1' ? 'TIB v1' : 'TIB v2'})`,
            destino_descripcion: `Almacén Lince (${item.posicionEstante || 'OFI'})`,
            tipo_movimiento: 'ACTUALIZACION_TIB',
            motivo: `Corrección detectada en TIB [${appliedLabels.join(' | ')}]`,
            usuario_operador: userNombre,
            usuario_email: userEmail,
            usuario_id: userId,
            creado_en: nowIso,
          });
        }
      });
    }

    if (kardexRows.length > 0) {
      for (let i = 0; i < kardexRows.length; i += 100) {
        const kChunk = kardexRows.slice(i, i + 100);
        const { error: kErr } = await admin.from('movimientos_kardex').insert(kChunk);
        if (kErr) {
          await admin
            .from('movimientos_kardex')
            .insert(kChunk.map((row) => ({ ...row, usuario_id: null })));
        }
      }
    }

    return NextResponse.json({
      ok: true,
      totalActualizados,
      kardexRegistrados: kardexRows.length,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Error detectando o aplicando cambios de TIB.';
    console.error('[api/tib/detectar-cambios]:', err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
