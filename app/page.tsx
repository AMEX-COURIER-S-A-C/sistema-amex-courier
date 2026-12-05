'use client';

import React, { useState, useCallback, useEffect, useRef } from 'react';
import {
  Paquete
} from '@/types';
import dynamic from 'next/dynamic';
import HeaderBar from '@/components/HeaderBar';
import Sidebar from '@/components/Sidebar';
import { NewClientFormData } from '@/components/modals/NewClientModal';
import { NewPkgFormData } from '@/components/modals/NewPackageModal';
import { useDashboardNavigation, DashboardTabId } from '@/features/dashboard/hooks/useDashboardNavigation';
import { useDashboardData } from '@/features/dashboard/hooks/useDashboardData';
import { useDashboardActions } from '@/features/dashboard/hooks/useDashboardActions';
import { useDashboardSession } from '@/features/dashboard/hooks/useDashboardSession';
import DashboardTabContent from '@/features/dashboard/components/DashboardTabContent';
import { EMPTY_CLIENT_FORM, EMPTY_PKG_FORM } from '@/features/dashboard/data/default-forms';
import { hasModuleAccess, getFirstAvailableTab } from '@/lib/navigation/registry';
import { getLoginThemeTokens } from '@/lib/themes/seasonalConfig';
import { AuthTransitionCurtain } from '@/components/themes/AuthTransitionCurtain';

const NewClientModal = dynamic(() => import('@/components/modals/NewClientModal'), { ssr: false });
const NewPackageModal = dynamic(() => import('@/components/modals/NewPackageModal'), { ssr: false });
const ThermalLabelModal = dynamic(() => import('@/components/modals/ThermalLabelModal'), { ssr: false });
const PdfViewerModal = dynamic(() => import('@/components/modals/PdfViewerModal'), { ssr: false });

export default function DashboardPage() {
  const loginTheme = getLoginThemeTokens();
  const {
    activeTab,
    isSidebarCollapsed,
    setActiveTab,
    setIsSidebarCollapsed
  } = useDashboardNavigation();

  // Modo escritorio (PC >= 769px): oculto por defecto al cargar, se abre flotando solo al pasar por la pestaña visual o fijar con Pin / Ctrl+B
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

  const hasBlockingModalOpen = useCallback(() => {
    if (typeof document === 'undefined') return false;
    return (
      document.querySelector(
        '.modal-backdrop, .modal-overlay, .tib-modal-backdrop, .acta-modal-backdrop, [role="dialog"]'
      ) !== null
    );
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
      }, 80);
    }
  }, [isDesktopSidebarPinned, isDesktopSidebarPeeking, hasBlockingModalOpen]);

  const handleDesktopEdgeTabLeave = useCallback(() => {
    if (openHoverTimerRef.current) {
      clearTimeout(openHoverTimerRef.current);
      openHoverTimerRef.current = null;
    }
  }, []);

  const handleDesktopEdgeTabClick = useCallback(() => {
    if (typeof window === 'undefined' || window.innerWidth <= 768) return;
    clearSidebarHoverTimers();
    if (isDesktopSidebarPinned) return;
    if (hasBlockingModalOpen()) return;
    setIsDesktopSidebarPeeking((prev) => !prev);
  }, [clearSidebarHoverTimers, isDesktopSidebarPinned, hasBlockingModalOpen]);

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
    }, 240);
  }, [isDesktopSidebarPinned]);

  const handleToggleDesktopPin = useCallback(() => {
    clearSidebarHoverTimers();
    setIsDesktopSidebarPinned((prev) => {
      const next = !prev;
      setIsDesktopSidebarPeeking(false);
      return next;
    });
  }, [clearSidebarHoverTimers]);

  const handleSelectTabFromSidebar = useCallback((tab: string) => {
    setActiveTab(tab);
    if (!isDesktopSidebarPinned) {
      clearSidebarHoverTimers();
      setIsDesktopSidebarPeeking(false);
    }
  }, [setActiveTab, isDesktopSidebarPinned, clearSidebarHoverTimers]);

  useEffect(() => {
    return () => clearSidebarHoverTimers();
  }, [clearSidebarHoverTimers]);

  // Atajo global Ctrl+B / Cmd+B en escritorio para fijar o auto-ocultar la barra lateral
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

  const [targetCliente360, setTargetCliente360] = useState<string | undefined>(undefined);
  const [targetClienteCobros, setTargetClienteCobros] = useState<string | undefined>(undefined);

  const handleNavigateToClientes360 = useCallback((clienteNombre?: string) => {
    setTargetCliente360(clienteNombre);
    setActiveTab('directorio-clientes');
  }, [setActiveTab]);

  const handleNavigateToCobros = useCallback((clienteNombre?: string) => {
    setTargetClienteCobros(clienteNombre);
    setActiveTab('fico-cobros');
  }, [setActiveTab]);

  const { currentUser, isLoadingSession, isLoggingOut, logout: handleLogout } = useDashboardSession();

  // Redirección reactiva: Si el usuario entra a una pestaña no permitida, llevarlo al primer módulo autorizado
  useEffect(() => {
    if (!currentUser || isLoadingSession || isLoggingOut) return;
    if (!hasModuleAccess(currentUser, activeTab)) {
      const fallbackTab = getFirstAvailableTab(currentUser);
      if (fallbackTab && fallbackTab !== activeTab) {
        setActiveTab(fallbackTab as DashboardTabId);
      }
    }
  }, [currentUser, isLoadingSession, isLoggingOut, activeTab, setActiveTab]);

  const mainContentRef = useRef<HTMLElement | null>(null);

  // Reset de scroll nativo al cambiar de pestaña
  useEffect(() => {
    if (mainContentRef.current) {
      mainContentRef.current.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, [activeTab]);

  const {
    clientes,
    paquetes,
    entregas,
    cobros,
    scannedLogs,
    setClientes,
    setPaquetes,
    setScannedLogs,
    fetchSupabaseData,
    isLoadingInitialData,
    isGlobalRefreshing
  } = useDashboardData(currentUser);

  // Recalcular dimensiones (UniverJS/tablas) al fijar o desfijar la barra lateral en PC
  useEffect(() => {
    const timer = setTimeout(() => {
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event('resize'));
      }
    }, 240);
    return () => clearTimeout(timer);
  }, [isDesktopSidebarPinned]);
  const [selectedPdfUrl, setSelectedPdfUrl] = useState<string | null>(null);
  const [selectedThermalPkg, setSelectedThermalPkg] = useState<Paquete | null>(null);
  const [isNewClientModalOpen, setIsNewClientModalOpen] = useState(false);
  const [isNewPkgModalOpen, setIsNewPkgModalOpen] = useState(false);

  const [newClientForm, setNewClientForm] = useState<NewClientFormData>(EMPTY_CLIENT_FORM);
  const [newPkgForm, setNewPkgForm] = useState<NewPkgFormData>(EMPTY_PKG_FORM);

  const dashboardActions = useDashboardActions({
    newClientForm,
    newPkgForm,
    currentUser,
    setClientes,
    setPaquetes,
    setScannedLogs,
    setNewClientForm,
    setNewPkgForm,
    setIsNewClientModalOpen,
    setIsNewPkgModalOpen,
    emptyClientForm: EMPTY_CLIENT_FORM,
    emptyPkgForm: EMPTY_PKG_FORM
  });

  const {
    handleUpdatePackage,
    handleDeletePackage,
    handleAssignPackageLocation,
    handleSaveClient,
    handleSavePackage,
    openNewClientModal,
    openNewPkgModal,
    handleScanCode
  } = dashboardActions;

  const isTabAllowed = currentUser ? hasModuleAccess(currentUser, activeTab) : false;
  const fallbackAllowedTab = currentUser ? getFirstAvailableTab(currentUser) : null;
  const isRedirectingInitialTab = Boolean(
    currentUser && !isTabAllowed && fallbackAllowedTab && fallbackAllowedTab !== activeTab
  );

  if (isLoadingSession || isRedirectingInitialTab || (!currentUser && !isLoggingOut)) {
    return <AuthTransitionCurtain variant="entering" theme={loginTheme} />;
  }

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

      {isLoggingOut && <AuthTransitionCurtain variant="leaving" theme={loginTheme} />}

      <HeaderBar
        currentUser={currentUser}
        activeTab={activeTab}
        isSidebarCollapsed={isSidebarCollapsed}
        onToggleSidebar={() => setIsSidebarCollapsed(!isSidebarCollapsed)}
        onLogout={handleLogout}
        onNavigateHome={() => setActiveTab((getFirstAvailableTab(currentUser) || 'dashboard') as DashboardTabId)}
        onNavigateToConfig={() => setActiveTab('configuracion')}
      />

      {/* Pestaña visual discreta en PC (solo activa al pasar el cursor por ella o hacer clic) */}
      {!isDesktopSidebarPinned && !isDesktopSidebarPeeking && (
        <button
          type="button"
          className="desktop-sidebar-edge-tab"
          onMouseEnter={handleDesktopEdgeTabEnter}
          onMouseLeave={handleDesktopEdgeTabLeave}
          onClick={handleDesktopEdgeTabClick}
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
          onCloseSidebar={() => setIsSidebarCollapsed(true)}
          currentUser={currentUser}
          isDesktopPinned={isDesktopSidebarPinned}
          onToggleDesktopPin={handleToggleDesktopPin}
          onDesktopMouseEnter={handleDesktopSidebarEnter}
          onDesktopMouseLeave={handleDesktopSidebarLeave}
        />

        <main
          ref={mainContentRef}
          className={`main-content tab-${activeTab} ${['dni-matrix', 'rotulos-a4', 'boletas-shalom', 'invoices-usa', 'invoices'].includes(activeTab) ? 'dark-tab-mode' : ''} ${activeTab === 'live-sheets' ? 'live-sheets-mode' : ''} ${activeTab === 'dni-matrix' ? 'dni-matrix-mode' : ''} ${activeTab === 'rotulos-a4' ? 'rotulos-mode' : ''} ${activeTab === 'boletas-shalom' ? 'boletas-shalom-mode' : ''} ${activeTab === 'fico-cobros' || activeTab.startsWith('cobros-') ? 'cobros-mode' : ''}`}>
          {!isTabAllowed ? (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', minHeight: '60vh', textAlign: 'center', padding: '32px' }}>
              <div style={{ width: 64, height: 64, borderRadius: 18, background: 'rgba(239, 68, 68, 0.15)', border: '1.5px solid rgba(239, 68, 68, 0.35)', display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: 20 }}>
                <i className="fa-solid fa-lock" style={{ fontSize: 28, color: '#f87171' }} />
              </div>
              <h2 style={{ fontSize: 20, fontWeight: 900, color: '#f8fafc', marginBottom: 8 }}>Acceso Restringido</h2>
              <p style={{ fontSize: 13, color: '#94a3b8', maxWidth: 440, marginBottom: 24, lineHeight: 1.5 }}>
                Tu usuario actual (<strong>{currentUser?.nombre}</strong> — Rol: <strong>{currentUser?.rol || 'Sin Rol'}</strong>) no cuenta con permisos asignados para visualizar este módulo.
              </p>
              <button
                onClick={() => setActiveTab(getFirstAvailableTab(currentUser) as DashboardTabId)}
                style={{ padding: '10px 22px', borderRadius: 10, background: 'linear-gradient(135deg, #2563eb, #1d4ed8)', color: '#fff', border: 'none', fontWeight: 700, fontSize: 13, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 8, boxShadow: '0 4px 12px rgba(37, 99, 235, 0.3)' }}
              >
                <i className="fa-solid fa-arrow-left" /> Ir a mi módulo principal
              </button>
            </div>
          ) : (
            <DashboardTabContent
              activeTab={activeTab}
              isLoadingInitialData={isLoadingInitialData}
              isGlobalRefreshing={isGlobalRefreshing}
              paquetes={paquetes}
              clientes={clientes}
              entregas={entregas}
              cobros={cobros}
              scannedLogs={scannedLogs}
              currentUser={currentUser}
              targetCliente360={targetCliente360}
              targetClienteCobros={targetClienteCobros}
              onNavigateTab={setActiveTab}
              onNewPackage={openNewPkgModal}
              onPrintLabel={setSelectedThermalPkg}
              onViewPdf={setSelectedPdfUrl}
              onRefreshData={fetchSupabaseData}
              onUpdatePackage={handleUpdatePackage}
              onDeletePackage={handleDeletePackage}
              onNavigateToClientes360={handleNavigateToClientes360}
              onNavigateToCobros={handleNavigateToCobros}
              onOpenNewClientModal={openNewClientModal}
              onConfirmScan={handleScanCode}
              onSlotPackage={handleAssignPackageLocation}
              onUpdateLogs={setScannedLogs}
            />
          )}
        </main>
      </div>



      {/* Velo borroso cristal esmerilado sobre el lado derecho cuando el sidebar flota en PC */}
      <div
        className="desktop-sidebar-backdrop"
        aria-hidden="true"
        onClick={() => {
          clearSidebarHoverTimers();
          setIsDesktopSidebarPeeking(false);
        }}
      />

      {/* Backdrop para cerrar el menú lateral en móviles */}
      {!isSidebarCollapsed && (
        <div
          className="sidebar-backdrop"
          onClick={() => setIsSidebarCollapsed(true)}
        />
      )}

      {isNewClientModalOpen && (
        <NewClientModal
          form={newClientForm}
          onChange={setNewClientForm}
          onSave={handleSaveClient}
          onClose={() => setIsNewClientModalOpen(false)}
        />
      )}

      {isNewPkgModalOpen && (
        <NewPackageModal
          form={newPkgForm}
          clientes={clientes}
          onChange={setNewPkgForm}
          onSave={handleSavePackage}
          onClose={() => setIsNewPkgModalOpen(false)}
          isWarehouseMode={activeTab === 'mm-lince' || activeTab === 'mm-inventory'}
        />
      )}

      {selectedThermalPkg && (
        <ThermalLabelModal pkg={selectedThermalPkg} onClose={() => setSelectedThermalPkg(null)} />
      )}

      {selectedPdfUrl && (
        <PdfViewerModal url={selectedPdfUrl} onClose={() => setSelectedPdfUrl(null)} />
      )}
    </div>
  );
}
