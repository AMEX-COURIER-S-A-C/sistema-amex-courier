'use client';

import React from 'react';
import { Settings, Plus, Edit3, Boxes, Trash2 } from 'lucide-react';
import { Paquete, EstanteriaPosicion } from '@/types';

export interface GestorAlmacenViewProps {
  posicionesList: EstanteriaPosicion[];
  paquetes: Paquete[];
  onOpenBatchShelfModal: () => void;
  onOpenSinglePositionModal: () => void;
  onEditPosition: (pos: EstanteriaPosicion) => void;
  onFilterShelf: (shelfCode: string, floorLevel: string) => void;
  onDeletePosition: (posId: string) => void;
}

export default function GestorAlmacenView({
  posicionesList,
  paquetes,
  onOpenBatchShelfModal,
  onOpenSinglePositionModal,
  onEditPosition,
  onFilterShelf,
  onDeletePosition
}: GestorAlmacenViewProps) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {/* Header & Botones de Creación */}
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
          boxShadow: '0 1px 3px rgba(0,0,0,0.04)'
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
              gap: '8px'
            }}
          >
            <Settings className="w-5 h-5 text-indigo-600" /> Configuración de Anaqueles, Pisos y Parámetros WMS
          </h3>
          <p style={{ margin: '4px 0 0 0', fontSize: '12px', color: 'var(--amex-ink-muted, #64748b)' }}>
            Administra los anaqueles físicos, niveles de piso, zonas de operación y ocupación en tiempo real
          </p>
        </div>

        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <button
            onClick={onOpenBatchShelfModal}
            className="btn btn-primary"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              fontSize: '12.5px',
              fontWeight: 800,
              padding: '8px 14px',
              borderRadius: '8px'
            }}
          >
            <Plus className="w-4 h-4" /> + Crear Anaquel en Lote
          </button>

          <button
            onClick={onOpenSinglePositionModal}
            className="btn"
            style={{
              background: 'var(--amex-canvas, #f8fafc)',
              border: '1px solid var(--amex-border-strong, #cbd5e1)',
              color: 'var(--amex-ink-secondary, #334155)',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              fontSize: '12.5px',
              fontWeight: 700,
              padding: '8px 14px',
              borderRadius: '8px'
            }}
          >
            <Plus className="w-4 h-4" /> + Posición Individual
          </button>
        </div>
      </div>

      {/* Tabla de Configuración de Posiciones */}
      <div
        style={{
          background: 'var(--amex-surface, #ffffff)',
          border: '1px solid var(--amex-border, #e2e8f0)',
          borderRadius: '12px',
          overflow: 'hidden',
          boxShadow: '0 1px 3px rgba(0,0,0,0.04)'
        }}
      >
        <div className="inv-table-scroll-container overflow-x-auto">
          <table style={{ width: '100%', minWidth: '780px', borderCollapse: 'collapse', fontSize: '12.5px', textAlign: 'left' }}>
            <thead>
              <tr style={{ background: 'var(--amex-canvas, #f8fafc)', borderBottom: '1px solid var(--amex-border, #e2e8f0)', color: 'var(--amex-ink-secondary, #475569)', fontWeight: 800 }}>
                <th style={{ padding: '10px 14px' }}>Código Posición</th>
                <th style={{ padding: '10px 14px' }}>Anaquel</th>
                <th style={{ padding: '10px 14px' }}>Nivel / Piso</th>
                <th style={{ padding: '10px 14px' }}>Tipo de Zona</th>
                <th style={{ padding: '10px 14px' }}>Ocupación</th>
                <th style={{ padding: '10px 14px' }}>Descripción / Ubicación</th>
                <th style={{ padding: '10px 14px', textAlign: 'center' }}>Acciones</th>
              </tr>
            </thead>
            <tbody>
              {posicionesList.length === 0 ? (
                <tr>
                  <td colSpan={7} style={{ textAlign: 'center', padding: '36px', color: 'var(--amex-ink-faint, #94a3b8)' }}>
                    <Settings style={{ width: '40px', height: '40px', margin: '0 auto 8px auto', color: '#cbd5e1' }} />
                    <div style={{ fontWeight: 800, color: 'var(--amex-ink-muted, #64748b)' }}>No hay posiciones de estantería configuradas</div>
                    <p style={{ margin: '4px 0 0 0', fontSize: '12px' }}>Haz clic en &quot;+ Crear Anaquel en Lote&quot; para comenzar.</p>
                  </td>
                </tr>
              ) : (
                posicionesList.map(pos => {
                  const countInPos = paquetes.filter(
                    p =>
                      p.estadoAmex !== 'entregado' &&
                      p.ubicacionActual !== 'Entregado' &&
                      (p.posicionEstante === pos.codigoPosicion ||
                      (p.anaquel === pos.codigoEstante && p.piso === pos.nivelPiso))
                  ).length;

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
                            border: '1px solid var(--amex-brand-border, #bfdbfe)'
                          }}
                        >
                          {pos.codigoPosicion}
                        </span>
                      </td>
                      <td style={{ padding: '10px 14px', fontWeight: 800, color: 'var(--amex-ink, #0f172a)' }}>
                        Anaquel {pos.codigoEstante}
                      </td>
                      <td style={{ padding: '10px 14px', color: 'var(--amex-ink-secondary, #334155)', fontWeight: 700 }}>
                        {pos.nivelPiso}
                      </td>
                      <td style={{ padding: '10px 14px' }}>
                        <span
                          style={{
                            fontSize: '11px',
                            fontWeight: 800,
                            padding: '3px 8px',
                            borderRadius: '6px',
                            background: pos.zonaTipo === 'ALMACENAJE'
                                ? 'var(--amex-brand-subtle, #dbeafe)'
                                : pos.zonaTipo === 'RECEPCION'
                                ? 'var(--amex-amber-bg, #fef3c7)'
                                : pos.zonaTipo === 'DESPACHO'
                                ? 'var(--amex-ok-bg, #dcfce7)'
                                : 'var(--amex-danger-bg, #fee2e2)',
                            color:
                              pos.zonaTipo === 'ALMACENAJE'
                                ? 'var(--amex-brand, #1e40af)'
                                : pos.zonaTipo === 'RECEPCION'
                                ? 'var(--amex-amber, #92400e)'
                                : pos.zonaTipo === 'DESPACHO'
                                ? 'var(--amex-ok, #166534)'
                                : 'var(--amex-danger, #dc2626)'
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
                            border: countInPos > 0 ? '1px solid var(--amex-brand-border, #bfdbfe)' : '1px solid var(--amex-border, #e2e8f0)'
                          }}
                        >
                          <Boxes className="w-3.5 h-3.5" style={{ color: countInPos > 0 ? 'var(--amex-brand, #2563eb)' : 'var(--amex-ink-faint, #94a3b8)' }} />
                          {countInPos} {countInPos === 1 ? 'paquete' : 'paquetes'}
                        </span>
                      </td>
                      <td style={{ padding: '10px 14px', color: 'var(--amex-ink-muted, #64748b)' }}>
                        {pos.descripcion || 'Sin descripción'}
                      </td>
                      <td style={{ padding: '10px 14px', textAlign: 'center' }}>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}>
                          <button
                            title="Editar Posición / Capacidad"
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
                              justifyContent: 'center'
                            }}
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>

                          <button
                            title="Filtrar existencias en este anaquel"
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
                              justifyContent: 'center'
                            }}
                          >
                            <Boxes className="w-3.5 h-3.5" />
                          </button>

                          <button
                            title="Eliminar Posición"
                            onClick={() => onDeletePosition(pos.id)}
                            style={{
                              background: 'var(--amex-danger-bg, #fee2e2)',
                              border: '1px solid var(--amex-danger-border, #fca5a5)',
                              color: 'var(--amex-danger, #dc2626)',
                              width: '28px',
                              height: '28px',
                              borderRadius: '6px',
                              cursor: 'pointer',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center'
                            }}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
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
