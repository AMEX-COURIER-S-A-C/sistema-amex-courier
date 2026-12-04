'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw, Sparkles, X } from 'lucide-react';
import './version-guard.css';

const CLIENT_BUILD_ID = (process.env.NEXT_PUBLIC_BUILD_ID || '').trim();
const CHECK_INTERVAL_MS = 3 * 60 * 1000; // 3 minutos
const MIN_CHECK_GAP_MS = 60 * 1000; // Throttle mínimo entre checks al enfocar
const IDLE_AUTO_RELOAD_MS = 10 * 60 * 1000; // Recarga silenciosa al volver tras >10 min inactivo
const SNOOZE_DURATION_MS = 15 * 60 * 1000; // "Más tarde" contrae a chip discreto por 15 min
const RELOAD_GUARD_KEY = 'amex_last_reloaded_build_id';
const BROADCAST_CHANNEL_NAME = 'amex_version_guard_v1';

type VersionBroadcastMessage =
  | { type: 'UPDATE_AVAILABLE'; buildId: string; builtAt?: string }
  | { type: 'SNOOZE'; until: number };

interface VersionPayload {
  buildId?: unknown;
  builtAt?: unknown;
}

/**
 * Formatea la fecha/hora de despliegue en un sello corto y legible (ej. "04 dic · 17:20").
 */
export function formatReleaseStamp(builtAt?: string | null, fallbackBuildId?: string | null): string {
  if (builtAt) {
    const parsed = new Date(builtAt);
    if (!Number.isNaN(parsed.getTime())) {
      try {
        const dayMonth = new Intl.DateTimeFormat('es-PE', {
          day: '2-digit',
          month: 'short',
        })
          .format(parsed)
          .replace('.', '');
        const time = new Intl.DateTimeFormat('es-PE', {
          hour: '2-digit',
          minute: '2-digit',
          hour12: false,
        }).format(parsed);
        return `${dayMonth} · ${time}`;
      } catch {
        // Fallback si Intl no está disponible
      }
    }
  }

  if (fallbackBuildId && fallbackBuildId !== 'dev') {
    const clean = fallbackBuildId.replace(/^dpl_/i, '').slice(0, 7);
    return clean ? `#${clean}` : '';
  }

  return '';
}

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
  const [isMinimized, setIsMinimized] = useState(false);
  const [isReloading, setIsReloading] = useState(false);
  const [isPreviewMode, setIsPreviewMode] = useState(false);
  const [remoteBuildId, setRemoteBuildId] = useState<string | null>(null);
  const [remoteBuiltAt, setRemoteBuiltAt] = useState<string | null>(null);

  const lastCheckAtRef = useRef<number>(0);
  const hiddenSinceRef = useRef<number | null>(null);
  const inFlightRef = useRef<boolean>(false);
  const snoozeTimerRef = useRef<number | null>(null);
  const channelRef = useRef<BroadcastChannel | null>(null);

  const clearSnoozeTimer = useCallback(() => {
    if (snoozeTimerRef.current !== null && typeof window !== 'undefined') {
      window.clearTimeout(snoozeTimerRef.current);
      snoozeTimerRef.current = null;
    }
  }, []);

  const scheduleReExpand = useCallback(
    (delayMs: number) => {
      clearSnoozeTimer();
      if (typeof window === 'undefined') return;
      snoozeTimerRef.current = window.setTimeout(() => {
        setIsMinimized(false);
        snoozeTimerRef.current = null;
      }, Math.max(1_000, delayMs));
    },
    [clearSnoozeTimer]
  );

  const handleSnooze = useCallback(() => {
    setIsMinimized(true);
    const until = Date.now() + SNOOZE_DURATION_MS;
    scheduleReExpand(SNOOZE_DURATION_MS);
    try {
      channelRef.current?.postMessage({ type: 'SNOOZE', until } satisfies VersionBroadcastMessage);
    } catch {
      // Silencioso si BroadcastChannel no está soportado
    }
  }, [scheduleReExpand]);

  const handleExpandFromPill = useCallback(() => {
    clearSnoozeTimer();
    setIsMinimized(false);
  }, [clearSnoozeTimer]);

  const handleReloadNow = useCallback(() => {
    if (isReloading) return;
    setIsReloading(true);

    if (isPreviewMode) {
      window.setTimeout(() => {
        setIsReloading(false);
        setUpdateAvailable(false);
        setIsPreviewMode(false);
        setIsMinimized(false);
      }, 900);
      return;
    }

    if (remoteBuildId) {
      const reloaded = triggerSafeReload(remoteBuildId);
      if (!reloaded) {
        window.location.reload();
      }
    } else {
      window.location.reload();
    }
  }, [isPreviewMode, isReloading, remoteBuildId]);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    // 1. Modo vista previa (?previewUpdate=1 o window.__AMEX_PREVIEW_UPDATE__())
    const openPreview = () => {
      clearSnoozeTimer();
      setIsPreviewMode(true);
      setIsMinimized(false);
      setIsReloading(false);
      setRemoteBuildId('dpl_preview_amex');
      setRemoteBuiltAt(new Date().toISOString());
      setUpdateAvailable(true);
    };

    const params = new URLSearchParams(window.location.search);
    if (params.get('previewUpdate') === '1') {
      openPreview();
    }

    const win = window as unknown as { __AMEX_PREVIEW_UPDATE__?: () => void };
    win.__AMEX_PREVIEW_UPDATE__ = openPreview;

    // 2. Sincronización multi-pestaña vía BroadcastChannel
    let bc: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        bc = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
        channelRef.current = bc;
        bc.onmessage = (event: MessageEvent<VersionBroadcastMessage>) => {
          const msg = event.data;
          if (!msg || typeof msg !== 'object') return;
          if (msg.type === 'UPDATE_AVAILABLE' && msg.buildId && msg.buildId !== CLIENT_BUILD_ID) {
            setRemoteBuildId(msg.buildId);
            if (msg.builtAt) setRemoteBuiltAt(msg.builtAt);
            setUpdateAvailable(true);
          } else if (msg.type === 'SNOOZE' && typeof msg.until === 'number') {
            const remaining = msg.until - Date.now();
            if (remaining > 1_000) {
              setIsMinimized(true);
              scheduleReExpand(remaining);
            }
          }
        };
      } catch {
        bc = null;
      }
    }

    if (!CLIENT_BUILD_ID || CLIENT_BUILD_ID === 'dev') {
      return () => {
        delete win.__AMEX_PREVIEW_UPDATE__;
        clearSnoozeTimer();
        bc?.close();
        channelRef.current = null;
      };
    }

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

        const data = (await res.json().catch(() => null)) as VersionPayload | null;
        const latestBuildId = typeof data?.buildId === 'string' ? data.buildId.trim() : '';
        const latestBuiltAt = typeof data?.builtAt === 'string' ? data.builtAt.trim() : undefined;

        if (!latestBuildId || latestBuildId === 'dev' || latestBuildId === CLIENT_BUILD_ID) {
          return;
        }

        if (cancelled) return;

        if (allowAutoReload && !isBusyOperationActive()) {
          const reloaded = triggerSafeReload(latestBuildId);
          if (reloaded) return;
        }

        setRemoteBuildId(latestBuildId);
        if (latestBuiltAt) setRemoteBuiltAt(latestBuiltAt);
        setUpdateAvailable(true);

        try {
          bc?.postMessage({
            type: 'UPDATE_AVAILABLE',
            buildId: latestBuildId,
            builtAt: latestBuiltAt,
          } satisfies VersionBroadcastMessage);
        } catch {
          // Silencioso
        }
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

    const initialTimer = window.setTimeout(() => {
      void checkVersion(false);
    }, 15_000);

    return () => {
      cancelled = true;
      delete win.__AMEX_PREVIEW_UPDATE__;
      clearSnoozeTimer();
      window.clearInterval(intervalId);
      window.clearTimeout(initialTimer);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('focus', handleFocus);
      bc?.close();
      channelRef.current = null;
    };
  }, [clearSnoozeTimer, scheduleReExpand]);

  if (!updateAvailable) return null;

  const releaseStamp = formatReleaseStamp(remoteBuiltAt, remoteBuildId);

  return (
    <div className="amex-vg-anchor" role="status" aria-live="polite" aria-atomic="true">
      {isMinimized ? (
        <div className="amex-vg-pill">
          <button
            type="button"
            className="amex-vg-pill-expand"
            onClick={handleExpandFromPill}
            title="Ver detalles de la actualización"
          >
            <span className="amex-vg-dot" aria-hidden="true" />
            <span>Actualización lista</span>
          </button>
          <button
            type="button"
            className="amex-vg-pill-reload"
            onClick={handleReloadNow}
            disabled={isReloading}
            title="Actualizar ahora"
            aria-label="Actualizar ahora"
          >
            <RefreshCw size={13} className={isReloading ? 'amex-vg-spin' : undefined} />
          </button>
        </div>
      ) : (
        <div className="amex-vg-card">
          <div className="amex-vg-header">
            <div className="amex-vg-icon-wrap" aria-hidden="true">
              <Sparkles size={18} />
            </div>

            <div className="amex-vg-heading">
              <div className="amex-vg-meta-row">
                <span className="amex-vg-live-badge">
                  <span className="amex-vg-dot" aria-hidden="true" />
                  Actualización disponible
                </span>
                {releaseStamp ? <span className="amex-vg-stamp">{releaseStamp}</span> : null}
              </div>
              <p className="amex-vg-title">Nueva versión de Sistema AMEX</p>
            </div>

            <button
              type="button"
              className="amex-vg-close"
              onClick={handleSnooze}
              title="Minimizar por 15 minutos"
              aria-label="Minimizar anuncio"
            >
              <X size={15} />
            </button>
          </div>

          <p className="amex-vg-desc">
            Hay mejoras de rendimiento y sincronización listas. Actualiza para trabajar con la última versión.
          </p>

          <div className="amex-vg-actions">
            <button
              type="button"
              className="amex-vg-btn-primary"
              onClick={handleReloadNow}
              disabled={isReloading}
            >
              <RefreshCw size={14} className={isReloading ? 'amex-vg-spin' : undefined} />
              <span>{isReloading ? 'Actualizando...' : 'Actualizar ahora'}</span>
            </button>
            <button
              type="button"
              className="amex-vg-btn-secondary"
              onClick={handleSnooze}
              disabled={isReloading}
            >
              Más tarde
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
