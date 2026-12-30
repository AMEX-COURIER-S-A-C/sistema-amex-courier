'use client';

import React, { useState } from 'react';
import {
  CalendarCheck,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  ClipboardPaste,
  Dices,
  Eraser,
  FolderOpen,
  History,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import Modal from '@/components/ui/Modal';
import { InvoiceData } from '../types';
import {
  filterHistorialEntries,
  formatHistorialSavedAt,
  formatInvoiceCurrency,
} from '../utils/invoiceLayoutHelpers';

interface InvoiceControlPanelProps {
  data: InvoiceData;
  historial: InvoiceData[];
  isHistorialOpen: boolean;
  setIsHistorialOpen: (open: boolean) => void;
  isPasteModalOpen: boolean;
  setIsPasteModalOpen: (open: boolean) => void;
  pasteRawText: string;
  setPasteRawText: (text: string) => void;
  onUpdateInvoiceNumber: (num: string) => void;
  onGenerateRandomNumber: () => void;
  onUpdateInvoiceDate: (date: string) => void;
  onUpdateInvoiceDueDate: (date: string) => void;
  onSetTodayDates: () => void;
  onUpdateBillTo: (name: string) => void;
  onUpdateShipTo: (name: string) => void;
  onAddItem: () => void;
  onRemoveItem: (id: string) => void;
  onUpdateItem: (id: string, field: 'name' | 'quantity' | 'unitPrice' | 'total', value: string | number) => void;
  onUpdateInvoiceAmount: (amount: string | number) => void;
  onProcessPasteText: (text: string) => void;
  onDirectPasteFromClipboard: () => void;
  onClearItems: () => void;
  onClearRecipients: () => void;
  onRestoreFromHistorial: (item: InvoiceData) => void;
  onDeleteHistorialItem: (index: number) => void;
}

export function InvoiceControlPanel({
  data,
  historial,
  isHistorialOpen,
  setIsHistorialOpen,
  isPasteModalOpen,
  setIsPasteModalOpen,
  pasteRawText,
  setPasteRawText,
  onUpdateInvoiceNumber,
  onGenerateRandomNumber,
  onUpdateInvoiceDate,
  onUpdateInvoiceDueDate,
  onSetTodayDates,
  onUpdateBillTo,
  onUpdateShipTo,
  onAddItem,
  onRemoveItem,
  onUpdateItem,
  onUpdateInvoiceAmount,
  onProcessPasteText,
  onDirectPasteFromClipboard,
  onClearItems,
  onClearRecipients,
  onRestoreFromHistorial,
  onDeleteHistorialItem,
}: InvoiceControlPanelProps) {
  const [historialSearch, setHistorialSearch] = useState('');
  const [isFixedOpen, setIsFixedOpen] = useState(false);

  const closeHistorialModal = () => {
    setIsHistorialOpen(false);
    setHistorialSearch('');
  };

  const filteredHistorial = filterHistorialEntries(historial, historialSearch);

  const calculatedSum = (data.items || []).reduce((acc, curr) => {
    const val = parseFloat(String(curr.total || '0').replace('$', '').trim());
    return acc + (isNaN(val) ? 0 : val);
  }, 0).toFixed(2);

  return (
    <>
      <aside className="inv-ed-panel no-print" aria-label="Panel de configuración de factura">
        {/* 1. Número de factura */}
        <section className="inv-ed-section">
          <div className="inv-ed-section__head">
            <h2 className="inv-ed-section__title">Número de factura</h2>
          </div>

          <div className="inv-ed-row">
            <input
              type="text"
              value={data.invoiceNumber || ''}
              onChange={(e) => onUpdateInvoiceNumber(e.target.value)}
              placeholder="Ej: I000430460"
              className="inv-ed-input inv-ed-input--mono"
              style={{ fontWeight: 700 }}
            />
            <button
              type="button"
              className="amex-btn"
              onClick={onGenerateRandomNumber}
              title="Generar correlativo aleatorio"
            >
              <Dices size={14} strokeWidth={1.8} />
              <span>Aleatorio</span>
            </button>
          </div>
        </section>

        {/* 2. Fechas */}
        <section className="inv-ed-section">
          <div className="inv-ed-section__head">
            <h2 className="inv-ed-section__title">Fechas</h2>
            <button
              type="button"
              className="inv-ed-link-btn"
              onClick={onSetTodayDates}
              title="Colocar fecha actual de hoy en ambos campos"
              style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}
            >
              <CalendarCheck size={13} strokeWidth={1.8} />
              <span>Hoy</span>
            </button>
          </div>

          <div className="inv-ed-grid-2">
            <div className="inv-ed-field">
              <label className="inv-ed-label" htmlFor="inv-date">Emisión</label>
              <input
                id="inv-date"
                type="text"
                value={data.invoiceDate || ''}
                onChange={(e) => onUpdateInvoiceDate(e.target.value)}
                placeholder="DD/MM/YYYY"
                className="inv-ed-input inv-ed-input--mono"
              />
            </div>

            <div className="inv-ed-field">
              <div className="inv-ed-field-head">
                <label className="inv-ed-label" htmlFor="inv-due-date">Vencimiento</label>
                <button
                  type="button"
                  className="inv-ed-link-btn"
                  onClick={() => onUpdateInvoiceDueDate(data.invoiceDate || '')}
                  title="Copiar fecha de emisión"
                  style={{ fontSize: 11 }}
                >
                  = Emisión
                </button>
              </div>
              <input
                id="inv-due-date"
                type="text"
                value={data.invoiceDueDate || ''}
                onChange={(e) => onUpdateInvoiceDueDate(e.target.value)}
                placeholder="DD/MM/YYYY"
                className="inv-ed-input inv-ed-input--mono"
              />
            </div>
          </div>
        </section>

        {/* 3. Destinatarios */}
        <section className="inv-ed-section">
          <div className="inv-ed-section__head">
            <h2 className="inv-ed-section__title">Destinatarios</h2>
            <button
              type="button"
              className="amex-btn amex-btn--danger-ghost"
              style={{ height: 26, fontSize: 11.5 }}
              onClick={onClearRecipients}
              title="Vaciar Bill To y Ship To"
            >
              <Trash2 size={12} strokeWidth={1.8} />
              <span>Limpiar</span>
            </button>
          </div>

          <div className="inv-ed-field">
            <label className="inv-ed-label" htmlFor="inv-bill-to">Bill To</label>
            <input
              id="inv-bill-to"
              type="text"
              value={data.billToName || ''}
              onChange={(e) => {
                const val = e.target.value;
                onUpdateBillTo(val);
                onUpdateShipTo(val);
              }}
              placeholder="Nombre completo del cliente"
              className="inv-ed-input"
              style={{ fontWeight: 600 }}
            />
          </div>

          <div className="inv-ed-field">
            <label className="inv-ed-label" htmlFor="inv-ship-to">Ship To</label>
            <input
              id="inv-ship-to"
              type="text"
              value={data.shipToName || ''}
              onChange={(e) => {
                const val = e.target.value;
                onUpdateShipTo(val);
                onUpdateBillTo(val);
              }}
              placeholder="Nombre completo del destinatario"
              className="inv-ed-input"
              style={{ fontWeight: 600 }}
            />
          </div>
        </section>

        {/* 4. Ítems */}
        <section className="inv-ed-section">
          <div className="inv-ed-section__head">
            <h2 className="inv-ed-section__title">Ítems ({data.items?.length || 0})</h2>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="amex-btn"
                style={{ height: 28, fontSize: 11.5 }}
                onClick={onDirectPasteFromClipboard}
                title="Pegar filas copiadas desde Excel"
              >
                <ClipboardCheck size={13} strokeWidth={1.8} />
                <span>Pegar Excel</span>
              </button>

              <button
                type="button"
                className="amex-btn amex-btn--primary"
                style={{ height: 28, fontSize: 11.5 }}
                onClick={onAddItem}
              >
                <Plus size={13} strokeWidth={2} />
                <span>Agregar</span>
              </button>
            </div>
          </div>

          <div className="inv-ed-items-box">
            <div className="inv-ed-items-head">
              <div>Descripción</div>
              <div style={{ textAlign: 'center' }}>Cant.</div>
              <div style={{ textAlign: 'right' }}>Unit $</div>
              <div style={{ textAlign: 'right' }}>Total $</div>
              <div />
            </div>

            <div className="inv-ed-items-list">
              {(data.items || []).map((item, index) => (
                <div key={item.id || index} className="inv-ed-item-row">
                  <input
                    type="text"
                    value={item.name || ''}
                    onChange={(e) => onUpdateItem(item.id, 'name', e.target.value.toUpperCase())}
                    placeholder="Descripción del ítem"
                    className="inv-ed-item-input"
                    style={{ textTransform: 'uppercase' }}
                  />

                  <input
                    type="number"
                    min="1"
                    step="1"
                    value={item.quantity ?? ''}
                    onChange={(e) => onUpdateItem(item.id, 'quantity', e.target.value)}
                    onWheel={(e) => (e.target as HTMLElement).blur()}
                    className="inv-ed-item-input inv-ed-item-input--num inv-ed-item-input--center"
                  />

                  <input
                    type="number"
                    step="0.01"
                    value={item.unitPrice ?? ''}
                    onChange={(e) => onUpdateItem(item.id, 'unitPrice', e.target.value)}
                    onWheel={(e) => (e.target as HTMLElement).blur()}
                    placeholder="0.00"
                    className="inv-ed-item-input inv-ed-item-input--num"
                  />

                  <input
                    type="number"
                    step="0.01"
                    value={item.total ?? ''}
                    onChange={(e) => onUpdateItem(item.id, 'total', e.target.value)}
                    onWheel={(e) => (e.target as HTMLElement).blur()}
                    placeholder="0.00"
                    className="inv-ed-item-input inv-ed-item-input--num inv-ed-item-input--total"
                    title="Total de la fila"
                  />

                  <button
                    type="button"
                    className="amex-btn amex-btn--ghost amex-btn--icon"
                    style={{ width: 26, height: 26 }}
                    onClick={() => onRemoveItem(item.id)}
                    aria-label="Eliminar ítem"
                    title="Eliminar ítem"
                  >
                    <Trash2 size={13} strokeWidth={1.8} />
                  </button>
                </div>
              ))}

              {(!data.items || data.items.length === 0) && (
                <div style={{ padding: '20px 12px', textAlign: 'center', fontSize: 12, color: 'var(--amex-ink-muted)' }}>
                  No hay ítems. Usa <strong>Agregar</strong> o <strong>Pegar Excel</strong>.
                </div>
              )}
            </div>

            <div className="inv-ed-items-foot">
              <button
                type="button"
                className="amex-btn amex-btn--danger-ghost"
                style={{ height: 26, fontSize: 11 }}
                onClick={onClearItems}
                disabled={!data.items || data.items.length === 0}
              >
                <Trash2 size={11} strokeWidth={1.8} />
                <span>Vaciar ítems</span>
              </button>

              <span>
                Subtotal: <strong>${calculatedSum}</strong>
              </span>
            </div>
          </div>
        </section>

        {/* 5. Monto total */}
        <section className="inv-ed-section">
          <div className="inv-ed-section__head">
            <h2 className="inv-ed-section__title">Monto total</h2>
          </div>

          <div className="inv-ed-row">
            <div className="inv-ed-amount-wrap">
              <span className="inv-ed-amount-prefix">$</span>
              <input
                type="text"
                value={String(data.invoiceAmount || '').replace('$', '')}
                onChange={(e) => onUpdateInvoiceAmount(e.target.value)}
                placeholder="0.00"
                className="inv-ed-input inv-ed-input--amount"
              />
            </div>

            <button
              type="button"
              className="amex-btn"
              onClick={() => onUpdateInvoiceAmount(calculatedSum)}
              title="Sincronizar con la suma de los ítems"
            >
              <RefreshCw size={13} strokeWidth={1.8} />
              <span>Auto-suma</span>
            </button>
          </div>
        </section>

        {/* 6. Datos fijos de la plantilla (colapsable) */}
        <section className="inv-ed-section">
          <button
            type="button"
            className="inv-ed-accordion-btn"
            aria-expanded={isFixedOpen}
            onClick={() => setIsFixedOpen((prev) => !prev)}
          >
            <span className="inv-ed-section__title">Datos fijos de la plantilla</span>
            {isFixedOpen ? (
              <ChevronUp size={16} strokeWidth={1.8} style={{ color: 'var(--amex-ink-muted)' }} />
            ) : (
              <ChevronDown size={16} strokeWidth={1.8} style={{ color: 'var(--amex-ink-muted)' }} />
            )}
          </button>

          {isFixedOpen && (
            <div className="inv-ed-fixed-grid">
              <div>
                <strong>Empresa</strong>
                <span>{data.companyName}</span>
              </div>
              <div>
                <strong>Términos</strong>
                <span>{data.paymentTerms}</span>
              </div>
              <div>
                <strong>Dirección</strong>
                <span>{data.companyAddress}</span>
              </div>
              <div>
                <strong>Creado por</strong>
                <span>{!data.createdBy || /^order\s+ron?xana$/i.test(data.createdBy.trim()) ? 'Roxana' : data.createdBy}</span>
              </div>
              <div style={{ gridColumn: '1 / -1' }}>
                <strong>Teléfono</strong>
                <span>{data.companyCityPhone}</span>
              </div>
            </div>
          )}
        </section>
      </aside>

      {/* Modal: Pegado rápido desde Excel */}
      <Modal
        isOpen={isPasteModalOpen}
        onClose={() => setIsPasteModalOpen(false)}
        title="Pegar ítems desde Excel"
        subtitle="Columnas: Nombre | Cantidad | Precio unitario"
        icon={<ClipboardPaste size={18} strokeWidth={1.8} />}
        maxWidth="md"
        tone="light"
        footer={
          <>
            <button
              type="button"
              className="amex-btn amex-btn--danger-ghost"
              onClick={() => setPasteRawText('')}
              disabled={!pasteRawText}
              style={{ marginRight: 'auto' }}
            >
              <Eraser size={13} strokeWidth={1.8} />
              <span>Limpiar</span>
            </button>
            <button
              type="button"
              className="amex-btn"
              onClick={() => setIsPasteModalOpen(false)}
            >
              Cancelar
            </button>
            <button
              type="button"
              className="amex-btn amex-btn--primary"
              onClick={() => onProcessPasteText(pasteRawText)}
              disabled={!pasteRawText.trim()}
            >
              Insertar ítems
            </button>
          </>
        }
      >
        <textarea
          rows={8}
          value={pasteRawText}
          onChange={(e) => setPasteRawText(e.target.value)}
          placeholder={'ZAPATILLAS NIKE BLANCA\t1\t24.47\nZAPATILLAS NIKE NEGRAS\t1\t24.47'}
          className="inv-ed-textarea inv-ed-input--mono"
          style={{ minHeight: 180 }}
        />
      </Modal>

      {/* Modal: Historial de facturas */}
      <Modal
        isOpen={isHistorialOpen}
        onClose={closeHistorialModal}
        title="Historial de Facturas"
        subtitle={`${historial.length} ${historial.length === 1 ? 'factura registrada' : 'facturas registradas'}`}
        icon={<History size={18} strokeWidth={1.8} />}
        maxWidth="lg"
        tone="light"
      >
        {historial.length > 0 && (
          <div className="inv-ed-search-wrap">
            <Search size={14} strokeWidth={1.8} className="inv-ed-search-icon" aria-hidden="true" />
            <input
              type="text"
              value={historialSearch}
              onChange={(e) => setHistorialSearch(e.target.value)}
              placeholder="Buscar por N° Invoice o cliente..."
              className="inv-ed-input"
              style={{ paddingLeft: 32, paddingRight: historialSearch ? 32 : 10 }}
            />
            {historialSearch && (
              <button
                type="button"
                onClick={() => setHistorialSearch('')}
                aria-label="Limpiar búsqueda"
                style={{
                  position: 'absolute',
                  right: 8,
                  top: '50%',
                  transform: 'translateY(-50%)',
                  background: 'none',
                  border: 'none',
                  color: 'var(--amex-ink-muted)',
                  cursor: 'pointer',
                  display: 'inline-flex',
                }}
              >
                <X size={14} strokeWidth={2} />
              </button>
            )}
          </div>
        )}

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {filteredHistorial.map(({ item, originalIndex }) => {
            const isCurrent = Boolean(item.invoiceNumber && item.invoiceNumber === data.invoiceNumber);
            const amountText =
              formatInvoiceCurrency(item.invoiceAmount) ||
              `$${String(item.invoiceAmount || '0.00').replace('$', '')}`;
            const itemsCount = item.items?.length || 0;

            return (
              <div
                key={item.id || `${item.invoiceNumber}-${originalIndex}`}
                className={`inv-ed-historial-row ${isCurrent ? 'is-current' : ''}`}
              >
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--amex-ink)', display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span className="amex-mono" style={{ color: 'var(--amex-brand)' }}>{item.invoiceNumber || 'S/N'}</span>
                    <span>{item.billToName || 'Sin cliente'}</span>
                    {isCurrent && <span className="amex-status-tag amex-status-tag--info">En vista</span>}
                  </div>
                  <div style={{ fontSize: 11.5, color: 'var(--amex-ink-muted)', marginTop: 2 }}>
                    <strong className="amex-mono" style={{ color: 'var(--amex-ok)' }}>{amountText}</strong>
                    {' · '}
                    {itemsCount} {itemsCount === 1 ? 'ítem' : 'ítems'}
                    {' · '}
                    <span className="amex-mono">{formatHistorialSavedAt(item.savedAt)}</span>
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                  <button
                    type="button"
                    className="amex-btn"
                    style={{ height: 28, fontSize: 11.5 }}
                    onClick={() => {
                      onRestoreFromHistorial(item);
                      setHistorialSearch('');
                    }}
                  >
                    <FolderOpen size={13} strokeWidth={1.8} />
                    <span>Cargar</span>
                  </button>
                  <button
                    type="button"
                    className="amex-btn amex-btn--danger-ghost amex-btn--icon"
                    style={{ width: 28, height: 28 }}
                    onClick={() => onDeleteHistorialItem(originalIndex)}
                    title="Eliminar del historial"
                    aria-label={`Eliminar factura ${item.invoiceNumber || ''}`}
                  >
                    <Trash2 size={13} strokeWidth={1.8} />
                  </button>
                </div>
              </div>
            );
          })}

          {historial.length === 0 && (
            <div style={{ padding: '28px 16px', textAlign: 'center', fontSize: 13, color: 'var(--amex-ink-muted)' }}>
              No hay facturas guardadas en el historial todavía.
            </div>
          )}

          {historial.length > 0 && filteredHistorial.length === 0 && (
            <div style={{ padding: '24px 16px', textAlign: 'center', fontSize: 12.5, color: 'var(--amex-ink-muted)' }}>
              Sin resultados para «{historialSearch}».
            </div>
          )}
        </div>
      </Modal>
    </>
  );
}
