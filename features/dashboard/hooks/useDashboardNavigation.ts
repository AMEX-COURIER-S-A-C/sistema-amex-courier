'use client';

import { useCallback, useEffect, useState } from 'react';
import { migrateLegacyHash, pathToTab, tabToPath } from '@/lib/navigation/routes';
import { emitAppTabChanged } from '@/lib/sync/dataSyncBus';
import { readVersionedStorage, writeVersionedStorage } from '@/lib/storage/versionedStorage';
import { z } from 'zod';

export const VALID_DASHBOARD_TABS = [
  'dashboard',
  'live-sheets',
  'mm-lince',
  'mm-inventory',
  'fico-cobros',
  'cobros-diario',
  'cobros-armar-planilla',
  'directorio-clientes',
  'clientes-360',
  'mobile-scanner',
  'scanner-slotting',
  'scanner-lookup',
  'scanner-delivery',
  'scanner-relocate',
  'scanner-masivo',
  'dni-matrix',
  'rotulos-a4',
  'boletas-shalom',
  'formato-entrega',
  'invoices-usa',
  'invoices',
  'info-amex',
  'completar-inventario',
  'auditoria',
  'admin-usuarios',
  'despacho-rutas',
  'manifiestos-tib',
  'configuracion',
  'herramientas'
] as const;

export type DashboardTabId = (typeof VALID_DASHBOARD_TABS)[number];

export const ACTIVE_TAB_STORAGE_CONFIG = {
  key: 'amex_active_tab',
  version: 1,
  schema: z.enum(VALID_DASHBOARD_TABS),
};

function isDashboardTab(value: string | null | undefined): value is DashboardTabId {
  return Boolean(value && VALID_DASHBOARD_TABS.includes(value as DashboardTabId));
}

/**
 * Centraliza la navegación del shell operativo:
 * URL limpia, compatibilidad con hashes antiguos, pestaña persistida y menú móvil.
 */
export function useDashboardNavigation() {
  const [activeTab, setActiveTabState] = useState<DashboardTabId>('dashboard');
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    try {
      const legacyPath = migrateLegacyHash(window.location.hash);
      if (legacyPath) {
        window.history.replaceState(null, '', legacyPath);
      }

      const { tab: pathTab } = pathToTab(window.location.pathname);
      const savedTab = readVersionedStorage<DashboardTabId | null>(
        {
          key: ACTIVE_TAB_STORAGE_CONFIG.key,
          version: ACTIVE_TAB_STORAGE_CONFIG.version,
          schema: ACTIVE_TAB_STORAGE_CONFIG.schema.nullable(),
        },
        null
      );
      const initialTab =
        isDashboardTab(pathTab) && window.location.pathname !== '/'
          ? pathTab
          : isDashboardTab(savedTab)
            ? savedTab
            : 'dashboard';

      setActiveTabState(initialTab);

      const targetPath = tabToPath(initialTab);
      if (window.location.pathname === '/' || window.location.pathname !== targetPath) {
        if (!window.location.pathname.startsWith('/amex-excel/d/')) {
          window.history.replaceState(null, '', targetPath);
        }
      }

      const handlePopState = () => {
        const { tab: currentTab } = pathToTab(window.location.pathname);
        if (!isDashboardTab(currentTab)) return;

        setActiveTabState(currentTab);
        emitAppTabChanged(currentTab);
        writeVersionedStorage(ACTIVE_TAB_STORAGE_CONFIG, currentTab);
      };

      window.addEventListener('popstate', handlePopState);
      return () => window.removeEventListener('popstate', handlePopState);
    } catch (error) {
      console.warn('Error sincronizando la navegación del dashboard:', error);
    }
  }, []);

  useEffect(() => {
    const handleResize = () => {
      setIsSidebarCollapsed(window.innerWidth <= 768);
    };

    handleResize();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const setActiveTab = useCallback((tab: string) => {
    if (!isDashboardTab(tab)) return;

    setActiveTabState(tab);
    emitAppTabChanged(tab);
    try {
      writeVersionedStorage(ACTIVE_TAB_STORAGE_CONFIG, tab);
      const cleanPath = tabToPath(tab);
      if (window.location.pathname !== cleanPath) {
        window.history.pushState(null, '', cleanPath);
      }
    } catch (error) {
      console.warn('Error guardando la pestaña activa:', error);
    }

    if (window.innerWidth <= 768) {
      setIsSidebarCollapsed(true);
    }
  }, []);

  return {
    activeTab,
    isSidebarCollapsed,
    setActiveTab,
    setIsSidebarCollapsed
  };
}
