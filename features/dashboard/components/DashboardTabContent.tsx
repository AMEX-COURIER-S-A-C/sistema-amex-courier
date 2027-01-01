'use client';

import { memo, type Dispatch, type SetStateAction } from 'react';
import type {
  Cliente,
  CobroVoucher,
  OrdenEntrega,
  Paquete,
  ScannedLog
} from '@/types';
import type { DashboardTabId } from '@/features/dashboard/hooks/useDashboardNavigation';
import type { DashboardScanExtra } from '@/features/dashboard/hooks/useDashboardActions';
import { PageSkeleton } from '@/components/ui/Skeleton';
import { DniMatrixErrorBoundary } from '@/features/dni-matrix/components/DniMatrixErrorBoundary';
import {
  AdminUsersTab,
  AuditoriaTab,
  BoletasShalomTab,
  CobrosTab,
  ConfiguracionTab,
  DespachoRutasTab,
  DirectorioClientesTab,
  DniMatrixTab,
  DashboardTab,
  FormatoEntregaTab,
  HerramientasTab,
  InfoAmexTab,
  InventarioJobsTab,
  InvoicesTab,
  InventoryTab,
  LiveSheetsTab,
  ManifiestosTibTab,
  ControlMiamiTab,
  OperatorHubTab,
  RotulosA4Tab,
  ScannerTab
} from './dashboard-tab-registry';

interface DashboardTabContentProps {
  activeTab: DashboardTabId;
  isLoadingInitialData: boolean;
  isGlobalRefreshing: boolean;
  paquetes: Paquete[];
  clientes: Cliente[];
  entregas: OrdenEntrega[];
  cobros: CobroVoucher[];
  scannedLogs: ScannedLog[];
  currentUser: { nombre: string; email: string; rol: string; id?: string; permisos?: Record<string, unknown>; isAdmin?: boolean } | null;
  targetCliente360?: string;
  targetClienteCobros?: string;
  onNavigateTab: (tabId: string) => void;
  onNewPackage: () => void;
  onPrintLabel: (pkg: Paquete) => void;
  onViewPdf: (url: string) => void;
  onRefreshData: () => Promise<void>;
  onUpdatePackage: (pkg: Paquete) => void;
  onBatchUpdatePackages?: (pkgs: Paquete[]) => void;
  onDeletePackage: (id: string) => void;
  onBatchDeletePackages?: (ids: string[]) => void;
  onNavigateToClientes360: (clienteNombre?: string) => void;
  onNavigateToCobros: (clienteNombre?: string) => void;
  onOpenNewClientModal: () => void;
  onConfirmScan: (code: string, format: string, extra?: DashboardScanExtra) => void;
  onSlotPackage: (code: string, location: string) => void;
  onUpdateLogs: Dispatch<SetStateAction<ScannedLog[]>>;
}

function DashboardTabContent({
  activeTab,
  isLoadingInitialData,
  isGlobalRefreshing,
  paquetes,
  clientes,
  entregas,
  cobros,
  scannedLogs,
  currentUser,
  targetCliente360,
  targetClienteCobros,
  onNavigateTab,
  onNewPackage,
  onPrintLabel,
  onViewPdf,
  onRefreshData,
  onUpdatePackage,
  onBatchUpdatePackages,
  onDeletePackage,
  onBatchDeletePackages,
  onNavigateToClientes360,
  onNavigateToCobros,
  onOpenNewClientModal,
  onConfirmScan,
  onSlotPackage,
  onUpdateLogs
}: DashboardTabContentProps) {
  if (isLoadingInitialData) {
    return <PageSkeleton activeTab={activeTab} />;
  }

  const isAdmin = Boolean(
    currentUser?.isAdmin ||
    ['admin', 'administrador'].includes(String(currentUser?.rol || '').trim().toLowerCase())
  );

  return (
    <div key={activeTab} className="amex-tab-stage">
      {activeTab === 'dashboard' && (
        isAdmin ? (
          <DashboardTab
            paquetes={paquetes}
            clientes={clientes}
            entregas={entregas}
            cobros={cobros}
            onNavigateTab={onNavigateTab}
            onNewPackage={onNewPackage}
            onPrintLabel={onPrintLabel}
            onViewPdf={onViewPdf}
            onRefreshData={onRefreshData}
          />
        ) : (
          <OperatorHubTab
            currentUser={currentUser}
            paquetes={paquetes}
            scannedLogs={scannedLogs}
            onNavigateTab={onNavigateTab}
            onRefreshData={onRefreshData}
          />
        )
      )}

      {activeTab === 'live-sheets' && (
        <LiveSheetsTab
          paquetes={paquetes}
          clientes={clientes}
          currentUser={currentUser}
        />
      )}

      {(activeTab === 'mm-lince' || activeTab === 'mm-inventory') && (
        <InventoryTab
          paquetes={paquetes}
          clientes={clientes}
          onNewPackage={onNewPackage}
          onViewPdf={onViewPdf}
          onUpdatePackage={onUpdatePackage}
          onBatchUpdatePackages={onBatchUpdatePackages}
          onDeletePackage={onDeletePackage}
          onBatchDeletePackages={onBatchDeletePackages}
          onRefreshData={onRefreshData}
        />
      )}

      {(activeTab === 'fico-cobros' || activeTab === 'cobros-diario' || activeTab === 'cobros-armar-planilla' || activeTab === 'cobros-rapidos') && (
        <CobrosTab
          paquetes={paquetes}
          clientes={clientes}
          onUpdatePackage={onUpdatePackage}
          onNavigateToClientes360={onNavigateToClientes360}
          filterClienteInicial={targetClienteCobros}
          activeSubTab={
            activeTab === 'cobros-armar-planilla'
              ? 'armar-planilla'
              : activeTab === 'cobros-rapidos'
              ? 'rapidos'
              : 'diario'
          }
          onChangeSubTab={(sub) => {
            onNavigateTab(
              sub === 'armar-planilla'
                ? 'cobros-armar-planilla'
                : sub === 'rapidos'
                ? 'cobros-rapidos'
                : 'cobros-diario'
            );
          }}
        />
      )}

      {(activeTab === 'directorio-clientes' || activeTab === 'clientes-360') && (
        <DirectorioClientesTab
          paquetes={paquetes}
          clientes={clientes}
          initialClientName={targetCliente360}
          onNavigateToCobros={onNavigateToCobros}
          onOpenNewClientModal={onOpenNewClientModal}
        />
      )}

      {(activeTab === 'mobile-scanner' ||
        activeTab === 'scanner-slotting' ||
        activeTab === 'scanner-lookup' ||
        activeTab === 'scanner-delivery' ||
        activeTab === 'scanner-relocate' ||
        activeTab === 'scanner-masivo') && (
        <ScannerTab
          activeSubmodule={
            activeTab === 'scanner-lookup'
              ? 'lookup'
              : activeTab === 'scanner-delivery'
                ? 'delivery'
                : activeTab === 'scanner-relocate'
                  ? 'relocate'
                  : activeTab === 'scanner-masivo'
                    ? 'masivo'
                    : 'slotting'
          }
          onChangeSubmodule={(sub: 'slotting' | 'lookup' | 'delivery' | 'relocate' | 'masivo') => {
            onNavigateTab(`scanner-${sub}`);
          }}
          scannedLogs={scannedLogs}
          paquetes={paquetes}
          clientes={clientes}
          currentUser={currentUser}
          onConfirm={onConfirmScan}
          onSlotPackage={onSlotPackage}
          onUpdateLogs={onUpdateLogs}
          onRefreshData={onRefreshData}
        />
      )}

      {activeTab === 'dni-matrix' && (
        <DniMatrixErrorBoundary userEmail={currentUser?.email}>
          <DniMatrixTab
            currentUser={currentUser}
            onGlobalRefresh={onRefreshData}
            isRefreshing={isGlobalRefreshing}
          />
        </DniMatrixErrorBoundary>
      )}

      {activeTab === 'rotulos-a4' && <RotulosA4Tab currentUser={currentUser} />}
      {activeTab === 'boletas-shalom' && <BoletasShalomTab />}

      {activeTab === 'formato-entrega' && (
        <FormatoEntregaTab clientes={clientes} paquetes={paquetes} currentUser={currentUser} />
      )}

      {(activeTab === 'invoices-usa' || activeTab === 'invoices') && (
        <InvoicesTab currentUser={currentUser} />
      )}

      {activeTab === 'info-amex' && <InfoAmexTab />}
      {activeTab === 'completar-inventario' && <InventarioJobsTab onNavigateTab={onNavigateTab} />}
      {activeTab === 'auditoria' && <AuditoriaTab />}
      {activeTab === 'admin-usuarios' && <AdminUsersTab currentUser={currentUser} />}
      {activeTab === 'despacho-rutas' && (
        <DespachoRutasTab
          currentUser={currentUser}
          clientes={clientes}
          paquetes={paquetes}
        />
      )}
      {(activeTab === 'manifiestos-tib' || activeTab === 'manifiestos-tib-historial') && (
        <ManifiestosTibTab
          onRefreshData={onRefreshData}
          initialTab={activeTab === 'manifiestos-tib-historial' ? 'historial' : 'extractor'}
          onChangeSubTab={(sub) => {
            onNavigateTab(sub === 'historial' ? 'manifiestos-tib-historial' : 'manifiestos-tib');
          }}
        />
      )}
      {(activeTab === 'control-miami' || activeTab === 'control-miami-analitica') && (
        <ControlMiamiTab
          initialSubTab={activeTab === 'control-miami-analitica' ? 'analitica' : 'recepcion'}
          onChangeSubTab={(sub) => {
            onNavigateTab(sub === 'analitica' ? 'control-miami-analitica' : 'control-miami');
          }}
        />
      )}
      {activeTab === 'configuracion' && (
        <ConfiguracionTab
          paquetes={paquetes}
          currentUser={currentUser}
          onNavigateTab={onNavigateTab}
        />
      )}
      {(activeTab === 'herramientas' ||
        activeTab === 'herramientas-separador' ||
        activeTab === 'herramientas-comparador') && (
        <HerramientasTab
          activeSubTab={activeTab === 'herramientas-comparador' ? 'comparador-wr' : 'separador-wr'}
          onChangeSubTab={(sub) => {
            onNavigateTab(sub === 'comparador-wr' ? 'herramientas-comparador' : 'herramientas-separador');
          }}
        />
      )}
    </div>
  );
}

export default memo(DashboardTabContent);
