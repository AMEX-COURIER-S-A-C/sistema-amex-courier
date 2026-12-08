'use client';

import React, { useState } from 'react';
import './invoices.css';
import { useInvoice } from '../hooks/useInvoice';
import { InvoiceControlPanel } from './InvoiceControlPanel';
import { InvoiceDocumentPreview } from './InvoiceDocumentPreview';
import { useMobileOverlayLock } from '@/lib/ui/useMobileOverlayLock';
import type { Cliente } from '@/types';

interface InvoicesTabProps {
  clientes?: Cliente[];
  currentUser?: { nombre?: string; email?: string; rol?: string; id?: string } | null;
}

export default function InvoicesTab({ clientes = [], currentUser }: InvoicesTabProps) {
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
    copyBillToToShipTo,
    handleSelectCliente,
    addItem,
    removeItem,
    updateItem,
    updateInvoiceAmount,
    handleProcessPasteText,
    handleDirectPasteFromClipboard,
    handleClearItems,
    handleClearRecipients,
    handleResetToDefault,
    handleSaveToHistorial,
    handleRestoreFromHistorial,
    handleDeleteHistorialItem,
    handleExportDocx,
    handleExportPdf,
    handlePrint
  } = useInvoice();

  const [mobilePane, setMobilePane] = useState<'editor' | 'preview'>('editor');

  useMobileOverlayLock(isHistorialOpen || isPasteModalOpen, {
    onEscape: () => {
      if (isPasteModalOpen) setIsPasteModalOpen(false);
      else if (isHistorialOpen) setIsHistorialOpen(false);
    },
  });

  return (
    <div className="invoice-wrapper">
      {/* Selector móvil Editor / Vista Previa (oculto en PC) */}
      <div className="invoice-mobile-pane-tabs no-print" role="tablist" aria-label="Vista móvil de factura">
        <button
          type="button"
          role="tab"
          aria-selected={mobilePane === 'editor'}
          className={`invoice-mobile-pane-tab ${mobilePane === 'editor' ? 'is-active' : ''}`}
          onClick={() => setMobilePane('editor')}
        >
          <i className="fa-solid fa-pen-to-square" aria-hidden="true" /> Editor
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mobilePane === 'preview'}
          className={`invoice-mobile-pane-tab ${mobilePane === 'preview' ? 'is-active' : ''}`}
          onClick={() => setMobilePane('preview')}
        >
          <i className="fa-solid fa-file-invoice" aria-hidden="true" /> Vista Previa A4
        </button>
      </div>
      {/* Toast Flotante de Notificaciones */}
      {toastMessage && (
        <div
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
          <i className="fa-solid fa-circle-check text-sky-400"></i>
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Grid Principal: Formulario de Control (Izquierda) + Hoja A4 Visual (Derecha) */}
      <div className={`invoice-grid invoice-mobile-show-${mobilePane}`}>
        <InvoiceControlPanel
          data={invoiceData}
          clientes={clientes}
          isExporting={isExporting}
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
          onCopyBillToToShipTo={copyBillToToShipTo}
          onSelectCliente={handleSelectCliente}
          onAddItem={addItem}
          onRemoveItem={removeItem}
          onUpdateItem={updateItem}
          onUpdateInvoiceAmount={updateInvoiceAmount}
          onProcessPasteText={handleProcessPasteText}
          onDirectPasteFromClipboard={handleDirectPasteFromClipboard}
          onClearItems={handleClearItems}
          onClearRecipients={handleClearRecipients}
          onResetToDefault={handleResetToDefault}
          onSaveToHistorial={handleSaveToHistorial}
          onRestoreFromHistorial={handleRestoreFromHistorial}
          onDeleteHistorialItem={handleDeleteHistorialItem}
          onExportDocx={handleExportDocx}
          onExportPdf={handleExportPdf}
          onPrint={handlePrint}
        />

        <InvoiceDocumentPreview data={invoiceData} />
      </div>
    </div>
  );
}
