import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { authorizeUser } from '@/lib/auth/guards';
import { groupManifestDetailRows } from '@/lib/manifiestos-tib/reconcile';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const auth = await authorizeUser();
    if (!auth.ok) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }

    const { searchParams } = new URL(req.url);
    const id = searchParams.get('id');

    if (!id) {
      return NextResponse.json({ error: 'Falta el parámetro id del manifiesto.' }, { status: 400 });
    }

    const admin = getSupabaseAdmin();

    // 1. Obtener cabecera
    const { data: manifiesto, error: manErr } = await admin
      .from('manifiestos_tib')
      .select('*')
      .eq('id', id)
      .single();

    if (manErr || !manifiesto) {
      return NextResponse.json({ error: 'Manifiesto no encontrado.' }, { status: 404 });
    }

    // 2. Obtener detalles
    const { data: rawDetalles, error: detErr } = await admin
      .from('manifiestos_tib_detalles')
      .select('*')
      .eq('manifiesto_id', id)
      .order('fila_index', { ascending: true })
      .order('creado_en', { ascending: true });

    if (detErr) {
      console.error('Error al obtener detalles del manifiesto:', detErr);
      return NextResponse.json({ error: detErr.message }, { status: 500 });
    }

    // 3. Agrupar por guía AMX (o por fila_index si el manifiesto es solo-WRs sin columna guía)
    const { filas, totalWrs, sinGuias } = groupManifestDetailRows(rawDetalles || []);

    return NextResponse.json({
      success: true,
      manifiesto,
      filas,
      totalDetalles: totalWrs,
      totalWrs,
      sinGuias,
      rawDetalles: rawDetalles || [],
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Error al obtener detalle del manifiesto';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
