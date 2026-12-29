'use client';

export interface AmexHistoryState {
  amexNav?: boolean;
  amexFromParent?: boolean;
  [key: string]: unknown;
}

function getCurrentRelativeUrl(): string {
  if (typeof window === 'undefined') return '';
  return `${window.location.pathname}${window.location.search}${window.location.hash}`;
}

function normalizeRelativeUrl(url: string): string {
  if (typeof window === 'undefined') return url;
  try {
    const parsed = new URL(url, window.location.origin);
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return url;
  }
}

export function readHistoryState(): AmexHistoryState | null {
  if (typeof window === 'undefined') return null;
  const raw = window.history.state;
  if (!raw || typeof raw !== 'object') return null;
  return raw as AmexHistoryState;
}

/**
 * Empuja una nueva entrada al historial solo si la URL relativa realmente cambió,
 * evitando entradas duplicadas al hacer doble clic o re-sincronizar efectos.
 */
export function pushAppUrl(url: string, state: AmexHistoryState = {}): boolean {
  if (typeof window === 'undefined') return false;
  const nextRelative = normalizeRelativeUrl(url);
  if (getCurrentRelativeUrl() === nextRelative) {
    return false;
  }
  const mergedState: AmexHistoryState = {
    amexNav: true,
    ...state,
  };
  window.history.pushState(mergedState, '', nextRelative);
  return true;
}

/**
 * Actualiza la URL actual sin agregar una nueva entrada al historial.
 */
export function replaceAppUrl(url: string, state?: AmexHistoryState): void {
  if (typeof window === 'undefined') return;
  const nextRelative = normalizeRelativeUrl(url);
  const existing = readHistoryState();
  const mergedState: AmexHistoryState = {
    ...(existing || {}),
    ...(state || {}),
  };
  window.history.replaceState(mergedState, '', nextRelative);
}

/**
 * Navega hacia atrás usando el historial real si se abrió desde dentro de la app
 * (`amexFromParent === true`). Si el usuario llegó por enlace directo o pestaña
 * nueva, reemplaza la URL hacia `fallbackUrl` para no expulsarlo del sistema.
 */
export function navigateBackOrFallback(fallbackUrl: string): 'back' | 'replace' {
  if (typeof window === 'undefined') return 'replace';
  const state = readHistoryState();
  if (state?.amexFromParent === true && window.history.length > 1) {
    window.history.back();
    return 'back';
  }
  replaceAppUrl(fallbackUrl, { amexNav: true, amexFromParent: false });
  return 'replace';
}

/**
 * Lee un query param restringiéndolo a una lista blanca de valores válidos.
 */
export function readSearchParam<T extends string>(
  search: string,
  key: string,
  allowedValues: readonly T[],
  fallback: T
): T {
  try {
    const params = new URLSearchParams(search);
    const raw = params.get(key);
    if (raw && (allowedValues as readonly string[]).includes(raw)) {
      return raw as T;
    }
  } catch {
    // Ignorar query string malformado
  }
  return fallback;
}

/**
 * Construye una URL relativa preservando los demás query params y omitiendo
 * `key` cuando su valor coincide con `defaultValue` para mantener URLs limpias.
 */
export function buildUrlWithSearchParam(
  pathname: string,
  currentSearch: string,
  key: string,
  value: string | null | undefined,
  defaultValue?: string
): string {
  const params = new URLSearchParams(currentSearch);
  if (!value || (defaultValue !== undefined && value === defaultValue)) {
    params.delete(key);
  } else {
    params.set(key, value);
  }
  const qs = params.toString();
  return `${pathname}${qs ? `?${qs}` : ''}`;
}
