'use client';

import { useEffect, useRef } from 'react';
import { supabase } from '@/lib/supabase/client';
import {
  formatModuleName,
  startActivityTracker,
  trackModuleView,
} from '@/lib/audit/activityTracker';

export const LIVE_PRESENCE_CHANNEL = 'amex_live_presence_360';

export interface OnlineOperatorPresence {
  userId: string;
  nombre: string;
  email: string;
  rol: string;
  modulo: string;
  tabId: string;
  onlineSince: string;
  lastUpdatedAt: string;
  dispositivo: string;
}

function getBrowserDeviceShort(): string {
  if (typeof navigator === 'undefined') return 'Web';
  const ua = navigator.userAgent || '';
  const isMobile = /Android|iPhone|iPad|Mobile/i.test(ua);
  const os = /Windows/i.test(ua)
    ? 'Windows'
    : /Android/i.test(ua)
      ? 'Android'
      : /iPhone|iPad/i.test(ua)
        ? 'iOS'
        : /Mac OS/i.test(ua)
          ? 'macOS'
          : 'Web';
  const browser = /Edg\//i.test(ua)
    ? 'Edge'
    : /Chrome\//i.test(ua)
      ? 'Chrome'
      : /Safari\//i.test(ua)
        ? 'Safari'
        : 'Web';
  return `${browser} • ${os}${isMobile ? ' (Móvil)' : ''}`;
}

/**
 * Hook global de telemetría 0 ms + Presencia en Vivo vía Supabase Realtime (0 escrituras en Postgres por latido).
 */
export function useGlobalActivityAndPresence(
  currentUser: {
    id?: string;
    email?: string;
    nombre?: string;
    rol?: string;
  } | null,
  activeTab: string
) {
  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const onlineSinceRef = useRef<string>(new Date().toISOString());

  // 1. Arrancar cola asíncrona de actividad y medidor de tiempo activo real
  useEffect(() => {
    if (!currentUser?.id && !currentUser?.email) return;
    return startActivityTracker(activeTab);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUser?.id, currentUser?.email]);

  // 2. Registrar cambios de módulo con debounce limpio
  useEffect(() => {
    if (!currentUser?.id && !currentUser?.email) return;
    trackModuleView(activeTab);
  }, [activeTab, currentUser?.id, currentUser?.email]);

  // 3. Presencia en tiempo real (Radar en Vivo en 14.1)
  useEffect(() => {
    if (!currentUser?.email) return;

    const userKey = currentUser.id || currentUser.email;
    const channel = supabase.channel(LIVE_PRESENCE_CHANNEL, {
      config: { presence: { key: userKey } },
    });
    channelRef.current = channel;

    const payload: OnlineOperatorPresence = {
      userId: userKey,
      nombre: currentUser.nombre || currentUser.email || 'Operador AMEX',
      email: currentUser.email,
      rol: currentUser.rol || 'Operador',
      modulo: formatModuleName(activeTab),
      tabId: activeTab,
      onlineSince: onlineSinceRef.current,
      lastUpdatedAt: new Date().toISOString(),
      dispositivo: getBrowserDeviceShort(),
    };

    channel.subscribe(async (status) => {
      if (status === 'SUBSCRIBED') {
        await channel.track(payload).catch(() => {});
      }
    });

    return () => {
      channelRef.current = null;
      void supabase.removeChannel(channel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUser?.id, currentUser?.email, currentUser?.nombre, currentUser?.rol]);

  // Actualizar presencia al cambiar de módulo sin recrear el socket
  useEffect(() => {
    const channel = channelRef.current;
    if (!channel || !currentUser?.email) return;
    void channel
      .track({
        userId: currentUser.id || currentUser.email,
        nombre: currentUser.nombre || currentUser.email,
        email: currentUser.email,
        rol: currentUser.rol || 'Operador',
        modulo: formatModuleName(activeTab),
        tabId: activeTab,
        onlineSince: onlineSinceRef.current,
        lastUpdatedAt: new Date().toISOString(),
        dispositivo: getBrowserDeviceShort(),
      } satisfies OnlineOperatorPresence)
      .catch(() => {});
  }, [activeTab, currentUser]);
}
