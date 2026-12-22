/**
 * Configuración centralizada de sesión para AMEX Courier.
 * Límite estricto de inicio de sesión: 12 horas (43,200 segundos),
 * con aviso preventivo 15 minutos antes de vencer.
 */

export const SESSION_DURATION_HOURS = 12;
export const SESSION_MAX_AGE_SECONDS = SESSION_DURATION_HOURS * 60 * 60; // 43,200 s (12 horas)
export const SESSION_MAX_AGE_MS = SESSION_MAX_AGE_SECONDS * 1000; // 43,200,000 ms

export const SESSION_WARNING_BEFORE_EXPIRY_MINUTES = 15;
export const SESSION_WARNING_BEFORE_EXPIRY_MS = SESSION_WARNING_BEFORE_EXPIRY_MINUTES * 60 * 1000; // 900,000 ms (15 min)

export const SESSION_START_COOKIE = 'amex_session_start';

export const AUTH_COOKIE_OPTIONS = {
  maxAge: SESSION_MAX_AGE_SECONDS,
  path: '/',
  sameSite: 'lax' as const,
  secure: process.env.NODE_ENV === 'production',
};

/**
 * Verifica si una marca de tiempo de sesión ha superado las 12 horas.
 */
export function isSessionExpired(
  sessionStartTime: number | string | null | undefined,
  nowMs = Date.now()
): boolean {
  if (!sessionStartTime) return false;
  const time = typeof sessionStartTime === 'string' ? Number(sessionStartTime) : sessionStartTime;
  if (isNaN(time) || time <= 0) return false;
  return nowMs - time > SESSION_MAX_AGE_MS;
}

/**
 * Calcula los milisegundos restantes de una sesión de 12 horas.
 */
export function getRemainingSessionMs(
  sessionStartTime: number | string | null | undefined,
  nowMs = Date.now()
): number {
  if (!sessionStartTime) return SESSION_MAX_AGE_MS;
  const time = typeof sessionStartTime === 'string' ? Number(sessionStartTime) : sessionStartTime;
  if (isNaN(time) || time <= 0) return SESSION_MAX_AGE_MS;
  const elapsed = nowMs - time;
  return Math.max(0, SESSION_MAX_AGE_MS - elapsed);
}

export interface SessionExpiryWarningState {
  isWarning: boolean;
  remainingMs: number;
  remainingMinutes: number;
}

/**
 * Evalúa si la sesión se encuentra dentro de la ventana de aviso previo
 * (últimos 15 minutos antes de cumplir las 12 horas).
 */
export function getSessionExpiryWarning(
  sessionStartTime: number | string | null | undefined,
  nowMs = Date.now()
): SessionExpiryWarningState {
  if (!sessionStartTime) {
    return {
      isWarning: false,
      remainingMs: SESSION_MAX_AGE_MS,
      remainingMinutes: SESSION_DURATION_HOURS * 60,
    };
  }
  const time = typeof sessionStartTime === 'string' ? Number(sessionStartTime) : sessionStartTime;
  if (isNaN(time) || time <= 0) {
    return {
      isWarning: false,
      remainingMs: SESSION_MAX_AGE_MS,
      remainingMinutes: SESSION_DURATION_HOURS * 60,
    };
  }

  const remainingMs = getRemainingSessionMs(time, nowMs);
  const isWarning = remainingMs > 0 && remainingMs <= SESSION_WARNING_BEFORE_EXPIRY_MS;
  const remainingMinutes = remainingMs > 0 ? Math.max(1, Math.ceil(remainingMs / 60_000)) : 0;

  return {
    isWarning,
    remainingMs,
    remainingMinutes,
  };
}

/**
 * Verifica si una sesión fue iniciada antes de la fecha en que se revocaron los permisos del usuario.
 */
export function isSessionRevoked(
  sessionStartTime: number | string | null | undefined,
  sessionRevokedAt: string | Date | null | undefined
): boolean {
  if (!sessionRevokedAt) return false;
  const revokedTime = new Date(sessionRevokedAt).getTime();
  if (isNaN(revokedTime) || revokedTime <= 0) return false;

  const startTime = sessionStartTime
    ? (typeof sessionStartTime === 'string' ? Number(sessionStartTime) : sessionStartTime)
    : 0;

  if (isNaN(startTime) || startTime <= 0) {
    return true;
  }

  return startTime < revokedTime;
}

