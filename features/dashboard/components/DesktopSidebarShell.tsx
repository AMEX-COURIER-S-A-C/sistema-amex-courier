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
  children: React.ReactNode;
  overlays?: React.ReactNode;
}

export const OPEN_HOVER_DELAY_MS = 65;
export const CLOSE_HOVER_DELAY_MS = 220;

export function hasBlockingModalOpen(): boolean {
  if (typeof document === 'undefined') return false;
  return (
    document.querySelector(
      '.modal-backdrop, .modal-overlay, .amex-modal-backdrop, .amex-sheet-backdrop, .amex-dialog-backdrop, .tib-modal-backdrop, .acta-modal-backdrop, [role="dialog"]'
    ) !== null
  );
}

/**
 * Aísla por completo el estado de hover/peek del sidebar de escritorio para evitar
 * re-renderizar `DashboardPage` y el módulo activo (`children`) al señalar la pestaña izquierda.
 */
export default function DesktopSidebarShell({
  activeTab,
  isSidebarCollapsed,
  setIsSidebarCollapsed,
  setActiveTab,
  currentUser,
  onLogout,
  children,
  overlays,
}: DesktopSidebarShellProps) {
  const [isDesktopSidebarPinned, setIsDesktopSidebarPinned] = useState(false);
  const [isDesktopSidebarPeeking, setIsDesktopSidebarPeeking] = useState(false);
  const openHoverTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const closeHoverTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearSidebarHoverTimers = useCallback(() => {
    if (openHoverTimerRef.current) {
      clearTimeout(openHoverTimerRef.current);
      openHoverTimerRef.current = null;
    }
    if (closeHoverTimerRef.current) {
      clearTimeout(closeHoverTimerRef.current);
      closeHoverTimerRef.current = null;
    }
  }, []);

  const handleDesktopEdgeTabEnter = useCallback(() => {
    if (typeof window === 'undefined' || window.innerWidth <= 768) return;
    if (isDesktopSidebarPinned || hasBlockingModalOpen()) return;
    if (closeHoverTimerRef.current) {
      clearTimeout(closeHoverTimerRef.current);
      closeHoverTimerRef.current = null;
    }
    if (!isDesktopSidebarPeeking && !openHoverTimerRef.current) {
      openHoverTimerRef.current = setTimeout(() => {
        openHoverTimerRef.current = null;
        if (!hasBlockingModalOpen()) {
          setIsDesktopSidebarPeeking(true);
        }
      }, OPEN_HOVER_DELAY_MS);
    }
  }, [isDesktopSidebarPinned, isDesktopSidebarPeeking]);

  const handleDesktopEdgeTabLeave = useCallback(() => {
    if (openHoverTimerRef.current) {
      clearTimeout(openHoverTimerRef.current);
      openHoverTimerRef.current = null;
    }
  }, []);

  const handleDesktopEdgeTabClick = useCallback(() => {
    if (typeof window === 'undefined' || window.innerWidth <= 768) return;
    clearSidebarHoverTimers();
    if (isDesktopSidebarPinned || hasBlockingModalOpen()) return;
    setIsDesktopSidebarPeeking((prev) => !prev);
  }, [clearSidebarHoverTimers, isDesktopSidebarPinned]);

  const handleDesktopSidebarEnter = useCallback(() => {
    if (typeof window === 'undefined' || window.innerWidth <= 768) return;
    if (closeHoverTimerRef.current) {
      clearTimeout(closeHoverTimerRef.current);
      closeHoverTimerRef.current = null;
    }
  }, []);

  const handleDesktopSidebarLeave = useCallback(() => {
    if (typeof window === 'undefined' || window.innerWidth <= 768) return;
    if (isDesktopSidebarPinned) return;
    if (openHoverTimerRef.current) {
      clearTimeout(openHoverTimerRef.current);
      openHoverTimerRef.current = null;
    }
    closeHoverTimerRef.current = setTimeout(() => {
      closeHoverTimerRef.current = null;
      setIsDesktopSidebarPeeking(false);
    }, CLOSE_HOVER_DELAY_MS);
  }, [isDesktopSidebarPinned]);

  const handleToggleDesktopPin = useCallback(() => {
    clearSidebarHoverTimers();
    setIsDesktopSidebarPinned((prev) => {
      const next = !prev;
      setIsDesktopSidebarPeeking(false);
      return next;
    });
  }, [clearSidebarHoverTimers]);

  const handleSelectTabFromSidebar = useCallback(
    (tab: string) => {
      setActiveTab(tab);
      if (!isDesktopSidebarPinned) {
        clearSidebarHoverTimers();
        setIsDesktopSidebarPeeking(false);
      }
    },
    [setActiveTab, isDesktopSidebarPinned, clearSidebarHoverTimers]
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

  const handleBackdropDismiss = useCallback(() => {
    clearSidebarHoverTimers();
    setIsDesktopSidebarPeeking(false);
  }, [clearSidebarHoverTimers]);

  useEffect(() => {
    return () => clearSidebarHoverTimers();
  }, [clearSidebarHoverTimers]);

  // Recalcular dimensiones (UniverJS/tablas) al fijar o desfijar la barra lateral en PC
  useEffect(() => {
    const timer = setTimeout(() => {
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event('resize'));
      }
    }, 240);
    return () => clearTimeout(timer);
  }, [isDesktopSidebarPinned]);

  // Atajo global Ctrl+B / Cmd+B para fijar y Escape para cerrar si está flotando
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (window.innerWidth <= 768) return;

      if (e.key === 'Escape' && isDesktopSidebarPeeking && !isDesktopSidebarPinned) {
        clearSidebarHoverTimers();
        setIsDesktopSidebarPeeking(false);
        return;
      }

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
  }, [
    handleToggleDesktopPin,
    isDesktopSidebarPeeking,
    isDesktopSidebarPinned,
    clearSidebarHoverTimers,
  ]);

  return (
    <div
      className={`app-layout-shell ${isDesktopSidebarPinned ? 'desktop-sidebar-pinned' : ''} ${isDesktopSidebarPeeking ? 'desktop-sidebar-peeking' : ''}`}
      style={{ animation: 'amexShellFadeIn 0.26s cubic-bezier(0.16, 1, 0.3, 1)' }}
    >
      <style>{`
        @keyframes amexShellFadeIn {
          from { opacity: 0; }
          to { opacity: 1; }
        }
      `}</style>

      {overlays}

      <HeaderBar
        currentUser={currentUser}
        activeTab={activeTab}
        isSidebarCollapsed={isSidebarCollapsed}
        onToggleSidebar={handleToggleMobileSidebar}
        onLogout={onLogout}
        onNavigateHome={handleNavigateHome}
        onNavigateToConfig={handleNavigateToConfig}
      />

      {/* Pestaña visual discreta en PC: permanece montada durante el peek para evitar cortes de hover */}
      {!isDesktopSidebarPinned && (
        <button
          type="button"
          className={`desktop-sidebar-edge-tab ${isDesktopSidebarPeeking ? 'is-peeking' : ''}`}
          onMouseEnter={handleDesktopEdgeTabEnter}
          onMouseLeave={handleDesktopEdgeTabLeave}
          onClick={handleDesktopEdgeTabClick}
          tabIndex={isDesktopSidebarPeeking ? -1 : 0}
          aria-hidden={isDesktopSidebarPeeking}
          title="Abrir menú de módulos (Ctrl+B para fijar)"
          aria-label="Abrir menú de módulos"
        >
          <span className="desktop-sidebar-edge-tab__grip" aria-hidden="true" />
          <i className="fa-solid fa-chevron-right desktop-sidebar-edge-tab__icon" aria-hidden="true" />
        </button>
      )}

      <div className="app-container">
        <Sidebar
          activeTab={activeTab}
          isSidebarCollapsed={isSidebarCollapsed}
          onSelectTab={handleSelectTabFromSidebar}
          onCloseSidebar={handleCloseMobileSidebar}
          currentUser={currentUser}
          isDesktopPinned={isDesktopSidebarPinned}
          onToggleDesktopPin={handleToggleDesktopPin}
          onDesktopMouseEnter={handleDesktopSidebarEnter}
          onDesktopMouseLeave={handleDesktopSidebarLeave}
        />

        {children}
      </div>

      {/* Velo oscuro GPU-only sobre el lado derecho cuando el sidebar flota en PC */}
      <div
        className="desktop-sidebar-backdrop"
        aria-hidden="true"
        onClick={handleBackdropDismiss}
      />

      {/* Backdrop para cerrar el menú lateral en móviles */}
      {!isSidebarCollapsed && (
        <div
          className="sidebar-backdrop"
          onClick={handleCloseMobileSidebar}
        />
      )}
    </div>
  );
}
