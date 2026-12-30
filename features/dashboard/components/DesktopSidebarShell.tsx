'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import HeaderBar from '@/components/HeaderBar';
import Sidebar from '@/components/Sidebar';
import { getFirstAvailableTab, type UserAccessContext } from '@/lib/navigation/registry';
import type { DashboardTabId } from '@/features/dashboard/hooks/useDashboardNavigation';
import { installIosVisualViewportGuard } from '@/lib/ui/iosViewportGuard';
import { useMobileOverlayLock } from '@/lib/ui/useMobileOverlayLock';

interface DesktopSidebarShellProps {
  activeTab: DashboardTabId;
  isSidebarCollapsed: boolean;
  setIsSidebarCollapsed: React.Dispatch<React.SetStateAction<boolean>>;
  setActiveTab: (tab: string) => void;
  currentUser: (UserAccessContext & { nombre?: string; rol?: string; email?: string; id?: string }) | null;
  onLogout: () => void;
  onOpenSearch?: () => void;
  children: React.ReactNode;
  overlays?: React.ReactNode;
}

export const OPEN_HOVER_DELAY_MS = 100;
export const CLOSE_HOVER_DELAY_MS = 200;

const SIDEBAR_PREF_KEY = 'amex_sidebar_expanded_v1';

/**
 * Shell corporativo de 2 modos en escritorio:
 * - Expandida compacta (232px) con las 4 secciones lógicas y códigos 01..19.
 * - Riel compacto (56px) con iconos + tooltips. Auto-colapsa en 02 Amex Excel.
 * Aísla el estado de navegación para no re-renderizar el módulo activo.
 */
export default function DesktopSidebarShell({
  activeTab,
  isSidebarCollapsed,
  setIsSidebarCollapsed,
  setActiveTab,
  currentUser,
  onLogout,
  onOpenSearch,
  children,
  overlays,
}: DesktopSidebarShellProps) {
  const [isDesktopSidebarPinned, setIsDesktopSidebarPinned] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    try {
      const saved = window.localStorage.getItem(SIDEBAR_PREF_KEY);
      if (saved === '0') return false;
      if (saved === '1') return true;
    } catch {
      // Ignore storage access errors
    }
    return true;
  });

  // Guardamos la preferencia real para restaurar al salir de 02 Amex Excel
  const userPinnedPrefRef = useRef<boolean>(isDesktopSidebarPinned);
  const [isDesktopSidebarPeeking, setIsDesktopSidebarPeeking] = useState(false);
  const openTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Evita que el riel se reabra de inmediato tras seleccionar un módulo o presionar Esc
  const suppressReopenRef = useRef(false);

  const clearHoverTimers = useCallback(() => {
    if (openTimerRef.current) {
      clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => clearHoverTimers();
  }, [clearHoverTimers]);

  // Auto-colapso inteligente a riel (56px) en vistas ultra-anchas como 02 Amex Excel
  useEffect(() => {
    if (typeof window === 'undefined' || window.innerWidth <= 768) return;
    if (activeTab === 'live-sheets') {
      setIsDesktopSidebarPinned(false);
    } else {
      setIsDesktopSidebarPinned(userPinnedPrefRef.current);
    }
  }, [activeTab]);

  // Cerrar vista flotante con Escape
  useEffect(() => {
    if (!isDesktopSidebarPeeking) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        clearHoverTimers();
        suppressReopenRef.current = true;
        setIsDesktopSidebarPeeking(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isDesktopSidebarPeeking, clearHoverTimers]);

  const schedulePeekOpen = useCallback(() => {
    if (typeof window === 'undefined' || window.innerWidth <= 768) return;
    if (isDesktopSidebarPinned) return;
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    if (suppressReopenRef.current || isDesktopSidebarPeeking || openTimerRef.current) return;
    openTimerRef.current = setTimeout(() => {
      openTimerRef.current = null;
      setIsDesktopSidebarPeeking(true);
    }, OPEN_HOVER_DELAY_MS);
  }, [isDesktopSidebarPinned, isDesktopSidebarPeeking]);

  const handleDesktopMenuEnter = useCallback(() => {
    schedulePeekOpen();
  }, [schedulePeekOpen]);

  // Despliega la vista flotante al pasar el cursor por cualquier icono del riel contraído
  const handleDesktopSidebarEnter = useCallback(() => {
    schedulePeekOpen();
  }, [schedulePeekOpen]);

  const handleDesktopHoverLeave = useCallback(() => {
    if (typeof window === 'undefined' || window.innerWidth <= 768) return;
    suppressReopenRef.current = false;
    if (openTimerRef.current) {
      clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
    if (!isDesktopSidebarPeeking) return;
    if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    closeTimerRef.current = setTimeout(() => {
      closeTimerRef.current = null;
      setIsDesktopSidebarPeeking(false);
    }, CLOSE_HOVER_DELAY_MS);
  }, [isDesktopSidebarPeeking]);

  const handleToggleDesktopPin = useCallback(() => {
    clearHoverTimers();
    suppressReopenRef.current = false;
    setIsDesktopSidebarPinned((prev) => {
      // Si estaba flotando (peek), el clic lo fija abierto
      const next = isDesktopSidebarPeeking ? true : !prev;
      if (activeTab !== 'live-sheets') {
        userPinnedPrefRef.current = next;
        try {
          window.localStorage.setItem(SIDEBAR_PREF_KEY, next ? '1' : '0');
        } catch {
          // Ignore storage errors
        }
      }
      return next;
    });
    setIsDesktopSidebarPeeking(false);
  }, [activeTab, isDesktopSidebarPeeking, clearHoverTimers]);

  const handleSelectTabFromSidebar = useCallback(
    (tab: string) => {
      clearHoverTimers();
      suppressReopenRef.current = true;
      setIsDesktopSidebarPeeking(false);
      setActiveTab(tab);
      if (typeof window !== 'undefined' && window.innerWidth <= 768) {
        setIsSidebarCollapsed(true);
      }
    },
    [setActiveTab, setIsSidebarCollapsed, clearHoverTimers]
  );

  const handleToggleMobileSidebar = useCallback(() => {
    setIsSidebarCollapsed((prev) => !prev);
  }, [setIsSidebarCollapsed]);

  const handleCloseMobileSidebar = useCallback(() => {
    setIsSidebarCollapsed(true);
  }, [setIsSidebarCollapsed]);

  const [isMobileViewport, setIsMobileViewport] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    installIosVisualViewportGuard();
    const updateViewport = () => setIsMobileViewport(window.innerWidth <= 768);
    updateViewport();
    window.addEventListener('resize', updateViewport);
    return () => window.removeEventListener('resize', updateViewport);
  }, []);

  useMobileOverlayLock(!isSidebarCollapsed && isMobileViewport, {
    onEscape: handleCloseMobileSidebar,
  });

  const handleNavigateHome = useCallback(() => {
    setActiveTab((getFirstAvailableTab(currentUser) || 'dashboard') as DashboardTabId);
  }, [currentUser, setActiveTab]);

  const handleNavigateToConfig = useCallback(() => {
    setActiveTab('configuracion');
  }, [setActiveTab]);

  // Recalcular dimensiones (UniverJS / tablas) al alternar riel/expandida
  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event('resize'));
      }
    }, 180);
    return () => window.clearTimeout(timer);
  }, [isDesktopSidebarPinned]);

  // Atajo global Ctrl+B / Cmd+B para alternar barra lateral expandida / riel
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (window.innerWidth <= 768) return;
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
      if (e.key.toLowerCase() !== 'b') return;

      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      const isEditable =
        tag === 'input' ||
        tag === 'textarea' ||
        tag === 'select' ||
        Boolean(target?.isContentEditable) ||
        Boolean(target?.closest?.('.univer-container, [data-univer], canvas'));
      if (isEditable) return;

      e.preventDefault();
      handleToggleDesktopPin();
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleToggleDesktopPin]);

  return (
    <div
      className={`app-layout-shell ${isDesktopSidebarPinned ? 'desktop-sidebar-pinned' : 'desktop-sidebar-rail'} ${isDesktopSidebarPeeking ? 'desktop-sidebar-peeking' : ''}`}
    >
      {overlays}

      <HeaderBar
        currentUser={currentUser}
        activeTab={activeTab}
        isSidebarCollapsed={isSidebarCollapsed}
        onToggleSidebar={handleToggleMobileSidebar}
        onLogout={onLogout}
        onNavigateHome={handleNavigateHome}
        onNavigateToConfig={handleNavigateToConfig}
        onOpenSearch={onOpenSearch}
        isDesktopPinned={isDesktopSidebarPinned}
        isDesktopPeeking={isDesktopSidebarPeeking}
        onDesktopMenuEnter={handleDesktopMenuEnter}
        onDesktopMenuLeave={handleDesktopHoverLeave}
        onDesktopMenuClick={handleToggleDesktopPin}
      />

      <div className="app-container">
        <Sidebar
          activeTab={activeTab}
          isSidebarCollapsed={isSidebarCollapsed}
          onSelectTab={handleSelectTabFromSidebar}
          onCloseSidebar={handleCloseMobileSidebar}
          currentUser={currentUser}
          isDesktopPinned={isDesktopSidebarPinned}
          isDesktopPeeking={isDesktopSidebarPeeking}
          onToggleDesktopPin={handleToggleDesktopPin}
          onDesktopMouseEnter={handleDesktopSidebarEnter}
          onDesktopMouseLeave={handleDesktopHoverLeave}
        />

        {children}
      </div>

      {/* Backdrop móvil */}
      {!isSidebarCollapsed && isMobileViewport && (
        <div
          className="sidebar-backdrop"
          onClick={handleCloseMobileSidebar}
        />
      )}
    </div>
  );
}
