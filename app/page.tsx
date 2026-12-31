'use client';

import AppIcon from '@/components/ui/AppIcon';
import React, { useState, useCallback, useEffect, useRef } from 'react';
import {
  Paquete
} from '@/types';
import dynamic from 'next/dynamic';
import { NewClientFormData } from '@/components/modals/NewClientModal';
import { NewPkgFormData } from '@/components/modals/NewPackageModal';
import { useDashboardNavigation, DashboardTabId } from '@/features/dashboard/hooks/useDashboardNavigation';
import { useDashboardData } from '@/features/dashboard/hooks/useDashboardData';
import { useDashboardActions } from '@/features/dashboard/hooks/useDashboardActions';
import { useDashboardSession } from '@/features/dashboard/hooks/useDashboardSession';
import DashboardTabContent from '@/features/dashboard/components/DashboardTabContent';
import DesktopSidebarShell from '@/features/dashboard/components/DesktopSidebarShell';
import { EMPTY_CLIENT_FORM, EMPTY_PKG_FORM } from '@/features/dashboard/data/default-forms';
import { hasModuleAccess, getFirstAvailableTab } from '@/lib/navigation/registry';
import { getLoginThemeTokens } from '@/lib/themes/seasonalConfig';
import { AuthTransitionCurtain } from '@/components/themes/AuthTransitionCurtain';
import TopSyncBar from '@/components/ui/TopSyncBar';
import SessionExpiryBanner from '@/components/ui/SessionExpiryBanner';
import { useGlobalActivityAndPresence } from '@/features/auditoria/hooks/useGlobalActivityAndPresence';
import { useTheme } from '@/components/providers/ThemeProvider';

const NewClientModal = dynamic(() => import('@/components/modals/NewClientModal'), { ssr: false });
const NewPackageModal = dynamic(() => import('@/components/modals/NewPackageModal'), { ssr: false });
const ThermalLabelModal = dynamic(() => import('@/components/modals/ThermalLabelModal'), { ssr: false });
const PdfViewerModal = dynamic(() => import('@/components/modals/PdfViewerModal'), { ssr: false });
const CommandPalette = dynamic(() => import('@/components/CommandPalette'), { ssr: false });

export default function DashboardPage() {
  const { isDark } = useTheme();
  const loginTheme = getLoginThemeTokens(undefined, isDark ? 'dark' : 'light');
  const {
    activeTab,
    isSidebarCollapsed,
    setActiveTab,
    setIsSidebarCollapsed
  } = useDashboardNavigation();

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

  const {
    currentUser,
    isLoadingSession,
    isLoggingOut,
    logout: handleLogout,
    refreshSession,
    sessionExpiryWarning,
  } = useDashboardSession();

  // Telemetría asíncrona 0 ms + Presencia en Vivo (Radar 14.1)
  useGlobalActivityAndPresence(
    currentUser
      ? {
          id: currentUser.id,
          email: currentUser.email,
          nombre: currentUser.nombre,
          rol: currentUser.rol,
        }
      : null,
    activeTab
  );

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
  } = useDashboardData(currentUser, activeTab);

  const [selectedPdfUrl, setSelectedPdfUrl] = useState<string | null>(null);
  const [selectedThermalPkg, setSelectedThermalPkg] = useState<Paquete | null>(null);
  const [isNewClientModalOpen, setIsNewClientModalOpen] = useState(false);
  const [isNewPkgModalOpen, setIsNewPkgModalOpen] = useState(false);
  const [isCommandPaletteOpen, setIsCommandPaletteOpen] = useState(false);

  const openCommandPalette = useCallback(() => {
    setIsCommandPaletteOpen(true);
  }, []);

  const closeCommandPalette = useCallback(() => {
    setIsCommandPaletteOpen(false);
  }, []);

  // Atajo global Ctrl+K / Cmd+K para búsqueda rápida (ignora UniverJS/canvas)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
      if (e.key.toLowerCase() !== 'k') return;
      const target = e.target as HTMLElement | null;
      if (target?.closest?.('.univer-container, [data-univer]')) return;
      e.preventDefault();
      setIsCommandPaletteOpen((prev) => !prev);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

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
    handleBatchUpdatePackages,
    handleDeletePackage,
    handleBatchDeletePackages,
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
    <DesktopSidebarShell
      activeTab={activeTab}
      isSidebarCollapsed={isSidebarCollapsed}
      setIsSidebarCollapsed={setIsSidebarCollapsed}
      setActiveTab={setActiveTab}
      currentUser={currentUser}
      onLogout={handleLogout}
      onOpenSearch={openCommandPalette}
      overlays={
        <>
          <TopSyncBar isSyncing={isGlobalRefreshing && !isLoadingInitialData} />
          <SessionExpiryBanner
            visible={sessionExpiryWarning.visible}
            remainingMinutes={sessionExpiryWarning.remainingMinutes}
            onDismiss={sessionExpiryWarning.dismiss}
            onReloginNow={() => void handleLogout('session-expired')}
          />
          {isLoggingOut && <AuthTransitionCurtain variant="leaving" theme={loginTheme} />}

          {isCommandPaletteOpen && (
            <CommandPalette
              isOpen={isCommandPaletteOpen}
              onClose={closeCommandPalette}
              currentUser={currentUser}
              onNavigateTab={setActiveTab}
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
        </>
      }
    >
      <main
        ref={mainContentRef}
        className={`main-content tab-${activeTab} ${activeTab === 'live-sheets' ? 'live-sheets-mode' : ''} ${activeTab === 'dni-matrix' ? 'dni-matrix-mode' : ''} ${activeTab === 'rotulos-a4' ? 'rotulos-mode' : ''} ${activeTab === 'boletas-shalom' ? 'boletas-shalom-mode' : ''} ${activeTab === 'fico-cobros' || activeTab.startsWith('cobros-') ? 'cobros-mode' : ''}`}
      >
        {!isTabAllowed ? (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', minHeight: '60vh', textAlign: 'center', padding: '32px' }}>
            <div style={{ maxWidth: 480, width: '100%', background: '#0f172a', border: '1px solid rgba(148, 163, 184, 0.22)', borderRadius: 20, padding: '32px 28px', boxShadow: '0 20px 50px rgba(15, 23, 42, 0.18)', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
              <div style={{ width: 64, height: 64, borderRadius: 18, background: 'rgba(239, 68, 68, 0.15)', border: '1.5px solid rgba(239, 68, 68, 0.35)', display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: 20 }}>
                <AppIcon className="fa-solid fa-lock" style={{ fontSize: 28, color: '#f87171' }} />
              </div>
              <h2 style={{ fontSize: 20, fontWeight: 900, color: '#f8fafc', marginBottom: 8 }}>Acceso Restringido</h2>
              <p style={{ fontSize: 13, color: '#cbd5e1', maxWidth: 420, marginBottom: 24, lineHeight: 1.55 }}>
                Tu usuario actual (<strong style={{ color: '#ffffff' }}>{currentUser?.nombre}</strong> — Rol: <strong style={{ color: '#ffffff' }}>{currentUser?.rol || 'Sin Rol'}</strong>) no cuenta con permisos asignados para visualizar este módulo.
              </p>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, justifyContent: 'center' }}>
                {fallbackAllowedTab && fallbackAllowedTab !== activeTab ? (
                  <button
                    type="button"
                    onClick={() => setActiveTab(fallbackAllowedTab as DashboardTabId)}
                    style={{ padding: '10px 22px', borderRadius: 10, background: 'linear-gradient(135deg, #2563eb, #1d4ed8)', color: '#fff', border: 'none', fontWeight: 700, fontSize: 13, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 8, boxShadow: '0 4px 12px rgba(37, 99, 235, 0.3)' }}
                  >
                    <AppIcon className="fa-solid fa-arrow-left" /> Ir a mi módulo principal
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void refreshSession()}
                    style={{ padding: '10px 22px', borderRadius: 10, background: 'linear-gradient(135deg, #2563eb, #1d4ed8)', color: '#fff', border: 'none', fontWeight: 700, fontSize: 13, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 8, boxShadow: '0 4px 12px rgba(37, 99, 235, 0.3)' }}
                  >
                    <AppIcon className="fa-solid fa-rotate-right" /> Actualizar permisos
                  </button>
                )}
              </div>
            </div>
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
            onBatchUpdatePackages={handleBatchUpdatePackages}
            onDeletePackage={handleDeletePackage}
            onBatchDeletePackages={handleBatchDeletePackages}
            onNavigateToClientes360={handleNavigateToClientes360}
            onNavigateToCobros={handleNavigateToCobros}
            onOpenNewClientModal={openNewClientModal}
            onConfirmScan={handleScanCode}
            onSlotPackage={handleAssignPackageLocation}
            onUpdateLogs={setScannedLogs}
          />
        )}
      </main>
    </DesktopSidebarShell>
  );
}
