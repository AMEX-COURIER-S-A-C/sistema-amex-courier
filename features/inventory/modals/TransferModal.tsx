'use client';

import React, { useMemo } from 'react';
import { AlertCircle, ArrowRightLeft, Loader2 } from 'lucide-react';
import { Paquete, TipoUbicacion, EstanteriaPosicion } from '@/types';
import { TransferFormData } from '../types';
import { useWarehouseLocations } from '@/lib/warehouse/useWarehouseLocations';
import { buildWarehouseLocationCatalog, isLevelLessLocation } from '@/lib/validations/locations';

export interface TransferModalProps {
  isOpen: boolean;
  onClose: () => void;
  selectedPackageForAction: Paquete | null;
  selectedIds: string[];
  transferData: TransferFormData;
  setTransferData: React.Dispatch<React.SetStateAction<TransferFormData>>;
  shelfGroups: { [key: string]: EstanteriaPosicion[] };
  onConfirmTransfer: (e: React.FormEvent) => Promise<void> | void;
  isSubmitting?: boolean;
  errorMessage?: string | null;
}

export default function TransferModal({
  isOpen,
  onClose,
  selectedPackageForAction,
  selectedIds,
  transferData,
  setTransferData,
  shelfGroups,
  onConfirmTransfer,
  isSubmitting = false,
  errorMessage = null,
}: TransferModalProps) {
  const { positions: catalogPositions } = useWarehouseLocations();

  const {
    mergedCatalog,
    isLevelLess,
    availableDirectZones,
    availableRacks,
    availableFloors,
    getShelfDisplayName,
    selectedZoneEntry,
  } = useMemo(() => {
    const propPositions = Object.values(shelfGroups).flat();
    const activePositions = catalogPositions.length > 0 ? catalogPositions : propPositions;
    const cat = buildWarehouseLocationCatalog(activePositions);

    const directMap = new Map<string, EstanteriaPosicion>();
    const rackMap = new Map<string, string[]>();

    for (const entry of cat.values()) {
      if (entry.isLevelLess) {
        if (!directMap.has(entry.codigoEstante)) {
          directMap.set(entry.codigoEstante, {
            id: entry.id || entry.codigoEstante,
            almacenId: '',
            codigoEstante: entry.codigoEstante,
            nivelPiso: 'N/A',
            codigoPosicion: entry.codigoPosicion,
            zonaTipo: entry.zonaTipo,
            descripcion: entry.descripcion,
            creadoEn: '',
          });
        }
      } else {
        const list = rackMap.get(entry.codigoEstante) ?? [];
        if (entry.nivelPiso && !list.includes(entry.nivelPiso)) {
          list.push(entry.nivelPiso);
        }
        rackMap.set(entry.codigoEstante, list);
      }
    }

    if (cat.size === 0) {
      for (const z of ['OFI', 'DSP-Z1', 'DSP-Z2', 'PAS-Z1', 'PAS-Z2']) {
        directMap.set(z, {
          id: z,
          almacenId: '',
          codigoEstante: z,
          nivelPiso: 'N/A',
          codigoPosicion: z,
          zonaTipo: z.startsWith('DSP') ? 'DESPACHO' : z.startsWith('PAS') ? 'PASADIZO' : 'RECEPCION',
          descripcion: '',
          creadoEn: '',
        });
      }
      for (const r of ['A1', 'A2']) {
        rackMap.set(r, ['P1', 'P2', 'P3', 'P4']);
      }
    }

    const sortedRacks = Array.from(rackMap.entries())
      .map(([code, floors]) => ({
        code,
        floors: [...floors].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })),
      }))
      .sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }));

    const sortedDirects = Array.from(directMap.values()).sort((a, b) =>
      a.codigoEstante.localeCompare(b.codigoEstante, undefined, { numeric: true })
    );

    const flat = isLevelLessLocation(transferData.targetAnaquel, cat);
    const currentRack = sortedRacks.find(r => r.code === transferData.targetAnaquel.toUpperCase());
    const floorsForRack =
      currentRack?.floors && currentRack.floors.length > 0
        ? currentRack.floors
        : ['P1', 'P2', 'P3', 'P4'];

    const displayName = (key: string) => {
      const upper = key.toUpperCase();
      const zone = directMap.get(upper);
      if (zone) {
        const icon =
          zone.zonaTipo === 'DESPACHO'
            ? '📦'
            : zone.zonaTipo === 'PASADIZO'
            ? '🚪'
            : zone.zonaTipo === 'RECEPCION'
            ? '🏢'
            : zone.zonaTipo === 'DEVOLUCION'
            ? '⚠️'
            : '📍';
        return `${icon} ${zone.descripcion ? `${zone.descripcion} (${upper})` : upper}`;
      }
      return `🗄️ Anaquel ${upper}`;
    };

    return {
      mergedCatalog: cat,
      isLevelLess: flat,
      availableDirectZones: sortedDirects,
      availableRacks: sortedRacks,
      availableFloors: floorsForRack,
      getShelfDisplayName: displayName,
      selectedZoneEntry: directMap.get(transferData.targetAnaquel.toUpperCase()),
    };
  }, [catalogPositions, shelfGroups, transferData.targetAnaquel]);

  if (!isOpen) return null;

  return (
    <div className="modal-backdrop">
      <div className="modal-dialog" style={{ maxWidth: '480px' }}>
        <div className="modal-header">
          <span className="modal-title" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <ArrowRightLeft className="w-5 h-5 text-blue-600" /> Reubicar / Trasladar Paquete(s)
          </span>
          <button
            type="button"
            onClick={() => {
              if (!isSubmitting) onClose();
            }}
            disabled={isSubmitting}
            style={{
              background: 'none',
              border: 'none',
              fontSize: '18px',
              cursor: isSubmitting ? 'not-allowed' : 'pointer',
              opacity: isSubmitting ? 0.45 : 1,
              color: 'var(--amex-ink-muted, #64748b)'
            }}
          >
            ✕
          </button>
        </div>

        <form onSubmit={onConfirmTransfer} className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <div style={{ background: 'var(--amex-brand-subtle, #eff6ff)', border: '1px solid var(--amex-brand-border, #bfdbfe)', borderRadius: '8px', padding: '10px 14px' }}>
            <div style={{ fontSize: '12px', fontWeight: 800, color: 'var(--amex-brand, #1e40af)' }}>
              {selectedPackageForAction
                ? `Paquete: ${selectedPackageForAction.numeroReciboBodega}`
                : `Paquetes seleccionados en lote: ${selectedIds.length} unidades`}
            </div>
          </div>

          <div className="form-group">
            <label style={{ fontSize: '12px', fontWeight: 800, color: 'var(--amex-ink-secondary, #334155)' }}>Almacén / Sede de Destino</label>
            <select
              value={transferData.targetUbicacion}
              onChange={e => setTransferData({ ...transferData, targetUbicacion: e.target.value as TipoUbicacion })}
              className="form-control"
              required
            >
              <option value="AmexLince">Sede Central Lince (Lima)</option>
              <option value="Entregado">Entregado a Cliente / Finalizado</option>
            </select>
          </div>

          {/* Selector de Anaquel / Zona y Piso / Nivel */}
          {transferData.targetUbicacion === 'AmexLince' && (() => {
            const handleAnaquelChange = (rawAnaquel: string) => {
              const upper = rawAnaquel.toUpperCase();
              const newAnaquel =
                upper === 'DSP' || upper === 'DESPACHO'
                  ? 'DSP-Z1'
                  : upper === 'REC'
                  ? 'OFI'
                  : upper;

              const noLevel = isLevelLessLocation(newAnaquel, mergedCatalog);
              const nextRack = availableRacks.find(r => r.code === newAnaquel);
              const nextPiso = noLevel
                ? ''
                : nextRack?.floors.includes(transferData.targetPiso)
                ? transferData.targetPiso
                : (nextRack?.floors[0] || 'P1');

              setTransferData({
                ...transferData,
                targetAnaquel: newAnaquel,
                targetPiso: nextPiso,
              });
            };

            const currentShelfUpper = (transferData.targetAnaquel || '').toUpperCase();
            const hasShelfInList =
              availableDirectZones.some(z => z.codigoEstante === currentShelfUpper) ||
              availableRacks.some(r => r.code === currentShelfUpper);

            return (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <div style={{ display: 'grid', gridTemplateColumns: isLevelLess ? '1fr' : '1fr 1fr', gap: '12px' }}>
                  <div className="form-group" style={{ margin: 0 }}>
                    <label style={{ fontSize: '12px', fontWeight: 800, color: 'var(--amex-ink-secondary, #334155)' }}>
                      {isLevelLess ? 'Zona / Ubicación Destino' : 'Anaquel Destino'}
                    </label>
                    <select
                      value={transferData.targetAnaquel}
                      onChange={e => handleAnaquelChange(e.target.value)}
                      className="form-control"
                      required
                    >
                      {!hasShelfInList && currentShelfUpper && (
                        <option value={currentShelfUpper}>
                          {getShelfDisplayName(currentShelfUpper)}
                        </option>
                      )}
                      {availableDirectZones.length > 0 && (
                        <optgroup label="📍 Zonas Directas (Sin Piso)">
                          {availableDirectZones.map(z => (
                            <option key={z.codigoEstante} value={z.codigoEstante}>
                              {getShelfDisplayName(z.codigoEstante)}
                            </option>
                          ))}
                        </optgroup>
                      )}
                      {availableRacks.length > 0 && (
                        <optgroup label="🗄️ Anaqueles con Pisos">
                          {availableRacks.map(r => (
                            <option key={r.code} value={r.code}>
                              {getShelfDisplayName(r.code)} ({r.floors.length} pisos)
                            </option>
                          ))}
                        </optgroup>
                      )}
                    </select>
                  </div>

                  {!isLevelLess && (
                    <div className="form-group" style={{ margin: 0 }}>
                      <label style={{ fontSize: '12px', fontWeight: 800, color: 'var(--amex-ink-secondary, #334155)' }}>Piso / Nivel</label>
                      <select
                        value={availableFloors.includes(transferData.targetPiso) ? transferData.targetPiso : (availableFloors[0] || 'P1')}
                        onChange={e => setTransferData({ ...transferData, targetPiso: e.target.value })}
                        className="form-control"
                        required
                      >
                        {availableFloors.map(f => (
                          <option key={f} value={f}>
                            {f.startsWith('P') ? `Piso ${f.slice(1)} (${f})` : f}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>

                {isLevelLess && (
                  <div
                    style={{
                      background: 'var(--amex-brand-subtle, #eff6ff)',
                      border: '1px solid var(--amex-brand-border, #bfdbfe)',
                      borderLeft: '4px solid #2563eb',
                      borderRadius: '8px',
                      padding: '8px 12px',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px'
                    }}
                  >
                    <span style={{ fontSize: '11.5px', color: 'var(--amex-brand, #1e40af)', fontWeight: 700 }}>
                      📍 Zona directa sin niveles ({currentShelfUpper}
                      {selectedZoneEntry?.descripcion ? ` — ${selectedZoneEntry.descripcion}` : ''}).
                    </span>
                  </div>
                )}
              </div>
            );
          })()}

          <div className="form-group">
            <label style={{ fontSize: '12px', fontWeight: 800, color: 'var(--amex-ink-secondary, #334155)' }}>Motivo del Movimiento</label>
            <select
              value={transferData.motivo}
              onChange={e => setTransferData({ ...transferData, motivo: e.target.value })}
              className="form-control"
              required
            >
              <option value="Reubicación WMS de Almacén">Reubicación WMS de Almacén</option>
              <option value="Ingreso de Carga a Almacén Lince">Ingreso de Carga a Almacén Lince</option>
              <option value="Traslado a Zona de Despacho">Traslado a Zona de Despacho</option>
              <option value="Ajuste de Espacio / Reordenamiento">Ajuste de Espacio / Reordenamiento</option>
              <option value="Pase a Ruta de Reparto Lince">Pase a Ruta de Reparto Lince</option>
            </select>
          </div>

          <div className="form-group">
            <label style={{ fontSize: '12px', fontWeight: 800, color: 'var(--amex-ink-secondary, #334155)' }}>Operador Responsable</label>
            <input
              type="text"
              value={transferData.operador}
              onChange={e => setTransferData({ ...transferData, operador: e.target.value })}
              className="form-control"
              required
            />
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

          <div className="modal-footer" style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '10px' }}>
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="btn"
              style={{
                background: 'var(--amex-surface-subtle, #f1f5f9)',
                color: 'var(--amex-ink-secondary, #475569)',
                fontWeight: 700,
                opacity: isSubmitting ? 0.6 : 1,
                cursor: isSubmitting ? 'not-allowed' : 'pointer',
              }}
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="btn btn-primary"
              style={{
                fontWeight: 800,
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                opacity: isSubmitting ? 0.85 : 1,
                cursor: isSubmitting ? 'wait' : 'pointer',
              }}
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  {selectedPackageForAction
                    ? 'Trasladando paquete...'
                    : `Trasladando ${selectedIds.length} bultos...`}
                </>
              ) : (
                '✓ Confirmar Traslado'
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
