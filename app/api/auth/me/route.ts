import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { createClient } from '@/lib/supabase/server';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { withErrorHandler } from '@/lib/api/handler';
import { SESSION_START_COOKIE, isSessionExpired, isSessionRevoked } from '@/lib/auth/constants';
import { ADMIN_ROLES, MASTER_SUPERADMIN_EMAILS } from '@/lib/auth/guards';

function clearAuthCookies(res: NextResponse, cookieNames: string[]) {
  res.cookies.delete(SESSION_START_COOKIE);
  for (const name of cookieNames) {
    if (name.startsWith('sb-') || name === SESSION_START_COOKIE) {
      res.cookies.delete(name);
    }
  }
}

async function handleGet() {
  try {
    const cookieStore = await cookies();
    const sessionStart = cookieStore.get(SESSION_START_COOKIE)?.value;
    const allCookieNames = cookieStore.getAll().map((c) => c.name);

    const supabase = await createClient();

    // Validar JWT localmente vía getClaims() primero para evitar refrescos de token
    // redundantes en el servidor cuando el navegador ya envió un token vigente.
    let authUser: {
      id: string;
      email?: string;
      app_metadata?: Record<string, unknown>;
      user_metadata?: Record<string, unknown>;
    } | null = null;

    const { data: claimsData } = await supabase.auth.getClaims();
    if (claimsData?.claims?.sub) {
      authUser = {
        id: claimsData.claims.sub,
        email: typeof claimsData.claims.email === 'string' ? claimsData.claims.email : undefined,
        app_metadata: claimsData.claims.app_metadata as Record<string, unknown> | undefined,
        user_metadata: claimsData.claims.user_metadata as Record<string, unknown> | undefined,
      };
    } else {
      const { data, error } = await supabase.auth.getUser();
      if (!error && data.user) {
        authUser = data.user;
      }
    }

    if (!authUser) {
      return NextResponse.json({ user: null }, { status: 401 });
    }

    if (isSessionExpired(sessionStart)) {
      try {
        await supabase.auth.signOut();
      } catch {}
      const res = NextResponse.json(
        { user: null, error: 'Sesión expirada tras 12 horas.' },
        { status: 401 }
      );
      clearAuthCookies(res, allCookieNames);
      return res;
    }

    const admin = getSupabaseAdmin();

    // 1. Consultar perfil persistido del usuario y roles en paralelo para minimizar latencia
    const [{ data: profile }, { data: allRoles }] = await Promise.all([
      admin
        .from('perfiles_usuarios')
        .select('id, nombre_completo, email, rol_id, activo, permisos, session_revoked_at')
        .eq('id', authUser.id)
        .maybeSingle(),
      admin
        .from('roles_sistema')
        .select('id, nombre, permisos'),
    ]);

    if (profile && profile.activo === false) {
      try {
        await supabase.auth.signOut();
      } catch {}
      const res = NextResponse.json(
        { user: null, code: 'ACCOUNT_DISABLED', error: 'Cuenta de usuario desactivada por el administrador.' },
        { status: 403 }
      );
      clearAuthCookies(res, allCookieNames);
      return res;
    }

    // 1.1 Comprobar si la sesión fue revocada tras actualización de módulos o permisos por el Administrador
    if (profile?.session_revoked_at && isSessionRevoked(sessionStart, profile.session_revoked_at)) {
      try {
        await supabase.auth.signOut();
      } catch {}
      const res = NextResponse.json(
        {
          user: null,
          code: 'SESSION_REVOKED',
          error: 'Tus permisos han sido actualizados por el Administrador. Inicia sesión nuevamente para ingresar con tus nuevos accesos.',
        },
        { status: 401 }
      );
      clearAuthCookies(res, allCookieNames);
      return res;
    }

    // Nunca usar user_metadata.rol para autorización (es editable por el propio usuario)
    let rolNombre =
      (authUser.app_metadata?.rol as string) ||
      'Operador Logístico';
    let permisos: Record<string, unknown> = {};

    // 2. Resolver rol desde la lista obtenida en paralelo
    if (profile?.rol_id && Array.isArray(allRoles)) {
      const roleData = allRoles.find((r) => r.id === profile.rol_id);
      if (roleData) {
        if (roleData.nombre) rolNombre = roleData.nombre;
        if (roleData.permisos) permisos = roleData.permisos as Record<string, unknown>;
      }
    }

    // 3. Si el usuario tiene permisos personalizados individuales en su perfil, tienen prioridad
    if (profile?.permisos && typeof profile.permisos === 'object' && Object.keys(profile.permisos).length > 0) {
      permisos = profile.permisos as Record<string, unknown>;
    }

    const normRole = rolNombre.trim().toLowerCase();
    const isAdmin =
      ADMIN_ROLES.has(normRole) ||
      ADMIN_ROLES.has(String(authUser.app_metadata?.rol || '').trim().toLowerCase()) ||
      MASTER_SUPERADMIN_EMAILS.has((authUser.email || '').trim().toLowerCase());

    return NextResponse.json({
      user: {
        id: authUser.id,
        nombre:
          profile?.nombre_completo ||
          (authUser.user_metadata?.nombre_completo as string) ||
          authUser.email?.split('@')[0] ||
          'Usuario AMEX',
        email: authUser.email || '',
        rol: rolNombre,
        rol_id: profile?.rol_id || null,
        permisos,
        isAdmin,
      },
    });
  } catch (err: unknown) {
    console.error('[API /api/auth/me Error]:', err);
    return NextResponse.json({ error: 'Error obteniendo perfil de sesión' }, { status: 500 });
  }
}

export const GET = withErrorHandler(handleGet, 'api-auth-me');
