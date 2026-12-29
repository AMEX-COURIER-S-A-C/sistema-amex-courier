import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { authorizeAdmin, getUserDisplayName } from '@/lib/auth/guards';

export async function DELETE(req: NextRequest) {
  try {
    const auth = await authorizeAdmin();
    if (!auth.ok) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }

    const { searchParams } = new URL(req.url);
    const id = searchParams.get('id');

    if (!id) {
      return NextResponse.json({ error: 'Falta el parámetro id del manifiesto.' }, { status: 400 });
    }

    const admin = getSupabaseAdmin();
    const operatorName = getUserDisplayName(auth.user);
    const nowIso = new Date().toISOString();

    // Soft Delete: mover manifiesto a la Papelera conservando todos sus detalles y WRs
    const { data, error } = await admin
      .from('manifiestos_tib')
      .update({
        eliminado_en: nowIso,
        eliminado_por: auth.user.id,
        eliminado_por_nombre: operatorName,
        motivo_eliminacion: 'Movido a la papelera desde 17.3 Historial Manifiestos TIB',
      })
      .eq('id', id)
      .is('eliminado_en', null)
      .select('id')
      .maybeSingle();

    if (error) {
      console.error('Error al mover manifiesto a papelera:', error);
      return NextResponse.json(
        { error: process.env.NODE_ENV === 'development' ? error.message : 'Error al eliminar manifiesto.' },
        { status: 500 }
      );
    }

    if (!data) {
      return NextResponse.json({ error: 'Manifiesto no encontrado o ya está en la papelera.' }, { status: 404 });
    }

    return NextResponse.json({
      success: true,
      mensaje: 'Manifiesto movido a la papelera. Puedes restaurarlo en 1 clic desde 14. Auditoría & Gobernanza.',
    });
  } catch (err: unknown) {
    console.error('Error en DELETE /api/manifiestos-tib/eliminar:', err);
    const message =
      process.env.NODE_ENV === 'development' && err instanceof Error
        ? err.message
        : 'Error al eliminar manifiesto';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
