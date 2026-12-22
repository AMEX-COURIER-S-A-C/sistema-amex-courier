'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase/client';
import {
  SESSION_START_COOKIE,
  getSessionExpiryWarning,
  isSessionExpired,
  type SessionExpiryWarningState,
} from '@/lib/auth/constants';

export const SESSION_USER_CACHE_KEY = 'amex_cached_session_user';
export const SIGNED_OUT_GRACE_MS = 1500;
export const TOKEN_REFRESH_SETTLE_MS = 400;
export const LOCAL_SESSION_PREFLIGHT_TIMEOUT_MS = 2500;

/**
 * Construye la URL de redirección al login preservando el módulo activo (`next`)
 * cuando el cierre es involuntario (expiración, revocación o sesión caída),
 * para que el operador regrese directamente a donde trabajaba (ej. `/matriz-dni`).
 */
export function buildLogoutRedirectUrl(reason?: string, currentPath?: string): string {
  const safePath =
    currentPath &&
    currentPath.startsWith('/') &&
    !currentPath.startsWith('/login') &&
    currentPath !== '/'
      ? currentPath
      : null;

  if (!reason) {
    return '/login?logout=1';
  }

  const params = new URLSearchParams();
  if (reason === 'session-expired') {
    params.set('error', 'session-expired');
  } else if (reason === 'permissions-updated') {
    params.set('error', 'permissions-updated');
  } else if (reason === 'account-disabled') {
    params.set('error', 'account-disabled');
  }

  if (safePath && reason !== 'account-disabled') {
    params.set('next', safePath);
  }

  const qs = params.toString();
  return qs ? `/login?${qs}` : '/login';
}

export interface DashboardUser {
  id?: string;
  nombre: string;
  email: string;
  rol: string;
  rol_id?: string | null;
  permisos?: Record<string, unknown>;
  isAdmin?: boolean;
}

function buildFallbackUserFromAuth(authUser: {
  id: string;
  email?: string;
  user_metadata?: Record<string, unknown>;
  app_metadata?: Record<string, unknown>;
}): DashboardUser {
  const metadata = authUser.user_metadata || {};
  const appMetadata = authUser.app_metadata || {};
  const emailLower = (authUser.email || '').trim().toLowerCase();
  const rol =
    (appMetadata.rol as string) ||
    (metadata.rol as string) ||
    (emailLower === 'sistemaamexcourier@gmail.com' ? 'Administrador' : 'Operador Logístico');
  const normRole = rol.trim().toLowerCase();
  const isAdmin =
    normRole === 'admin' ||
    normRole === 'administrador' ||
    emailLower === 'sistemaamexcourier@gmail.com';

  // Leer permisos desde app_metadata (sincronizado en BD) o user_metadata como fallback
  const permisosFromMeta =
    (appMetadata.permisos as Record<string, unknown>) ||
    (metadata.permisos as Record<string, unknown>) ||
    {};

  return {
    id: authUser.id,
    nombre:
      (metadata.nombre_completo as string) ||
      (metadata.nombre as string) ||
      authUser.email?.split('@')[0] ||
      'Administrador AMEX',
    email: authUser.email || '',
    rol,
    permisos: permisosFromMeta,
    isAdmin,
  };
}

function getSessionStartCookie(): string | null {
  if (typeof document === 'undefined') return null;
  const match = document.cookie.match(new RegExp('(^|;\\s*)' + SESSION_START_COOKIE + '=([^;]*)'));
  return match ? match[2] : null;
}

/**
 * Evita desbloquear la interfaz con un usuario fallback sin permisos (`permisos: {}`)
 * en roles no administrativos, lo que provocaba el falso aviso "Acceso Restringido"
 * cuando `/api/auth/me` tardaba >1.5s por arranque en frío.
 */
export function canFastUnlockWithFallbackUser(user: DashboardUser | null | undefined): boolean {
  if (!user) return false;
  if (user.isAdmin) return true;
  return Boolean(user.permisos && Object.keys(user.permisos).length > 0);
}

function readCachedUser(): DashboardUser | null {
  if (typeof window === 'undefined') return null;
  try {
    const sessionStart = getSessionStartCookie();
    if (sessionStart && isSessionExpired(sessionStart)) {
      sessionStorage.removeItem(SESSION_USER_CACHE_KEY);
      return null;
    }
    const raw = sessionStorage.getItem(SESSION_USER_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as DashboardUser;
    if (parsed && parsed.email && canFastUnlockWithFallbackUser(parsed)) {
      return parsed;
    }
  } catch {}
  return null;
}

function saveCachedUser(user: DashboardUser | null) {
  if (typeof window === 'undefined') return;
  try {
    if (user) {
      sessionStorage.setItem(SESSION_USER_CACHE_KEY, JSON.stringify(user));
    } else {
      sessionStorage.removeItem(SESSION_USER_CACHE_KEY);
    }
  } catch {}
}

export function useDashboardSession() {
  const [currentUser, setCurrentUser] = useState<DashboardUser | null>(null);
  const [isLoadingSession, setIsLoadingSession] = useState<boolean>(true);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [sessionWarning, setSessionWarning] = useState<SessionExpiryWarningState>({
    isWarning: false,
    remainingMs: 0,
    remainingMinutes: 0,
  });
  const [isWarningDismissed, setIsWarningDismissed] = useState(false);
  const currentUserRef = useRef<DashboardUser | null>(null);
  const isLoggingOutRef = useRef(false);
  const isFetchingSessionRef = useRef(false);
  const lastCheckTimeRef = useRef(0);
  const focusDebounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const signedOutGraceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const refreshSettleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    currentUserRef.current = currentUser;
  }, [currentUser]);

  const applyUser = useCallback((user: DashboardUser) => {
    currentUserRef.current = user;
    setCurrentUser(user);
    setIsLoadingSession(false);
    saveCachedUser(user);
  }, []);

  const logout = useCallback(async (reason?: string) => {
    if (isLoggingOutRef.current) return;
    isLoggingOutRef.current = true;
    setIsLoggingOut(true);

    if (signedOutGraceTimerRef.current) {
      clearTimeout(signedOutGraceTimerRef.current);
      signedOutGraceTimerRef.current = null;
    }
    if (refreshSettleTimerRef.current) {
      clearTimeout(refreshSettleTimerRef.current);
      refreshSettleTimerRef.current = null;
    }

    const isManualLogout = !reason;
    const currentPath =
      typeof window !== 'undefined'
        ? `${window.location.pathname}${window.location.search}`
        : undefined;

    try {
      if (typeof document !== 'undefined') {
        document.cookie = `${SESSION_START_COOKIE}=; path=/; max-age=0; SameSite=Lax;`;
      }
      if (typeof window !== 'undefined') {
        try {
          sessionStorage.removeItem('amex_recovery_token');
          sessionStorage.removeItem(SESSION_USER_CACHE_KEY);
          // Solo limpiar la pestaña activa en cierre manual o cuenta desactivada;
          // en expiración/reautenticación preservamos el módulo (ej. /matriz-dni)
          if (isManualLogout || reason === 'account-disabled') {
            localStorage.removeItem('amex_active_tab');
          }
        } catch {}
      }
      await Promise.allSettled([
        supabase.auth.signOut(),
        fetch('/api/auth/logout', { method: 'POST', cache: 'no-store' }),
        new Promise((resolve) => setTimeout(resolve, 250)),
      ]);
    } catch {}

    const redirectUrl = buildLogoutRedirectUrl(reason, currentPath);

    if (typeof window !== 'undefined') {
      window.location.replace(redirectUrl);
    }
  }, []);

  const dismissSessionWarning = useCallback(() => {
    setIsWarningDismissed(true);
  }, []);

  const syncSessionExpiryWarning = useCallback(() => {
    const sessionStart = getSessionStartCookie();
    const state = getSessionExpiryWarning(sessionStart);
    setSessionWarning((prev) => {
      if (
        prev.isWarning === state.isWarning &&
        prev.remainingMinutes === state.remainingMinutes
      ) {
        return prev;
      }
      return state;
    });
    // Re-mostrar automáticamente en los últimos 3 minutos finales aunque el usuario lo haya minimizado
    if (state.isWarning && state.remainingMinutes <= 3) {
      setIsWarningDismissed(false);
    } else if (!state.isWarning) {
      setIsWarningDismissed(false);
    }
  }, []);

  const fetchSession = useCallback(async () => {
    if (isLoggingOutRef.current || isFetchingSessionRef.current) return;

    if (
      typeof window !== 'undefined' &&
      ((window as any).__AMEX_AI_EXTRACTION_ACTIVE__ || (window as any).__AMEX_EXPORT_ACTIVE__)
    ) {
      return;
    }

    isFetchingSessionRef.current = true;
    let fastUnlockTimer: NodeJS.Timeout | null = null;

    try {
      // 0. Comprobar tiempo de vida de la sesión (12 horas límite estricto de jornada)
      const sessionStartTime = getSessionStartCookie();
      if (sessionStartTime && isSessionExpired(sessionStartTime)) {
        await logout('session-expired');
        return;
      }
      syncSessionExpiryWarning();

      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        console.warn('[useDashboardSession] Navegador offline. Preservando sesión local activa de 12 horas.');
        return;
      }

      // 1. Resolver primero la sesión local del navegador (con timeout acotado) ANTES de llamar
      // a /api/auth/me. Cuando el JWT está vigente toma <1ms; cuando acaba de expirar permite
      // que el navegador complete su refresh único y actualice las cookies sin competir con Vercel (node).
      const localSessionPromise = supabase.auth
        .getSession()
        .then((r) => r.data?.session?.user || null)
        .catch(() => null);

      const preflightLocalUser = await Promise.race([
        localSessionPromise,
        new Promise<null>((resolve) =>
          setTimeout(() => resolve(null), LOCAL_SESSION_PREFLIGHT_TIMEOUT_MS)
        ),
      ]);

      if (isLoggingOutRef.current) return;

      // Si /api/auth/me tarda más de 1.5s pero ya tenemos sesión local válida con permisos
      // reales en metadata (o admin), desbloquear la pantalla de inmediato.
      // Si el fallback no trae permisos (permisos: {}), esperar a /api/auth/me para no mostrar
      // erróneamente la pantalla "Acceso Restringido".
      if (!currentUserRef.current) {
        if (preflightLocalUser) {
          const fallbackCandidate = buildFallbackUserFromAuth(preflightLocalUser);
          if (canFastUnlockWithFallbackUser(fallbackCandidate)) {
            fastUnlockTimer = setTimeout(() => {
              if (isLoggingOutRef.current || currentUserRef.current) return;
              applyUser(fallbackCandidate);
            }, 1500);
          }
        } else {
          fastUnlockTimer = setTimeout(async () => {
            if (isLoggingOutRef.current || currentUserRef.current) return;
            const localUser = await localSessionPromise;
            if (localUser && !currentUserRef.current && !isLoggingOutRef.current) {
              const fallbackCandidate = buildFallbackUserFromAuth(localUser);
              if (canFastUnlockWithFallbackUser(fallbackCandidate)) {
                applyUser(fallbackCandidate);
              }
            }
          }, 1500);
        }
      }

      // 2. Obtener perfil persistido y permisos vigentes desde el backend seguro con timeout
      try {
        const res = await fetch('/api/auth/me', {
          cache: 'no-store',
          signal: AbortSignal.timeout(8000),
        });
        if (isLoggingOutRef.current) return;

        if (res.status === 401 || res.status === 403) {
          const json = await res.json().catch(() => ({}));

          if (json.code === 'SESSION_REVOKED' || json.error?.includes('actualizados') || json.error?.includes('reiniciada')) {
            await logout('permissions-updated');
            return;
          }
          if (json.code === 'ACCOUNT_DISABLED' || json.error?.includes('desactivada')) {
            await logout('account-disabled');
            return;
          }
          if (json.error?.includes('expirada')) {
            await logout('session-expired');
            return;
          }

          const localUser = await localSessionPromise;

          // Solo mantener sesión viva si ya existe usuario hidratado en pantalla o sesión local válida
          if (sessionStartTime && !isSessionExpired(sessionStartTime) && (currentUserRef.current || localUser)) {
            if (!currentUserRef.current && localUser) {
              applyUser(buildFallbackUserFromAuth(localUser));
            }
            console.warn('[useDashboardSession] Respuesta 401 transitoria durante sesión activa de 12 horas. Manteniendo sesión viva.');
            return;
          }

          await logout('unauthenticated');
          return;
        }

        if (res.ok) {
          const json = await res.json();
          if (json.user && !isLoggingOutRef.current) {
            lastCheckTimeRef.current = Date.now();
            applyUser(json.user);
            return;
          }
        }
      } catch (apiErr) {
        console.warn('[useDashboardSession] No se pudo contactar /api/auth/me a tiempo, usando sesión local:', apiErr);
      }

      if (isLoggingOutRef.current) return;

      // 3. Fallback con sesión local (getSession o getUser)
      let fallbackAuthUser = await localSessionPromise;
      if (!fallbackAuthUser) {
        const { data: authData } = await supabase.auth.getUser().catch(() => ({ data: { user: null } }));
        fallbackAuthUser = authData?.user || null;
      }

      if (fallbackAuthUser) {
        lastCheckTimeRef.current = Date.now();
        applyUser(buildFallbackUserFromAuth(fallbackAuthUser));
        return;
      }

      // 4. Si no hay usuario en /api/auth/me ni en Supabase Auth ni en caché, redirigir a /login
      // para nunca quedar atrapado en "Preparando estación de trabajo"
      if (!currentUserRef.current) {
        await logout('unauthenticated');
      }
    } catch (err) {
      console.error('[useDashboardSession] Error verificando sesión de usuario:', err);
      if (!currentUserRef.current) {
        await logout('unauthenticated');
      }
    } finally {
      if (fastUnlockTimer) clearTimeout(fastUnlockTimer);
      isFetchingSessionRef.current = false;
      if (!isLoggingOutRef.current) {
        setIsLoadingSession(false);
      }
    }
  }, [applyUser, logout, syncSessionExpiryWarning]);

  useEffect(() => {
    // 1. Restaurar usuario persistido en sessionStorage de forma inmediata en el cliente (0ms)
    // evitando discrepancias de hidratación SSR
    const cached = readCachedUser();
    if (cached) {
      applyUser(cached);
    }

    void fetchSession();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event) => {
      if (isLoggingOutRef.current) return;
      if (event === 'INITIAL_SESSION') return;

      if (event === 'SIGNED_OUT') {
        // Endurecimiento ante carrera de refresh token entre navegador/pestañas/Vercel:
        // si la jornada de 8h sigue vigente, esperar ~1.5s y re-verificar tanto sesión local
        // como /api/auth/me antes de expulsar al login.
        if (signedOutGraceTimerRef.current) {
          clearTimeout(signedOutGraceTimerRef.current);
        }
        const sessionStart = getSessionStartCookie();
        const isWithin8hShift = Boolean(sessionStart && !isSessionExpired(sessionStart));
        const waitMs = isWithin8hShift ? SIGNED_OUT_GRACE_MS : 150;

        signedOutGraceTimerRef.current = setTimeout(() => {
          signedOutGraceTimerRef.current = null;
          if (isLoggingOutRef.current) return;

          void (async () => {
            try {
              const latestStart = getSessionStartCookie();
              if (latestStart && isSessionExpired(latestStart)) {
                await logout('session-expired');
                return;
              }

              const { data } = await supabase.auth.getSession();
              if (data?.session?.user) {
                console.info(
                  '[useDashboardSession] Sesión recuperada tras evento SIGNED_OUT transitorio.'
                );
                void fetchSession();
                return;
              }

              // Re-verificar con el servidor en caso las cookies hayan sido renovadas por SSR
              if (isWithin8hShift && (typeof navigator === 'undefined' || navigator.onLine)) {
                try {
                  const res = await fetch('/api/auth/me', {
                    cache: 'no-store',
                    signal: AbortSignal.timeout(5000),
                  });
                  if (res.ok) {
                    const json = await res.json().catch(() => null);
                    if (json?.user && !isLoggingOutRef.current) {
                      lastCheckTimeRef.current = Date.now();
                      applyUser(json.user);
                      return;
                    }
                  }
                } catch {
                  // Si hay fallo de red temporal dentro de la jornada activa, no expulsar
                  if (currentUserRef.current) {
                    console.warn(
                      '[useDashboardSession] Error de red verificando SIGNED_OUT en jornada activa; manteniendo sesión.'
                    );
                    return;
                  }
                }
              }

              await logout('unauthenticated');
            } catch {}
          })();
        }, waitMs);
      } else if (event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED' || event === 'SIGNED_IN') {
        if (signedOutGraceTimerRef.current) {
          clearTimeout(signedOutGraceTimerRef.current);
          signedOutGraceTimerRef.current = null;
        }
        if (event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED') {
          if (refreshSettleTimerRef.current) clearTimeout(refreshSettleTimerRef.current);
          refreshSettleTimerRef.current = setTimeout(() => {
            refreshSettleTimerRef.current = null;
            void fetchSession();
          }, TOKEN_REFRESH_SETTLE_MS);
        }
      }
    });

    const AUTH_POLL_INTERVAL_MS = 5 * 60 * 1000; // 5 minutos entre llamadas a /api/auth/me
    const AUTH_FOCUS_THROTTLE_MS = 3 * 60 * 1000; // 3 minutos mínimos entre revalidaciones al enfocar

    const sessionTimer = setInterval(() => {
      if (isLoggingOutRef.current) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      if (
        typeof window !== 'undefined' &&
        ((window as any).__AMEX_AI_EXTRACTION_ACTIVE__ || (window as any).__AMEX_EXPORT_ACTIVE__)
      ) {
        return;
      }

      // Validación local inmediata de expiración de 12 horas y aviso 15 min antes (0 tráfico de red)
      const sessionStart = getSessionStartCookie();
      if (sessionStart && isSessionExpired(sessionStart)) {
        void logout('session-expired');
        return;
      }
      syncSessionExpiryWarning();

      // Espaciar llamadas al servidor /api/auth/me a cada 5 minutos para minimizar invocaciones en Vercel
      if (Date.now() - lastCheckTimeRef.current < AUTH_POLL_INTERVAL_MS) return;
      void fetchSession();
    }, 30000);

    const handleFocus = () => {
      if (isLoggingOutRef.current) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      syncSessionExpiryWarning();
      if (Date.now() - lastCheckTimeRef.current < AUTH_FOCUS_THROTTLE_MS) return;

      if (focusDebounceTimerRef.current) clearTimeout(focusDebounceTimerRef.current);
      focusDebounceTimerRef.current = setTimeout(() => {
        void fetchSession();
      }, 2500);
    };

    window.addEventListener('focus', handleFocus);
    document.addEventListener('visibilitychange', handleFocus);

    return () => {
      clearInterval(sessionTimer);
      if (focusDebounceTimerRef.current) clearTimeout(focusDebounceTimerRef.current);
      if (signedOutGraceTimerRef.current) clearTimeout(signedOutGraceTimerRef.current);
      if (refreshSettleTimerRef.current) clearTimeout(refreshSettleTimerRef.current);
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('visibilitychange', handleFocus);
      subscription.unsubscribe();
    };
  }, [applyUser, fetchSession, logout, syncSessionExpiryWarning]);

  const showSessionExpiryWarning = Boolean(
    currentUser && !isLoggingOut && sessionWarning.isWarning && !isWarningDismissed
  );

  return {
    currentUser,
    isLoadingSession,
    isLoggingOut,
    logout,
    refreshSession: fetchSession,
    sessionExpiryWarning: {
      visible: showSessionExpiryWarning,
      remainingMinutes: sessionWarning.remainingMinutes,
      dismiss: dismissSessionWarning,
    },
  };
}
