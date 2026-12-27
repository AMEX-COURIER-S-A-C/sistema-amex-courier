'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { CheckCircle2, AlertCircle, Loader2 } from 'lucide-react';
import { Paquete } from '@/types';
import DeliveryMethodSelector, {
  DeliverySelectionState,
  createDeliverySelectionFromPackage,
  getDeliveryValidationError,
  resolveDeliveryPayload
} from '../components/DeliveryMethodSelector';

export interface ConfirmDeliveryModalProps {
  isOpen: boolean;
  onClose: () => void;
  pkg: Paquete | null;
  onConfirmDelivery: (pkg: Paquete, tipoEntrega: string, detalleEntrega?: string) => Promise<void> | void;
}

export default function ConfirmDeliveryModal({
  isOpen,
  onClose,
  pkg,
  onConfirmDelivery
}: ConfirmDeliveryModalProps) {
  const [deliverySelection, setDeliverySelection] = useState<DeliverySelectionState>(() =>
    createDeliverySelectionFromPackage(pkg)
  );
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  useEffect(() => {
    if (isOpen && pkg) {
      setDeliverySelection(createDeliverySelectionFromPackage(pkg));
      setIsSubmitting(false);
    }
  }, [isOpen, pkg]);

  const validationError = useMemo(
    () => getDeliveryValidationError(deliverySelection),
    [deliverySelection]
  );

  if (!isOpen || !pkg) return null;

  const isFormValid = validationError === null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const resolved = resolveDeliveryPayload(deliverySelection);
    if (!resolved) return;

    setIsSubmitting(true);
    try {
      await onConfirmDelivery(pkg, resolved.tipoEntrega, resolved.detalleEntrega);
      onClose();
    } catch (err) {
      console.error('Error al confirmar entrega:', err);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="modal-backdrop">
      <div className="modal-dialog" style={{ maxWidth: '560px' }}>
        <div className="modal-header" style={{ padding: '16px 20px', borderBottom: '1px solid var(--amex-border, #e2e8f0)' }}>
          <span className="modal-title" style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '16px', fontWeight: 800, color: 'var(--amex-ink, #0f172a)' }}>
            <CheckCircle2 className="w-5 h-5 text-emerald-600" />
            Confirmar Entrega de Paquete
          </span>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            style={{ background: 'none', border: 'none', fontSize: '18px', cursor: 'pointer', color: 'var(--amex-ink-muted, #64748b)', padding: '4px' }}
          >
            ✕
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="modal-body" style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
            {/* Tarjeta de Resumen del Paquete */}
            <div
              style={{
                background: 'var(--amex-canvas, #f8fafc)',
                border: '1px solid var(--amex-border, #e2e8f0)',
                borderRadius: '10px',
                padding: '12px 16px',
                display: 'flex',
                flexDirection: 'column',
                gap: '6px'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span style={{ fontSize: '14px', fontWeight: 900, color: 'var(--amex-brand, #1d4ed8)', fontFamily: 'monospace' }}>
                  {pkg.numeroReciboBodega}
                </span>
                <span
                  style={{
                    fontSize: '11px',
                    fontWeight: 800,
                    padding: '2px 8px',
                    borderRadius: '5px',
                    background: 'var(--amex-brand-subtle, #eff6ff)',
                    color: 'var(--amex-brand, #2563eb)',
                    border: '1px solid var(--amex-brand-border, #bfdbfe)'
                  }}
                >
                  {pkg.pesoKg ? `${pkg.pesoKg} kg` : '0 kg'} · {pkg.tipoEmpaque || 'PAQUETE'}
                </span>
              </div>
              <div style={{ fontSize: '13px', fontWeight: 700, color: 'var(--amex-ink, #1e293b)' }}>
                {pkg.nombreConsignatario || 'Sin Consignatario'}
              </div>
              <div style={{ fontSize: '11px', color: 'var(--amex-ink-muted, #64748b)', display: 'flex', gap: '12px' }}>
                <span>Tracking: <b>{pkg.tracking || '—'}</b></span>
                <span>Ubicación: <b>{pkg.posicionEstante || (pkg.anaquel && pkg.piso ? `${pkg.anaquel}-${pkg.piso}` : 'Almacén Lince')}</b></span>
              </div>
            </div>

            {/* Selector Obligatorio de Modalidades */}
            <DeliveryMethodSelector
              value={deliverySelection}
              onChange={setDeliverySelection}
              disabled={isSubmitting}
              label="Selecciona la Modalidad de Entrega"
              boxed={false}
            />

            {/* Aviso guía cuando falta seleccionar modalidad o agencia */}
            {!isSubmitting && validationError && (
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
          </div>

          <div
            className="modal-footer"
            style={{
              padding: '14px 20px',
              borderTop: '1px solid var(--amex-border, #e2e8f0)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'flex-end',
              gap: '10px',
              background: 'var(--amex-canvas, #f8fafc)'
            }}
          >
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="btn"
              style={{
                padding: '7px 14px',
                borderRadius: '7px',
                border: '1px solid var(--amex-border-strong, #cbd5e1)',
                background: 'var(--amex-surface, #ffffff)',
                color: 'var(--amex-ink-secondary, #475569)',
                fontSize: '12.5px',
                fontWeight: 700,
                cursor: 'pointer'
              }}
            >
              Cancelar
            </button>

            <button
              type="submit"
              disabled={!isFormValid || isSubmitting}
              className="btn"
              style={{
                padding: '7px 18px',
                borderRadius: '7px',
                border: 'none',
                background: isFormValid && !isSubmitting ? 'linear-gradient(135deg, #16a34a, #15803d)' : '#cbd5e1',
                color: '#ffffff',
                fontSize: '12.5px',
                fontWeight: 800,
                cursor: isFormValid && !isSubmitting ? 'pointer' : 'not-allowed',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                boxShadow: isFormValid && !isSubmitting ? '0 2px 5px rgba(22, 163, 74, 0.3)' : 'none'
              }}
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin text-white" />
                  <span>Procesando...</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-4 h-4 text-white" />
                  <span>Confirmar Entrega</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
