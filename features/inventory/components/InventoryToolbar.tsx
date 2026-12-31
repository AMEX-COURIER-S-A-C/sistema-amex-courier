'use client';

import React, { useState } from 'react';
import { EstanteriaPosicion, Paquete } from '@/types';
import { DateFilterState, CrossStatusSearchMatches } from '../types';
import InventoryHeader from './InventoryHeader';
import InventoryFilterBar from './InventoryFilterBar';
import InventorySelectionBar from './InventorySelectionBar';
import { copyPackagesTableAsImage } from '../utils/clipboardTableImage';
import { alertDialog } from '@/lib/dialog';

export interface InventoryToolbarProps {
  paquetes: Paquete[];
  filteredPaquetes: Paquete[];
  amexStatusCounts?: {
    total: number;
    activas?: number;
    recibido?: number;
    en_almacen: number;
    en_ruta: number;
    entregado: number;
  };
  otherStatusSearchMatches?: CrossStatusSearchMatches;
  onOpenBulkWrModal?: () => void;
  onOpenSyncTibImagesModal?: () => void;
  onOpenDetectTibChangesModal?: () => void;
  missingTibImagesCount?: number;
  activeSubTab: 'existencias' | 'movimientos' | 'matriz' | 'gestor';
  setActiveSubTab: (tab: 'existencias' | 'movimientos' | 'matriz' | 'gestor') => void;
  filteredCount: number;
  shelfGroups: { [key: string]: EstanteriaPosicion[] };
  posicionesCount: number;
  kardexCount: number;
  searchTerm: string;
  setSearchTerm: (s: string) => void;
  locationFilter: string;
  setLocationFilter: (s: string) => void;
  shelfFilter: string[];
  setShelfFilter: (s: string[]) => void;
  shelfPackageCounts?: Record<string, number>;
  floorFilter: string;
  setFloorFilter: (s: string) => void;
  packageTypeFilter: string;
  setPackageTypeFilter: (s: string) => void;
  statusFilter?: string;
  setStatusFilter?: (s: string) => void;
  statusAmexFilter?: string;
  setStatusAmexFilter?: (s: string) => void;
  deliveryTypeFilter?: string;
  setDeliveryTypeFilter?: (s: string) => void;
  dateFilter?: DateFilterState;
  setDateFilter?: React.Dispatch<React.SetStateAction<DateFilterState>>;
  resetDateFilter?: () => void;
  selectedIds: string[];
  setSelectedIds: React.Dispatch<React.SetStateAction<string[]>>;
  onOpenTransferModal: () => void;
  onOpenBatchStatusModal: () => void;
  onBatchDelete: () => void;
  onOpenNewPositionModal: () => void;
  onOpenMatrizModal?: () => void;
  onOpenGestorModal?: () => void;
  onOpenKardexModal?: () => void;
  onOpenSyncTibModal?: () => void;
  onExportExcel: () => void;
  onRefreshData?: () => Promise<void> | void;
  onNewPackage: () => void;
  serverExistenciasActivas?: number;
  serverPesoTotalKg?: number;
}

export default function InventoryToolbar({
  paquetes,
  filteredPaquetes,
  amexStatusCounts,
  otherStatusSearchMatches,
  onOpenBulkWrModal,
  onOpenSyncTibImagesModal,
  onOpenDetectTibChangesModal,
  missingTibImagesCount,
  filteredCount,
  shelfGroups,
  searchTerm,
  setSearchTerm,
  locationFilter,
  setLocationFilter,
  shelfFilter,
  setShelfFilter,
  shelfPackageCounts,
  floorFilter,
  setFloorFilter,
  packageTypeFilter,
  setPackageTypeFilter,
  statusFilter,
  setStatusFilter,
  statusAmexFilter,
  setStatusAmexFilter,
  deliveryTypeFilter,
  setDeliveryTypeFilter,
  dateFilter,
  setDateFilter,
  resetDateFilter,
  selectedIds,
  setSelectedIds,
  onOpenTransferModal,
  onOpenBatchStatusModal,
  onBatchDelete,
  onOpenSyncTibModal,
  onExportExcel,
  onRefreshData,
  onNewPackage,
  serverExistenciasActivas,
  serverPesoTotalKg
}: InventoryToolbarProps) {
  const [selectionCopyStatus, setSelectionCopyStatus] = useState<'idle' | 'copying' | 'copied'>('idle');

  const handleCopySelectedImage = async () => {
    if (selectionCopyStatus === 'copying') return;
    const selectedPkgs = paquetes.filter(p => selectedIds.includes(p.id));
    if (selectedPkgs.length === 0) return;

    setSelectionCopyStatus('copying');
    try {
      const res = await copyPackagesTableAsImage(selectedPkgs);
      if (res.success) {
        setSelectionCopyStatus('copied');
        setTimeout(() => setSelectionCopyStatus('idle'), 3500);
      } else {
        await alertDialog({
          title: 'Portapapeles',
          message: res.error || 'No se pudo copiar la imagen.',
          variant: 'danger'
        });
        setSelectionCopyStatus('idle');
      }
    } catch {
      setSelectionCopyStatus('idle');
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
      {/* 1. Header Principal Unificado con Tarjetas a Altura Completa */}
      <InventoryHeader
        paquetes={paquetes}
        filteredPaquetes={filteredPaquetes}
        selectedIds={selectedIds}
        missingTibImagesCount={missingTibImagesCount}
        onOpenSyncTibModal={onOpenSyncTibModal}
        onOpenBulkWrModal={onOpenBulkWrModal}
        onOpenSyncTibImagesModal={onOpenSyncTibImagesModal}
        onOpenDetectTibChangesModal={onOpenDetectTibChangesModal}
        onExportExcel={onExportExcel}
        onRefreshData={onRefreshData}
        onNewPackage={onNewPackage}
        statusAmexFilter={statusAmexFilter}
        setStatusAmexFilter={setStatusAmexFilter}
        locationFilter={locationFilter}
        shelfFilter={shelfFilter}
        floorFilter={floorFilter}
        serverExistenciasActivas={serverExistenciasActivas}
        serverPesoTotalKg={serverPesoTotalKg}
      />

      {/* 2. Barra de Búsqueda y Filtros Rápidos de Inventario */}
      <InventoryFilterBar
        searchTerm={searchTerm}
        setSearchTerm={setSearchTerm}
        shelfFilter={shelfFilter}
        setShelfFilter={setShelfFilter}
        shelfGroups={shelfGroups}
        shelfPackageCounts={shelfPackageCounts}
        floorFilter={floorFilter}
        setFloorFilter={setFloorFilter}
        statusAmexFilter={statusAmexFilter}
        setStatusAmexFilter={setStatusAmexFilter}
        deliveryTypeFilter={deliveryTypeFilter}
        setDeliveryTypeFilter={setDeliveryTypeFilter}
        amexStatusCounts={amexStatusCounts}
        filteredCount={filteredCount}
        otherStatusSearchMatches={otherStatusSearchMatches}
        locationFilter={locationFilter}
        setLocationFilter={setLocationFilter}
        packageTypeFilter={packageTypeFilter}
        setPackageTypeFilter={setPackageTypeFilter}
        statusFilter={statusFilter}
        setStatusFilter={setStatusFilter}
        dateFilter={dateFilter}
        setDateFilter={setDateFilter}
        resetDateFilter={resetDateFilter}
        totalPaquetesCount={paquetes.length}
      />

      {/* 4. Barra Flotante de Acciones en Lote (cuando hay paquetes seleccionados) */}
      <InventorySelectionBar
        selectedCount={selectedIds.length}
        onOpenTransferModal={onOpenTransferModal}
        onOpenBatchStatusModal={onOpenBatchStatusModal}
        onBatchDelete={onBatchDelete}
        onClearSelection={() => setSelectedIds([])}
        onCopyImage={handleCopySelectedImage}
        copyStatus={selectionCopyStatus}
      />
    </div>
  );
}
