'use client';

import React from 'react';
import { AlertCircle, Layers, Loader2, MapPin, Plus } from 'lucide-react';
import { BatchShelfData, DirectZoneData } from '../types';
import { NewLocationMode } from '../hooks/useWarehouseLocationManager';
import { sanitizeLocationCode, WAREHOUSE_ZONE_CATEGORIES } from '@/lib/validations/locations';

export interface ShelfPositionModalProps {
  isOpen: boolean;
  onClose: () => void;
  newPositionMode: NewLocationMode;
  setNewPositionMode: (mode: NewLocationMode) => void;
  batchShelfData: BatchShelfData;
  setBatchShelfData: React.Dispatch<React.SetStateAction<BatchShelfData>>;
  directZoneData: DirectZoneData;
  setDirectZoneData: React.Dispatch<React.SetStateAction<DirectZoneData>>;
  onCreateBatchShelf: (e: React.FormEvent) => Promise<void> | void;
  onCreateDirectZone: (e: React.FormEvent) => Promise<void> | void;
  isSubmitting?: boolean;
  errorMessage?: string | null;
  onClearError?: () => void;
}

export default function ShelfPositionModal({
  isOpen,
  onClose,
  newPositionMode,
  setNewPositionMode,
  batchShelfData,
  setBatchShelfData,
  directZoneData,
  setDirectZoneData,
  onCreateBatchShelf,
  onCreateDirectZone,
  isSubmitting = false,
  errorMessage = null,
  onClearError,
}: ShelfPositionModalProps) {
  if (!isOpen) return null;

  const rackPreviewCode = sanitizeLocationCode(batchShelfData.codigoEstante || '');
  const zonePreviewCode = sanitizeLocationCode(directZoneData.codigoZona || '');

  return (
    <div className="modal-backdrop">
      <div className="modal-dialog" style={{ maxWidth: '520px', maxHeight: '92vh', overflowY: 'auto' }}>
        <div className="modal-header">
          <span className="modal-title" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Plus className="w-5 h-5 text-blue-600" /> Nueva Ubicación de Almacén
          </span>
          <button
            type="button"
            onClick={() => {
              if (!isSubmitting) onClose();
            }}
            disabled={isSubmitting}
            aria-label="Cerrar"
            style={{
              background: 'none',
              border: 'none',
              fontSize: '18px',
              cursor: isSubmitting ? 'not-allowed' : 'pointer',
              opacity: isSubmitting ? 0.45 : 1,
              color: 'var(--amex-ink-muted, #64748b)',
            }}
          >
            ✕
          </button>
        </div>

        {/* Selector claro de 2 tipos: Anaquel con Pisos vs Zona Directa */}
        <div style={{ padding: '14px 20px 0 20px', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={() => setNewPositionMode('batch')}
            style={{
              padding: '10px 12px',
              borderRadius: '10px',
              border: newPositionMode === 'batch' ? '2px solid #2563eb' : '1px solid var(--amex-border-strong, #cbd5e1)',
              background: newPositionMode === 'batch' ? 'var(--amex-brand-subtle, #eff6ff)' : 'var(--amex-surface, #ffffff)',
              color: newPositionMode === 'batch' ? 'var(--amex-brand, #1d4ed8)' : 'var(--amex-ink-muted, #64748b)',
              fontWeight: 800,
              fontSize: '12.5px',
              cursor: isSubmitting ? 'not-allowed' : 'pointer',
              opacity: isSubmitting ? 0.65 : 1,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '6px',
            }}
          >
            <Layers className="w-4 h-4" /> Anaquel con Pisos
          </button>

          <button
            type="button"
            disabled={isSubmitting}
            onClick={() => setNewPositionMode('zone')}
            style={{
              padding: '10px 12px',
              borderRadius: '10px',
              border: newPositionMode === 'zone' ? '2px solid #0d9488' : '1px solid var(--amex-border-strong, #cbd5e1)',
              background: newPositionMode === 'zone' ? 'var(--amex-ok-bg, #ecfdf5)' : 'var(--amex-surface, #ffffff)',
              color: newPositionMode === 'zone' ? 'var(--amex-ok, #166534)' : 'var(--amex-ink-muted, #64748b)',
              fontWeight: 800,
              fontSize: '12.5px',
              cursor: isSubmitting ? 'not-allowed' : 'pointer',
              opacity: isSubmitting ? 0.65 : 1,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '6px',
            }}
          >
            <MapPin className="w-4 h-4" /> Zona Directa (Sin Piso)
          </button>
        </div>

        {newPositionMode === 'batch' ? (
          <form onSubmit={onCreateBatchShelf} className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <div
              style={{
                background: 'var(--amex-brand-subtle, #eff6ff)',
                border: '1px solid var(--amex-brand-border, #bfdbfe)',
                borderRadius: '10px',
                padding: '10px 12px',
                fontSize: '12px',
                color: 'var(--amex-brand, #1e40af)',
                lineHeight: 1.45,
              }}
            >
              Genera automáticamente los pisos (P1 a P{batchShelfData.cantidadPisos}) del anaquel y lo habilita al instante en Inventario, Escáner, Reportes y Dashboard.
            </div>

            {errorMessage && (
              <div
                role="alert"
                style={{
                  background: 'var(--amex-danger-bg, #fee2e2)',
                  border: '1px solid var(--amex-danger-border, #fca5a5)',
                  color: 'var(--amex-danger, #dc2626)',
                  borderRadius: '8px',
                  padding: '10px 12px',
                  fontSize: '12px',
                  fontWeight: 700,
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: '8px',
                }}
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{errorMessage}</span>
              </div>
            )}

            <div className="wms-modal-grid-2">
              <div className="form-group">
                <label>Código de Anaquel</label>
                <input
                  type="text"
                  disabled={isSubmitting}
                  value={batchShelfData.codigoEstante}
                  onChange={(e) => {
                    onClearError?.();
                    setBatchShelfData({ ...batchShelfData, codigoEstante: e.target.value.toUpperCase() });
                  }}
                  placeholder="Ej: A3, B1, C2"
                  className="form-control"
                  style={{ fontWeight: 800, fontFamily: 'monospace' }}
                  required
                />
              </div>

              <div className="form-group">
                <label>Cantidad de Pisos</label>
                <select
                  disabled={isSubmitting}
                  value={batchShelfData.cantidadPisos}
                  onChange={(e) => {
                    onClearError?.();
                    setBatchShelfData({ ...batchShelfData, cantidadPisos: Number(e.target.value) });
                  }}
                  className="form-control"
                >
                  {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
                    <option key={n} value={n}>
                      {n === 1 ? '1 Piso (P1)' : `${n} Pisos (P1 a P${n})`}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="form-group">
              <label>Categoría</label>
              <select
                disabled={isSubmitting}
                value={batchShelfData.zonaTipo}
                onChange={(e) => setBatchShelfData({ ...batchShelfData, zonaTipo: e.target.value })}
                className="form-control"
              >
                {WAREHOUSE_ZONE_CATEGORIES.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="form-group">
              <label>Descripción / Referencia (opcional)</label>
              <input
                type="text"
                disabled={isSubmitting}
                value={batchShelfData.descripcion}
                onChange={(e) => setBatchShelfData({ ...batchShelfData, descripcion: e.target.value })}
                placeholder="Ej: Pasillo central lado izquierdo"
                className="form-control"
              />
            </div>

            {rackPreviewCode && (
              <div
                style={{
                  background: 'var(--amex-canvas, #f8fafc)',
                  border: '1px dashed var(--amex-border-strong, #cbd5e1)',
                  borderRadius: '8px',
                  padding: '8px 12px',
                  fontSize: '12px',
                  color: 'var(--amex-ink-secondary, #475569)',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                }}
              >
                <span>Posiciones a crear:</span>
                <strong style={{ fontFamily: 'monospace', color: 'var(--amex-brand, #1d4ed8)' }}>
                  {batchShelfData.cantidadPisos === 1
                    ? `${rackPreviewCode}-P1`
                    : `${rackPreviewCode}-P1 … ${rackPreviewCode}-P${batchShelfData.cantidadPisos}`}
                </strong>
              </div>
            )}

            <div className="modal-footer" style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '4px' }}>
              <button type="button" onClick={onClose} disabled={isSubmitting} className="btn btn-secondary">
                Cancelar
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="btn btn-primary"
                style={{ fontWeight: 800, display: 'inline-flex', alignItems: 'center', gap: '6px' }}
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" /> Creando anaquel...
                  </>
                ) : (
                  `✓ Crear Anaquel (${batchShelfData.cantidadPisos} ${batchShelfData.cantidadPisos === 1 ? 'Piso' : 'Pisos'})`
                )}
              </button>
            </div>
          </form>
        ) : (
          <form onSubmit={onCreateDirectZone} className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <div
              style={{
                background: 'var(--amex-ok-bg, #ecfdf5)',
                border: '1px solid var(--amex-ok-border, #86efac)',
                borderRadius: '10px',
                padding: '10px 12px',
                fontSize: '12px',
                color: 'var(--amex-ok, #166534)',
                lineHeight: 1.45,
              }}
            >
              Ideal para pasadizos, despachos, bolsas o áreas abiertas sin niveles (ej. <code>PAS-Z3</code>, <code>DSP-Z3</code>, <code>BODEGA-2</code>). Sin límite de paquetes ni kilos.
            </div>

            {errorMessage && (
              <div
                role="alert"
                style={{
                  background: 'var(--amex-danger-bg, #fee2e2)',
                  border: '1px solid var(--amex-danger-border, #fca5a5)',
                  color: 'var(--amex-danger, #dc2626)',
                  borderRadius: '8px',
                  padding: '10px 12px',
                  fontSize: '12px',
                  fontWeight: 700,
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: '8px',
                }}
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{errorMessage}</span>
              </div>
            )}

            <div className="wms-modal-grid-2">
              <div className="form-group">
                <label>Código de Zona</label>
                <input
                  type="text"
                  disabled={isSubmitting}
                  value={directZoneData.codigoZona}
                  onChange={(e) => {
                    onClearError?.();
                    setDirectZoneData({ ...directZoneData, codigoZona: e.target.value.toUpperCase() });
                  }}
                  placeholder="Ej: PAS-Z3, BODEGA-2"
                  className="form-control"
                  style={{ fontWeight: 800, fontFamily: 'monospace' }}
                  required
                />
              </div>

              <div className="form-group">
                <label>Categoría</label>
                <select
                  disabled={isSubmitting}
                  value={directZoneData.zonaTipo}
                  onChange={(e) => setDirectZoneData({ ...directZoneData, zonaTipo: e.target.value })}
                  className="form-control"
                >
                  {WAREHOUSE_ZONE_CATEGORIES.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="form-group">
              <label>Nombre Visible / Descripción (opcional)</label>
              <input
                type="text"
                disabled={isSubmitting}
                value={directZoneData.descripcion}
                onChange={(e) => setDirectZoneData({ ...directZoneData, descripcion: e.target.value })}
                placeholder="Ej: Pasadizo Zona 3"
                className="form-control"
              />
            </div>

            {zonePreviewCode && (
              <div
                style={{
                  background: 'var(--amex-canvas, #f8fafc)',
                  border: '1px dashed var(--amex-border-strong, #cbd5e1)',
                  borderRadius: '8px',
                  padding: '8px 12px',
                  fontSize: '12px',
                  color: 'var(--amex-ink-secondary, #475569)',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                }}
              >
                <span>Código en el sistema:</span>
                <strong style={{ fontFamily: 'monospace', color: 'var(--amex-ok, #166534)' }}>
                  {zonePreviewCode}
                </strong>
              </div>
            )}

            <div className="modal-footer" style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '4px' }}>
              <button type="button" onClick={onClose} disabled={isSubmitting} className="btn btn-secondary">
                Cancelar
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="btn btn-primary"
                style={{ fontWeight: 800, display: 'inline-flex', alignItems: 'center', gap: '6px' }}
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" /> Creando zona...
                  </>
                ) : (
                  '✓ Crear Zona Directa'
                )}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
