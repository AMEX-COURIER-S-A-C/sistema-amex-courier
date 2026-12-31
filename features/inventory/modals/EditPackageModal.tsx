'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { Edit3, AlertCircle } from 'lucide-react';
import { Paquete, TipoUbicacion, TipoEstadoAmex } from '@/types';
import { useWarehouseLocations } from '@/lib/warehouse/useWarehouseLocations';
import DeliveryMethodSelector, {
  DeliverySelectionState,
  OTHER_AGENCY_VALUE,
  createEmptyDeliverySelection,
  createDeliverySelectionFromPackage,
  getDeliveryValidationError,
  isMotorizadoOCarro,
  normalizeTipoEntrega
} from '../components/DeliveryMethodSelector';

export interface EditPackageModalProps {
  isOpen: boolean;
  onClose: () => void;
  selectedPackage: Paquete | null;
  editFormData: Partial<Paquete>;
  setEditFormData: React.Dispatch<React.SetStateAction<Partial<Paquete>>>;
  onSave: (e: React.FormEvent) => Promise<void> | void;
}

export default function EditPackageModal({
  isOpen,
  onClose,
  selectedPackage,
  editFormData,
  setEditFormData,
  onSave
}: EditPackageModalProps) {
  const { positions: catalogPositions, directZones, rackGroups } = useWarehouseLocations();
  const [deliverySelection, setDeliverySelection] = useState<DeliverySelectionState>(() =>
    createDeliverySelectionFromPackage(selectedPackage)
  );

  useEffect(() => {
    if (isOpen && selectedPackage) {
      setDeliverySelection(createDeliverySelectionFromPackage(selectedPackage));
    }
  }, [isOpen, selectedPackage]);

  const isEntregado = editFormData.estadoAmex === 'entregado';

  const validationError = useMemo(() => {
    if (!isEntregado) return null;
    return getDeliveryValidationError(deliverySelection);
  }, [isEntregado, deliverySelection]);

  if (!isOpen || !selectedPackage) return null;

  const syncDeliveryToForm = (next: DeliverySelectionState) => {
    setDeliverySelection(next);
    let detalleEntrega: string | undefined = undefined;
    if (next.modalidad === 'Agencia') {
      detalleEntrega =
        next.agencia === OTHER_AGENCY_VALUE
          ? next.otraAgencia.trim() || undefined
          : next.agencia || undefined;
    } else if (isMotorizadoOCarro(next.modalidad)) {
      detalleEntrega = next.motorizadoDetalle.trim() || undefined;
    }

    setEditFormData((prev) => ({
      ...prev,
      tipoEntrega: normalizeTipoEntrega(next.modalidad),
      detalleEntrega
    }));
  };

  const handleEstadoAmexChange = (nextEstado: TipoEstadoAmex) => {
    if (nextEstado === 'entregado') {
      // Si el paquete YA estaba entregado al abrir el modal, conservamos sus datos guardados;
      // si NO estaba entregado, obligamos a elegir modalidad y agencia desde cero.
      const nextSelection =
        selectedPackage.estadoAmex === 'entregado'
          ? createDeliverySelectionFromPackage(selectedPackage)
          : createEmptyDeliverySelection();

      setDeliverySelection(nextSelection);

      let detalleEntrega: string | undefined = undefined;
      if (nextSelection.modalidad === 'Agencia') {
        detalleEntrega =
          nextSelection.agencia === OTHER_AGENCY_VALUE
            ? nextSelection.otraAgencia.trim() || undefined
            : nextSelection.agencia || undefined;
      } else if (isMotorizadoOCarro(nextSelection.modalidad)) {
        detalleEntrega = nextSelection.motorizadoDetalle.trim() || undefined;
      }

      setEditFormData((prev) => ({
        ...prev,
        estadoAmex: nextEstado,
        tipoEntrega: normalizeTipoEntrega(nextSelection.modalidad),
        detalleEntrega
      }));
    } else {
      setDeliverySelection(createEmptyDeliverySelection());
      setEditFormData((prev) => ({
        ...prev,
        estadoAmex: nextEstado
      }));
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    if (validationError) {
      e.preventDefault();
      return;
    }
    onSave(e);
  };

  return (
    <div className="modal-backdrop">
      <div className="modal-dialog" style={{ maxWidth: '580px', maxHeight: '92vh', display: 'flex', flexDirection: 'column' }}>
        <div className="modal-header" style={{ flexShrink: 0 }}>
          <span className="modal-title" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Edit3 className="w-5 h-5 text-blue-600" /> Editar Paquete / Ajustar Existencia
          </span>
          <button
            type="button"
            onClick={onClose}
            style={{ background: 'none', border: 'none', fontSize: '18px', cursor: 'pointer', color: 'var(--amex-ink-muted, #64748b)' }}
          >
            ✕
          </button>
        </div>

        <form
          onSubmit={handleSubmit}
          className="modal-body"
          style={{ display: 'flex', flexDirection: 'column', gap: '12px', overflowY: 'auto' }}
        >
          <div className="wms-modal-grid-2">
            <div className="form-group">
              <label style={{ fontSize: '12px', fontWeight: 800, color: 'var(--amex-ink-secondary, #334155)' }}>Guía WR (No editable)</label>
              <input
                type="text"
                value={editFormData.numeroReciboBodega || ''}
                disabled
                className="form-control"
                style={{ background: 'var(--amex-surface-subtle, #f1f5f9)', fontWeight: 800, fontFamily: 'monospace' }}
              />
            </div>

            <div className="form-group">
              <label style={{ fontSize: '12px', fontWeight: 800, color: 'var(--amex-ink-secondary, #334155)' }}>Nombre Consignatario</label>
              <input
                type="text"
                value={editFormData.nombreConsignatario || ''}
                onChange={e => setEditFormData({ ...editFormData, nombreConsignatario: e.target.value })}
                placeholder="Ej: JUAN PEREZ"
                className="form-control"
              />
            </div>
          </div>

          <div className="form-group">
            <label style={{ fontSize: '12px', fontWeight: 800, color: 'var(--amex-ink-secondary, #334155)' }}>Descripción del Contenido</label>
            <input
              type="text"
              value={editFormData.descripcion || ''}
              onChange={e => setEditFormData({ ...editFormData, descripcion: e.target.value })}
              placeholder="Ej: MERCANCÍA GENERAL"
              className="form-control"
            />
          </div>

          <div className="wms-modal-grid-2">
            <div className="form-group">
              <label style={{ fontSize: '12px', fontWeight: 800, color: 'var(--amex-ink-secondary, #334155)' }}>Peso Físico (Kg)</label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={editFormData.pesoKg ?? 0}
                onChange={e => setEditFormData({ ...editFormData, pesoKg: Number(e.target.value) })}
                className="form-control"
              />
            </div>

            <div className="form-group">
              <label style={{ fontSize: '12px', fontWeight: 800, color: 'var(--amex-ink-secondary, #334155)' }}>Tipo Empaque</label>
              <select
                value={editFormData.tipoEmpaque || ''}
                onChange={e => setEditFormData({ ...editFormData, tipoEmpaque: e.target.value })}
                className="form-control"
              >
                <option value="">(Sin asignar)</option>
                <option value="CAJA">CAJA</option>
                <option value="SOBRE">SOBRE</option>
                <option value="SACA">SACA</option>
                <option value="BOLSA">BOLSA</option>
                <option value="VALIJA">VALIJA</option>
              </select>
            </div>
          </div>

          <div className="wms-modal-grid-2">
            <div className="form-group">
              <label style={{ fontSize: '12px', fontWeight: 800, color: 'var(--amex-ink-secondary, #334155)' }}>Almacén Sede</label>
              <select
                value={editFormData.ubicacionActual || 'AmexLince'}
                onChange={e => setEditFormData({ ...editFormData, ubicacionActual: e.target.value as TipoUbicacion })}
                className="form-control"
              >
                <option value="AmexLince">Sede Central Lince</option>
                <option value="Entregado">Entregado</option>
              </select>
            </div>

            <div className="form-group">
              <label style={{ fontSize: '12px', fontWeight: 800, color: 'var(--amex-ink-secondary, #334155)' }}>Posición Estante WMS</label>
              {catalogPositions.length > 0 ? (
                <select
                  value={(editFormData.posicionEstante ?? '').toUpperCase()}
                  onChange={e => setEditFormData({ ...editFormData, posicionEstante: e.target.value })}
                  className="form-control"
                >
                  <option value="">— Sin posición asignada —</option>
                  {Boolean(editFormData.posicionEstante) &&
                    !catalogPositions.some(
                      p => p.codigoPosicion === (editFormData.posicionEstante ?? '').trim().toUpperCase()
                    ) && (
                      <option value={(editFormData.posicionEstante ?? '').trim().toUpperCase()}>
                        {(editFormData.posicionEstante ?? '').trim().toUpperCase()} (Actual / Legacy)
                      </option>
                    )}
                  {directZones.length > 0 && (
                    <optgroup label="📍 Zonas Directas (Sin Piso)">
                      {directZones.map(z => (
                        <option key={z.id ?? z.codigoPosicion} value={z.codigoPosicion}>
                          {z.codigoPosicion}{z.descripcion ? ` — ${z.descripcion}` : ''}
                        </option>
                      ))}
                    </optgroup>
                  )}
                  {rackGroups.map(rack => (
                    <optgroup key={rack.shelfCode} label={`🗄️ Anaquel ${rack.shelfCode}`}>
                      {rack.positions.map(pos => (
                        <option key={pos.id} value={pos.codigoPosicion}>
                          {pos.codigoPosicion} ({pos.nivelPiso})
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  value={editFormData.posicionEstante ?? ''}
                  onChange={e => setEditFormData({ ...editFormData, posicionEstante: e.target.value })}
                  placeholder="Ej: A1-P1, PAS-Z1, DSP-Z1, OFI"
                  className="form-control"
                />
              )}
            </div>
          </div>

          <div className="wms-modal-grid-2">
            <div className="form-group">
              <label style={{ fontSize: '12px', fontWeight: 800, color: 'var(--amex-info, #0369a1)' }}>Estado AMEX (Operativo)</label>
              <select
                value={
                  editFormData.estadoAmex === 'recibido' || editFormData.estadoAmex === 'listo_recojo'
                    ? 'en_almacen'
                    : (editFormData.estadoAmex || 'en_almacen')
                }
                onChange={e => handleEstadoAmexChange(e.target.value as TipoEstadoAmex)}
                className="form-control"
                style={{ borderColor: 'var(--amex-brand-border, #93c5fd)', background: 'var(--amex-info-bg, #f0f9ff)', fontWeight: 700, color: 'var(--amex-info, #0369a1)' }}
              >
                <option value="en_almacen">📦 En Almacén</option>
                <option value="en_ruta">🚚 En Ruta (Reparto)</option>
                <option value="entregado">✅ Entregado al Cliente</option>
              </select>
            </div>

            <div className="form-group">
              <label style={{ fontSize: '12px', fontWeight: 800, color: 'var(--amex-ink-secondary, #475569)' }}>Estado TIB (Logística)</label>
              <select
                value={editFormData.estadoTib || editFormData.estadoEntrega || 'EnAlmacen'}
                onChange={e => {
                  const val = e.target.value as any;
                  setEditFormData({ ...editFormData, estadoTib: val, estadoEntrega: val });
                }}
                className="form-control"
              >
                <option value="EnAlmacen">EnAlmacen (Almacén Miami/Lima)</option>
                <option value="Enviado">Enviado (En Tránsito TIB)</option>
                <option value="Recibido">Recibido (En Bodega TIB)</option>
                <option value="Entregado">Entregado (Completado TIB)</option>
              </select>
            </div>
          </div>

          {/* Modalidad de Entrega (solo visible cuando Estado AMEX es entregado) */}
          {isEntregado && (
            <DeliveryMethodSelector
              value={deliverySelection}
              onChange={syncDeliveryToForm}
              subtitle="Obligatorio para paquetes entregados"
            />
          )}

          {validationError && (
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

          <div className="modal-footer" style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '10px' }}>
            <button
              type="button"
              onClick={onClose}
              className="btn"
              style={{ background: 'var(--amex-surface-subtle, #f1f5f9)', color: 'var(--amex-ink-secondary, #475569)', fontWeight: 700 }}
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={Boolean(validationError)}
              className="btn btn-primary"
              style={{
                fontWeight: 800,
                opacity: validationError ? 0.55 : 1,
                cursor: validationError ? 'not-allowed' : 'pointer'
              }}
            >
              ✓ Guardar Cambios
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
