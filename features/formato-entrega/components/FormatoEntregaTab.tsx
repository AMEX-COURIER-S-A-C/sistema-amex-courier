'use client';

import AppIcon from '@/components/ui/AppIcon';
import React, { useState } from 'react';
import './formato-entrega.css';
import '../styles/formato-entrega-mobile.css';
import '../styles/formato-entrega-light.css';
import { useFormatoEntrega } from '../hooks/useFormatoEntrega';
import ActaControlPanel from './ActaControlPanel';
import ActaDocumentPreview from './ActaDocumentPreview';
import { useMobileOverlayLock } from '@/lib/ui/useMobileOverlayLock';
import type { Cliente, Paquete } from '@/types';

interface FormatoEntregaTabProps {
  clientes?: Cliente[];
  paquetes?: Paquete[];
  currentUser?: { nombre?: string; email?: string; rol?: string; id?: string } | null;
}

export default function FormatoEntregaTab({
  clientes = [],
  paquetes = [],
  currentUser
}: FormatoEntregaTabProps) {
  const {
    formData,
    rawPasteText,
    setRawPasteText,
    singlePackageInput,
    setSinglePackageInput,
    toastMessage,
    isExporting,
    isCrossingTib,
    lastCrossSummary,
    historial,
    isHistorialOpen,
    setIsHistorialOpen,
    updateField,
    handleSelectCliente,
    handleLoadWarehousePackagesForClient,
    handleAddSinglePackage,
    handleProcessPasteText,
    handleCrossWithTib,
    handleUpdatePackageDetail,
    handleSortByConsignatario,
    handleRemovePackage,
    handleClearPackages,
    handleDeduplicatePackages,
    handleResetForm,
    handleRestoreFromHistorial,
    handleDeleteHistorialItem,
    handlePrint,
    handleExportPdf,
    handleExportDocx,
  } = useFormatoEntrega(paquetes, currentUser);

  const [mobilePane, setMobilePane] = useState<'editor' | 'preview'>('editor');
  const [mobileZoom, setMobileZoom] = useState<'fit' | 'medium' | 'full'>('fit');

  useMobileOverlayLock(isHistorialOpen, {
    onEscape: () => setIsHistorialOpen(false),
  });

  return (
    <div className="formato-entrega-wrapper" data-mobile-zoom={mobileZoom}>
      {/* Selector móvil Formulario / Vista Previa A4 (oculto en PC) */}
      <div className="a4-mobile-pane-tabs no-print" role="tablist" aria-label="Vista móvil de acta de entrega">
        <button
          type="button"
          role="tab"
          aria-selected={mobilePane === 'editor'}
          className={`a4-mobile-pane-tab ${mobilePane === 'editor' ? 'is-active' : ''}`}
          onClick={() => setMobilePane('editor')}
        >
          <AppIcon className="fa-solid fa-pen-to-square" aria-hidden="true" /> Formulario
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mobilePane === 'preview'}
          className={`a4-mobile-pane-tab ${mobilePane === 'preview' ? 'is-active' : ''}`}
          onClick={() => setMobilePane('preview')}
        >
          <AppIcon className="fa-solid fa-file-signature" aria-hidden="true" /> Vista Previa A4
        </button>
      </div>

      {mobilePane === 'preview' && (
        <div className="a4-mobile-zoom-bar no-print">
          <span>Escala hoja A4:</span>
          <div className="a4-mobile-zoom-actions">
            <button
              type="button"
              className={`a4-mobile-zoom-btn ${mobileZoom === 'fit' ? 'is-active' : ''}`}
              onClick={() => setMobileZoom('fit')}
            >
              Ajustar
            </button>
            <button
              type="button"
              className={`a4-mobile-zoom-btn ${mobileZoom === 'medium' ? 'is-active' : ''}`}
              onClick={() => setMobileZoom('medium')}
            >
              75%
            </button>
            <button
              type="button"
              className={`a4-mobile-zoom-btn ${mobileZoom === 'full' ? 'is-active' : ''}`}
              onClick={() => setMobileZoom('full')}
            >
              100%
            </button>
          </div>
        </div>
      )}

      {/* Toast Flotante de Notificaciones */}
      {toastMessage && (
        <div
          className="no-print"
          style={{
            position: 'fixed',
            top: '20px',
            right: '20px',
            background: '#0f172a',
            border: '1.5px solid #38bdf8',
            color: '#ffffff',
            padding: '12px 20px',
            borderRadius: '10px',
            boxShadow: '0 8px 30px rgba(0,0,0,0.7)',
            zIndex: 99999,
            fontWeight: 700,
            fontSize: '0.88rem',
            display: 'flex',
            alignItems: 'center',
            gap: '10px'
          }}
        >
          <AppIcon className="fa-solid fa-circle-check text-sky-400" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Grid Principal: Panel de Control (Izquierda) + Hoja A4 Visual (Derecha) */}
      <div className={`formato-entrega-grid formato-mobile-show-${mobilePane}`}>
        <ActaControlPanel
          formData={formData}
          clientes={clientes}
          rawPasteText={rawPasteText}
          singlePackageInput={singlePackageInput}
          isExporting={isExporting}
          isCrossingTib={isCrossingTib}
          lastCrossSummary={lastCrossSummary}
          historial={historial}
          isHistorialOpen={isHistorialOpen}
          onSetRawPasteText={setRawPasteText}
          onSetSinglePackageInput={setSinglePackageInput}
          onUpdateField={updateField}
          onSelectCliente={handleSelectCliente}
          onLoadWarehousePackages={handleLoadWarehousePackagesForClient}
          onAddSinglePackage={handleAddSinglePackage}
          onProcessPasteText={handleProcessPasteText}
          onCrossWithTib={handleCrossWithTib}
          onUpdatePackageDetail={handleUpdatePackageDetail}
          onSortByConsignatario={handleSortByConsignatario}
          onRemovePackage={handleRemovePackage}
          onClearPackages={handleClearPackages}
          onDeduplicatePackages={handleDeduplicatePackages}
          onResetForm={handleResetForm}
          onPrint={handlePrint}
          onExportPdf={handleExportPdf}
          onExportDocx={handleExportDocx}
          onOpenHistorial={setIsHistorialOpen}
          onRestoreHistorial={handleRestoreFromHistorial}
          onDeleteHistorialItem={handleDeleteHistorialItem}
        />

        <ActaDocumentPreview data={formData} />
      </div>
    </div>
  );
}
