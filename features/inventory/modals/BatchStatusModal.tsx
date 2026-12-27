'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { Truck, CheckCircle2, AlertTriangle, AlertCircle } from 'lucide-react';
import { TipoEstadoEntrega, TipoEstadoAmex, Paquete } from '@/types';
import DeliveryMethodSelector, {
  DeliverySelectionState,
  createEmptyDeliverySelection,
  getDeliveryValidationError,
  resolveDeliveryPayload
} from '../components/DeliveryMethodSelector';

export interface BatchStatusModalProps {
  isOpen: boolean;
  onClose: () => void;
  selectedCount: number;
  batchTargetStatus: TipoEstadoEntrega;
  setBatchTargetStatus: React.Dispatch<React.SetStateAction<TipoEstadoEntrega>>;
  batchTargetStatusAmex?: TipoEstadoAmex | '';
  setBatchTargetStatusAmex?: React.Dispatch<React.SetStateAction<TipoEstadoAmex | ''>>;
  onConfirm: (skipDelivered?: boolean, tipoEntrega?: string, detalleEntrega?: string) => Promise<void> | void;
  paquetes?: Paquete[];
  selectedIds?: string[];
}

export default function BatchStatusModal({
  isOpen,
  onClose,
  selectedCount,
  batchTargetStatusAmex = '',
  setBatchTargetStatusAmex,
  onConfirm,
  paquetes = [],
  selectedIds = []
}: BatchStatusModalProps) {
  const [status, setStatus] = useState<'idle' | 'loading' | 'success'>('idle');
  const [isClosing, setIsClosing] = useState(false);
  const [skipDelivered, setSkipDelivered] = useState(true);
  const [deliverySelection, setDeliverySelection] = useState<DeliverySelectionState>(() =>
    createEmptyDeliverySelection()
  );

  useEffect(() => {
    if (isOpen) {
      setStatus('idle');
      setIsClosing(false);
      setSkipDelivered(true);
      setBatchTargetStatusAmex?.('');
      setDeliverySelection(createEmptyDeliverySelection());
    }
  }, [isOpen, setBatchTargetStatusAmex]);

  const deliveredCount = useMemo(() => {
    if (!paquetes || !selectedIds || selectedIds.length === 0) return 0;
    return paquetes.filter(p => selectedIds.includes(p.id) && p.estadoAmex === 'entregado').length;
  }, [paquetes, selectedIds]);

  const hasDeliveredConflict =
    Boolean(batchTargetStatusAmex) && batchTargetStatusAmex !== 'entregado' && deliveredCount > 0;
  const effectiveCount =
    hasDeliveredConflict && skipDelivered
      ? Math.max(0, selectedCount - deliveredCount)
      : selectedCount;

  const validationError = useMemo(() => {
    if (!batchTargetStatusAmex) {
      return 'Selecciona el nuevo estado operativo AMEX para continuar.';
    }
    if (batchTargetStatusAmex === 'entregado') {
      return getDeliveryValidationError(deliverySelection);
    }
    return null;
  }, [batchTargetStatusAmex, deliverySelection]);

  const canApply = effectiveCount > 0 && validationError === null;

  const handleStatusChange = (nextStatus: TipoEstadoAmex | '') => {
    setBatchTargetStatusAmex?.(nextStatus);
    setDeliverySelection(createEmptyDeliverySelection());
  };

  const handleClose = () => {
    if (status === 'loading') return;
    setIsClosing(true);
    setTimeout(() => {
      onClose();
      setIsClosing(false);
    }, 180);
  };

  const handleApply = async () => {
    if (status !== 'idle' || !canApply || !batchTargetStatusAmex) return;

    let tipoEntrega: string | undefined = undefined;
    let detalle: string | undefined = undefined;

    if (batchTargetStatusAmex === 'entregado') {
      const resolved = resolveDeliveryPayload(deliverySelection);
      if (!resolved) return;
      tipoEntrega = resolved.tipoEntrega;
      detalle = resolved.detalleEntrega;
    }

    try {
      setStatus('loading');
      await onConfirm(skipDelivered, tipoEntrega, detalle);
      setStatus('success');
      // Mantener estado de éxito por 400ms para feedback visual
      setTimeout(() => {
        setIsClosing(true);
        setTimeout(() => {
          onClose();
          setIsClosing(false);
          setStatus('idle');
        }, 180);
      }, 400);
    } catch (err) {
      console.error('Error al aplicar cambio de estado masivo:', err);
      setStatus('idle');
    }
  };

  if (!isOpen && !isClosing) return null;

  return (
    <div className={`modal-backdrop ${isClosing ? 'modal-backdrop-closing' : ''}`}>
      <div
        className={`modal-dialog ${isClosing ? 'modal-dialog-closing' : ''}`}
        style={{ maxWidth: '520px' }}
      >
        <div className="modal-header">
          <span
            className="modal-title"
            style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--amex-brand, #2563eb)' }}
          >
            <Truck className="w-5 h-5" /> Cambiar Estado Masivo ({selectedCount} paquetes)
          </span>
          <button
            type="button"
            onClick={handleClose}
            disabled={status !== 'idle'}
            style={{
              background: 'none',
              border: 'none',
              fontSize: '18px',
              cursor: status !== 'idle' ? 'not-allowed' : 'pointer',
              color: 'var(--amex-ink-muted, #64748b)',
              opacity: status !== 'idle' ? 0.4 : 1
            }}
          >
            ✕
          </button>
        </div>
        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <p style={{ fontSize: '12.5px', color: 'var(--amex-ink-secondary, #475569)', margin: 0 }}>
            Configura el nuevo estado para los <strong>{selectedCount}</strong> paquetes seleccionados:
          </p>

          <div className="form-group">
            <label
              style={{
                fontSize: '12px',
                fontWeight: 800,
                color: 'var(--amex-info, #0369a1)',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                marginBottom: '6px'
              }}
            >
              ⭐ Nuevo Estado Operativo AMEX <span style={{ color: '#ef4444' }}>*</span>
            </label>
            <select
              value={batchTargetStatusAmex}
              disabled={status !== 'idle'}
              onChange={e => handleStatusChange(e.target.value as TipoEstadoAmex | '')}
              className="form-control"
              style={{
                fontWeight: batchTargetStatusAmex ? 700 : 600,
                border: batchTargetStatusAmex ? '1px solid var(--amex-brand-border, #93c5fd)' : '1.5px dashed #60a5fa',
                background: batchTargetStatusAmex ? 'var(--amex-info-bg, #f0f9ff)' : 'var(--amex-surface, #ffffff)',
                color: batchTargetStatusAmex ? 'var(--amex-info, #0369a1)' : 'var(--amex-ink-muted, #64748b)',
                padding: '8px 12px',
                borderRadius: '8px',
                cursor: status !== 'idle' ? 'not-allowed' : 'pointer',
                opacity: status !== 'idle' ? 0.7 : 1
              }}
            >
              <option value="">— Selecciona el nuevo estado —</option>
              <option value="en_almacen">📦 En Almacén (Ubicado en Estante)</option>
              <option value="en_ruta">🚚 En Ruta (Reparto)</option>
              <option value="entregado">✅ Entregado al Cliente Final</option>
            </select>
          </div>

          {/* Modalidad de Entrega (solo visible cuando se selecciona Entregado) */}
          {batchTargetStatusAmex === 'entregado' && (
            <DeliveryMethodSelector
              value={deliverySelection}
              onChange={setDeliverySelection}
              disabled={status !== 'idle'}
              subtitle="Elige cómo se entregó el lote"
            />
          )}

          {/* Banner de protección si hay paquetes ya entregados */}
          {hasDeliveredConflict && (
            <div
              style={{
                background: 'var(--amex-amber-bg, #fffbeb)',
                border: '1px solid var(--amex-amber-border, #fde68a)',
                borderRadius: '8px',
                padding: '10px 12px',
                display: 'flex',
                flexDirection: 'column',
                gap: '6px'
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  color: 'var(--amex-amber, #b45309)',
                  fontSize: '12px',
                  fontWeight: 700
                }}
              >
                <AlertTriangle className="w-4 h-4 text-amber-600 flex-shrink-0" />
                <span>Atención: {deliveredCount} de los {selectedCount} paquetes ya están ENTREGADOS</span>
              </div>
              <p style={{ margin: 0, fontSize: '11px', color: 'var(--amex-amber, #78350f)' }}>
                Para evitar que se sobreescriba su entrega accidentalmente, se recomienda omitirlos.
              </p>
              <label
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  fontSize: '11.5px',
                  color: 'var(--amex-amber, #92400e)',
                  cursor: 'pointer',
                  fontWeight: 600,
                  marginTop: '2px'
                }}
              >
                <input
                  type="checkbox"
                  checked={skipDelivered}
                  disabled={status !== 'idle'}
                  onChange={e => setSkipDelivered(e.target.checked)}
                  style={{ accentColor: '#d97706', width: '15px', height: '15px', cursor: 'pointer' }}
                />
                <span>
                  Omitir paquetes ya entregados (Actualiza solo {selectedCount - deliveredCount} pendientes)
                </span>
              </label>
            </div>
          )}

          {/* Aviso guía cuando falta seleccionar un campo obligatorio */}
          {status === 'idle' && validationError && (
            <div
              role="status"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                background: 'var(--amex-brand-subtle, #eff6ff)',
                border: '1px solid var(--amex-brand-border, #bfdbfe)',
                borderRadius: '8px',
                padding: '8px 12px',
                fontSize: '12px',
                fontWeight: 600,
                color: 'var(--amex-brand, #1d4ed8)'
              }}
            >
              <AlertCircle className="w-4 h-4 text-blue-600 flex-shrink-0" />
              <span>{validationError}</span>
            </div>
          )}

          <div
            className="modal-footer"
            style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '6px' }}
          >
            <button
              type="button"
              onClick={handleClose}
              disabled={status !== 'idle'}
              className="btn btn-secondary"
              style={{
                opacity: status !== 'idle' ? 0.5 : 1,
                cursor: status !== 'idle' ? 'not-allowed' : 'pointer'
              }}
            >
              Cancelar
            </button>

            {status === 'loading' && (
              <button
                type="button"
                disabled
                className="btn btn-primary"
                style={{
                  fontWeight: 800,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '8px',
                  opacity: 0.9,
                  cursor: 'wait',
                  transition: 'all 0.2s ease'
                }}
              >
                <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin flex-shrink-0" />
                <span>Actualizando...</span>
              </button>
            )}

            {status === 'success' && (
              <button
                type="button"
                disabled
                className="btn"
                style={{
                  fontWeight: 800,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '8px',
                  background: '#16a34a',
                  color: '#ffffff',
                  border: '1px solid #15803d',
                  transform: 'scale(1.02)',
                  boxShadow: '0 0 12px rgba(22, 163, 74, 0.45)',
                  transition: 'all 0.2s cubic-bezier(0.16, 1, 0.3, 1)'
                }}
              >
                <CheckCircle2 className="w-4 h-4 text-white flex-shrink-0" />
                <span>¡Actualizado!</span>
              </button>
            )}

            {status === 'idle' && (
              <button
                type="button"
                onClick={handleApply}
                disabled={!canApply}
                className="btn btn-primary"
                style={{
                  fontWeight: 800,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  opacity: !canApply ? 0.55 : 1,
                  cursor: !canApply ? 'not-allowed' : 'pointer',
                  transition: 'all 0.15s ease'
                }}
              >
                ✓ Aplicar a {effectiveCount} paquetes {hasDeliveredConflict && skipDelivered ? 'pendientes' : ''}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
