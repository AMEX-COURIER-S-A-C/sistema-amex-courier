'use client';

import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase/client';
import { SESSION_MAX_AGE_SECONDS, SESSION_START_COOKIE } from '@/lib/auth/constants';
import { readRememberedEmail, writeRememberedEmail } from '@/lib/themes/seasonalConfig';

export interface PasswordStrengthResult {
  score: 0 | 1 | 2 | 3 | 4;
  label: string;
  color: string;
}

export function evaluatePasswordStrength(password: string): PasswordStrengthResult {
  if (!password) {
    return { score: 0, label: '', color: '#475569' };
  }

  let points = 0;
  if (password.length >= 8) points += 1;
  if (password.length >= 12) points += 1;
  if (/[a-z]/.test(password) && /[A-Z]/.test(password)) points += 1;
  if (/\d/.test(password) && /[^A-Za-z0-9]/.test(password)) {
    points += 1;
  } else if (/\d/.test(password) || /[^A-Za-z0-9]/.test(password)) {
    points += 0.5;
  }

  const clamped = Math.max(1, Math.min(4, Math.floor(points))) as 1 | 2 | 3 | 4;
  if (password.length < 8) {
    return { score: 1, label: 'Muy corta (mín. 8 caracteres)', color: '#ef4444' };
  }
  if (clamped === 1) {
    return { score: 1, label: 'Débil', color: '#f97316' };
  }
  if (clamped === 2) {
    return { score: 2, label: 'Aceptable', color: '#eab308' };
  }
  if (clamped === 3) {
    return { score: 3, label: 'Fuerte', color: '#38bdf8' };
  }
  return { score: 4, label: 'Robusta', color: '#34d399' };
}

type PasswordCredentialCtor = new (data: {
  id: string;
  password: string;
  name?: string;
}) => Credential;

/**
 * Notifica a Chrome/Android (Google Password Manager) y Samsung Pass para ofrecer
 * guardar la credencial tras un inicio de sesión exitoso vía fetch/Supabase Auth.
 */
async function storePasswordCredential(id: string, password: string): Promise<void> {
  try {
    if (typeof window === 'undefined' || !navigator.credentials?.store) return;
    const Ctor = (window as unknown as { PasswordCredential?: PasswordCredentialCtor })
      .PasswordCredential;
    if (!Ctor) return;
    await navigator.credentials.store(new Ctor({ id, password, name: id }));
  } catch {
    // No todos los navegadores o contextos permiten almacenar credenciales por API
  }
}

export function useLoginAuth() {
  const [email, setEmail] = useState('');
  const [rememberEmail, setRememberEmailState] = useState(false);
  const [shouldFocusPassword, setShouldFocusPassword] = useState(false);
  const [password, setPassword] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isTransitioningIn, setIsTransitioningIn] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [errorShakeNonce, setErrorShakeNonce] = useState(0);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [recoverySent, setRecoverySent] = useState(false);
  const [cooldownSeconds, setCooldownSeconds] = useState(0);
  const [isRecoveryMode, setIsRecoveryMode] = useState(false);
  const [recoveryAccessToken, setRecoveryAccessToken] = useState<string | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const raiseError = (message: string) => {
    setErrorMessage(message);
    setErrorShakeNonce((prev) => prev + 1);
  };

  const setRememberEmail = (checked: boolean) => {
    setRememberEmailState(checked);
    if (!checked) {
      writeRememberedEmail(null);
    } else if (email.trim()) {
      writeRememberedEmail(email.trim());
    }
  };

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.body.classList.add('login-page');
    }
    const savedEmail = readRememberedEmail();
    if (savedEmail) {
      setEmail(savedEmail);
      setRememberEmailState(true);
      setShouldFocusPassword(true);
    }
    return () => {
      if (typeof document !== 'undefined') {
        document.body.classList.remove('login-page');
      }
    };
  }, []);

  useEffect(() => {
    if (cooldownSeconds <= 0) return;
    const timer = setInterval(() => {
      setCooldownSeconds((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldownSeconds]);

  useEffect(() => {
    if (!successMessage) return;
    const timer = setTimeout(() => {
      setSuccessMessage(null);
    }, 3000);
    return () => clearTimeout(timer);
  }, [successMessage]);

  useEffect(() => {
    let tokenFromHash: string | null = null;
    let refreshTokenFromHash: string | null = null;

    if (typeof window !== 'undefined' && window.location.hash) {
      const hashStr = window.location.hash.startsWith('#')
        ? window.location.hash.substring(1)
        : window.location.hash;
      const hashParams = new URLSearchParams(hashStr);
      tokenFromHash = hashParams.get('access_token');
      refreshTokenFromHash = hashParams.get('refresh_token');
    }

    const params = new URLSearchParams(window.location.search);
    const isRecoveredFlag = params.get('recovered') === 'true';

    if (tokenFromHash) {
      setIsRecoveryMode(true);
      setRecoveryAccessToken(tokenFromHash);
      if (typeof window !== 'undefined') {
        sessionStorage.setItem('amex_recovery_token', tokenFromHash);
      }

      supabase.auth
        .setSession({
          access_token: tokenFromHash,
          refresh_token: refreshTokenFromHash || '',
        })
        .catch(() => {});

      setTimeout(() => {
        if (typeof window !== 'undefined') {
          window.history.replaceState(null, '', window.location.pathname + window.location.search);
        }
      }, 400);
    } else if (isRecoveredFlag) {
      setIsRecoveryMode(true);
      if (typeof window !== 'undefined') {
        const stored = sessionStorage.getItem('amex_recovery_token');
        if (stored) setRecoveryAccessToken(stored);
      }
    }

    const errorParam = params.get('error');
    const logoutParam = params.get('logout');
    if (errorParam === 'session-expired') {
      setErrorMessage(
        'Tu sesión ha caducado automáticamente tras 12 horas de jornada por motivos de seguridad. Por favor, inicia sesión nuevamente.'
      );
    } else if (errorParam === 'permissions-updated') {
      setErrorMessage(
        'Tus permisos y accesos han sido actualizados por el Administrador. Por favor, inicia sesión nuevamente para ingresar con tus nuevos accesos.'
      );
    } else if (errorParam === 'account-disabled') {
      setErrorMessage(
        'Tu cuenta ha sido desactivada por el Administrador. Comunícate con gerencia para más información.'
      );
    } else if (logoutParam === '1') {
      setSuccessMessage(
        'Has cerrado sesión correctamente. Tu estación de trabajo ha quedado protegida.'
      );
      if (typeof window !== 'undefined') {
        window.history.replaceState(null, '', '/login');
      }
    }

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY') {
        setIsRecoveryMode(true);
        if (session?.access_token) {
          setRecoveryAccessToken(session.access_token);
          if (typeof window !== 'undefined') {
            sessionStorage.setItem('amex_recovery_token', session.access_token);
          }
        }
      }
    });

    return () => {
      subscription.unsubscribe();
    };
  }, []);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLoading || isTransitioningIn) return;
    setIsLoading(true);
    setErrorMessage(null);
    setSuccessMessage(null);

    try {
      // Leer valores reales del DOM: algunos gestores móviles (iCloud, Samsung Pass, Bitwarden)
      // autorrellenan los <input> sin disparar eventos onChange de React.
      const formEl = e.currentTarget instanceof HTMLFormElement ? e.currentTarget : null;
      const formData = formEl ? new FormData(formEl) : null;
      const domEmail = String(formData?.get('username') ?? '').trim();
      const domPassword = String(formData?.get('password') ?? '');
      const finalEmail = domEmail || email.trim();
      const finalPassword = domPassword || password;
      if (finalEmail !== email.trim()) setEmail(finalEmail);
      if (finalPassword !== password) setPassword(finalPassword);

      const { data: signInData, error } = await supabase.auth.signInWithPassword({
        email: finalEmail,
        password: finalPassword,
      });

      if (error) {
        throw error;
      }

      if (rememberEmail) {
        writeRememberedEmail(finalEmail);
      } else {
        writeRememberedEmail(null);
      }

      await storePasswordCredential(finalEmail, finalPassword);

      if (typeof document !== 'undefined') {
        const secureFlag = window.location.protocol === 'https:' ? 'Secure;' : '';
        document.cookie = `${SESSION_START_COOKIE}=${Date.now()}; path=/; max-age=${SESSION_MAX_AGE_SECONDS}; SameSite=Lax; ${secureFlag}`;
      }

      if (typeof window !== 'undefined' && signInData?.user) {
        try {
          const authUser = signInData.user;
          const metadata = authUser.user_metadata || {};
          const appMetadata = authUser.app_metadata || {};
          const emailLower = (authUser.email || '').trim().toLowerCase();
          const rol =
            (appMetadata.rol as string) ||
            (metadata.rol as string) ||
            (emailLower === 'sistemaamexcourier@gmail.com'
              ? 'Administrador'
              : 'Operador Logístico');
          const normRole = rol.trim().toLowerCase();
          const isAdmin =
            normRole === 'admin' ||
            normRole === 'administrador' ||
            emailLower === 'sistemaamexcourier@gmail.com';
          const permisosFromMeta =
            (appMetadata.permisos as Record<string, unknown>) ||
            (metadata.permisos as Record<string, unknown>) ||
            {};

          sessionStorage.setItem(
            'amex_cached_session_user',
            JSON.stringify({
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
            })
          );
        } catch {}
      }

      setIsTransitioningIn(true);
      const nextPath = new URLSearchParams(window.location.search).get('next');
      const targetPath = nextPath?.startsWith('/') ? nextPath : '/dashboard';

      setTimeout(() => {
        window.location.replace(targetPath);
      }, 60);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error al iniciar sesión';
      raiseError(
        msg === 'Invalid login credentials' ? 'Correo o contraseña incorrectos.' : msg
      );
      setIsLoading(false);
    }
  };

  const handlePasswordRecovery = async () => {
    if (!email.trim()) {
      raiseError(
        'Ingresa tu correo electrónico corporativo para enviarte el enlace de recuperación.'
      );
      return;
    }
    if (cooldownSeconds > 0) {
      return;
    }
    setIsLoading(true);
    setErrorMessage(null);
    setSuccessMessage(null);
    try {
      const res = await fetch('/api/auth/recuperar-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (res.status === 429 && data.retryAfter) {
          setCooldownSeconds(data.retryAfter);
        }
        throw new Error(data.error || 'Error al enviar recuperación');
      }
      setRecoverySent(true);
      setCooldownSeconds(45);
      setErrorMessage(null);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error al enviar recuperación';
      raiseError(msg);
    } finally {
      setIsLoading(false);
    }
  };

  const handlePasswordUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLoading || isTransitioningIn) return;
    if (newPassword.length < 8) {
      raiseError('La nueva contraseña debe tener al menos 8 caracteres.');
      return;
    }
    if (newPassword !== confirmPassword) {
      raiseError('Las contraseñas no coinciden.');
      return;
    }

    setIsLoading(true);
    setErrorMessage(null);
    setSuccessMessage(null);

    const token =
      recoveryAccessToken ||
      (typeof window !== 'undefined' ? sessionStorage.getItem('amex_recovery_token') : null);

    try {
      if (token) {
        const res = await fetch('/api/auth/cambiar-password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ accessToken: token, newPassword }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'No se pudo actualizar la contraseña.');
        }

        if (typeof window !== 'undefined') {
          sessionStorage.removeItem('amex_recovery_token');
        }

        setSuccessMessage('¡Contraseña actualizada con éxito! Ingresando al sistema...');
        setTimeout(() => {
          setIsTransitioningIn(true);
          window.history.replaceState({}, '', '/login');
          window.location.replace('/dashboard');
        }, 800);
        return;
      }

      const { error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) throw error;

      setSuccessMessage('¡Contraseña actualizada con éxito! Ingresando al sistema...');
      setTimeout(() => {
        setIsTransitioningIn(true);
        window.history.replaceState({}, '', '/login');
        window.location.replace('/dashboard');
      }, 800);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'No se pudo actualizar la contraseña.';
      if (msg === 'Auth session missing!') {
        raiseError(
          'El enlace de recuperación ha caducado o no se detectó el token. Por favor, solicita un nuevo enlace de recuperación.'
        );
      } else {
        raiseError(msg);
      }
      setIsLoading(false);
    }
  };

  return {
    email,
    setEmail,
    rememberEmail,
    setRememberEmail,
    shouldFocusPassword,
    password,
    setPassword,
    newPassword,
    setNewPassword,
    confirmPassword,
    setConfirmPassword,
    isLoading,
    isTransitioningIn,
    errorMessage,
    errorShakeNonce,
    successMessage,
    recoverySent,
    cooldownSeconds,
    isRecoveryMode,
    handleLogin,
    handlePasswordRecovery,
    handlePasswordUpdate,
  };
}
