'use client';

import React, { useEffect, useState } from 'react';
import {
  getActiveModuleSyncCount,
  subscribeModuleSyncStatus,
} from '@/lib/sync/dataSyncBus';

export interface TopSyncBarProps {
  /** True cuando el estado global (Delta Sync / refresco) está sincronizando en segundo plano. */
  isSyncing: boolean;
}

/**
 * Barra de progreso ultra fina (2.5px) fija bajo `.sap-header` que confirma visualmente
 * una re-sincronización silenciosa sin bloquear ni borrar los datos visibles en pantalla.
 */
export default function TopSyncBar({ isSyncing }: TopSyncBarProps) {
  const [moduleSyncing, setModuleSyncing] = useState(
    () => getActiveModuleSyncCount() > 0
  );

  useEffect(() => {
    return subscribeModuleSyncStatus(setModuleSyncing);
  }, []);

  const active = isSyncing || moduleSyncing;
  if (!active) return null;

  return (
    <div
      className="amex-top-sync-bar"
      role="status"
      aria-live="polite"
      aria-label="Sincronizando datos en segundo plano"
    >
      <div className="amex-top-sync-bar__track" />
    </div>
  );
}
