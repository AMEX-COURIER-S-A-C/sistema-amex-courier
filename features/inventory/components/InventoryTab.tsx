'use client';

import React, { useState, useMemo, useDeferredValue } from 'react';
import { Paquete, Cliente, TipoEstadoTib } from '@/types';
import { isTibImagePendingSync } from '@/lib/tib/cargoSystemHelpers';
import ThermalLabelModal from '@/components/modals/ThermalLabelModal';
import { useInventoryData } from '../hooks/useInventoryData';
import InventoryToolbar from './InventoryToolbar';
import InventoryTable from './InventoryTable';
import TransferModal from '../modals/TransferModal';
import EditPackageModal from '../modals/EditPackageModal';
import BatchStatusModal from '../modals/BatchStatusModal';
import ShelfPositionModal from '../modals/ShelfPositionModal';
import EditPositionModal from '../modals/EditPositionModal';
import SyncTibModal from '../modals/SyncTibModal';
import BulkStatusByWrModal from '../modals/BulkStatusByWrModal';
import TibImageModal from '../modals/TibImageModal';
import SyncTibImagesModal from '../modals/SyncTibImagesModal';
import DetectTibChangesModal from '../modals/DetectTibChangesModal';
import { useMobileOverlayLock } from '@/lib/ui/useMobileOverlayLock';
import '../styles/inventory.css';

export interface InventoryTabProps {
  paquetes: Paquete[];
  clientes: Cliente[];
  onNewPackage: () => void;
  onViewPdf: (url: string) => void;
  onUpdatePackage?: (updated: Paquete) => void;
  onBatchUpdatePackages?: (updatedList: Paquete[]) => void;
  onDeletePackage?: (id: string) => void;
  onBatchDeletePackages?: (ids: string[]) => void;
  onRefreshData?: () => Promise<void> | void;
}

export default function InventoryTab({
  paquetes,
  onNewPackage,
  onViewPdf,
  onUpdatePackage,
  onBatchUpdatePackages,
  onDeletePackage,
  onBatchDeletePackages,
  onRefreshData
}: InventoryTabProps) {
  const {
    // Sub-pestañas
    activeSubTab,
    setActiveSubTab,

    // Filtros & Búsqueda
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
    amexStatusCounts,
    otherStatusSearchMatches,
    dateFilter,
    setDateFilter,
    resetDateFilter,
    sortField,
    sortDirection,
    handleToggleSort,

    // Paginación & Server-Side Search
    pageSize,
    setPageSize,
    currentPage,
    setCurrentPage,
    totalPages,
    filteredPaquetes,
    paginatedPaquetes,
    serverTotal,
    serverExistenciasActivas,
    serverPesoTotalKg,
    fetchServerPaquetes,

    // Kardex
    kardexList,
    fetchData,

    // Estanterías
    posicionesList,
    shelfGroups,

    // Selección múltiple
    selectedIds,
    setSelectedIds,
    handleSelectAll,
    handleToggleSelect,

    // Modales & Formularios
    isTransferModalOpen,
    setIsTransferModalOpen,
    isTransferring,
    transferError,
    openTransferModal,
    transferData,
    setTransferData,
    handleExecuteTransfer,

    isEditModalOpen,
    setIsEditModalOpen,
    openEditModal,
    editFormData,
    setEditFormData,
    handleSaveEdit,

    isBatchStatusModalOpen,
    setIsBatchStatusModalOpen,
    isBulkWrModalOpen,
    setIsBulkWrModalOpen,
    batchTargetStatus,
    setBatchTargetStatus,
    batchTargetStatusAmex,
    setBatchTargetStatusAmex,
    handleBatchStatusChange,
    handleBulkStatusChangeDirect,
    handleBatchDelete,

    isNewPositionModalOpen,
    setIsNewPositionModalOpen,
    newPositionMode,
    setNewPositionMode,
    batchShelfData,
    setBatchShelfData,
    directZoneData,
    setDirectZoneData,
    handleCreateBatchShelf,
    handleCreateDirectZone,
    isSubmittingLocation,
    locationFormError,
    clearLocationFormError,

    editingPosition,
    setEditingPosition,
    handleUpdatePosition,

    setIsGestorModalOpen,
    setIsKardexModalOpen,

    selectedThermalPkg,
    setSelectedThermalPkg,
    selectedPackageForAction,

    // Estados de transición fluida
    deliveringIds,
    recentlyDeliveredIds,

    // Acciones
    handleDeletePackage,
    handleQuickDeliver,
    handleUpdateDeliveryMethod,
    handleExportExcel
  } = useInventoryData({
    paquetes,
    onUpdatePackage,
    onBatchUpdatePackages,
    onDeletePackage,
    onBatchDeletePackages,
    onRefreshData
  });

  // Modal de Evidencia Fotográfica TIB
  const [selectedTibPkg, setSelectedTibPkg] = useState<Paquete | null>(null);
  const [isTibModalOpen, setIsTibModalOpen] = useState(false);

  // Blindaje iOS unificado para modales custom de Inventario
  const hasCustomInventoryModalOpen = Boolean(
    isTransferModalOpen ||
    isEditModalOpen ||
    isBatchStatusModalOpen ||
    isBulkWrModalOpen ||
    isNewPositionModalOpen ||
    editingPosition
  );
  useMobileOverlayLock(hasCustomInventoryModalOpen);

  const handleOpenTibImage = (pkg: Paquete) => {
    setSelectedTibPkg(pkg);
    setIsTibModalOpen(true);
  };

  const handleTibImageLoaded = (wr: string, imageUrl: string, ticketUrl?: string) => {
    if (onUpdatePackage && selectedTibPkg && selectedTibPkg.numeroReciboBodega === wr) {
      onUpdatePackage({
        ...selectedTibPkg,
        tibImagenUrl: imageUrl,
        tibTicketPdfUrl: ticketUrl
      });
    }
  };

  // Modal de Sincronización Masiva de Fotos TIB
  const [isSyncTibImagesModalOpen, setIsSyncTibImagesModalOpen] = useState(false);

  const deferredPaquetes = useDeferredValue(paquetes);

  const missingTibImagesCount = useMemo(() => {
    return deferredPaquetes.filter((p) => {
      if (!p.numeroReciboBodega || p.numeroReciboBodega.trim() === '') return false;
      const isMissingImage = isTibImagePendingSync(p.tibImagenUrl, false);
      const isMissingTracking = !p.tracking || p.tracking === '-' || p.tracking.trim() === '';
      const isMissingPeso = !p.pesoKg || Number(p.pesoKg) <= 0;
      const isMissingCliente =
        !p.nombreConsignatario ||
        p.nombreConsignatario.trim() === '' ||
        p.nombreConsignatario.toUpperCase().includes('CLIENTE AMEX');
      const isMissingEmpaque = !p.tipoEmpaque || p.tipoEmpaque.trim() === '';
      const isMissingEstadoTib = !p.estadoTib || p.estadoTib.trim() === '';
      return (
        isMissingImage ||
        isMissingTracking ||
        isMissingPeso ||
        isMissingCliente ||
        isMissingEmpaque ||
        isMissingEstadoTib
      );
    }).length;
  }, [deferredPaquetes]);

  const handleTibBulkPackageUpdated = (
    wr: string,
    imageUrl: string,
    ticketUrl?: string,
    updatedData?: {
      tracking?: string;
      nombreConsignatario?: string;
      pesoKg?: number;
      tipoEmpaque?: string;
      estadoTib?: string;
    }
  ) => {
    if (onUpdatePackage) {
      const target = paquetes.find((p) => p.numeroReciboBodega === wr);
      if (target) {
        onUpdatePackage({
          ...target,
          tibImagenUrl: imageUrl || target.tibImagenUrl,
          tibTicketPdfUrl: ticketUrl || target.tibTicketPdfUrl,
          tracking: updatedData?.tracking || target.tracking,
          nombreConsignatario: updatedData?.nombreConsignatario || target.nombreConsignatario,
          pesoKg: updatedData?.pesoKg !== undefined ? Number(updatedData.pesoKg) : target.pesoKg,
          tipoEmpaque: updatedData?.tipoEmpaque || target.tipoEmpaque,
          estadoTib: (updatedData?.estadoTib as TipoEstadoTib) || target.estadoTib,
        });
      }
    }
  };

  const [isSyncTibModalOpen, setIsSyncTibModalOpen] = useState(false);
  const [isDetectTibChangesModalOpen, setIsDetectTibChangesModalOpen] = useState(false);

  return (
    <div className="inventory-main-wrapper">
      {/* Barra de herramientas, subpestañas y filtros */}
      <InventoryToolbar
        paquetes={paquetes}
        filteredPaquetes={filteredPaquetes}
        amexStatusCounts={amexStatusCounts}
        otherStatusSearchMatches={otherStatusSearchMatches}
        onOpenBulkWrModal={() => setIsBulkWrModalOpen(true)}
        onOpenSyncTibImagesModal={() => setIsSyncTibImagesModalOpen(true)}
        onOpenDetectTibChangesModal={() => setIsDetectTibChangesModalOpen(true)}
        missingTibImagesCount={missingTibImagesCount}
        activeSubTab={activeSubTab}
        setActiveSubTab={setActiveSubTab}
        filteredCount={serverTotal || filteredPaquetes.length}
        shelfGroups={shelfGroups}
        posicionesCount={posicionesList.length}
        kardexCount={kardexList.length}
        searchTerm={searchTerm}
        setSearchTerm={setSearchTerm}
        locationFilter={locationFilter}
        setLocationFilter={setLocationFilter}
        shelfFilter={shelfFilter}
        setShelfFilter={setShelfFilter}
        shelfPackageCounts={shelfPackageCounts}
        floorFilter={floorFilter}
        setFloorFilter={setFloorFilter}
        packageTypeFilter={packageTypeFilter}
        setPackageTypeFilter={setPackageTypeFilter}
        statusFilter={statusFilter}
        setStatusFilter={setStatusFilter}
        statusAmexFilter={statusAmexFilter}
        setStatusAmexFilter={setStatusAmexFilter}
        deliveryTypeFilter={deliveryTypeFilter}
        setDeliveryTypeFilter={setDeliveryTypeFilter}
        dateFilter={dateFilter}
        setDateFilter={setDateFilter}
        resetDateFilter={resetDateFilter}
        selectedIds={selectedIds}
        setSelectedIds={setSelectedIds}
        onOpenTransferModal={() => openTransferModal()}
        onOpenBatchStatusModal={() => setIsBatchStatusModalOpen(true)}
        onBatchDelete={handleBatchDelete}
        onOpenNewPositionModal={() => {
          setNewPositionMode('batch');
          setIsNewPositionModalOpen(true);
        }}
        onOpenGestorModal={() => setIsGestorModalOpen(true)}
        onOpenKardexModal={() => setIsKardexModalOpen(true)}
        onOpenSyncTibModal={() => setIsSyncTibModalOpen(true)}
        onExportExcel={handleExportExcel}
        onRefreshData={async () => {
          if (onRefreshData) await onRefreshData();
          await Promise.all([fetchServerPaquetes(), fetchData()]);
        }}
        onNewPackage={onNewPackage}
        serverExistenciasActivas={serverExistenciasActivas}
        serverPesoTotalKg={serverPesoTotalKg}
      />

      {/* Tabla Principal de Existencias de Almacén */}
      <InventoryTable
        filteredPaquetes={filteredPaquetes}
        paginatedPaquetes={paginatedPaquetes}
        selectedIds={selectedIds}
        totalCount={serverTotal}
        deliveringIds={deliveringIds}
        recentlyDeliveredIds={recentlyDeliveredIds}
        onToggleSelect={handleToggleSelect}
        onSelectAll={handleSelectAll}
        onQuickDeliver={handleQuickDeliver}
        onUpdateDeliveryMethod={handleUpdateDeliveryMethod}
        onOpenTransferModal={openTransferModal}
        onOpenEditModal={openEditModal}
        onSelectThermalPkg={setSelectedThermalPkg}
        onViewPdf={onViewPdf}
        onOpenTibImage={handleOpenTibImage}
        onDeletePackage={handleDeletePackage}
        currentPage={currentPage}
        setCurrentPage={setCurrentPage}
        pageSize={pageSize}
        setPageSize={setPageSize}
        totalPages={totalPages}
        sortField={sortField}
        sortDirection={sortDirection}
        onToggleSort={handleToggleSort}
      />

      {/* Modales de Gestión de Inventario */}
      <TransferModal
        isOpen={isTransferModalOpen}
        onClose={() => {
          if (!isTransferring) setIsTransferModalOpen(false);
        }}
        selectedPackageForAction={selectedPackageForAction}
        selectedIds={selectedIds}
        transferData={transferData}
        setTransferData={setTransferData}
        shelfGroups={shelfGroups}
        onConfirmTransfer={handleExecuteTransfer}
        isSubmitting={isTransferring}
        errorMessage={transferError}
      />

      <EditPackageModal
        isOpen={isEditModalOpen}
        onClose={() => setIsEditModalOpen(false)}
        selectedPackage={selectedPackageForAction}
        editFormData={editFormData}
        setEditFormData={setEditFormData}
        onSave={handleSaveEdit}
      />

      <BatchStatusModal
        isOpen={isBatchStatusModalOpen}
        onClose={() => setIsBatchStatusModalOpen(false)}
        selectedCount={selectedIds.length}
        batchTargetStatus={batchTargetStatus}
        setBatchTargetStatus={setBatchTargetStatus}
        batchTargetStatusAmex={batchTargetStatusAmex}
        setBatchTargetStatusAmex={setBatchTargetStatusAmex}
        onConfirm={handleBatchStatusChange}
        paquetes={paquetes}
        selectedIds={selectedIds}
      />

      <BulkStatusByWrModal
        isOpen={isBulkWrModalOpen}
        onClose={() => setIsBulkWrModalOpen(false)}
        paquetes={paquetes}
        onApply={handleBulkStatusChangeDirect}
      />

      <ShelfPositionModal
        isOpen={isNewPositionModalOpen}
        onClose={() => {
          if (!isSubmittingLocation) setIsNewPositionModalOpen(false);
        }}
        newPositionMode={newPositionMode}
        setNewPositionMode={setNewPositionMode}
        batchShelfData={batchShelfData}
        setBatchShelfData={setBatchShelfData}
        directZoneData={directZoneData}
        setDirectZoneData={setDirectZoneData}
        onCreateBatchShelf={handleCreateBatchShelf}
        onCreateDirectZone={handleCreateDirectZone}
        isSubmitting={isSubmittingLocation}
        errorMessage={locationFormError}
        onClearError={clearLocationFormError}
      />

      <EditPositionModal
        editingPosition={editingPosition}
        setEditingPosition={setEditingPosition}
        onSave={handleUpdatePosition}
        isSubmitting={isSubmittingLocation}
        errorMessage={locationFormError}
        onClearError={clearLocationFormError}
      />

      {/* Modal Pop-up: Rótulo Térmico 4x6 */}
      {selectedThermalPkg && (
        <ThermalLabelModal
          pkg={selectedThermalPkg}
          onClose={() => setSelectedThermalPkg(null)}
        />
      )}



      {/* Modal de Cruce Rápido con TIB del Día (Worker Hostinger) */}
      <SyncTibModal
        isOpen={isSyncTibModalOpen}
        onClose={() => setIsSyncTibModalOpen(false)}
        onRefreshData={onRefreshData}
      />

      {/* Modal de Foto y Evidencia TIB Individual */}
      <TibImageModal
        isOpen={isTibModalOpen}
        onClose={() => {
          setIsTibModalOpen(false);
          setSelectedTibPkg(null);
        }}
        paquete={selectedTibPkg}
        onImageLoaded={handleTibImageLoaded}
      />

      {/* Modal de Sincronización y Asignación Masiva de Fotos TIB */}
      <SyncTibImagesModal
        isOpen={isSyncTibImagesModalOpen}
        onClose={() => setIsSyncTibImagesModalOpen(false)}
        paquetesActuales={paquetes}
        onRefreshData={onRefreshData}
        onPackageUpdated={handleTibBulkPackageUpdated}
      />

      {/* Modal de Detección y Corrección de Cambios TIB (v1 + v2 por fecModify más reciente) */}
      <DetectTibChangesModal
        isOpen={isDetectTibChangesModalOpen}
        onClose={() => setIsDetectTibChangesModalOpen(false)}
        onRefreshData={onRefreshData}
      />
    </div>
  );
}
