'use client';

import React from 'react';
import { Layers, Plus, Search, Edit3 } from 'lucide-react';
import { Paquete, EstanteriaPosicion } from '@/types';
import {
  formatWarehouseLocationLabel,
  isLevelLessLocation,
  isLevelLessPisoValue,
  WAREHOUSE_ZONE_CATEGORIES,
} from '@/lib/validations/locations';

export interface ShelfMatrixGridProps {
  shelfGroups: { [key: string]: EstanteriaPosicion[] };
  paquetes: Paquete[];
  shelfSearchTerm: string;
  setShelfSearchTerm: (s: string) => void;
  shelfZoneFilter: string;
  setShelfZoneFilter: (s: string) => void;
  shelfOccupancyFilter: string;
  setShelfOccupancyFilter: (s: string) => void;
  onOpenNewPositionModal: () => void;
  onOpenTransferModal: (pkg: Paquete) => void;
  onFilterShelf: (shelfCode: string, floorLevel?: string) => void;
  onEditPosition: (pos: EstanteriaPosicion) => void;
}

export default function ShelfMatrixGrid({
  shelfGroups,
  paquetes,
  shelfSearchTerm,
  setShelfSearchTerm,
  shelfZoneFilter,
  setShelfZoneFilter,
  shelfOccupancyFilter,
  setShelfOccupancyFilter,
  onOpenNewPositionModal,
  onOpenTransferModal,
  onFilterShelf,
  onEditPosition
}: ShelfMatrixGridProps) {
  const hasActiveFilters = Boolean(shelfSearchTerm) || shelfZoneFilter !== 'ALL' || shelfOccupancyFilter !== 'ALL';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {/* Header & Botón Crear */}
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
            <Layers className="w-5 h-5 text-indigo-600" /> Mapa Visual de Anaqueles & Slotting (Almacén Lince)
          </h3>
          <p style={{ margin: '4px 0 0 0', fontSize: '12px', color: 'var(--amex-ink-muted, #64748b)' }}>
            Vista gráfica interactiva de estantes, zonas directas y carga real en tiempo real
          </p>
        </div>

        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
          <button
            type="button"
            onClick={onOpenNewPositionModal}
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
            <Plus className="w-4 h-4" /> Nueva Ubicación
          </button>
        </div>
      </div>

      {/* Barra de Filtros y Búsqueda en el Mapa */}
      <div
        style={{
          background: 'var(--amex-surface, #ffffff)',
          border: '1px solid var(--amex-border, #e2e8f0)',
          borderRadius: '12px',
          padding: '12px 16px',
          display: 'flex',
          gap: '12px',
          flexWrap: 'wrap',
          alignItems: 'center',
          boxShadow: '0 1px 3px rgba(0,0,0,0.03)'
        }}
      >
        <div style={{ position: 'relative', flex: '1 1 240px' }}>
          <Search
            style={{
              position: 'absolute',
              left: '10px',
              top: '9px',
              width: '15px',
              height: '15px',
              color: 'var(--amex-ink-faint, #94a3b8)'
            }}
          />
          <input
            type="text"
            placeholder="Buscar por Anaquel (A1, A2...), Piso (P1, P2) o Guía WR..."
            value={shelfSearchTerm}
            onChange={e => setShelfSearchTerm(e.target.value)}
            style={{
              width: '100%',
              padding: '6px 10px 6px 32px',
              borderRadius: '6px',
              border: '1px solid var(--amex-border-strong, #cbd5e1)',
              fontSize: '12.5px',
              outline: 'none'
            }}
          />
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <span style={{ fontSize: '12px', fontWeight: 800, color: 'var(--amex-ink-secondary, #475569)' }}>Zona:</span>
          <select
            value={shelfZoneFilter}
            onChange={e => setShelfZoneFilter(e.target.value)}
            style={{
              padding: '5px 8px',
              borderRadius: '6px',
              border: '1px solid var(--amex-border-strong, #cbd5e1)',
              fontSize: '12px',
              background: 'var(--amex-surface, #ffffff)',
              fontWeight: 600
            }}
          >
            <option value="ALL">Todas las Categorías</option>
            {WAREHOUSE_ZONE_CATEGORIES.map(cat => (
              <option key={cat.value} value={cat.value}>{cat.label}</option>
            ))}
          </select>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <span style={{ fontSize: '12px', fontWeight: 800, color: 'var(--amex-ink-secondary, #475569)' }}>Carga:</span>
          <select
            value={shelfOccupancyFilter}
            onChange={e => setShelfOccupancyFilter(e.target.value)}
            style={{
              padding: '5px 8px',
              borderRadius: '6px',
              border: '1px solid var(--amex-border-strong, #cbd5e1)',
              fontSize: '12px',
              background: 'var(--amex-surface, #ffffff)',
              fontWeight: 600
            }}
          >
            <option value="ALL">Todas</option>
            <option value="CON_CARGA">📦 Con carga</option>
            <option value="VACIAS">⬜ Vacías</option>
          </select>
        </div>

        {hasActiveFilters && (
          <button
            onClick={() => {
              setShelfSearchTerm('');
              setShelfZoneFilter('ALL');
              setShelfOccupancyFilter('ALL');
            }}
            style={{
              background: 'var(--amex-danger-bg, #fee2e2)',
              border: '1px solid var(--amex-danger-border, #fca5a5)',
              color: 'var(--amex-danger, #dc2626)',
              padding: '4px 10px',
              borderRadius: '6px',
              fontSize: '12px',
              fontWeight: 800,
              cursor: 'pointer'
            }}
          >
            ✕ Limpiar Filtros
          </button>
        )}
      </div>

      {/* Grilla Visual de Estanterías Físicas */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))', gap: '18px' }}>
        {Object.entries(shelfGroups)
          .filter(([shelfCode, positions]) => {
            if (shelfSearchTerm) {
              const term = shelfSearchTerm.toLowerCase();
              const matchesCode = shelfCode.toLowerCase().includes(term);
              const matchesPos = positions.some(p => p.codigoPosicion.toLowerCase().includes(term));
              const matchesPkg = paquetes.some(
                p =>
                  p.posicionEstante &&
                  p.posicionEstante.startsWith(shelfCode) &&
                  p.numeroReciboBodega.toLowerCase().includes(term)
              );
              if (!matchesCode && !matchesPos && !matchesPkg) return false;
            }
            if (shelfZoneFilter !== 'ALL') {
              const hasZone = positions.some(p => p.zonaTipo === shelfZoneFilter);
              if (!hasZone) return false;
            }
            if (shelfOccupancyFilter !== 'ALL') {
              const shelfCount = paquetes.filter(
                p =>
                  p.estadoAmex !== 'entregado' &&
                  p.ubicacionActual !== 'Entregado' &&
                  (p.anaquel === shelfCode || (p.posicionEstante && p.posicionEstante.startsWith(shelfCode)))
              ).length;
              if (shelfOccupancyFilter === 'CON_CARGA' && shelfCount === 0) return false;
              if (shelfOccupancyFilter === 'VACIAS' && shelfCount > 0) return false;
            }
            return true;
          })
          .map(([shelfCode, positions]) => {
            const shelfPackages = paquetes.filter(
              p =>
                p.estadoAmex !== 'entregado' &&
                p.ubicacionActual !== 'Entregado' &&
                (p.anaquel === shelfCode ||
                (p.posicionEstante && p.posicionEstante.startsWith(shelfCode)))
            );
            const totalInShelf = shelfPackages.length;
            const totalWeightShelf = shelfPackages.reduce((acc, p) => acc + (Number(p.pesoKg) || 0), 0);

            const isSpecialZone =
              positions.length > 0
                ? positions.every(p => isLevelLessPisoValue(p.nivelPiso))
                : isLevelLessLocation(shelfCode);
            const primaryZonaTipo = positions[0]?.zonaTipo || 'ALMACENAJE';
            const borderColor =
              shelfCode === 'A1'
                ? '#3b82f6'
                : shelfCode === 'A2'
                ? '#10b981'
                : shelfCode === 'A3'
                ? '#8b5cf6'
                : primaryZonaTipo === 'RECEPCION' || shelfCode === 'OFI' || shelfCode === 'REC'
                ? '#0284c7'
                : primaryZonaTipo === 'DESPACHO' || shelfCode.startsWith('DSP')
                ? '#7c3aed'
                : primaryZonaTipo === 'PASADIZO' || shelfCode.startsWith('PAS')
                ? '#0d9488'
                : primaryZonaTipo === 'DEVOLUCION' || primaryZonaTipo === 'CUARENTENA'
                ? '#dc2626'
                : isSpecialZone
                ? '#d97706'
                : '#4f46e5';

            return (
              <div
                key={shelfCode}
                style={{
                  background: 'var(--amex-surface, #ffffff)',
                  border: `2px solid ${borderColor}`,
                  borderRadius: '14px',
                  overflow: 'hidden',
                  boxShadow: '0 4px 12px rgba(0,0,0,0.05)',
                  display: 'flex',
                  flexDirection: 'column'
                }}
              >
                {/* Cabecera del Anaquel */}
                <div
                  style={{
                    background: isSpecialZone ? 'var(--amex-amber-bg, #fffbeb)' : 'var(--amex-canvas, #f8fafc)',
                    padding: '12px 16px',
                    borderBottom: '1px solid var(--amex-border, #e2e8f0)',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: '8px'
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <span
                      style={{
                        background: borderColor,
                        color: '#ffffff',
                        fontWeight: 900,
                        fontSize: '13px',
                        padding: '3px 8px',
                        borderRadius: '6px',
                        fontFamily: 'monospace'
                      }}
                    >
                      {shelfCode}
                    </span>
                    <div>
                      <span style={{ fontSize: '13.5px', fontWeight: 800, color: 'var(--amex-ink, #0f172a)' }}>
                        {formatWarehouseLocationLabel(shelfCode, undefined, positions)}
                      </span>
                      <div style={{ fontSize: '11px', color: 'var(--amex-ink-muted, #64748b)' }}>
                        {isSpecialZone ? 'Zona directa sin niveles' : `${positions.length} niveles configurados`}
                      </div>
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <span
                      style={{
                        fontSize: '11.5px',
                        fontWeight: 800,
                        background: 'var(--amex-brand-subtle, #eff6ff)',
                        color: 'var(--amex-brand, #1d4ed8)',
                        padding: '3px 8px',
                        borderRadius: '6px'
                      }}
                    >
                      {totalInShelf > 0
                        ? `${totalInShelf} ${totalInShelf === 1 ? 'bulto' : 'bultos'} · ${totalWeightShelf.toFixed(1)} kg`
                        : '0 bultos'}
                    </span>

                    <button
                      title={`Filtrar existencias del Anaquel ${shelfCode}`}
                      onClick={() => onFilterShelf(shelfCode)}
                      style={{
                        background: 'var(--amex-surface, #ffffff)',
                        border: '1px solid var(--amex-border-strong, #cbd5e1)',
                        padding: '3px 6px',
                        borderRadius: '6px',
                        fontSize: '11px',
                        fontWeight: 700,
                        cursor: 'pointer',
                        color: 'var(--amex-ink-secondary, #334155)'
                      }}
                    >
                      🔍 Filtrar
                    </button>
                  </div>
                </div>

                {/* Niveles / Pisos del Anaquel */}
                <div style={{ padding: '14px', display: 'flex', flexDirection: 'column', gap: '10px', flex: 1 }}>
                  {positions.map(posItem => {
                    const posCode = posItem.codigoPosicion;
                    const pkgsInFloor = paquetes.filter(
                      p =>
                        p.estadoAmex !== 'entregado' &&
                        p.ubicacionActual !== 'Entregado' &&
                        (p.posicionEstante === posCode ||
                        (p.anaquel === shelfCode && p.piso === posItem.nivelPiso))
                    );
                    const isNoFloor =
                      isLevelLessPisoValue(posItem.nivelPiso) ||
                      isLevelLessLocation(posItem.codigoPosicion);
                    const floorLabel = isNoFloor
                      ? posItem.descripcion || posItem.codigoPosicion
                      : /^P\d+$/i.test(posItem.nivelPiso)
                      ? `Piso ${posItem.nivelPiso.slice(1)} (${posItem.nivelPiso})`
                      : `Nivel ${posItem.nivelPiso}`;

                    return (
                      <div
                        key={posItem.id}
                        style={{
                          background: 'var(--amex-canvas, #f8fafc)',
                          border: '1px solid var(--amex-border, #e2e8f0)',
                          borderRadius: '10px',
                          padding: '10px 12px',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '6px'
                        }}
                      >
                        {/* Cabecera del Piso */}
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                            <span
                              style={{
                                fontFamily: 'monospace',
                                fontWeight: 900,
                                fontSize: '11.5px',
                                padding: '2px 6px',
                                borderRadius: '4px',
                                background: 'var(--amex-brand-subtle, #eff6ff)',
                                color: 'var(--amex-brand, #1d4ed8)',
                                border: '1px solid var(--amex-brand-border, #bfdbfe)'
                              }}
                            >
                              {posCode}
                            </span>
                            <span style={{ fontSize: '12px', fontWeight: 700, color: 'var(--amex-ink-secondary, #334155)' }}>
                              {isSpecialZone ? posItem.descripcion || posCode : floorLabel}
                            </span>
                          </div>

                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                            <button
                              title="Editar ubicación"
                              onClick={() => onEditPosition(posItem)}
                              style={{
                                background: 'var(--amex-surface, #ffffff)',
                                border: '1px solid var(--amex-border-strong, #cbd5e1)',
                                width: '24px',
                                height: '24px',
                                borderRadius: '4px',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                cursor: 'pointer',
                                color: 'var(--amex-ink-secondary, #475569)'
                              }}
                            >
                              <Edit3 className="w-3 h-3" />
                            </button>

                            <span
                              style={{
                                fontSize: '11.5px',
                                fontWeight: 800,
                                color: pkgsInFloor.length > 0 ? 'var(--amex-brand, #1d4ed8)' : 'var(--amex-ink-muted, #64748b)',
                                background: pkgsInFloor.length > 0 ? 'var(--amex-brand-subtle, #eff6ff)' : 'var(--amex-surface, #ffffff)',
                                border: pkgsInFloor.length > 0 ? '1px solid var(--amex-brand-border, #bfdbfe)' : '1px solid var(--amex-border, #e2e8f0)',
                                padding: '2px 8px',
                                borderRadius: '6px'
                              }}
                            >
                              {pkgsInFloor.length > 0
                                ? `${pkgsInFloor.length} ${pkgsInFloor.length === 1 ? 'bulto' : 'bultos'} · ${pkgsInFloor
                                    .reduce((acc, p) => acc + (Number(p.pesoKg) || 0), 0)
                                    .toFixed(1)} kg`
                                : 'Vacío'}
                            </span>
                          </div>
                        </div>

                        {/* Chips de Paquetes en el Piso */}
                        {pkgsInFloor.length > 0 ? (
                          <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap', marginTop: '2px' }}>
                            {pkgsInFloor.slice(0, 5).map(p => (
                              <span
                                key={p.id}
                                onClick={() => onOpenTransferModal(p)}
                                title={`Clic para reubicar: ${p.numeroReciboBodega} (${p.nombreConsignatario || 'Cliente'})`}
                                style={{
                                  fontSize: '10px',
                                  fontWeight: 800,
                                  fontFamily: 'monospace',
                                  background: 'var(--amex-surface, #ffffff)',
                                  border: '1px solid var(--amex-border-strong, #cbd5e1)',
                                  padding: '2px 5px',
                                  borderRadius: '4px',
                                  color: 'var(--amex-ink, #1e293b)',
                                  cursor: 'pointer'
                                }}
                              >
                                📦 {p.numeroReciboBodega}
                              </span>
                            ))}
                            {pkgsInFloor.length > 5 && (
                              <span
                                onClick={() => onFilterShelf(shelfCode, posItem.nivelPiso)}
                                style={{
                                  fontSize: '10px',
                                  color: 'var(--amex-brand, #2563eb)',
                                  fontWeight: 800,
                                  alignSelf: 'center',
                                  cursor: 'pointer',
                                  textDecoration: 'underline'
                                }}
                              >
                                +{pkgsInFloor.length - 5} más (Ver todos)
                              </span>
                            )}
                          </div>
                        ) : (
                          <div style={{ fontSize: '10.5px', color: 'var(--amex-ink-faint, #94a3b8)', fontStyle: 'italic' }}>
                            Piso vacío • Listo para almacenar carga
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
      </div>
    </div>
  );
}
