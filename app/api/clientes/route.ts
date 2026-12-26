import { NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { authorizeUser } from '@/lib/auth/guards';
import {
  normalizeConsignatarioName,
  normalizeIclientId,
} from '@/lib/tib/syncConsignatariosCatalog';

export const dynamic = 'force-dynamic';

/**
 * GET /api/clientes
 * Devuelve el catálogo completo de consignatarios TIB (public.amex_consignatarios_tib)
 * para autocompletado y consumo interno del ERP (paginado en bloques de 1,000).
 */
export async function GET() {
  try {
    const auth = await authorizeUser();
    if (!auth.ok) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }

    const admin = getSupabaseAdmin();
    const PAGE_SIZE = 1000;
    let from = 0;
    const allRows: Record<string, unknown>[] = [];

    while (true) {
      const { data, error } = await admin
        .from('amex_consignatarios_tib')
        .select('id, nombre, iclient, total_paquetes, recibidos, enviados, entregados, creado_en, actualizado_en')
        .order('total_paquetes', { ascending: false })
        .order('nombre', { ascending: true })
        .range(from, from + PAGE_SIZE - 1);

      if (error) {
        return NextResponse.json({ error: error.message }, { status: 500 });
      }
      if (!data || data.length === 0) break;
      allRows.push(...(data as Record<string, unknown>[]));
      if (data.length < PAGE_SIZE) break;
      from += PAGE_SIZE;
    }

    return NextResponse.json({ clientes: allRows });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Error interno';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

/**
 * POST /api/clientes
 * Registra o actualiza un consignatario en public.amex_consignatarios_tib (fuente manual_erp).
 */
export async function POST(req: Request) {
  try {
    const auth = await authorizeUser();
    if (!auth.ok) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }

    const body = await req.json();
    const rawNombre = [body?.nombre, body?.apellido].filter(Boolean).join(' ');
    const nombreNormalizado = normalizeConsignatarioName(rawNombre);

    if (!nombreNormalizado) {
      return NextResponse.json({ error: 'El nombre del cliente es obligatorio' }, { status: 400 });
    }

    const iclient = normalizeIclientId(body?.iclient ?? body?.documento_identidad);
    const nowIso = new Date().toISOString();
    const admin = getSupabaseAdmin();

    const { data: existing } = await admin
      .from('amex_consignatarios_tib')
      .select('id, nombre, iclient, total_paquetes, recibidos, enviados, entregados, creado_en')
      .eq('nombre', nombreNormalizado)
      .maybeSingle();

    const result = existing
      ? await admin
          .from('amex_consignatarios_tib')
          .update({
            iclient: iclient || existing.iclient,
            actualizado_en: nowIso,
          })
          .eq('id', existing.id)
          .select()
          .single()
      : await admin
          .from('amex_consignatarios_tib')
          .insert({
            nombre: nombreNormalizado,
            iclient,
            total_paquetes: 0,
            recibidos: 0,
            enviados: 0,
            entregados: 0,
            fuente: 'manual_erp',
            synced_at: nowIso,
            actualizado_en: nowIso,
          })
          .select()
          .single();

    if (result.error) {
      return NextResponse.json({ error: result.error.message }, { status: 500 });
    }

    return NextResponse.json({ ok: true, cliente: result.data });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Error interno';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
