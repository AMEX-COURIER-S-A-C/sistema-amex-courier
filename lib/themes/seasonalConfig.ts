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

export const ACTIVE_LOGIN_THEME: LoginSeasonTheme = 'default';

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
  theme: LoginSeasonTheme = ACTIVE_LOGIN_THEME,
  colorMode: 'light' | 'dark' = 'light'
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

  if (colorMode === 'dark') {
    return {
      id: 'default',
      isChristmas: false,
      pageBackground: '#0f1115',
      curtainOverlayBackground: 'rgba(15, 17, 21, 0.96)',
      cardBackground: '#181b21',
      cardBorder: '1px solid rgba(255, 255, 255, 0.1)',
      cardTopHighlight: 'transparent',
      cardShadow: '0 20px 44px -10px rgba(0, 0, 0, 0.65), 0 0 0 1px rgba(255, 255, 255, 0.05)',
      badgeBackground: '#20242c',
      badgeBorder: '1px solid rgba(255, 255, 255, 0.1)',
      badgeColor: '#b8c0cc',
      badgeIcon: 'fa-solid fa-plane-departure',
      badgeText: 'ERP LOGÍSTICO • MIA ↔ LIM',
      logoBoxBackground: 'transparent',
      logoBoxBorder: 'none',
      logoDropShadow: 'none',
      portalLabelColor: '#5eb0ff',
      portalIcon: 'fa-solid fa-shield-halved',
      inputBackground: '#13161b',
      inputBorder: 'rgba(255, 255, 255, 0.14)',
      inputFocusBorder: '#0a84ff',
      inputFocusShadow: '0 0 0 2px rgba(10, 132, 255, 0.34)',
      accentLinkColor: '#5eb0ff',
      accentLinkHoverColor: '#8ac7ff',
      submitBtnBackground: '#0a84ff',
      submitBtnBorder: '1px solid #0a84ff',
      submitBtnShadow: 'none',
      submitBtnHoverShadow: '0 2px 10px rgba(10, 132, 255, 0.35)',
      submitBtnTextColor: '#ffffff',
      progressGradient: '#0a84ff',
      spinnerColor: '#0a84ff',
      logoutShieldColor: '#0a84ff',
    };
  }

  return {
    id: 'default',
    isChristmas: false,
    pageBackground: '#e6e2d8',
    curtainOverlayBackground: 'rgba(230, 226, 216, 0.96)',
    cardBackground: '#f7f4ee',
    cardBorder: '1px solid #d5cfc2',
    cardTopHighlight: 'transparent',
    cardShadow: '0 8px 24px -8px rgba(34, 31, 26, 0.12), 0 1px 2px rgba(34, 31, 26, 0.05)',
    badgeBackground: '#ece8df',
    badgeBorder: '1px solid #d5cfc2',
    badgeColor: '#4b453c',
    badgeIcon: 'fa-solid fa-plane-departure',
    badgeText: 'ERP LOGÍSTICO • MIA ↔ LIM',
    logoBoxBackground: 'transparent',
    logoBoxBorder: 'none',
    logoDropShadow: 'none',
    portalLabelColor: '#244b85',
    portalIcon: 'fa-solid fa-shield-halved',
    inputBackground: '#faf8f3',
    inputBorder: '#c2bba9',
    inputFocusBorder: '#244b85',
    inputFocusShadow: '0 0 0 2px rgba(36, 75, 133, 0.2)',
    accentLinkColor: '#244b85',
    accentLinkHoverColor: '#1c3c6b',
    submitBtnBackground: '#244b85',
    submitBtnBorder: '1px solid #244b85',
    submitBtnShadow: 'none',
    submitBtnHoverShadow: '0 2px 6px rgba(36, 75, 133, 0.28)',
    submitBtnTextColor: '#f7f4ee',
    progressGradient: '#244b85',
    spinnerColor: '#244b85',
    logoutShieldColor: '#244b85',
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
