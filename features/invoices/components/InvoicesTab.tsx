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
import './invoices.css';
import '../styles/invoices-light.css';
import '../styles/invoice-editor.css';
import { useInvoice } from '../hooks/useInvoice';
import { InvoiceControlPanel } from './InvoiceControlPanel';
import { InvoiceDocumentPreview } from './InvoiceDocumentPreview';
import { useMobileOverlayLock } from '@/lib/ui/useMobileOverlayLock';

interface InvoicesTabProps {
  currentUser?: { nombre?: string; email?: string; rol?: string; id?: string } | null;
}

export default function InvoicesTab({ currentUser }: InvoicesTabProps) {
  const {
    invoiceData,
    toastMessage,
    isExporting,
    historial,
    isHistorialOpen,
    setIsHistorialOpen,
    isPasteModalOpen,
    setIsPasteModalOpen,
    pasteRawText,
    setPasteRawText,
    updateInvoiceNumber,
    generateRandomInvoiceNumber,
    updateInvoiceDate,
    updateInvoiceDueDate,
    setTodayDates,
    updateBillTo,
    updateShipTo,
    addItem,
    removeItem,
    updateItem,
    updateInvoiceAmount,
    handleProcessPasteText,
    handleDirectPasteFromClipboard,
    handleClearItems,
    handleClearRecipients,
    handleResetToDefault,
    handleRestoreFromHistorial,
    handleDeleteHistorialItem,
    handleExportDocx,
    handleExportPdf,
    handlePrint
  } = useInvoice(currentUser);

  const [mobilePane, setMobilePane] = useState<'editor' | 'preview'>('editor');

  useMobileOverlayLock(isHistorialOpen || isPasteModalOpen, {
    onEscape: () => {
      if (isPasteModalOpen) setIsPasteModalOpen(false);
      else if (isHistorialOpen) setIsHistorialOpen(false);
    },
  });

  return (
    <div className="invoice-wrapper">
      {/* Cabecera superior limpia a todo ancho (igual a Formato de Entrega) */}
      <header className="inv-ed-topbar no-print">
        <div className="inv-ed-topbar__left">
          <h1 className="inv-ed-topbar__title">Facturas / Invoices USA</h1>
          <span className="inv-ed-topbar__subtitle">
            Emisión en A4 y Word
          </span>
        </div>

        <div className="inv-ed-topbar__actions">
          <button
            type="button"
            className="amex-btn"
            onClick={() => setIsHistorialOpen(true)}
            title="Ver facturas guardadas"
          >
            <History size={14} strokeWidth={1.8} />
            <span>Historial</span>
            {historial.length > 0 && (
              <span className="inv-ed-history-badge">{historial.length}</span>
            )}
          </button>

          <button
            type="button"
            className="amex-btn amex-btn--ghost"
            onClick={handleResetToDefault}
            title="Restablecer ejemplo de factura"
          >
            <RotateCcw size={14} strokeWidth={1.8} />
            <span>Restablecer</span>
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
            title="Descargar archivo PDF"
          >
            <FileDown size={14} strokeWidth={1.8} />
            <span>PDF</span>
          </button>

          <button
            type="button"
            className="amex-btn amex-btn--primary"
            onClick={handlePrint}
            disabled={isExporting}
            title="Imprimir directamente en A4 (sin encabezados del navegador)"
          >
            <Printer size={14} strokeWidth={1.9} />
            <span>Imprimir A4</span>
          </button>
        </div>
      </header>

      {/* Selector móvil Editor / Vista Previa (oculto en PC) */}
      <div className="invoice-mobile-pane-tabs no-print" role="tablist" aria-label="Vista móvil de factura">
        <button
          type="button"
          role="tab"
          aria-selected={mobilePane === 'editor'}
          className={`invoice-mobile-pane-tab ${mobilePane === 'editor' ? 'is-active' : ''}`}
          onClick={() => setMobilePane('editor')}
        >
          <AppIcon className="fa-solid fa-pen-to-square" aria-hidden="true" /> Editor
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mobilePane === 'preview'}
          className={`invoice-mobile-pane-tab ${mobilePane === 'preview' ? 'is-active' : ''}`}
          onClick={() => setMobilePane('preview')}
        >
          <AppIcon className="fa-solid fa-file-invoice" aria-hidden="true" /> Vista Previa A4
        </button>
      </div>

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

      {/* Grid Principal: Formulario de Control (Izquierda) + Hoja A4 Visual (Derecha) */}
      <div className={`invoice-grid invoice-mobile-show-${mobilePane}`}>
        <InvoiceControlPanel
          data={invoiceData}
          historial={historial}
          isHistorialOpen={isHistorialOpen}
          setIsHistorialOpen={setIsHistorialOpen}
          isPasteModalOpen={isPasteModalOpen}
          setIsPasteModalOpen={setIsPasteModalOpen}
          pasteRawText={pasteRawText}
          setPasteRawText={setPasteRawText}
          onUpdateInvoiceNumber={updateInvoiceNumber}
          onGenerateRandomNumber={generateRandomInvoiceNumber}
          onUpdateInvoiceDate={updateInvoiceDate}
          onUpdateInvoiceDueDate={updateInvoiceDueDate}
          onSetTodayDates={setTodayDates}
          onUpdateBillTo={updateBillTo}
          onUpdateShipTo={updateShipTo}
          onAddItem={addItem}
          onRemoveItem={removeItem}
          onUpdateItem={updateItem}
          onUpdateInvoiceAmount={updateInvoiceAmount}
          onProcessPasteText={handleProcessPasteText}
          onDirectPasteFromClipboard={handleDirectPasteFromClipboard}
          onClearItems={handleClearItems}
          onClearRecipients={handleClearRecipients}
          onRestoreFromHistorial={handleRestoreFromHistorial}
          onDeleteHistorialItem={handleDeleteHistorialItem}
        />

        <InvoiceDocumentPreview data={invoiceData} />
      </div>
    </div>
  );
}
