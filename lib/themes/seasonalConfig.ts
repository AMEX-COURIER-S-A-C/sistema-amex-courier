/**
 * ============================================================================
 * CONFIGURACIÓN MAESTRA DE TEMÁTICA POR TEMPORADA (LOGIN Y TRANSICIONES)
 * ============================================================================
 * Cambia `ACTIVE_LOGIN_THEME` entre:
 *  - 'christmas' : Escena invernal/navideña 60/120 FPS estilo Antigravity
 *                  (nieve física con acumulación real, aurora boreal tenue,
 *                   horizonte nevado y vuelo aéreo del trineo-avión AMEX)
 *  - 'default'   : Diseño corporativo clásico AMEX Courier (obsidiana, azul y dorado)
 *
 * NOTA: Esta temática solo se aplica en la pantalla de Login (/login) y en las
 * cortinas de transición (entrada y salida). El interior del sistema operativo
 * permanece 100% neutro para no distraer la operación diaria.
 */
export type LoginSeasonTheme = 'default' | 'christmas';

export const ACTIVE_LOGIN_THEME: LoginSeasonTheme = 'christmas';

export const SNOW_PREFERENCE_STORAGE_KEY = 'amex_login_snow_enabled';
export const REMEMBERED_EMAIL_STORAGE_KEY = 'amex_login_remembered_email';

export interface LoginThemeTokens {
  id: LoginSeasonTheme;
  isChristmas: boolean;
  pageBackground: string;
  curtainOverlayBackground: string;
  cardBackground: string;
  cardBorder: string;
  cardTopHighlight: string;
  cardShadow: string;
  badgeBackground: string;
  badgeBorder: string;
  badgeColor: string;
  badgeIcon: string;
  badgeText: string;
  logoBoxBackground: string;
  logoBoxBorder: string;
  logoDropShadow: string;
  portalLabelColor: string;
  portalIcon: string;
  inputBackground: string;
  inputBorder: string;
  inputFocusBorder: string;
  inputFocusShadow: string;
  accentLinkColor: string;
  accentLinkHoverColor: string;
  submitBtnBackground: string;
  submitBtnBorder: string;
  submitBtnShadow: string;
  submitBtnHoverShadow: string;
  submitBtnTextColor: string;
  progressGradient: string;
  spinnerColor: string;
  logoutShieldColor: string;
}

export function getLoginThemeTokens(
  theme: LoginSeasonTheme = ACTIVE_LOGIN_THEME
): LoginThemeTokens {
  if (theme === 'christmas') {
    return {
      id: 'christmas',
      isChristmas: true,
      pageBackground:
        'radial-gradient(ellipse 80% 45% at 50% 0%, rgba(56, 189, 248, 0.13) 0%, rgba(129, 140, 248, 0.05) 42%, transparent 72%), radial-gradient(circle at 82% 16%, rgba(245, 183, 49, 0.08) 0%, transparent 40%), linear-gradient(180deg, #040711 0%, #091326 48%, #070d1b 82%, #040711 100%)',
      curtainOverlayBackground:
        'linear-gradient(180deg, rgba(4, 7, 17, 0.94) 0%, rgba(9, 19, 38, 0.96) 55%, rgba(4, 7, 17, 0.96) 100%)',
      cardBackground:
        'linear-gradient(168deg, rgba(13, 21, 38, 0.94) 0%, rgba(9, 15, 28, 0.96) 55%, rgba(7, 12, 23, 0.97) 100%)',
      cardBorder: '1px solid rgba(186, 230, 253, 0.16)',
      cardTopHighlight:
        'linear-gradient(90deg, transparent 6%, rgba(224, 242, 254, 0.45) 30%, rgba(245, 183, 49, 0.35) 55%, rgba(224, 242, 254, 0.45) 75%, transparent 94%)',
      cardShadow:
        '0 32px 72px -18px rgba(0, 0, 0, 0.82), 0 0 0 1px rgba(56, 189, 248, 0.08), inset 0 1px 0 rgba(224, 242, 254, 0.14)',
      badgeBackground: 'rgba(56, 189, 248, 0.1)',
      badgeBorder: '1px solid rgba(125, 211, 252, 0.28)',
      badgeColor: '#bae6fd',
      badgeIcon: 'fa-regular fa-snowflake',
      badgeText: 'EDICIÓN INVIERNO • MIA ↔ LIM',
      logoBoxBackground:
        'linear-gradient(145deg, rgba(11, 18, 34, 0.95) 0%, rgba(6, 10, 20, 0.98) 100%)',
      logoBoxBorder: '1px solid rgba(245, 183, 49, 0.24)',
      logoDropShadow: 'drop-shadow(0 4px 16px rgba(245, 183, 49, 0.26))',
      portalLabelColor: '#7dd3fc',
      portalIcon: 'fa-solid fa-shield-halved',
      inputBackground: 'rgba(5, 9, 18, 0.82)',
      inputBorder: 'rgba(148, 163, 184, 0.2)',
      inputFocusBorder: '#7dd3fc',
      inputFocusShadow: '0 0 0 3px rgba(56, 189, 248, 0.18)',
      accentLinkColor: '#f5b731',
      accentLinkHoverColor: '#fde68a',
      submitBtnBackground:
        'linear-gradient(135deg, #0ea5e9 0%, #2563eb 56%, #1d4ed8 100%)',
      submitBtnBorder: '1px solid rgba(186, 230, 253, 0.34)',
      submitBtnShadow:
        '0 10px 24px -6px rgba(14, 165, 233, 0.48), inset 0 1px 0 rgba(255, 255, 255, 0.2)',
      submitBtnHoverShadow:
        '0 14px 30px -6px rgba(56, 189, 248, 0.58), 0 0 0 1px rgba(245, 183, 49, 0.35)',
      submitBtnTextColor: '#ffffff',
      progressGradient: 'linear-gradient(90deg, #38bdf8, #f5b731, #7dd3fc)',
      spinnerColor: '#7dd3fc',
      logoutShieldColor: '#7dd3fc',
    };
  }

  return {
    id: 'default',
    isChristmas: false,
    pageBackground:
      'radial-gradient(circle at 18% 18%, rgba(245, 158, 11, 0.08) 0%, transparent 45%), radial-gradient(circle at 82% 80%, rgba(37, 99, 235, 0.14) 0%, transparent 52%), linear-gradient(160deg, #060912 0%, #0d1527 55%, #070b15 100%)',
    curtainOverlayBackground:
      'linear-gradient(180deg, rgba(6, 9, 18, 0.94) 0%, rgba(13, 21, 39, 0.96) 100%)',
    cardBackground:
      'linear-gradient(168deg, rgba(15, 23, 42, 0.95) 0%, rgba(10, 15, 29, 0.97) 100%)',
    cardBorder: '1px solid rgba(255, 255, 255, 0.1)',
    cardTopHighlight:
      'linear-gradient(90deg, transparent 10%, rgba(245, 183, 49, 0.35) 50%, transparent 90%)',
    cardShadow:
      '0 30px 70px -15px rgba(0, 0, 0, 0.78), 0 0 0 1px rgba(245, 158, 11, 0.08)',
    badgeBackground: 'rgba(245, 158, 11, 0.11)',
    badgeBorder: '1px solid rgba(245, 158, 11, 0.3)',
    badgeColor: '#fbbf24',
    badgeIcon: 'fa-solid fa-plane-departure',
    badgeText: 'ERP LOGÍSTICO • MIA ↔ LIM',
    logoBoxBackground:
      'linear-gradient(145deg, rgba(11, 18, 34, 0.95) 0%, rgba(6, 10, 20, 0.98) 100%)',
    logoBoxBorder: '1px solid rgba(245, 158, 11, 0.24)',
    logoDropShadow: 'drop-shadow(0 4px 14px rgba(245, 158, 11, 0.22))',
    portalLabelColor: '#38bdf8',
    portalIcon: 'fa-solid fa-shield-halved',
    inputBackground: 'rgba(6, 10, 20, 0.84)',
    inputBorder: 'rgba(148, 163, 184, 0.18)',
    inputFocusBorder: '#f5b731',
    inputFocusShadow: '0 0 0 3px rgba(245, 183, 49, 0.16)',
    accentLinkColor: '#fbbf24',
    accentLinkHoverColor: '#fde68a',
    submitBtnBackground: 'linear-gradient(135deg, #2563eb 0%, #1d4ed8 100%)',
    submitBtnBorder: '1px solid rgba(56, 189, 248, 0.28)',
    submitBtnShadow: '0 10px 22px -6px rgba(37, 99, 235, 0.52)',
    submitBtnHoverShadow: '0 14px 28px -6px rgba(37, 99, 235, 0.65)',
    submitBtnTextColor: '#ffffff',
    progressGradient: 'linear-gradient(90deg, #2563eb, #f59e0b)',
    spinnerColor: '#f59e0b',
    logoutShieldColor: '#38bdf8',
  };
}

export function readSnowPreference(storage?: Pick<Storage, 'getItem'> | null): boolean {
  try {
    const store =
      storage !== undefined
        ? storage
        : typeof window !== 'undefined'
          ? window.localStorage
          : null;
    if (!store) return true;
    const raw = store.getItem(SNOW_PREFERENCE_STORAGE_KEY);
    if (raw === '0' || raw === 'false') return false;
    return true;
  } catch {
    return true;
  }
}

export function writeSnowPreference(
  enabled: boolean,
  storage?: Pick<Storage, 'setItem'> | null
): void {
  try {
    const store =
      storage !== undefined
        ? storage
        : typeof window !== 'undefined'
          ? window.localStorage
          : null;
    if (!store) return;
    store.setItem(SNOW_PREFERENCE_STORAGE_KEY, enabled ? '1' : '0');
  } catch {
    // Ignore storage errors (private mode / blocked storage)
  }
}

export function readRememberedEmail(storage?: Pick<Storage, 'getItem'> | null): string {
  try {
    const store =
      storage !== undefined
        ? storage
        : typeof window !== 'undefined'
          ? window.localStorage
          : null;
    if (!store) return '';
    const value = store.getItem(REMEMBERED_EMAIL_STORAGE_KEY);
    return typeof value === 'string' ? value.trim() : '';
  } catch {
    return '';
  }
}

export function writeRememberedEmail(
  email: string | null,
  storage?: Pick<Storage, 'setItem' | 'removeItem'> | null
): void {
  try {
    const store =
      storage !== undefined
        ? storage
        : typeof window !== 'undefined'
          ? window.localStorage
          : null;
    if (!store) return;
    const cleaned = email?.trim() ?? '';
    if (!cleaned) {
      store.removeItem(REMEMBERED_EMAIL_STORAGE_KEY);
    } else {
      store.setItem(REMEMBERED_EMAIL_STORAGE_KEY, cleaned);
    }
  } catch {
    // Ignore storage errors (private mode / blocked storage)
  }
}
