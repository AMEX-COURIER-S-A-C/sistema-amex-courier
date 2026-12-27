'use client';

import React, { useState, useMemo, useEffect } from 'react';
import {
  CheckCircle2,
  AlertTriangle,
  Zap,
  ChevronDown,
  ChevronUp,
  AlertCircle
} from 'lucide-react';
import { Paquete, TipoEstadoAmex, TipoEstadoEntrega } from '@/types';
import { alertDialog } from '@/lib/dialog';
import { smartFormatWr } from '@/lib/validations/wr';
import DeliveryMethodSelector, {
  DeliverySelectionState,
  createEmptyDeliverySelection,
  getDeliveryValidationError,
  resolveDeliveryPayload
} from '../components/DeliveryMethodSelector';

export interface BulkStatusByWrModalProps {
  isOpen: boolean;
  onClose: () => void;
  paquetes: Paquete[];
  onApply: (
    matchedIds: string[],
    targetStatusAmex: TipoEstadoAmex,
    targetStatusTib?: TipoEstadoEntrega,
    skipDelivered?: boolean,
    tipoEntrega?: string,
    detalleEntrega?: string
  ) => Promise<void> | void;
}

export default function BulkStatusByWrModal({
  isOpen,
  onClose,
  paquetes,
  onApply
}: BulkStatusByWrModalProps) {
  const [rawText, setRawText] = useState('');
  const [targetStatusAmex, setTargetStatusAmex] = useState<TipoEstadoAmex | ''>('');
  const [deliverySelection, setDeliverySelection] = useState<DeliverySelectionState>(() =>
    createEmptyDeliverySelection()
  );
  const [submitStatus, setSubmitStatus] = useState<'idle' | 'loading' | 'success'>('idle');
  const [isClosing, setIsClosing] = useState(false);
  const [skipDelivered, setSkipDelivered] = useState(true);
  const [showMissingDetails, setShowMissingDetails] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setSubmitStatus('idle');
      setIsClosing(false);
      setSkipDelivered(true);
      setTargetStatusAmex('');
      setDeliverySelection(createEmptyDeliverySelection());
    }
  }, [isOpen]);

  // Parsing y cruce en tiempo real con el inventario
  const { parsedCodes, matchedPackages, missingCodes } = useMemo(() => {
    if (!rawText.trim()) {
      return { parsedCodes: [], matchedPackages: [], missingCodes: [] };
    }

    // Separar por saltos de línea, comas, puntos y comas, slashes (/) o guiones (-)
    let cleaned = rawText.replace(/[/\\|,;–—]+/g, '\n');
    cleaned = cleaned.replace(/\s+-\s*/g, '\n').replace(/\s*-\s+/g, '\n');
    cleaned = cleaned.replace(/(?<=[0-9a-zA-Z])-(?=[a-zA-Z])/g, '\n');
    const rawItems = cleaned
      .split(/\s+/)
      .map(item => item.replace(/["'()[\]{}]/g, '').trim())
      .filter(Boolean);

    // Normalizar códigos únicos
    const uniqueCodes = Array.from(new Set(rawItems.map(c => c.toUpperCase())));

    const matched: Paquete[] = [];
    const missing: string[] = [];

    // Mapas para búsqueda O(1)
    const wrMap = new Map<string, Paquete>();
    const trackingMap = new Map<string, Paquete>();

    paquetes.forEach(p => {
      if (p.numeroReciboBodega) {
        wrMap.set(p.numeroReciboBodega.trim().toUpperCase(), p);
      }
      if (p.tracking) {
        trackingMap.set(p.tracking.trim().toUpperCase(), p);
      }
    });

    uniqueCodes.forEach(code => {
      const formattedWr = smartFormatWr(code);
      // Buscar coincidencia exacta por WR, WR formateado (11 chars) o por Tracking
      let match = wrMap.get(code) || wrMap.get(formattedWr) || trackingMap.get(code);

      // Si no encuentra coincidencia directa y el usuario ingresó solo dígitos, buscar sufijo de WR
      if (!match) {
        const matchingPkg = paquetes.find(
          p =>
            p.numeroReciboBodega?.toUpperCase().includes(code) ||
            p.tracking?.toUpperCase().includes(code)
        );
        if (matchingPkg) {
          match = matchingPkg;
        }
      }

      if (match) {
        // Evitar duplicar el paquete en matched si múltiples códigos apuntan al mismo
        if (!matched.some(m => m.id === match!.id)) {
          matched.push(match);
        }
      } else {
        missing.push(code);
      }
    });

    return {
      parsedCodes: uniqueCodes,
      matchedPackages: matched,
      missingCodes: missing
    };
  }, [rawText, paquetes]);

  const deliveredCount = useMemo(
    () => matchedPackages.filter(p => p.estadoAmex === 'entregado').length,
    [matchedPackages]
  );
  const hasDeliveredConflict =
    Boolean(targetStatusAmex) && targetStatusAmex !== 'entregado' && deliveredCount > 0;
  const effectiveCount =
    hasDeliveredConflict && skipDelivered
      ? Math.max(0, matchedPackages.length - deliveredCount)
      : matchedPackages.length;

  const validationError = useMemo(() => {
    if (!targetStatusAmex) {
      return 'Selecciona el nuevo estado operativo AMEX para continuar.';
    }
    if (targetStatusAmex === 'entregado') {
      return getDeliveryValidationError(deliverySelection);
    }
    return null;
  }, [targetStatusAmex, deliverySelection]);

  const isFormValid = useMemo(() => {
    if (matchedPackages.length === 0 || effectiveCount === 0) return false;
    return validationError === null;
  }, [matchedPackages.length, effectiveCount, validationError]);

  const handleStatusChange = (nextStatus: TipoEstadoAmex | '') => {
    setTargetStatusAmex(nextStatus);
    setDeliverySelection(createEmptyDeliverySelection());
  };

  const handleClose = () => {
    if (submitStatus === 'loading') return;
    setIsClosing(true);
    setTimeout(() => {
      onClose();
      setIsClosing(false);
    }, 180);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (matchedPackages.length === 0 || submitStatus !== 'idle') return;
    if (!isFormValid || !targetStatusAmex) return;

    const idsToApply =
      hasDeliveredConflict && skipDelivered
        ? matchedPackages.filter(p => p.estadoAmex !== 'entregado').map(p => p.id)
        : matchedPackages.map(p => p.id);

    if (idsToApply.length === 0) {
      await alertDialog({
        title: 'Operación Protegida',
        message: `Todos los ${deliveredCount} paquetes encontrados ya figuran como ENTREGADOS. No se realizó ningún cambio para proteger su historial.`,
        variant: 'info'
      });
      return;
    }

    let tipoEntregaFinal: string | undefined = undefined;
    let detalleFinal: string | undefined = undefined;

    if (targetStatusAmex === 'entregado') {
      const resolved = resolveDeliveryPayload(deliverySelection);
      if (!resolved) return;
      tipoEntregaFinal = resolved.tipoEntrega;
      detalleFinal = resolved.detalleEntrega;
    }

    try {
      setSubmitStatus('loading');
      await onApply(
        idsToApply,
        targetStatusAmex,
        undefined,
        skipDelivered,
        tipoEntregaFinal,
        detalleFinal
      );
      setSubmitStatus('success');
      setTimeout(() => {
        setIsClosing(true);
        setTimeout(() => {
          setRawText('');
          onClose();
          setIsClosing(false);
          setSubmitStatus('idle');
        }, 180);
      }, 400);
    } catch (err) {
      console.error('Error aplicando cambio de estado por lista de WRs:', err);
      setSubmitStatus('idle');
      await alertDialog({
        title: 'Error de actualización',
        message: 'Ocurrió un error al actualizar los paquetes.',
        variant: 'danger'
      });
    }
  };

  if (!isOpen && !isClosing) return null;

  return (
    <div className={`modal-backdrop ${isClosing ? 'modal-backdrop-closing' : ''}`}>
      <div
        className={`modal-dialog ${isClosing ? 'modal-dialog-closing' : ''}`}
        style={{
          maxWidth: '640px',
          width: '95%',
          maxHeight: '92vh',
          display: 'flex',
          flexDirection: 'column'
        }}
      >
        <div className="modal-header" style={{ flexShrink: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <div
              style={{
                width: '32px',
                height: '32px',
                borderRadius: '8px',
                background: 'var(--amex-brand-subtle, #eff6ff)',
                color: 'var(--amex-brand, #2563eb)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center'
              }}
            >
              <Zap className="w-5 h-5 text-blue-600" />
            </div>
            <div>
              <span className="modal-title" style={{ fontSize: '15px', fontWeight: 800, color: 'var(--amex-ink, #0f172a)' }}>
                Actualizar Estados por Lista de WRs
              </span>
              <p style={{ margin: 0, fontSize: '11.5px', color: 'var(--amex-ink-muted, #64748b)' }}>
                Pega múltiples Guías WR o Trackings para marcar entregas o cambiar estados en lote
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            disabled={submitStatus !== 'idle'}
            style={{
              background: 'none',
              border: 'none',
              fontSize: '18px',
              cursor: submitStatus !== 'idle' ? 'not-allowed' : 'pointer',
              color: 'var(--amex-ink-muted, #64748b)',
              opacity: submitStatus !== 'idle' ? 0.4 : 1
            }}
          >
            ✕
          </button>
        </div>

        <form
          onSubmit={handleSubmit}
          className="modal-body"
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '14px',
            overflowY: 'auto',
            maxHeight: 'calc(92vh - 70px)'
          }}
        >
          {/* Textarea de Entrada */}
          <div className="form-group" style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <label style={{ fontSize: '12px', fontWeight: 800, color: 'var(--amex-ink-secondary, #334155)', display: 'flex', justifyContent: 'space-between' }}>
              <span>Pegar lista de Guías WR (una por línea, comas o espacios):</span>
              {parsedCodes.length > 0 && (
                <span style={{ color: 'var(--amex-brand, #2563eb)', fontWeight: 700 }}>
                  {parsedCodes.length} código(s) detectado(s)
                </span>
              )}
            </label>
            <textarea
              rows={5}
              value={rawText}
              onChange={e => setRawText(e.target.value)}
              placeholder="Ejemplo:&#10;WR-100345&#10;WR-100346&#10;WR-100347&#10;o pega desde un Excel o mensaje de WhatsApp..."
              className="form-control"
              style={{
                fontFamily: 'monospace',
                fontSize: '12.5px',
                lineHeight: '1.4',
                padding: '10px 12px',
                borderRadius: '8px',
                border: '1px solid var(--amex-border-strong, #cbd5e1)'
              }}
              required
            />
          </div>

          {/* Resumen de Detección en Tiempo Real */}
          {rawText.trim() && (
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
                background: 'var(--amex-canvas, #f8fafc)',
                border: '1px solid var(--amex-border, #e2e8f0)',
                borderRadius: '8px',
                padding: '10px 14px'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px', fontSize: '12px' }}>
                  <span style={{ display: 'flex', alignItems: 'center', gap: '5px', color: 'var(--amex-ok, #166534)', fontWeight: 800 }}>
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                    {matchedPackages.length} Encontrados en Inventario
                  </span>

                  {missingCodes.length > 0 && (
                    <span style={{ display: 'flex', alignItems: 'center', gap: '5px', color: 'var(--amex-danger, #b91c1c)', fontWeight: 800 }}>
                      <AlertTriangle className="w-4 h-4 text-rose-600" />
                      {missingCodes.length} No Encontrados
                    </span>
                  )}
                </div>

                {missingCodes.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowMissingDetails(prev => !prev)}
                    style={{
                      background: 'none',
                      border: 'none',
                      color: 'var(--amex-danger, #dc2626)',
                      fontSize: '11px',
                      fontWeight: 700,
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '4px'
                    }}
                  >
                    {showMissingDetails ? 'Ocultar no encontrados' : 'Ver no encontrados'}
                    {showMissingDetails ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                  </button>
                )}
              </div>

              {/* Detalle de Códigos No Encontrados */}
              {showMissingDetails && missingCodes.length > 0 && (
                <div
                  style={{
                    background: 'var(--amex-danger-bg, #fff1f2)',
                    border: '1px solid var(--amex-danger-border, #fecdd3)',
                    borderRadius: '6px',
                    padding: '8px 10px',
                    fontSize: '11px',
                    color: 'var(--amex-danger, #9f1239)'
                  }}
                >
                  <p style={{ margin: '0 0 4px 0', fontWeight: 800 }}>
                    Los siguientes códigos no existen en la base de datos de Almacén Lince:
                  </p>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                    {missingCodes.map(code => (
                      <span
                        key={code}
                        style={{
                          background: 'var(--amex-surface, #ffffff)',
                          padding: '2px 6px',
                          borderRadius: '4px',
                          border: '1px solid var(--amex-danger-border, #fca5a5)',
                          fontFamily: 'monospace',
                          fontSize: '10.5px'
                        }}
                      >
                        {code}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {/* Vista Previa de Bultos Encontrados */}
              {matchedPackages.length > 0 && (
                <div style={{ marginTop: '4px' }}>
                  <div style={{ fontSize: '11px', fontWeight: 700, color: 'var(--amex-ink-secondary, #475569)', marginBottom: '4px' }}>
                    Bultos que se actualizarán ({matchedPackages.length}):
                  </div>
                  <div
                    style={{
                      maxHeight: '120px',
                      overflowY: 'auto',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '4px',
                      background: 'var(--amex-surface, #ffffff)',
                      border: '1px solid var(--amex-border, #e2e8f0)',
                      borderRadius: '6px',
                      padding: '6px'
                    }}
                  >
                    {matchedPackages.map(pkg => (
                      <div
                        key={pkg.id}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          fontSize: '11px',
                          padding: '3px 6px',
                          borderRadius: '4px',
                          background: 'var(--amex-canvas, #f8fafc)'
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <span style={{ fontWeight: 800, fontFamily: 'monospace', color: 'var(--amex-ink, #0f172a)' }}>
                            {pkg.numeroReciboBodega}
                          </span>
                          <span style={{ color: 'var(--amex-ink-secondary, #475569)' }}>
                            {pkg.nombreConsignatario || 'Sin nombre'}
                          </span>
                        </div>
                        <span
                          style={{
                            fontSize: '10px',
                            fontWeight: 800,
                            padding: '1px 6px',
                            borderRadius: '4px',
                            background: pkg.estadoAmex === 'entregado' ? 'var(--amex-ok-bg, #dcfce7)' : 'var(--amex-info-bg, #e0f2fe)',
                            color: pkg.estadoAmex === 'entregado' ? 'var(--amex-ok, #15803d)' : 'var(--amex-info, #0369a1)',
                            border: pkg.estadoAmex === 'entregado' ? '1px solid var(--amex-ok-border, #86efac)' : 'none'
                          }}
                        >
                          {pkg.estadoAmex === 'entregado'
                            ? '✅ YA ENTREGADO'
                            : `Actual: ${(pkg.estadoAmex === 'recibido' || pkg.estadoAmex === 'listo_recojo' ? 'EN ALMACÉN' : (pkg.estadoAmex || 'EN ALMACÉN')).toUpperCase()}`}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Selector de Nuevo Estado AMEX */}
          <div className="form-group" style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <label style={{ fontSize: '12px', fontWeight: 800, color: 'var(--amex-info, #0369a1)', display: 'flex', alignItems: 'center', gap: '6px' }}>
              ⭐ Nuevo Estado Operativo AMEX <span style={{ color: '#ef4444' }}>*</span>
            </label>
            <select
              value={targetStatusAmex}
              disabled={submitStatus !== 'idle'}
              onChange={e => handleStatusChange(e.target.value as TipoEstadoAmex | '')}
              className="form-control"
              style={{
                fontWeight: targetStatusAmex ? 800 : 600,
                border: targetStatusAmex ? '1px solid var(--amex-brand-border, #93c5fd)' : '1.5px dashed #60a5fa',
                background: targetStatusAmex ? 'var(--amex-info-bg, #f0f9ff)' : 'var(--amex-surface, #ffffff)',
                color: targetStatusAmex ? 'var(--amex-info, #0369a1)' : 'var(--amex-ink-muted, #64748b)',
                padding: '8px 12px',
                borderRadius: '8px',
                cursor: submitStatus !== 'idle' ? 'not-allowed' : 'pointer',
                opacity: submitStatus !== 'idle' ? 0.7 : 1
              }}
            >
              <option value="">— Selecciona el nuevo estado —</option>
              <option value="entregado">✅ Entregado al Cliente Final</option>
              <option value="en_ruta">🚚 En Ruta (Reparto)</option>
              <option value="en_almacen">📦 En Almacén (Ubicado en Estante)</option>
            </select>
          </div>

          {/* Selector Obligatorio de Modalidades de Entrega (solo visible cuando se marca Entregado) */}
          {targetStatusAmex === 'entregado' && (
            <DeliveryMethodSelector
              value={deliverySelection}
              onChange={setDeliverySelection}
              disabled={submitStatus !== 'idle'}
              subtitle="Selecciona cómo se entregó el lote"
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
                <span>Atención: {deliveredCount} de las {matchedPackages.length} guías ya figuran como ENTREGADAS</span>
              </div>
              <p style={{ margin: 0, fontSize: '11px', color: 'var(--amex-amber, #78350f)' }}>
                Para evitar que se sobreescriba su historial de entrega, se recomienda omitirlos de la actualización.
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
                  disabled={submitStatus !== 'idle'}
                  onChange={e => setSkipDelivered(e.target.checked)}
                  style={{ accentColor: '#d97706', width: '15px', height: '15px', cursor: 'pointer' }}
                />
                <span>
                  Proteger historial: Omitir {deliveredCount} paquetes ya entregados (Actualiza solo {effectiveCount} pendientes)
                </span>
              </label>
            </div>
          )}

          {/* Aviso guía cuando falta seleccionar un campo obligatorio */}
          {submitStatus === 'idle' && validationError && (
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

          {/* Footer de Acciones */}
          <div className="modal-footer" style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '6px' }}>
            <button
              type="button"
              onClick={handleClose}
              disabled={submitStatus !== 'idle'}
              className="btn btn-secondary"
              style={{
                opacity: submitStatus !== 'idle' ? 0.5 : 1,
                cursor: submitStatus !== 'idle' ? 'not-allowed' : 'pointer'
              }}
            >
              Cancelar
            </button>

            {submitStatus === 'loading' && (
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

            {submitStatus === 'success' && (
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

            {submitStatus === 'idle' && (
              <button
                type="submit"
                disabled={!isFormValid}
                className="btn btn-primary"
                style={{
                  fontWeight: 800,
                  opacity: !isFormValid ? 0.55 : 1,
                  cursor: !isFormValid ? 'not-allowed' : 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  transition: 'all 0.15s ease'
                }}
              >
                ✓ {targetStatusAmex === 'entregado' ? 'Marcar entrega de' : 'Aplicar cambio a'} {effectiveCount} paquete(s) {hasDeliveredConflict && skipDelivered ? 'pendientes' : ''}
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
