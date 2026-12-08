'use client';

import React, { useState } from 'react';
import './dni-matrix.css';
import '../styles/dni-matrix-mobile.css';
import { dniDb } from '@/lib/dni-matrix/db';
import { useMobileOverlayLock } from '@/lib/ui/useMobileOverlayLock';
import type { DniMatrixTabProps } from '../types';
import { useDniMatrixState } from '../hooks/useDniMatrixState';
import { useDniExport } from '../hooks/useDniExport';
import { useDniBatchAi } from '../hooks/useDniBatchAi';
import { DniDropzonePanel } from '../components/DniDropzonePanel';
import { DniSlotEditor } from '../components/DniSlotEditor';
import { DniToolbar } from '../components/DniToolbar';
import { DniSlotsGrid } from '../components/DniSlotsGrid';
import { DniConfigModal } from '../modals/DniConfigModal';
import { DniPreviewModal } from '../modals/DniPreviewModal';
import { DniPdfConverterModal } from '../modals/DniPdfConverterModal';
import { DniLinkClientModal } from '../modals/DniLinkClientModal';
import { DniDeleteConfirmModal } from '../modals/DniDeleteConfirmModal';
import { DniZoomModal } from '../modals/DniZoomModal';
import { DniCropModal } from '../modals/DniCropModal';

export default function DniMatrixTab({
  paquetes = [],
  clientes = [],
  currentUser,
  onGlobalRefresh,
  isRefreshing = false,
}: DniMatrixTabProps) {
  // 1. Hook de Estado del Lote, Matriz, Arrastre/Pegado e IA (con R2 + Cloud Sync)
  const state = useDniMatrixState(currentUser);

  // 2. Hook de Extracción Masiva con AMEXito IA (Paquetes multi-imagen + Fallback alta nitidez)
  const batchAi = useDniBatchAi({
    totalSlots: state.totalSlots,
    slotsData: state.slotsData,
    slotsDataRef: state.slotsDataRef,
    updateSlotsBatch: state.updateSlotsBatch,
    showToast: state.showToast,
    playSound: state.playSound,
  });

  // 3. Hook de Exportación DOCX, ZIP, PDF Maestro, PDF ZIP y Conversión Masiva
  const exportOps = useDniExport({
    slotsData: state.slotsData,
    printSize: state.printSize,
    showToast: state.showToast,
    playSound: state.playSound,
  });

  const handleOpenCrop = (side: 'anverso' | 'reverso') => {
    const imgUrl = side === 'anverso' ? state.activeSlot.anverso : state.activeSlot.reverso;
    if (!imgUrl) return;
    const rot =
      side === 'anverso'
        ? state.activeSlot.anversoRotation || 0
        : state.activeSlot.reversoRotation || 0;
    state.setCropTarget({
      side,
      url: imgUrl,
      rotation: rot,
      title: `${side === 'anverso' ? 'Anverso' : 'Reverso'} • Cupo #${state.padNum(state.activeSlotId)}`,
    });
  };

  const [mobilePane, setMobilePane] = useState<'editor' | 'matrix'>('editor');

  useMobileOverlayLock(
    Boolean(
      state.showConfigModal ||
      state.showPreviewModal ||
      state.showPdfModal ||
      state.showAmexLinkModal ||
      state.showDeleteConfirmModal ||
      state.zoomImage ||
      state.cropTarget
    )
  );

  return (
    <div className={`dni-matrix-theme dni-mobile-show-${mobilePane}`}>
      {/* Selector móvil Editor / Matriz de Cupos (visible <= 640px) */}
      <div className="dni-mobile-pane-tabs" role="tablist" aria-label="Vista móvil de procesador DNI">
        <button
          type="button"
          role="tab"
          aria-selected={mobilePane === 'editor'}
          className={`dni-mobile-pane-tab ${mobilePane === 'editor' ? 'is-active' : ''}`}
          onClick={() => setMobilePane('editor')}
        >
          <i className="fa-solid fa-id-card" aria-hidden="true" /> Editor DNI
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mobilePane === 'matrix'}
          className={`dni-mobile-pane-tab ${mobilePane === 'matrix' ? 'is-active' : ''}`}
          onClick={() => setMobilePane('matrix')}
        >
          <i className="fa-solid fa-table-cells" aria-hidden="true" /> Matriz ({state.stats.ready}/{state.totalSlots})
        </button>
      </div>
      {/* 1. CONTENEDOR PRINCIPAL: DOS PANELES */}
      <main className="main-workspace">
        {/* PANEL IZQUIERDO: ÁREA DE PEGADO Y PREVISUALIZACIÓN DNI */}
        <DniDropzonePanel
          activeSlot={state.activeSlot}
          activeSlotId={state.activeSlotId}
          focusedSide={state.focusedSide}
          setFocusedSide={state.setFocusedSide}
          dragHoverSide={state.dragHoverSide}
          setDragHoverSide={state.setDragHoverSide}
          previewZoom={state.previewZoom}
          setPreviewZoom={state.setPreviewZoom}
          setZoomImage={state.setZoomImage}
          onOpenCrop={handleOpenCrop}
          rotateSide={state.rotateSide}
          setSideRotation={state.setSideRotation}
          clearSide={state.clearSide}
          swapSides={state.swapSides}
          padNum={state.padNum}
          extractBase64FromDataTransfer={state.extractBase64FromDataTransfer}
          processImagePayload={state.processImagePayload}
        />

        {/* COLUMNA DERECHA: EXPEDIENTE ACTIVO, BARRA DE ACCIONES Y MATRIZ DE CUPOS */}
        <div className="matrix-column">
          {/* Indicador de Expediente Activo, Metadatos, Validación y Lote IA */}
          <DniSlotEditor
            activeSlot={state.activeSlot}
            activeSlotId={state.activeSlotId}
            totalSlots={state.totalSlots}
            activeStatus={state.activeStatus}
            isExtractingName={state.isExtractingName}
            isBatchRunning={batchAi.isBatchRunning}
            batchProgress={batchAi.batchProgress}
            pendingBatchCount={batchAi.pendingCount}
            failedBatchSlotIds={batchAi.failedSlotIds}
            reviewBatchSlotIds={batchAi.reviewSlotIds}
            duplicateIndex={state.duplicateIndex}
            padNum={state.padNum}
            updateSlotText={state.updateSlotText}
            flushPendingTextSaves={state.flushPendingTextSaves}
            jumpToNextIncompleteSlot={state.jumpToNextIncompleteSlot}
            handleExtractNameWithAi={state.handleExtractNameWithAi}
            startBatchExtract={batchAi.startBatchExtract}
            retryFailedExtract={batchAi.retryFailedExtract}
            dismissBatchIssues={batchAi.dismissBatchIssues}
            cancelBatchExtract={batchAi.cancelBatchExtract}
            setActiveSlotId={state.setActiveSlotId}
            playSound={state.playSound}
          />

          {/* Barra de Acciones, Estado Local y Herramientas Globales */}
          <DniToolbar
            soundEnabled={state.soundEnabled}
            setSoundEnabled={state.setSoundEnabled}
            onSaveSetting={(key, val) => dniDb.saveSetting(key, val)}
            showToast={state.showToast}
            isExporting={exportOps.isExporting}
            exportStatusMessage={exportOps.exportStatusMessage}
            showExportMenu={exportOps.showExportMenu}
            openUpwards={exportOps.openUpwards}
            exportMenuRef={exportOps.exportMenuRef}
            toggleExportMenu={exportOps.toggleExportMenu}
            setShowExportMenu={exportOps.setShowExportMenu}
            stats={state.stats}
            localSaveStatus={state.localSaveStatus}
            handleExportFolder={exportOps.handleExportFolder}
            handleExportMaster={exportOps.handleExportMaster}
            handleExportZip={exportOps.handleExportZip}
            handleExportMasterPdf={exportOps.handleExportMasterPdf}
            handleExportPdfFolder={exportOps.handleExportPdfFolder}
            handleExportPdfZip={exportOps.handleExportPdfZip}
            handleExportExcel={exportOps.handleExportExcel}
            setShowPdfModal={state.setShowPdfModal}
            setShowPreviewModal={state.setShowPreviewModal}
            setShowConfigModal={state.setShowConfigModal}
            onGlobalRefresh={onGlobalRefresh}
            isRefreshing={isRefreshing}
          />

          {/* PANEL DERECHO: MATRIZ DE CUPOS CON BUSCADOR Y DUPLICADOS */}
          <DniSlotsGrid
            totalSlots={state.totalSlots}
            activeSlotId={state.activeSlotId}
            currentFilter={state.currentFilter}
            setCurrentFilter={state.setCurrentFilter}
            stats={state.stats}
            progressPercent={state.progressPercent}
            filteredSlotIds={state.filteredSlotIds}
            duplicateSlotIds={state.duplicateIndex.duplicateSlotIds}
            slotsData={state.slotsData}
            searchQuery={state.searchQuery}
            setSearchQuery={state.setSearchQuery}
            padNum={state.padNum}
            getSlotStatus={state.getSlotStatus}
            setActiveSlotId={state.setActiveSlotId}
            setFocusedSide={state.setFocusedSide}
            playSound={state.playSound}
          />
        </div>
      </main>

      {/* MODAL: AJUSTES Y CONFIGURACIÓN */}
      <DniConfigModal
        isOpen={state.showConfigModal}
        onClose={() => state.setShowConfigModal(false)}
        totalSlots={state.totalSlots}
        setTotalSlots={state.setTotalSlots}
        printSize={state.printSize}
        setPrintSize={state.setPrintSize}
        loadedCount={state.stats.ready + state.stats.partial}
        onExportLocalBackup={state.exportLocalBackup}
        onImportLocalBackup={state.importLocalBackup}
        onOpenDeleteConfirm={() => state.setShowDeleteConfirmModal(true)}
        showToast={state.showToast}
      />

      {/* MODAL: VISTA PREVIA HOJA A4 REAL */}
      <DniPreviewModal
        isOpen={state.showPreviewModal}
        onClose={() => state.setShowPreviewModal(false)}
        activeSlot={state.activeSlot}
        activeSlotId={state.activeSlotId}
        printSize={state.printSize}
        padNum={state.padNum}
      />

      {/* MODAL: CONVERSOR DOCX A PDF */}
      <DniPdfConverterModal
        isOpen={state.showPdfModal}
        onClose={() => state.setShowPdfModal(false)}
        pdfFolderPath={exportOps.pdfFolderPath}
        onPickPdfFolder={exportOps.handlePickPdfFolder}
        pdfScanCount={exportOps.pdfScanCount}
        pdfDestOption={exportOps.pdfDestOption}
        setPdfDestOption={exportOps.setPdfDestOption}
        pdfConverting={exportOps.pdfConverting}
        pdfProgressMsg={exportOps.pdfProgressMsg}
        pdfProgressPercent={exportOps.pdfProgressPercent}
        pdfSuccessDone={exportOps.pdfSuccessDone}
        pdfConvertedInfo={exportOps.pdfConvertedInfo}
        pdfDirHandle={exportOps.pdfDirHandle}
        onStartPdfConversion={exportOps.handleStartPdfConversion}
      />

      {/* MODAL: VINCULAR CON CLIENTE O GUÍA AMEX (intacto fuera de alcance) */}
      <DniLinkClientModal
        isOpen={state.showAmexLinkModal}
        onClose={() => state.setShowAmexLinkModal(false)}
        activeSlotId={state.activeSlotId}
        activeSlot={state.activeSlot}
        clientes={clientes}
        paquetes={paquetes}
        updateSlot={state.updateSlot}
        showToast={state.showToast}
        padNum={state.padNum}
      />

      {/* MODAL: ZOOM / AMPLIAR DNI */}
      <DniZoomModal
        zoomImage={state.zoomImage}
        onClose={() => state.setZoomImage(null)}
        onRotate={(deg) => {
          if (state.zoomImage?.side) {
            state.rotateSide(state.zoomImage.side, deg);
            state.setZoomImage((prev) =>
              prev ? { ...prev, rotation: (((prev.rotation + deg) % 360) + 360) % 360 } : null
            );
          }
        }}
        onSetRotation={(deg) => {
          if (state.zoomImage?.side) {
            state.setSideRotation(state.zoomImage.side, deg);
            state.setZoomImage((prev) =>
              prev ? { ...prev, rotation: ((deg % 360) + 360) % 360 } : null
            );
          }
        }}
      />

      {/* MODAL: RECORTAR Y AUTO-ENCUADRAR DNI */}
      <DniCropModal
        cropTarget={state.cropTarget}
        onClose={() => state.setCropTarget(null)}
        onApply={state.applyCroppedImage}
      />

      {/* MODAL: CONFIRMACIÓN ELEGANTE DE BORRADO DE LOTE */}
      <DniDeleteConfirmModal
        isOpen={state.showDeleteConfirmModal}
        onClose={() => state.setShowDeleteConfirmModal(false)}
        totalSlots={state.totalSlots}
        padNum={state.padNum}
        onCleared={() => {
          state.clearLocalDraft();
          batchAi.dismissBatchIssues();
          state.setSlotsData({});
          state.setActiveSlotId(1);
          state.setSearchQuery('');
          state.setCurrentFilter('all');
          state.setShowDeleteConfirmModal(false);
          state.setShowConfigModal(false);
        }}
        showToast={state.showToast}
      />

      {/* TOAST CONTAINER FLOTANTE */}
      <div className="toast-container">
        {state.toasts.map((t) => (
          <div key={t.id} className={`toast ${t.type}`}>
            <span>{t.text}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
