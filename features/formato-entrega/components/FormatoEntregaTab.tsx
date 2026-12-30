'use client';

import AppIcon from '@/components/ui/AppIcon';
import React, { useState } from 'react';
import {
  CheckCircle2,
  FileDown,
  FileText,
  History,
  Printer,
  RotateCcw,
} from 'lucide-react';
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
    handleAddEmptyPackage,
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
      {/* Cabecera superior limpia a todo ancho */}
      <header className="fe-topbar no-print">
        <div className="fe-topbar__left">
          <h1 className="fe-topbar__title">Formato de Entrega</h1>
          <span className="fe-topbar__subtitle">
            Acta oficial con cruce de paquetes TIB
          </span>
        </div>

        <div className="fe-topbar__actions">
          <button
            type="button"
            className="amex-btn"
            onClick={() => setIsHistorialOpen(true)}
            title="Ver actas guardadas"
          >
            <History size={14} strokeWidth={1.8} />
            <span>Historial</span>
            {historial.length > 0 && (
              <span className="fe-history-badge">{historial.length}</span>
            )}
          </button>

          <button
            type="button"
            className="amex-btn amex-btn--ghost"
            onClick={handleResetForm}
            title="Limpiar formulario"
            aria-label="Limpiar formulario"
          >
            <RotateCcw size={14} strokeWidth={1.8} />
            <span>Limpiar</span>
          </button>

          <button
            type="button"
            className="amex-btn"
            onClick={handleExportDocx}
            disabled={isExporting}
            title="Descargar en Word (.docx) editable"
          >
            <FileText size={14} strokeWidth={1.8} />
            <span>Word</span>
          </button>

          <button
            type="button"
            className="amex-btn"
            onClick={handleExportPdf}
            disabled={isExporting}
            title="Descargar archivo PDF multipágina"
          >
            <FileDown size={14} strokeWidth={1.8} />
            <span>PDF</span>
          </button>

          <button
            type="button"
            className="amex-btn amex-btn--primary"
            onClick={handlePrint}
            disabled={isExporting}
            title="Imprimir directamente en A4 multipágina (sin encabezados del navegador)"
          >
            <Printer size={14} strokeWidth={1.9} />
            <span>Imprimir A4</span>
          </button>
        </div>
      </header>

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
            top: '60px',
            right: '20px',
            background: 'var(--amex-surface-elevated, var(--amex-surface))',
            border: '1px solid var(--amex-border-strong)',
            color: 'var(--amex-ink)',
            padding: '10px 14px',
            borderRadius: '8px',
            boxShadow: 'var(--amex-shadow-overlay)',
            zIndex: 99999,
            fontWeight: 600,
            fontSize: '12.5px',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
          }}
        >
          <CheckCircle2 size={15} strokeWidth={1.9} style={{ color: 'var(--amex-ok)', flexShrink: 0 }} />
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
          isCrossingTib={isCrossingTib}
          lastCrossSummary={lastCrossSummary}
          historial={historial}
          isHistorialOpen={isHistorialOpen}
          onSetRawPasteText={setRawPasteText}
          onSetSinglePackageInput={setSinglePackageInput}
          onUpdateField={updateField}
          onSelectCliente={handleSelectCliente}
          onLoadWarehousePackages={handleLoadWarehousePackagesForClient}
          onAddEmptyPackage={handleAddEmptyPackage}
          onAddSinglePackage={handleAddSinglePackage}
          onProcessPasteText={handleProcessPasteText}
          onCrossWithTib={handleCrossWithTib}
          onUpdatePackageDetail={handleUpdatePackageDetail}
          onSortByConsignatario={handleSortByConsignatario}
          onRemovePackage={handleRemovePackage}
          onClearPackages={handleClearPackages}
          onDeduplicatePackages={handleDeduplicatePackages}
          onOpenHistorial={setIsHistorialOpen}
          onRestoreHistorial={handleRestoreFromHistorial}
          onDeleteHistorialItem={handleDeleteHistorialItem}
        />

        <ActaDocumentPreview data={formData} currentUser={currentUser} />
      </div>
    </div>
  );
}
