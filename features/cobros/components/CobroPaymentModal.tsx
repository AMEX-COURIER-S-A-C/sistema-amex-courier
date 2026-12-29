'use client';

import React, { useState, useMemo } from 'react';
import { useMobileOverlayLock } from '@/lib/ui/useMobileOverlayLock';
import { X, CheckCircle2, Clock, AlertCircle, Package } from 'lucide-react';
import { ClienteCobroLote, CotizacionKambista, MetodoPagoCobro, VoucherCobroItem } from '../types';
import { parseMoneyOrZero } from '@/lib/utils/money';

export type EstadoPagoModal = 'PAGADO' | 'PARCIAL' | 'FALTA';

interface CobroPaymentModalProps {
  isOpen: boolean;
  onClose: () => void;
  lote: ClienteCobroLote | null;
  cotizacionKambista?: CotizacionKambista;
  onConfirmPago: (params: {
    loteId: string;
    estadoPago: EstadoPagoModal;
    wrIdsSeleccionados: string[];
    moneda: 'USD' | 'PEN';
    montoTotalPagado: number;
    metodoPago?: MetodoPagoCobro;
    notas?: string;
    voucherItem?: VoucherCobroItem;
  }) => void;
}

export const CobroPaymentModal: React.FC<CobroPaymentModalProps> = (props) => {
  if (!props.isOpen || !props.lote) return null;
  return <CobroPaymentModalContent key={props.lote.id} {...props} lote={props.lote} />;
};

const CobroPaymentModalContent: React.FC<CobroPaymentModalProps & { lote: ClienteCobroLote }> = ({
  onClose,
  lote,
  onConfirmPago,
}) => {
  useMobileOverlayLock(true, { onEscape: onClose });

  const initialEstado: EstadoPagoModal =
    lote.estadoGlobalPago === 'PAGADO'
      ? 'PAGADO'
      : lote.estadoGlobalPago === 'PARCIAL'
      ? 'PARCIAL'
      : 'PAGADO';

  const initialMoneda: 'USD' | 'PEN' = lote.monedaPago === 'PEN' ? 'PEN' : 'USD';

  const initialSelectedWrs = useMemo(() => {
    const paidIds = lote.itemsWR.filter((w) => w.estadoPago === 'PAGADO').map((w) => w.id);
    if (lote.estadoGlobalPago === 'PARCIAL' && paidIds.length > 0) return paidIds;
    return lote.itemsWR.map((w) => w.id);
  }, [lote]);

  const initialAmount = useMemo(() => {
    if (lote.montoPagado && lote.montoPagado > 0) return lote.montoPagado.toFixed(2);
    if (lote.totalPagadoUsd > 0) return lote.totalPagadoUsd.toFixed(2);
    return lote.totalPrecioUsd > 0 ? lote.totalPrecioUsd.toFixed(2) : '';
  }, [lote]);

  const [estadoPago, setEstadoPago] = useState<EstadoPagoModal>(initialEstado);
  const [moneda, setMoneda] = useState<'USD' | 'PEN'>(initialMoneda);
  const [montoInput, setMontoInput] = useState<string>(initialAmount);
  const [montoEditadoManual, setMontoEditadoManual] = useState<boolean>(
    Boolean(lote.montoPagado && lote.montoPagado > 0)
  );
  const [selectedWrIds, setSelectedWrIds] = useState<string[]>(initialSelectedWrs);
  const [notas, setNotas] = useState<string>(lote.observacionesLote || '');

  const totalSeleccionadoUsd = useMemo(() => {
    const sum = lote.itemsWR.reduce(
      (acc, w) => (selectedWrIds.includes(w.id) ? acc + w.precioUsd : acc),
      0
    );
    return Math.round(sum * 100) / 100;
  }, [lote.itemsWR, selectedWrIds]);

  const handleChangeEstado = (next: EstadoPagoModal) => {
    setEstadoPago(next);
    if (next === 'FALTA') {
      setSelectedWrIds([]);
      setMontoInput('0');
      setMontoEditadoManual(false);
    } else if (next === 'PAGADO') {
      const allIds = lote.itemsWR.map((w) => w.id);
      setSelectedWrIds(allIds);
      if (moneda === 'USD' && (!montoEditadoManual || Number(montoInput) <= 0)) {
        setMontoInput(lote.totalPrecioUsd.toFixed(2));
      }
    } else if (next === 'PARCIAL') {
      if (selectedWrIds.length === 0 && lote.itemsWR.length > 0) {
        setSelectedWrIds([lote.itemsWR[0].id]);
      }
      if (Number(montoInput) === 0 && moneda === 'USD') {
        setMontoInput('');
      }
    }
  };

  const handleChangeMoneda = (nextMoneda: 'USD' | 'PEN') => {
    if (nextMoneda === moneda) return;
    setMoneda(nextMoneda);
    setMontoEditadoManual(false);
    // Nunca arrastrar un monto en USD como si fuera PEN ($50 -> S/ 50)
    if (nextMoneda === 'USD' && estadoPago === 'PAGADO') {
      setMontoInput(totalSeleccionadoUsd.toFixed(2));
    } else {
      setMontoInput('');
    }
  };

  const toggleWr = (id: string) => {
    setSelectedWrIds((prev) => {
      const next = prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id];
      if (!montoEditadoManual && moneda === 'USD') {
        const nextSum = lote.itemsWR.reduce(
          (acc, w) => (next.includes(w.id) ? acc + w.precioUsd : acc),
          0
        );
        setMontoInput(nextSum > 0 ? (Math.round(nextSum * 100) / 100).toFixed(2) : '');
      }
      if (next.length === 0) {
        setEstadoPago('FALTA');
      } else if (next.length < lote.itemsWR.length && estadoPago === 'PAGADO') {
        setEstadoPago('PARCIAL');
      }
      return next;
    });
  };

  const toggleAllWrs = () => {
    if (selectedWrIds.length === lote.itemsWR.length) {
      setSelectedWrIds([]);
      if (!montoEditadoManual && moneda === 'USD') setMontoInput('0');
    } else {
      const allIds = lote.itemsWR.map((w) => w.id);
      setSelectedWrIds(allIds);
      if (!montoEditadoManual && moneda === 'USD') {
        setMontoInput(lote.totalPrecioUsd.toFixed(2));
      }
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsedAmount = estadoPago === 'FALTA' ? 0 : Math.max(0, parseMoneyOrZero(montoInput));
    if (estadoPago !== 'FALTA' && parsedAmount <= 0) {
      return;
    }

    onConfirmPago({
      loteId: lote.id,
      estadoPago,
      wrIdsSeleccionados: estadoPago === 'FALTA' ? [] : selectedWrIds,
      moneda,
      montoTotalPagado: parsedAmount,
      metodoPago: 'OTRO',
      notas: notas.trim(),
    });
    onClose();
  };

  const isNoPagado = estadoPago === 'FALTA';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Registrar pago de ${lote.clienteNombre}`}
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1400,
        background: 'rgba(15, 23, 42, 0.5)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
      }}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: 480,
          maxHeight: '90vh',
          background: 'var(--amex-surface, #ffffff)',
          border: '1px solid var(--amex-border-strong, #cbd2df)',
          borderRadius: 10,
          boxShadow: '0 20px 48px -12px rgba(15, 23, 42, 0.25)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        {/* Header */}
        <div
          style={{
            padding: '14px 18px',
            background: 'var(--amex-surface-header, #fafbfc)',
            borderBottom: '1px solid var(--amex-border, #e2e6ed)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
          }}
        >
          <div style={{ minWidth: 0 }}>
            <h3
              style={{
                margin: 0,
                fontSize: 15,
                fontWeight: 700,
                color: 'var(--amex-ink, #0f172a)',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {lote.clienteNombre}
            </h3>
            <p style={{ margin: '2px 0 0 0', fontSize: 12, color: 'var(--amex-ink-muted, #64748b)' }}>
              Total facturado:{' '}
              <strong className="amex-mono" style={{ color: 'var(--amex-ink, #0f172a)' }}>
                ${lote.totalPrecioUsd.toFixed(2)}
              </strong>{' '}
              · {lote.itemsWR.length} {lote.itemsWR.length === 1 ? 'WR' : 'WRs'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            style={{
              width: 30,
              height: 30,
              borderRadius: 6,
              border: '1px solid var(--amex-border-strong, #cbd2df)',
              background: 'var(--amex-surface, #ffffff)',
              color: 'var(--amex-ink-secondary, #475569)',
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <X size={16} />
          </button>
        </div>

        {/* Body */}
        <div
          style={{
            padding: '16px 18px',
            overflowY: 'auto',
            display: 'flex',
            flexDirection: 'column',
            gap: 16,
          }}
        >
          {/* 1. Estado de pago */}
          <div>
            <label
              style={{
                display: 'block',
                fontSize: 11.5,
                fontWeight: 700,
                color: 'var(--amex-ink-secondary, #334155)',
                textTransform: 'uppercase',
                letterSpacing: '0.04em',
                marginBottom: 8,
              }}
            >
              Estado de pago
            </label>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
              <button
                type="button"
                onClick={() => handleChangeEstado('PAGADO')}
                style={{
                  padding: '9px 8px',
                  borderRadius: 7,
                  fontSize: 12.5,
                  fontWeight: 700,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                  border: estadoPago === 'PAGADO' ? '1.5px solid #15803d' : '1px solid var(--amex-border-strong, #cbd2df)',
                  background: estadoPago === 'PAGADO' ? 'var(--amex-ok-bg, #dcfce7)' : 'var(--amex-surface, #ffffff)',
                  color: estadoPago === 'PAGADO' ? 'var(--amex-ok, #14532d)' : 'var(--amex-ink-secondary, #475569)',
                }}
              >
                <CheckCircle2 size={14} />
                <span>Pagado</span>
              </button>

              <button
                type="button"
                onClick={() => handleChangeEstado('PARCIAL')}
                style={{
                  padding: '9px 8px',
                  borderRadius: 7,
                  fontSize: 12.5,
                  fontWeight: 700,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                  border: estadoPago === 'PARCIAL' ? '1.5px solid #1e40af' : '1px solid var(--amex-border-strong, #cbd2df)',
                  background: estadoPago === 'PARCIAL' ? 'var(--amex-brand-subtle, #dbeafe)' : 'var(--amex-surface, #ffffff)',
                  color: estadoPago === 'PARCIAL' ? 'var(--amex-brand, #1e3a8a)' : 'var(--amex-ink-secondary, #475569)',
                }}
              >
                <Clock size={14} />
                <span>Parcial</span>
              </button>

              <button
                type="button"
                onClick={() => handleChangeEstado('FALTA')}
                style={{
                  padding: '9px 8px',
                  borderRadius: 7,
                  fontSize: 12.5,
                  fontWeight: 700,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                  border: estadoPago === 'FALTA' ? '1.5px solid #b45309' : '1px solid var(--amex-border-strong, #cbd2df)',
                  background: estadoPago === 'FALTA' ? 'var(--amex-amber-bg, #fef3c7)' : 'var(--amex-surface, #ffffff)',
                  color: estadoPago === 'FALTA' ? 'var(--amex-amber, #78350f)' : 'var(--amex-ink-secondary, #475569)',
                }}
              >
                <AlertCircle size={14} />
                <span>No pagado</span>
              </button>
            </div>
          </div>

          {/* 2. Moneda y Cantidad (solo si es Pagado o Parcial) */}
          {!isNoPagado && (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.25fr', gap: 12 }}>
              <div>
                <label
                  style={{
                    display: 'block',
                    fontSize: 11.5,
                    fontWeight: 700,
                    color: 'var(--amex-ink-secondary, #334155)',
                    textTransform: 'uppercase',
                    letterSpacing: '0.04em',
                    marginBottom: 6,
                  }}
                >
                  Moneda
                </label>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '1fr 1fr',
                    gap: 4,
                    padding: 3,
                    borderRadius: 7,
                    background: 'var(--amex-surface-subtle, #f1f3f6)',
                    border: '1px solid var(--amex-border, #e2e6ed)',
                  }}
                >
                  <button
                    type="button"
                    onClick={() => handleChangeMoneda('USD')}
                    style={{
                      height: 32,
                      borderRadius: 5,
                      border: 'none',
                      fontSize: 12.5,
                      fontWeight: 700,
                      cursor: 'pointer',
                      background: moneda === 'USD' ? '#1e40af' : 'transparent',
                      color: moneda === 'USD' ? '#ffffff' : 'var(--amex-ink-secondary, #475569)',
                    }}
                  >
                    $ USD
                  </button>
                  <button
                    type="button"
                    onClick={() => handleChangeMoneda('PEN')}
                    style={{
                      height: 32,
                      borderRadius: 5,
                      border: 'none',
                      fontSize: 12.5,
                      fontWeight: 700,
                      cursor: 'pointer',
                      background: moneda === 'PEN' ? '#15803d' : 'transparent',
                      color: moneda === 'PEN' ? '#ffffff' : 'var(--amex-ink-secondary, #475569)',
                    }}
                  >
                    S/ Soles
                  </button>
                </div>
              </div>

              <div>
                <label
                  htmlFor="cobro-monto-input"
                  style={{
                    display: 'block',
                    fontSize: 11.5,
                    fontWeight: 700,
                    color: 'var(--amex-ink-secondary, #334155)',
                    textTransform: 'uppercase',
                    letterSpacing: '0.04em',
                    marginBottom: 6,
                  }}
                >
                  Cantidad pagada
                </label>
                <div style={{ position: 'relative' }}>
                  <span
                    className="amex-mono"
                    style={{
                      position: 'absolute',
                      left: 11,
                      top: '50%',
                      transform: 'translateY(-50%)',
                      fontSize: 13,
                      fontWeight: 700,
                      color: 'var(--amex-ink-secondary, #475569)',
                    }}
                  >
                    {moneda === 'USD' ? '$' : 'S/'}
                  </span>
                  <input
                    id="cobro-monto-input"
                    type="text"
                    inputMode="decimal"
                    required
                    placeholder="0.00"
                    value={montoInput}
                    onChange={(e) => {
                      const val = e.target.value.replace(/,/g, '.');
                      if (val === '' || /^\d*\.?\d{0,2}$/.test(val)) {
                        setMontoInput(val);
                        setMontoEditadoManual(true);
                      }
                    }}
                    className="amex-mono"
                    style={{
                      width: '100%',
                      height: 38,
                      padding: '0 12px 0 34px',
                      borderRadius: 7,
                      border: '1px solid var(--amex-border-strong, #cbd2df)',
                      fontSize: 14,
                      fontWeight: 700,
                      color: 'var(--amex-ink, #0f172a)',
                      background: 'var(--amex-surface, #ffffff)',
                      outline: 'none',
                      boxSizing: 'border-box',
                    }}
                  />
                </div>
              </div>
            </div>
          )}

          {/* 3. Checklist de WRs */}
          {!isNoPagado && lote.itemsWR.length > 0 && (
            <div>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  marginBottom: 6,
                }}
              >
                <span
                  style={{
                    fontSize: 11.5,
                    fontWeight: 700,
                    color: 'var(--amex-ink-secondary, #334155)',
                    textTransform: 'uppercase',
                    letterSpacing: '0.04em',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                  }}
                >
                  <Package size={13} style={{ color: 'var(--amex-brand, #1e40af)' }} />
                  WRs cubiertos ({selectedWrIds.length} de {lote.itemsWR.length})
                </span>
                <button
                  type="button"
                  onClick={toggleAllWrs}
                  style={{
                    background: 'none',
                    border: 'none',
                    fontSize: 11.5,
                    fontWeight: 700,
                    color: 'var(--amex-brand, #1e40af)',
                    cursor: 'pointer',
                    padding: 0,
                  }}
                >
                  {selectedWrIds.length === lote.itemsWR.length ? 'Ninguno' : 'Seleccionar todos'}
                </button>
              </div>

              <div
                style={{
                  border: '1px solid var(--amex-border, #e2e6ed)',
                  borderRadius: 7,
                  maxHeight: 165,
                  overflowY: 'auto',
                  background: 'var(--amex-surface, #ffffff)',
                }}
              >
                {lote.itemsWR.map((wr) => {
                  const checked = selectedWrIds.includes(wr.id);
                  return (
                    <label
                      key={wr.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 10,
                        padding: '8px 12px',
                        borderBottom: '1px solid var(--amex-border-subtle, #f1f5f9)',
                        background: checked ? 'var(--amex-brand-subtle, #f8faff)' : 'var(--amex-surface, #ffffff)',
                        cursor: 'pointer',
                      }}
                    >
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 9 }}>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleWr(wr.id)}
                          style={{ width: 15, height: 15, accentColor: '#1e40af', cursor: 'pointer' }}
                        />
                        <span className="amex-mono" style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--amex-ink, #0f172a)' }}>
                          {wr.wr}
                        </span>
                        <span style={{ fontSize: 11.5, color: 'var(--amex-ink-muted, #64748b)' }}>
                          {wr.pesoKg.toFixed(2)} kg
                        </span>
                      </span>
                      <span className="amex-mono" style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--amex-ink, #0f172a)' }}>
                        ${wr.precioUsd.toFixed(2)}
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          {/* 4. Nota opcional */}
          <div>
            <label
              htmlFor="cobro-nota-input"
              style={{
                display: 'block',
                fontSize: 11.5,
                fontWeight: 700,
                color: 'var(--amex-ink-secondary, #334155)',
                textTransform: 'uppercase',
                letterSpacing: '0.04em',
                marginBottom: 6,
              }}
            >
              Nota opcional
            </label>
            <input
              id="cobro-nota-input"
              type="text"
              placeholder="Ej: Adelanto 50%, cancela saldo el lunes..."
              value={notas}
              onChange={(e) => setNotas(e.target.value)}
              style={{
                width: '100%',
                height: 36,
                padding: '0 11px',
                borderRadius: 7,
                border: '1px solid var(--amex-border-strong, #cbd2df)',
                fontSize: 12.5,
                color: 'var(--amex-ink, #0f172a)',
                background: 'var(--amex-surface, #ffffff)',
                outline: 'none',
                boxSizing: 'border-box',
              }}
            />
          </div>
        </div>

        {/* Footer */}
        <div
          style={{
            padding: '12px 18px',
            background: 'var(--amex-surface-header, #fafbfc)',
            borderTop: '1px solid var(--amex-border, #e2e6ed)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'flex-end',
            gap: 8,
          }}
        >
          <button type="button" onClick={onClose} className="amex-btn">
            Cancelar
          </button>
          <button
            type="submit"
            className="amex-btn amex-btn--primary"
            style={
              estadoPago === 'PAGADO'
                ? { background: '#15803d', borderColor: '#15803d' }
                : estadoPago === 'FALTA'
                ? { background: '#b45309', borderColor: '#b45309' }
                : undefined
            }
          >
            Guardar estado
          </button>
        </div>
      </form>
    </div>
  );
};
