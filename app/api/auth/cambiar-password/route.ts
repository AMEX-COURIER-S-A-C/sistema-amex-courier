import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { checkRateLimit } from '@/lib/security/rateLimit';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const rate = checkRateLimit(req, { limit: 10, windowMs: 60_000, prefix: 'cambiar-password' });
    if (!rate.allowed) {
      return NextResponse.json(
        { error: 'Demasiados intentos. Espera un momento antes de volver a intentar.' },
        { status: 429 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';
    const accessToken = typeof body.accessToken === 'string' ? body.accessToken.trim() : '';

    if (!newPassword || newPassword.length < 8) {
      return NextResponse.json(
        { error: 'La nueva contraseña debe tener al menos 8 caracteres.' },
        { status: 400 }
      );
    }

    if (!accessToken) {
      return NextResponse.json(
        { error: 'No se encontró el token de seguridad de recuperación. Por favor, solicita un nuevo enlace.' },
        { status: 401 }
      );
    }

    const supabaseAdmin = getSupabaseAdmin();

    // 1. Validar el token de recuperación directamente con Supabase Auth
    const { data: userData, error: userError } = await supabaseAdmin.auth.getUser(accessToken);

    if (userError || !userData?.user) {
      console.warn('⚠️ [Cambiar Password] Token inválido o expirado:', userError?.message);
      return NextResponse.json(
        { error: 'El enlace de recuperación ha caducado o es inválido. Por favor, solicita uno nuevo.' },
        { status: 401 }
      );
    }

    const userId = userData.user.id;

    // 1.5. Verificar que la cuenta no esté desactivada
    const { data: profile } = await supabaseAdmin
      .from('perfiles_usuarios')
      .select('activo')
      .eq('id', userId)
      .maybeSingle();

    if (profile && profile.activo === false) {
      return NextResponse.json(
        { error: 'Tu cuenta se encuentra desactivada. Contacta al administrador.' },
        { status: 403 }
      );
    }

    const nowIso = new Date().toISOString();

    // 2. Actualizar contraseña y revocar sesiones anteriores
    const { error: updateError } = await supabaseAdmin.auth.admin.updateUserById(userId, {
      password: newPassword,
      app_metadata: { session_revoked_at: nowIso },
      user_metadata: { session_revoked_at: nowIso },
    });

    if (updateError) {
      console.error('❌ [Cambiar Password] Error al actualizar clave de usuario:', updateError);
      return NextResponse.json(
        {
          error:
            process.env.NODE_ENV === 'development'
              ? updateError.message
              : 'No se pudo actualizar la contraseña en este momento.',
        },
        { status: 500 }
      );
    }

    const { error: revokeErr } = await supabaseAdmin
      .from('perfiles_usuarios')
      .update({ session_revoked_at: nowIso, actualizado_en: nowIso })
      .eq('id', userId);
    if (revokeErr) {
      console.warn('⚠️ [Cambiar Password] No se pudo registrar session_revoked_at en perfil:', revokeErr.message);
    }

    return NextResponse.json({
      success: true,
      message: 'Contraseña actualizada exitosamente.',
    });
  } catch (err: unknown) {
    console.error('❌ [Cambiar Password] Excepción:', err);
    const msg =
      process.env.NODE_ENV === 'development' && err instanceof Error
        ? err.message
        : 'Error interno al procesar el cambio de contraseña.';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
