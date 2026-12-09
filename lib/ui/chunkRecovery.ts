const CHUNK_RECOVERY_AT_KEY = 'amex_chunk_recovery_at';
export const CHUNK_RECOVERY_COOLDOWN_MS = 30_000;
export const CACHE_BUST_PARAM = '_amex_v';

const CHUNK_ERROR_PATTERNS = [
  /ChunkLoadError/i,
  /Loading chunk [\w./-]+ failed/i,
  /Loading CSS chunk [\w./-]+ failed/i,
  /Failed to fetch dynamically imported module/i,
  /Importing a module script failed/i,
  /error loading dynamically imported module/i,
];

/**
 * Construye una URL con cache-buster limpio (eliminando `previewUpdate`) para garantizar
 * que el navegador solicite el HTML/JS más reciente al servidor al recargar.
 */
export function buildCacheBustedReloadUrl(currentHref: string, targetBuildId?: string | null): string {
  const url = new URL(currentHref);
  url.searchParams.delete('previewUpdate');
  const token = (targetBuildId || '').replace(/^dpl_/i, '').slice(0, 12) || String(Date.now());
  url.searchParams.set(CACHE_BUST_PARAM, `${token}-${Date.now().toString(36)}`);
  return url.toString();
}

export function isChunkLoadError(error: unknown): boolean {
  if (!error) return false;

  if (typeof error === 'string') {
    return CHUNK_ERROR_PATTERNS.some((pattern) => pattern.test(error));
  }

  if (typeof error === 'object') {
    const errObj = error as { name?: unknown; message?: unknown; cause?: unknown };
    const name = typeof errObj.name === 'string' ? errObj.name : '';
    const message = typeof errObj.message === 'string' ? errObj.message : '';
    const combined = `${name} ${message}`.trim();
    if (combined && CHUNK_ERROR_PATTERNS.some((pattern) => pattern.test(combined))) {
      return true;
    }
    if (errObj.cause) {
      return isChunkLoadError(errObj.cause);
    }
  }

  return false;
}

export function canAttemptChunkRecovery(nowMs = Date.now()): boolean {
  if (typeof window === 'undefined') return false;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return false;
  }

  try {
    const rawLast = window.sessionStorage.getItem(CHUNK_RECOVERY_AT_KEY);
    if (rawLast) {
      const lastMs = Number(rawLast);
      if (Number.isFinite(lastMs) && nowMs - lastMs < CHUNK_RECOVERY_COOLDOWN_MS) {
        return false;
      }
    }
    return true;
  } catch {
    return true;
  }
}

export function attemptChunkErrorRecovery(
  error: unknown,
  targetBuildId?: string | null
): boolean {
  if (!isChunkLoadError(error) || !canAttemptChunkRecovery()) {
    return false;
  }

  try {
    window.sessionStorage.setItem(CHUNK_RECOVERY_AT_KEY, String(Date.now()));
  } catch {
    // Continuar aunque sessionStorage esté restringido
  }

  try {
    const nextUrl = buildCacheBustedReloadUrl(window.location.href, targetBuildId);
    window.location.replace(nextUrl);
  } catch {
    window.location.reload();
  }
  return true;
}
