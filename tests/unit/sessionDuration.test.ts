import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  SESSION_MAX_AGE_SECONDS,
  SESSION_MAX_AGE_MS,
  SESSION_START_COOKIE,
  isSessionExpired,
  getRemainingSessionMs,
  isSessionRevoked,
} from '@/lib/auth/constants';
import {
  SIGNED_OUT_GRACE_MS,
  TOKEN_REFRESH_SETTLE_MS,
  buildLogoutRedirectUrl,
  canFastUnlockWithFallbackUser,
} from '@/features/dashboard/hooks/useDashboardSession';

describe('Autenticación y Sesión — Límite de 8 horas de inicio de sesión', () => {
  it('la duración máxima de sesión debe estar configurada exactamente en 8 horas (28,800 segundos)', () => {
    expect(SESSION_MAX_AGE_SECONDS).toBe(8 * 60 * 60);
    expect(SESSION_MAX_AGE_SECONDS).toBe(28800);
    expect(SESSION_MAX_AGE_MS).toBe(28800000);
    expect(SESSION_START_COOKIE).toBe('amex_session_start');
  });

  it('isSessionExpired debe retornar false para una sesión recién iniciada', () => {
    const now = Date.now();
    expect(isSessionExpired(now)).toBe(false);
    expect(isSessionExpired(String(now))).toBe(false);
  });

  it('isSessionExpired debe retornar false para una sesión de 7 horas y 59 minutos', () => {
    const sevenHoursFiftyNineMinAgo = Date.now() - (7 * 3600 + 59 * 60) * 1000;
    expect(isSessionExpired(sevenHoursFiftyNineMinAgo)).toBe(false);
  });

  it('isSessionExpired debe retornar true para una sesión que superó las 8 horas (8 horas y 1 segundo)', () => {
    const eightHoursAndOneSecondAgo = Date.now() - (8 * 3600 + 1) * 1000;
    expect(isSessionExpired(eightHoursAndOneSecondAgo)).toBe(true);
    expect(isSessionExpired(String(eightHoursAndOneSecondAgo))).toBe(true);
  });

  it('isSessionExpired debe retornar true para una sesión antigua de 24 horas', () => {
    const yesterday = Date.now() - 24 * 3600 * 1000;
    expect(isSessionExpired(yesterday)).toBe(true);
  });

  it('isSessionExpired debe ser resiliente ante valores nulos o vacíos', () => {
    expect(isSessionExpired(null)).toBe(false);
    expect(isSessionExpired(undefined)).toBe(false);
    expect(isSessionExpired('')).toBe(false);
  });

  it('getRemainingSessionMs debe calcular correctamente el tiempo restante y truncar a 0 si expiró', () => {
    const now = Date.now();
    const remaining = getRemainingSessionMs(now);
    expect(remaining).toBeGreaterThan(SESSION_MAX_AGE_MS - 1000);
    expect(remaining).toBeLessThanOrEqual(SESSION_MAX_AGE_MS);

    // Si pasaron 9 horas, el restante debe ser 0
    const nineHoursAgo = Date.now() - 9 * 3600 * 1000;
    expect(getRemainingSessionMs(nineHoursAgo)).toBe(0);
  });
});

describe('Autenticación y Sesión — Revocación y reinicio inmediato de sesión al modificar permisos', () => {
  it('isSessionRevoked debe retornar false cuando el usuario no tiene fecha de revocación', () => {
    expect(isSessionRevoked(Date.now(), null)).toBe(false);
    expect(isSessionRevoked(Date.now(), undefined)).toBe(false);
    expect(isSessionRevoked(Date.now(), '')).toBe(false);
  });

  it('isSessionRevoked debe retornar true cuando la sesión inició antes del momento en que se guardaron los cambios', () => {
    const sessionStart = 1000000;
    const revokedAt = new Date(1005000).toISOString(); // 5 segundos después
    expect(isSessionRevoked(sessionStart, revokedAt)).toBe(true);
    expect(isSessionRevoked(String(sessionStart), revokedAt)).toBe(true);
  });

  it('isSessionRevoked debe retornar false cuando el usuario inicia sesión nuevamente tras la modificación', () => {
    const revokedAt = new Date(1005000).toISOString();
    const newSessionStart = 1010000; // 5 segundos después de la revocación
    expect(isSessionRevoked(newSessionStart, revokedAt)).toBe(false);
    expect(isSessionRevoked(String(newSessionStart), revokedAt)).toBe(false);
  });

  it('isSessionRevoked debe retornar true si no existe marca de inicio pero sí hay revocación registrada', () => {
    const revokedAt = new Date().toISOString();
    expect(isSessionRevoked(null, revokedAt)).toBe(true);
    expect(isSessionRevoked(undefined, revokedAt)).toBe(true);
    expect(isSessionRevoked(0, revokedAt)).toBe(true);
  });
});

describe('Autenticación y Sesión — Endurecimiento SIGNED_OUT, anti-carrera de refresh y preservación de módulo', () => {
  it('mantiene ventana de gracia de 1.5s para SIGNED_OUT y settle de 400ms para TOKEN_REFRESHED', () => {
    expect(SIGNED_OUT_GRACE_MS).toBe(1500);
    expect(TOKEN_REFRESH_SETTLE_MS).toBe(400);
  });

  it('preserva next=/matriz-dni en cierres involuntarios y lo omite en logout manual o cuenta desactivada', () => {
    expect(buildLogoutRedirectUrl(undefined, '/matriz-dni')).toBe('/login?logout=1');
    expect(buildLogoutRedirectUrl('session-expired', '/matriz-dni')).toBe(
      '/login?error=session-expired&next=%2Fmatriz-dni'
    );
    expect(buildLogoutRedirectUrl('permissions-updated', '/matriz-dni')).toBe(
      '/login?error=permissions-updated&next=%2Fmatriz-dni'
    );
    expect(buildLogoutRedirectUrl('unauthenticated', '/matriz-dni')).toBe(
      '/login?next=%2Fmatriz-dni'
    );
    expect(buildLogoutRedirectUrl('account-disabled', '/matriz-dni')).toBe(
      '/login?error=account-disabled'
    );
    expect(buildLogoutRedirectUrl('unauthenticated', '/login')).toBe('/login');
    expect(buildLogoutRedirectUrl('session-expired', '/')).toBe('/login?error=session-expired');
  });

  it('evita doble refresco entre proxy.ts y /api/auth/me usando getClaims() primero', () => {
    const root = process.cwd();
    const proxySrc = readFileSync(path.join(root, 'proxy.ts'), 'utf8');
    const meRouteSrc = readFileSync(path.join(root, 'app/api/auth/me/route.ts'), 'utf8');
    const sessionHookSrc = readFileSync(
      path.join(root, 'features/dashboard/hooks/useDashboardSession.ts'),
      'utf8'
    );

    expect(proxySrc).toContain("pathname === '/api/auth/me'");
    expect(meRouteSrc).toContain('supabase.auth.getClaims()');
    expect(sessionHookSrc).toContain('SIGNED_OUT_GRACE_MS');
    expect(sessionHookSrc).toContain('LOCAL_SESSION_PREFLIGHT_TIMEOUT_MS');
  });

  it('impide fast-unlock con permisos vacíos en usuarios no admin (evita falso Acceso Restringido)', () => {
    expect(
      canFastUnlockWithFallbackUser({
        nombre: 'Eliana',
        email: 'elianagutierrezmelgarejo@gmail.com',
        rol: 'Asistente de Gerencia',
        permisos: {},
        isAdmin: false,
      })
    ).toBe(false);

    expect(
      canFastUnlockWithFallbackUser({
        nombre: 'Eliana',
        email: 'elianagutierrezmelgarejo@gmail.com',
        rol: 'Asistente de Gerencia',
        permisos: { dashboard: true, dni_matrix: true },
        isAdmin: false,
      })
    ).toBe(true);

    expect(
      canFastUnlockWithFallbackUser({
        nombre: 'Superadmin',
        email: 'sistemaamexcourier@gmail.com',
        rol: 'Administrador',
        permisos: {},
        isAdmin: true,
      })
    ).toBe(true);
  });
});

