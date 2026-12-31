'use client';

import React, { useMemo } from 'react';
import { Settings, Plus, Edit3, Boxes, Trash2, Layers, Loader2 } from 'lucide-react';
import { Paquete, EstanteriaPosicion } from '@/types';
import { isLevelLessPisoValue } from '@/lib/validations/locations';

export interface GestorAlmacenViewProps {
  posicionesList: EstanteriaPosicion[];
  paquetes: Paquete[];
  onOpenCreateModal: () => void;
  onAddFloorToShelf?: (codigoEstante: string) => void;
  onEditPosition: (pos: EstanteriaPosicion) => void;
  onFilterShelf: (shelfCode: string, floorLevel: string) => void;
  onDeletePosition: (posId: string) => void;
  addingFloorShelf?: string | null;
  deletingPositionId?: string | null;
}

export default function GestorAlmacenView({
  posicionesList,
  paquetes,
  onOpenCreateModal,
  onAddFloorToShelf,
  onEditPosition,
  onFilterShelf,
  onDeletePosition,
  addingFloorShelf = null,
  deletingPositionId = null,
}: GestorAlmacenViewProps) {
  // Identificar cuál es la última fila de piso de cada anaquel para mostrar ahí el botón rápido "+ Piso"
  const lastFloorIdByShelf = useMemo(() => {
    const map = new Map<string, string>();
    for (const pos of posicionesList) {
      if (!isLevelLessPisoValue(pos.nivelPiso)) {
        map.set(pos.codigoEstante.toUpperCase(), pos.id);
      }
    }
    return map;
  }, [posicionesList]);

  // Paquetes activos en almacén (pre-filtrados una sola vez)
  const activePackages = useMemo(
    () =>
      paquetes.filter(
        (p) => p.estadoAmex !== 'entregado' && p.ubicacionActual !== 'Entregado'
      ),
    [paquetes]
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {/* Header & Botón Único de Creación */}
      <div
        style={{
          background: 'var(--amex-surface, #ffffff)',
          border: '1px solid var(--amex-border, #e2e8f0)',
          borderRadius: '14px',
          padding: '16px 20px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '12px',
          boxShadow: '0 1px 3px rgba(0,0,0,0.04)',
        }}
      >
        <div>
          <h3
            style={{
              margin: 0,
              fontSize: '16px',
              fontWeight: 800,
              color: 'var(--amex-ink, #0f172a)',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
            }}
          >
            <Settings className="w-5 h-5 text-indigo-600" /> Ubicaciones y Zonas de Almacén (WMS)
          </h3>
          <p style={{ margin: '4px 0 0 0', fontSize: '12px', color: 'var(--amex-ink-muted, #64748b)' }}>
            Crea anaqueles con pisos o zonas directas sin límite de carga; todo el sistema las detecta al instante.
          </p>
        </div>

        <button
          type="button"
          onClick={onOpenCreateModal}
          className="btn btn-primary"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            fontSize: '13px',
            fontWeight: 800,
            padding: '9px 16px',
            borderRadius: '9px',
          }}
        >
          <Plus className="w-4 h-4" /> Nueva Ubicación
        </button>
      </div>

      {/* Tabla de Configuración de Posiciones */}
      <div
        style={{
          background: 'var(--amex-surface, #ffffff)',
          border: '1px solid var(--amex-border, #e2e8f0)',
          borderRadius: '12px',
          overflow: 'hidden',
          boxShadow: '0 1px 3px rgba(0,0,0,0.04)',
        }}
      >
        <div className="inv-table-scroll-container overflow-x-auto">
          <table style={{ width: '100%', minWidth: '780px', borderCollapse: 'collapse', fontSize: '12.5px', textAlign: 'left' }}>
            <thead>
              <tr
                style={{
                  background: 'var(--amex-canvas, #f8fafc)',
                  borderBottom: '1px solid var(--amex-border, #e2e8f0)',
                  color: 'var(--amex-ink-secondary, #475569)',
                  fontWeight: 800,
                }}
              >
                <th style={{ padding: '10px 14px' }}>Código Posición</th>
                <th style={{ padding: '10px 14px' }}>Anaquel / Zona</th>
                <th style={{ padding: '10px 14px' }}>Nivel / Piso</th>
                <th style={{ padding: '10px 14px' }}>Categoría</th>
                <th style={{ padding: '10px 14px' }}>Carga Actual</th>
                <th style={{ padding: '10px 14px' }}>Descripción</th>
                <th style={{ padding: '10px 14px', textAlign: 'center' }}>Acciones</th>
              </tr>
            </thead>
            <tbody>
              {posicionesList.length === 0 ? (
                <tr>
                  <td colSpan={7} style={{ textAlign: 'center', padding: '36px', color: 'var(--amex-ink-faint, #94a3b8)' }}>
                    <Settings style={{ width: '40px', height: '40px', margin: '0 auto 8px auto', opacity: 0.5 }} />
                    <div style={{ fontWeight: 800, color: 'var(--amex-ink-muted, #64748b)' }}>
                      No hay ubicaciones de almacén configuradas
                    </div>
                    <p style={{ margin: '4px 0 0 0', fontSize: '12px' }}>
                      Haz clic en &quot;Nueva Ubicación&quot; para crear un anaquel o una zona directa.
                    </p>
                  </td>
                </tr>
              ) : (
                posicionesList.map((pos) => {
                  const isFlat = isLevelLessPisoValue(pos.nivelPiso);
                  const pkgsInPos = activePackages.filter(
                    (p) =>
                      p.posicionEstante === pos.codigoPosicion ||
                      (p.anaquel === pos.codigoEstante && (isFlat || p.piso === pos.nivelPiso))
                  );
                  const countInPos = pkgsInPos.length;
                  const weightInPos = pkgsInPos.reduce((acc, p) => acc + (Number(p.pesoKg) || 0), 0);
                  const showAddFloorBtn =
                    Boolean(onAddFloorToShelf) &&
                    !isFlat &&
                    lastFloorIdByShelf.get(pos.codigoEstante.toUpperCase()) === pos.id;

                  return (
                    <tr key={pos.id} style={{ borderBottom: '1px solid var(--amex-border-subtle, #f1f5f9)' }}>
                      <td style={{ padding: '10px 14px' }}>
                        <span
                          style={{
                            fontFamily: 'monospace',
                            fontWeight: 900,
                            fontSize: '13px',
                            color: 'var(--amex-brand, #2563eb)',
                            background: 'var(--amex-brand-subtle, #eff6ff)',
                            padding: '3px 8px',
                            borderRadius: '6px',
                            border: '1px solid var(--amex-brand-border, #bfdbfe)',
                          }}
                        >
                          {pos.codigoPosicion}
                        </span>
                      </td>
                      <td style={{ padding: '10px 14px', fontWeight: 800, color: 'var(--amex-ink, #0f172a)' }}>
                        {isFlat ? `Zona ${pos.codigoEstante}` : `Anaquel ${pos.codigoEstante}`}
                      </td>
                      <td style={{ padding: '10px 14px', color: 'var(--amex-ink-secondary, #334155)', fontWeight: 700 }}>
                        {isFlat ? 'Sin piso' : pos.nivelPiso}
                      </td>
                      <td style={{ padding: '10px 14px' }}>
                        <span
                          style={{
                            fontSize: '11px',
                            fontWeight: 800,
                            padding: '3px 8px',
                            borderRadius: '6px',
                            background:
                              pos.zonaTipo === 'ALMACENAJE'
                                ? 'var(--amex-brand-subtle, #dbeafe)'
                                : pos.zonaTipo === 'RECEPCION'
                                ? 'var(--amex-amber-bg, #fef3c7)'
                                : pos.zonaTipo === 'DESPACHO' || pos.zonaTipo === 'PASADIZO'
                                ? 'var(--amex-ok-bg, #dcfce7)'
                                : 'var(--amex-surface-subtle, #f1f5f9)',
                            color:
                              pos.zonaTipo === 'ALMACENAJE'
                                ? 'var(--amex-brand, #1e40af)'
                                : pos.zonaTipo === 'RECEPCION'
                                ? 'var(--amex-amber, #92400e)'
                                : pos.zonaTipo === 'DESPACHO' || pos.zonaTipo === 'PASADIZO'
                                ? 'var(--amex-ok, #166534)'
                                : 'var(--amex-ink-secondary, #334155)',
                          }}
                        >
                          {pos.zonaTipo}
                        </span>
                      </td>
                      <td style={{ padding: '10px 14px' }}>
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '6px',
                            fontSize: '12px',
                            fontWeight: 800,
                            color: countInPos > 0 ? 'var(--amex-brand, #1d4ed8)' : 'var(--amex-ink-muted, #64748b)',
                            background: countInPos > 0 ? 'var(--amex-brand-subtle, #eff6ff)' : 'var(--amex-canvas, #f8fafc)',
                            padding: '4px 10px',
                            borderRadius: '8px',
                            border:
                              countInPos > 0
                                ? '1px solid var(--amex-brand-border, #bfdbfe)'
                                : '1px solid var(--amex-border, #e2e8f0)',
                          }}
                        >
                          <Boxes
                            className="w-3.5 h-3.5"
                            style={{ color: countInPos > 0 ? 'var(--amex-brand, #2563eb)' : 'var(--amex-ink-faint, #94a3b8)' }}
                          />
                          {countInPos > 0
                            ? `${countInPos} ${countInPos === 1 ? 'bulto' : 'bultos'} · ${weightInPos.toFixed(1)} kg`
                            : 'Vacío'}
                        </span>
                      </td>
                      <td style={{ padding: '10px 14px', color: 'var(--amex-ink-muted, #64748b)' }}>
                        {pos.descripcion || 'Sin descripción'}
                      </td>
                      <td style={{ padding: '10px 14px', textAlign: 'center' }}>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}>
                          {showAddFloorBtn && onAddFloorToShelf && (() => {
                            const isAddingThis = addingFloorShelf === pos.codigoEstante.toUpperCase();
                            return (
                            <button
                              type="button"
                              disabled={isAddingThis}
                              title={`Agregar siguiente piso al Anaquel ${pos.codigoEstante}`}
                              onClick={() => onAddFloorToShelf(pos.codigoEstante)}
                              style={{
                                background: 'var(--amex-ok-bg, #ecfdf5)',
                                border: '1px solid var(--amex-ok-border, #86efac)',
                                color: 'var(--amex-ok, #166534)',
                                height: '28px',
                                padding: '0 8px',
                                borderRadius: '6px',
                                cursor: isAddingThis ? 'wait' : 'pointer',
                                opacity: isAddingThis ? 0.7 : 1,
                                fontSize: '11px',
                                fontWeight: 800,
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px',
                              }}
                            >
                              {isAddingThis ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <Layers className="w-3 h-3" />
                              )}
                              {isAddingThis ? 'Agregando...' : '+ Piso'}
                            </button>
                            );
                          })()}

                          <button
                            type="button"
                            title="Editar ubicación"
                            onClick={() => onEditPosition(pos)}
                            style={{
                              background: 'var(--amex-brand-subtle, #eff6ff)',
                              border: '1px solid var(--amex-brand-border, #bfdbfe)',
                              color: 'var(--amex-brand, #2563eb)',
                              width: '28px',
                              height: '28px',
                              borderRadius: '6px',
                              cursor: 'pointer',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                            }}
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>

                          <button
                            type="button"
                            title="Ver existencias en esta ubicación"
                            onClick={() => onFilterShelf(pos.codigoEstante, pos.nivelPiso)}
                            style={{
                              background: 'var(--amex-canvas, #f8fafc)',
                              border: '1px solid var(--amex-border-strong, #cbd5e1)',
                              color: 'var(--amex-ink-secondary, #334155)',
                              width: '28px',
                              height: '28px',
                              borderRadius: '6px',
                              cursor: 'pointer',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                            }}
                          >
                            <Boxes className="w-3.5 h-3.5" />
                          </button>

                          <button
                            type="button"
                            disabled={deletingPositionId === pos.id}
                            title="Eliminar ubicación"
                            onClick={() => onDeletePosition(pos.id)}
                            style={{
                              background: 'var(--amex-danger-bg, #fee2e2)',
                              border: '1px solid var(--amex-danger-border, #fca5a5)',
                              color: 'var(--amex-danger, #dc2626)',
                              width: '28px',
                              height: '28px',
                              borderRadius: '6px',
                              cursor: deletingPositionId === pos.id ? 'wait' : 'pointer',
                              opacity: deletingPositionId === pos.id ? 0.65 : 1,
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                            }}
                          >
                            {deletingPositionId === pos.id ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Trash2 className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
