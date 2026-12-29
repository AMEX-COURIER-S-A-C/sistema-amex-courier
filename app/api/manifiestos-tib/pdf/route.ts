import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { authorizeUser } from '@/lib/auth/guards';
import { getR2ViewUrl } from '@/lib/r2/client';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const auth = await authorizeUser();
    if (!auth.ok) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }

    const { searchParams } = new URL(req.url);
    const id = searchParams.get('id');
    const download = searchParams.get('download') === 'true';
    const forceDigital = searchParams.get('forceDigital') === 'true';

    if (!id) {
      return NextResponse.json({ error: 'Falta el parámetro id del manifiesto.' }, { status: 400 });
    }

    const admin = getSupabaseAdmin();

    // 1. Obtener manifiesto
    const { data: manifiesto, error: manErr } = await admin
      .from('manifiestos_tib')
      .select('*')
      .eq('id', id)
      .single();

    if (manErr || !manifiesto) {
      return NextResponse.json({ error: 'Manifiesto no encontrado.' }, { status: 404 });
    }

    // 2. Si existe archivo_url en R2, redirigir al archivo original escaneado
    if (manifiesto.archivo_url) {
      const resolvedR2Url = getR2ViewUrl(manifiesto.archivo_url);
      const finalUrl = download
        ? `${resolvedR2Url}${resolvedR2Url.includes('?') ? '&' : '?'}download=true`
        : resolvedR2Url;

      // Validar que la redirección sea exclusivamente del mismo origen (evita Open Redirect)
      const redirectTarget = new URL(finalUrl, req.url);
      if (redirectTarget.origin !== req.nextUrl.origin) {
        return NextResponse.json({ error: 'URL de archivo externa no permitida.' }, { status: 400 });
      }
      return NextResponse.redirect(redirectTarget);
    }

    // 3. Si no existe archivo físico en R2, informar que se debe adjuntar el escaneo original
    return NextResponse.json(
      {
        error: 'NO_ARCHIVO_ESCANEADO',
        mensaje: `El archivo PDF escaneado original "${manifiesto.archivo_nombre || 'PDF'}" aún no ha sido adjuntado a este registro. Por favor adjunta el escaneo físico original.`,
        manifiestoId: manifiesto.id,
        archivoNombre: manifiesto.archivo_nombre,
      },
      { status: 404 }
    );
  } catch (err: unknown) {
    console.error('[API Manifiestos TIB PDF]:', err);
    const message =
      process.env.NODE_ENV === 'development' && err instanceof Error
        ? err.message
        : 'Error al procesar el archivo PDF';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
