import { NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { authorizeAdmin } from '@/lib/auth/guards';
import { getAppBaseUrl } from '@/lib/auth/appUrl';
import { sendUserWelcomeEmail } from '@/lib/email/welcomeUser';

async function requireAdmin() {
  const auth = await authorizeAdmin();
  return auth.ok ? null : NextResponse.json({ error: auth.error }, { status: auth.status });
}

async function sendCollaboratorActivationEmail(params: {
  supabase: ReturnType<typeof getSupabaseAdmin>;
  request: Request;
  email: string;
  nombreCompleto: string;
  rolNombre: string;
}) {
  const { supabase, request, email, nombreCompleto, rolNombre } = params;
  const appUrl = getAppBaseUrl(request);
  const redirectTo = `${appUrl}/login?recovered=true`;

  const { data: linkData, error: linkError } = await supabase.auth.admin.generateLink({
    type: 'recovery',
    email,
    options: {
      redirectTo,
    },
  });

  if (linkError) throw linkError;
  const activationLink = linkData?.properties?.action_link;
  if (!activationLink) {
    throw new Error('No se pudo generar el enlace de activación.');
  }

  return sendUserWelcomeEmail({
    email,
    nombreCompleto,
    rolNombre,
    activationLink,
  });
}

async function listAllAuthUsers(supabase: ReturnType<typeof getSupabaseAdmin>) {
  const allUsers: Array<Awaited<ReturnType<typeof supabase.auth.admin.listUsers>>['data']['users'][number]> = [];
  let page = 1;
  const perPage = 200;
  while (page <= 20) {
    const res = await supabase.auth.admin.listUsers({ page, perPage });
    if (res.error) throw res.error;
    const batch = res.data.users || [];
    allUsers.push(...batch);
    if (batch.length < perPage) break;
    page += 1;
  }
  return allUsers;
}

// GET: Listar usuarios, perfiles y roles del sistema
export async function GET() {
  try {
    const authorization = await requireAdmin();
    if (authorization) return authorization;

    const supabase = getSupabaseAdmin();

    const [authUsers, rolesRes, perfilesRes] = await Promise.all([
      listAllAuthUsers(supabase),
      supabase.from('roles_sistema').select('*').order('nombre'),
      supabase.from('perfiles_usuarios').select('*').order('creado_en', { ascending: false })
    ]);

    if (rolesRes.error) throw rolesRes.error;
    if (perfilesRes.error) throw perfilesRes.error;

    const roles = rolesRes.data || [];
    const perfiles = perfilesRes.data || [];

    // Cruzar información de usuario con perfil y rol
    const usersWithRoles = authUsers.map(u => {
      const perfil = perfiles.find(p => p.id === u.id || p.email === u.email);
      const rol = roles.find(r => r.id === perfil?.rol_id);
      const perfilHasCustom = Boolean(
        perfil?.permisos &&
        typeof perfil.permisos === 'object' &&
        Object.keys(perfil.permisos).length > 0
      );

      return {
        id: u.id,
        email: u.email,
        nombre_completo:
          perfil?.nombre_completo ||
          (u.user_metadata?.nombre_completo as string) ||
          u.email?.split('@')[0] ||
          'Usuario',
        rol_id: perfil?.rol_id || rol?.id || null,
        rol_nombre: rol?.nombre || (u.user_metadata?.rol as string) || 'Sin Rol',
        permisos: perfilHasCustom ? perfil.permisos : (rol?.permisos || {}),
        permisos_personalizados: perfilHasCustom,
        activo: perfil?.activo !== false,
        creado_en: u.created_at,
        ultimo_ingreso: u.last_sign_in_at
      };
    });

    return NextResponse.json({
      users: usersWithRoles,
      roles
    });
  } catch (err: unknown) {
    console.error('API /api/admin/users GET Error:', err);
    const msg =
      process.env.NODE_ENV === 'development' && err instanceof Error
        ? err.message
        : 'Error al listar usuarios';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

// POST: Crear nuevo usuario con rol o crear nuevo rol
export async function POST(request: Request) {
  try {
    const authorization = await requireAdmin();
    if (authorization) return authorization;

    const supabase = getSupabaseAdmin();
    const body = await request.json();
    const { action } = body;

    // Acción 1: Crear nuevo rol con matriz de permisos
    if (action === 'create_role') {
      const { nombre, descripcion, permisos } = body;
      if (!nombre || !nombre.trim()) {
        return NextResponse.json({ error: 'El nombre del rol es obligatorio' }, { status: 400 });
      }

      const { data, error } = await supabase
        .from('roles_sistema')
        .insert({
          nombre: nombre.trim(),
          descripcion: descripcion?.trim() || null,
          permisos: permisos || {}
        })
        .select()
        .single();

      if (error) throw error;
      return NextResponse.json({ role: data });
    }

    // Acción 2: Actualizar permisos de un rol existente
    if (action === 'update_role') {
      const { id, permisos, descripcion } = body;
      const { data, error } = await supabase
        .from('roles_sistema')
        .update({
          permisos,
          ...(descripcion !== undefined && { descripcion })
        })
        .eq('id', id)
        .select()
        .single();

      if (error) throw error;

      // Revocar sesiones de los usuarios asignados a este rol tanto en BD como en auth.users.app_metadata
      const nowIso = new Date().toISOString();
      const { data: affectedProfiles, error: revokeProfileErr } = await supabase
        .from('perfiles_usuarios')
        .update({
          session_revoked_at: nowIso,
          actualizado_en: nowIso,
        })
        .eq('rol_id', id)
        .select('id, permisos');

      if (revokeProfileErr) throw revokeProfileErr;

      if (Array.isArray(affectedProfiles) && affectedProfiles.length > 0) {
        await Promise.allSettled(
          affectedProfiles.map((p) => {
            const hasCustom =
              p.permisos && typeof p.permisos === 'object' && Object.keys(p.permisos as Record<string, unknown>).length > 0;
            return supabase.auth.admin.updateUserById(p.id, {
              app_metadata: {
                session_revoked_at: nowIso,
                ...(hasCustom ? {} : { permisos: permisos || {} }),
              },
            });
          })
        );
      }

      return NextResponse.json({ role: data, session_revoked: true });
    }

    // Acción 3: Crear nuevo usuario
    if (action === 'create_user') {
      const { email, password, nombre_completo, rol_id } = body;

      if (!email || !password || !nombre_completo) {
        return NextResponse.json({ error: 'Correo, contraseña y nombre son requeridos' }, { status: 400 });
      }
      if (String(password).trim().length < 8) {
        return NextResponse.json({ error: 'La contraseña debe tener al menos 8 caracteres.' }, { status: 400 });
      }

      // Obtener nombre y permisos del rol
      let rolNombre = 'Operador Logístico';
      let rolPermisos: Record<string, unknown> = {};
      if (rol_id) {
        const { data: rData } = await supabase
          .from('roles_sistema')
          .select('nombre, permisos')
          .eq('id', rol_id)
          .single();
        if (rData?.nombre) rolNombre = rData.nombre;
        if (rData?.permisos && typeof rData.permisos === 'object') {
          rolPermisos = rData.permisos as Record<string, unknown>;
        }
      }

      const hasCustomPermisos = Boolean(
        body.permisos &&
          typeof body.permisos === 'object' &&
          Object.keys(body.permisos as Record<string, unknown>).length > 0
      );
      const effectivePermisos = hasCustomPermisos
        ? (body.permisos as Record<string, unknown>)
        : rolPermisos;

      const { data: uData, error: uError } = await supabase.auth.admin.createUser({
        email: email.trim().toLowerCase(),
        password,
        email_confirm: true,
        user_metadata: {
          nombre_completo: nombre_completo.trim(),
          rol: rolNombre
        },
        app_metadata: {
          rol: rolNombre,
          permisos: effectivePermisos,
        }
      });

      if (uError) throw uError;
      const newUser = uData.user;

      // Crear o actualizar en perfiles_usuarios
      const { error: upsertErr } = await supabase.from('perfiles_usuarios').upsert({
        id: newUser.id,
        nombre_completo: nombre_completo.trim(),
        email: email.trim().toLowerCase(),
        rol_id: rol_id || null,
        permisos: hasCustomPermisos ? body.permisos : null,
        activo: true
      });
      if (upsertErr) throw upsertErr;

      // Enviar correo formal de bienvenida con enlace seguro para definir contraseña
      let welcomeSent = false;
      try {
        const emailRes = await sendCollaboratorActivationEmail({
          supabase,
          request,
          email: email.trim().toLowerCase(),
          nombreCompleto: nombre_completo.trim(),
          rolNombre,
        });
        welcomeSent = Boolean(emailRes.success);
      } catch (emailErr) {
        console.warn('⚠️ No se pudo enviar el correo de bienvenida:', emailErr);
      }

      return NextResponse.json({ success: true, user: newUser, welcome_sent: welcomeSent });
    }

    // Acción 5: Reenviar Invitación / Bienvenida al colaborador
    if (action === 'resend_invite') {
      const { email, nombre_completo, rol_nombre } = body;
      const cleanEmail = (email || '').trim().toLowerCase();
      if (!cleanEmail) {
        return NextResponse.json({ error: 'El correo del colaborador es requerido' }, { status: 400 });
      }

      const emailRes = await sendCollaboratorActivationEmail({
        supabase,
        request,
        email: cleanEmail,
        nombreCompleto: nombre_completo || cleanEmail.split('@')[0],
        rolNombre: rol_nombre || 'Colaborador AMEX',
      });

      if (!emailRes.success) {
        return NextResponse.json({ error: emailRes.error || 'Error al enviar correo de bienvenida' }, { status: 500 });
      }

      return NextResponse.json({
        success: true,
        message: `Correo de bienvenida y activación reenviado exitosamente a ${cleanEmail}`,
      });
    }

    // Acción 4: Actualizar rol, nombre, permisos o estado de usuario
    if (action === 'update_user') {
      const { user_id, rol_id, activo, password, nombre_completo, permisos } = body;

      let rolNombre: string | undefined = undefined;
      let rolPermisos: Record<string, unknown> | undefined = undefined;
      if (rol_id) {
        const { data: rData } = await supabase
          .from('roles_sistema')
          .select('nombre, permisos')
          .eq('id', rol_id)
          .single();
        if (rData?.nombre) rolNombre = rData.nombre;
        if (rData?.permisos && typeof rData.permisos === 'object') {
          rolPermisos = rData.permisos as Record<string, unknown>;
        }
      }

      const hasCustomPermisosUpdate = Boolean(
        permisos && typeof permisos === 'object' && Object.keys(permisos as Record<string, unknown>).length > 0
      );
      const clearingCustomPermisos = permisos === null || (permisos !== undefined && !hasCustomPermisosUpdate);
      const syncedPermisos = hasCustomPermisosUpdate
        ? (permisos as Record<string, unknown>)
        : rolPermisos;

      const nowIso = new Date().toISOString();

      // Actualizar metadata de Auth con permisos efectivos, marca de revocación y baneo si se suspende
      const updateData: {
        user_metadata?: Record<string, unknown>;
        app_metadata?: Record<string, unknown>;
        password?: string;
        ban_duration?: string;
      } = {
        user_metadata: {
          ...(rolNombre ? { rol: rolNombre } : {}),
          ...(nombre_completo && typeof nombre_completo === 'string' ? { nombre_completo: nombre_completo.trim() } : {}),
          session_revoked_at: nowIso,
        },
        app_metadata: {
          ...(rolNombre ? { rol: rolNombre } : {}),
          ...(syncedPermisos ? { permisos: syncedPermisos } : clearingCustomPermisos ? { permisos: null } : {}),
          session_revoked_at: nowIso,
        }
      };
      if (activo === false) {
        updateData.ban_duration = '876000h'; // ~100 años: impide emitir nuevos tokens en Supabase Auth
      } else if (activo === true) {
        updateData.ban_duration = 'none';
      }
      if (password && String(password).trim()) {
        if (String(password).trim().length < 8) {
          return NextResponse.json({ error: 'La contraseña debe tener al menos 8 caracteres.' }, { status: 400 });
        }
        updateData.password = String(password).trim();
      }

      const { error: authUpdateErr } = await supabase.auth.admin.updateUserById(user_id, updateData);
      if (authUpdateErr) throw authUpdateErr;

      // Actualizar perfiles_usuarios registrando session_revoked_at para forzar reinicio de sesión inmediato
      const { error: profileUpdateErr } = await supabase
        .from('perfiles_usuarios')
        .update({
          ...(nombre_completo && typeof nombre_completo === 'string' && { nombre_completo: nombre_completo.trim() }),
          ...(rol_id !== undefined && { rol_id }),
          ...(activo !== undefined && { activo }),
          ...(permisos !== undefined && { permisos: hasCustomPermisosUpdate ? permisos : null }),
          session_revoked_at: nowIso,
          actualizado_en: nowIso,
        })
        .eq('id', user_id);
      if (profileUpdateErr) throw profileUpdateErr;

      return NextResponse.json({ success: true, session_revoked: true, revoked_at: nowIso });
    }

    return NextResponse.json({ error: 'Acción no soportada' }, { status: 400 });
  } catch (err: unknown) {
    console.error('API /api/admin/users POST Error:', err);
    const msg =
      process.env.NODE_ENV === 'development' && err instanceof Error
        ? err.message
        : 'Error procesando solicitud de usuarios';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
