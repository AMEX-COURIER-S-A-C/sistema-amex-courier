'use client';

import { useEffect } from 'react';
import { beginModuleSync } from './dataSyncBus';

/**
 * Ilumina la barra superior fina (`TopSyncBar`) cuando un módulo que ya tiene
 * datos visibles está ejecutando una re-sincronización silenciosa en segundo plano.
 */
export function useModuleBackgroundSync(isBackgroundSyncing: boolean): void {
  useEffect(() => {
    if (!isBackgroundSyncing) return;
    return beginModuleSync();
  }, [isBackgroundSyncing]);
}
