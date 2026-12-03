'use client';

import { useEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';

const CLIENT_BUILD_ID = (process.env.NEXT_PUBLIC_BUILD_ID || '').trim();
const CHECK_INTERVAL_MS = 3 * 60 * 1000; // 3 minutos
const MIN_CHECK_GAP_MS = 60 * 1000; // Throttle mínimo entre checks al enfocar
const IDLE_AUTO_RELOAD_MS = 10 * 60 * 1000; // Si volvió tras >10 min inactivo, recargar automáticamente
const RELOAD_GUARD_KEY = 'amex_last_reloaded_build_id';

function isBusyOperationActive(): boolean {
  if (typeof window === 'undefined') return false;
  const win = window as unknown as {
    __AMEX_AI_EXTRACTION_ACTIVE__?: boolean;
    __AMEX_EXPORT_ACTIVE__?: boolean;
  };
  return Boolean(win.__AMEX_AI_EXTRACTION_ACTIVE__ || win.__AMEX_EXPORT_ACTIVE__);
}

function triggerSafeReload(targetBuildId: string): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (window.sessionStorage.getItem(RELOAD_GUARD_KEY) === targetBuildId) {
      return false;
    }
    window.sessionStorage.setItem(RELOAD_GUARD_KEY, targetBuildId);
  } catch {
    // Continuar si sessionStorage no está disponible
  }
  window.location.reload();
  return true;
}

export default function VersionGuard() {
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [remoteBuildId, setRemoteBuildId] = useState<string | null>(null);
  const lastCheckAtRef = useRef<number>(0);
  const hiddenSinceRef = useRef<number | null>(null);
  const inFlightRef = useRef<boolean>(false);

  useEffect(() => {
    if (!CLIENT_BUILD_ID || CLIENT_BUILD_ID === 'dev') return;

    let cancelled = false;

    const checkVersion = async (allowAutoReload: boolean) => {
      if (cancelled || inFlightRef.current) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;

      const now = Date.now();
      if (now - lastCheckAtRef.current < MIN_CHECK_GAP_MS) return;

      inFlightRef.current = true;
      lastCheckAtRef.current = now;

      try {
        // Archivo estático servido desde Vercel CDN (0 invocaciones de función, 0 Fast Origin Transfer)
        const res = await fetch('/version.json', {
          method: 'GET',
          cache: 'no-store',
          credentials: 'omit',
        });
        if (!res.ok) return;

        const data = (await res.json().catch(() => null)) as { buildId?: unknown } | null;
        const latestBuildId = typeof data?.buildId === 'string' ? data.buildId.trim() : '';
        if (!latestBuildId || latestBuildId === 'dev' || latestBuildId === CLIENT_BUILD_ID) {
          return;
        }

        if (cancelled) return;

        if (allowAutoReload && !isBusyOperationActive()) {
          const reloaded = triggerSafeReload(latestBuildId);
          if (reloaded) return;
        }

        setRemoteBuildId(latestBuildId);
        setUpdateAvailable(true);
      } catch {
        // Fallo silencioso ante cortes temporales de red
      } finally {
        inFlightRef.current = false;
      }
    };

    const intervalId = window.setInterval(() => {
      void checkVersion(false);
    }, CHECK_INTERVAL_MS);

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        hiddenSinceRef.current = Date.now();
        return;
      }
      const hiddenDuration =
        hiddenSinceRef.current !== null ? Date.now() - hiddenSinceRef.current : 0;
      hiddenSinceRef.current = null;
      const shouldAutoReload = hiddenDuration >= IDLE_AUTO_RELOAD_MS;
      void checkVersion(shouldAutoReload);
    };

    const handleFocus = () => {
      void checkVersion(false);
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('focus', handleFocus);

    // Primera verificación diferida para no competir con la hidratación inicial
    const initialTimer = window.setTimeout(() => {
      void checkVersion(false);
    }, 15_000);

    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
      window.clearTimeout(initialTimer);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('focus', handleFocus);
    };
  }, []);

  if (!updateAvailable) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 right-4 z-[99998] flex max-w-sm items-center gap-3 rounded-xl border border-sky-400/40 bg-slate-950/95 px-4 py-3 text-slate-100 shadow-2xl backdrop-blur-md"
    >
      <div className="flex-1 text-xs leading-snug">
        <p className="font-semibold text-sky-300">Nueva versión disponible</p>
        <p className="mt-0.5 text-slate-300">
          Recarga la página para cargar la última actualización del sistema.
        </p>
      </div>
      <button
        type="button"
        onClick={() => {
          if (remoteBuildId) {
            triggerSafeReload(remoteBuildId);
          } else {
            window.location.reload();
          }
        }}
        className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-sky-500 px-3 py-1.5 text-xs font-semibold text-slate-950 transition hover:bg-sky-400"
      >
        <RefreshCw size={13} />
        Actualizar
      </button>
    </div>
  );
}
