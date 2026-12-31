'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, MapPin, Search, X } from 'lucide-react';
import {
  classifyShelfGroup,
  formatShelfLabel,
  getShelfSelectionSummary,
  sortShelfKeys,
} from '../utils/shelfFilter';
import { useWarehouseLocations } from '@/lib/warehouse/useWarehouseLocations';

export interface LocationMultiSelectProps {
  shelfKeys: string[];
  selectedShelves: string[];
  onChange: (nextSelected: string[]) => void;
  shelfPackageCounts?: Record<string, number>;
}

export default function LocationMultiSelect({
  shelfKeys,
  selectedShelves,
  onChange,
  shelfPackageCounts = {},
}: LocationMultiSelectProps) {
  const { positions: catalogPositions, catalog: warehouseCatalog } = useWarehouseLocations();
  const [isOpen, setIsOpen] = useState(false);
  const [filterQuery, setFilterQuery] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const orderedKeys = useMemo(() => {
    const merged = new Set(shelfKeys);
    // Incluir ubicaciones seleccionadas o con paquetes aunque no estén en shelfGroups
    for (const key of selectedShelves) {
      if (key && key !== 'ALL') merged.add(key);
    }
    for (const [key, count] of Object.entries(shelfPackageCounts)) {
      if (count > 0 && key) merged.add(key);
    }
    return sortShelfKeys(Array.from(merged), warehouseCatalog);
  }, [shelfKeys, selectedShelves, shelfPackageCounts, warehouseCatalog]);

  const selectedSet = useMemo(() => new Set(selectedShelves), [selectedShelves]);

  const visibleKeys = useMemo(() => {
    const q = filterQuery.trim().toLowerCase();
    if (!q) return orderedKeys;
    return orderedKeys.filter(key => {
      const label = formatShelfLabel(key, warehouseCatalog, catalogPositions).toLowerCase();
      return key.toLowerCase().includes(q) || label.includes(q);
    });
  }, [orderedKeys, filterQuery, warehouseCatalog, catalogPositions]);

  const groupedKeys = useMemo(() => {
    const anaqueles: string[] = [];
    const zonas: string[] = [];
    for (const key of visibleKeys) {
      if (classifyShelfGroup(key, warehouseCatalog) === 'anaqueles') {
        anaqueles.push(key);
      } else {
        zonas.push(key);
      }
    }
    return { anaqueles, zonas };
  }, [visibleKeys, warehouseCatalog]);

  const closeDropdown = () => {
    setIsOpen(false);
    setFilterQuery('');
  };

  useEffect(() => {
    if (!isOpen) return;

    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        closeDropdown();
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        closeDropdown();
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  const toggleKey = (key: string) => {
    if (selectedSet.has(key)) {
      onChange(selectedShelves.filter(item => item !== key));
    } else {
      onChange([...selectedShelves, key]);
    }
  };

  const toggleGroup = (keys: string[]) => {
    if (keys.length === 0) return;
    const allGroupSelected = keys.every(k => selectedSet.has(k));
    if (allGroupSelected) {
      const groupSet = new Set(keys);
      onChange(selectedShelves.filter(k => !groupSet.has(k)));
    } else {
      const merged = new Set(selectedShelves);
      for (const k of keys) merged.add(k);
      onChange(Array.from(merged));
    }
  };

  const handleSelectAllVisible = () => {
    const merged = new Set(selectedShelves);
    for (const k of visibleKeys) merged.add(k);
    onChange(Array.from(merged));
  };

  const handleClearAll = () => {
    onChange([]);
  };

  const hasSelection = selectedShelves.length > 0;
  const summaryText = getShelfSelectionSummary(selectedShelves, warehouseCatalog, catalogPositions);
  const fullTooltip = hasSelection
    ? `Ubicaciones seleccionadas: ${selectedShelves.map(k => formatShelfLabel(k, warehouseCatalog, catalogPositions)).join(', ')}`
    : 'Filtrar por una o varias ubicaciones';

  const selectedPackagesTotal = useMemo(() => {
    if (!hasSelection) return null;
    return selectedShelves.reduce((acc, key) => acc + (shelfPackageCounts[key] || 0), 0);
  }, [hasSelection, selectedShelves, shelfPackageCounts]);

  const renderGroupSection = (title: string, keys: string[]) => {
    if (keys.length === 0) return null;
    const allInGroupSelected = keys.every(k => selectedSet.has(k));

    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '5px 8px 3px',
          }}
        >
          <span
            style={{
              fontSize: 10,
              fontWeight: 800,
              letterSpacing: '0.04em',
              textTransform: 'uppercase',
              color: 'var(--amex-ink-faint, #8c8376)',
            }}
          >
            {title}
          </span>
          <button
            type="button"
            onClick={() => toggleGroup(keys)}
            style={{
              background: 'transparent',
              border: 'none',
              padding: '1px 4px',
              borderRadius: 4,
              fontSize: 10.5,
              fontWeight: 700,
              color: 'var(--amex-brand, #244b85)',
              cursor: 'pointer',
            }}
          >
            {allInGroupSelected ? 'Quitar grupo' : 'Marcar grupo'}
          </button>
        </div>

        {keys.map(key => {
          const isSelected = selectedSet.has(key);
          const count = shelfPackageCounts[key] ?? 0;

          return (
            <button
              key={key}
              type="button"
              role="option"
              aria-selected={isSelected}
              onClick={() => toggleKey(key)}
              style={{
                width: '100%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
                padding: '6px 8px',
                borderRadius: 6,
                border: '1px solid transparent',
                background: isSelected
                  ? 'var(--amex-brand-subtle, #eff6ff)'
                  : 'transparent',
                borderColor: isSelected
                  ? 'var(--amex-brand-border, #bfdbfe)'
                  : 'transparent',
                color: isSelected
                  ? 'var(--amex-brand, #1e40af)'
                  : 'var(--amex-ink, #1e293b)',
                cursor: 'pointer',
                textAlign: 'left',
                fontSize: 12,
                fontWeight: isSelected ? 700 : 500,
                transition: 'background 0.12s ease, border-color 0.12s ease',
              }}
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                <span
                  aria-hidden="true"
                  style={{
                    width: 15,
                    height: 15,
                    borderRadius: 4,
                    flexShrink: 0,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    background: isSelected
                      ? 'var(--amex-brand, #244b85)'
                      : 'var(--amex-surface, #ffffff)',
                    border: isSelected
                      ? '1px solid var(--amex-brand, #244b85)'
                      : '1px solid var(--amex-border-strong, #cbd5e1)',
                    color: 'var(--amex-paper-bg, #ffffff)',
                  }}
                >
                  {isSelected && <Check size={11} strokeWidth={2.8} />}
                </span>
                <span
                  style={{
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {formatShelfLabel(key, warehouseCatalog, catalogPositions)}
                </span>
              </span>

              <span
                className="amex-mono"
                style={{
                  fontSize: 11,
                  fontWeight: 600,
                  padding: '1px 6px',
                  borderRadius: 4,
                  flexShrink: 0,
                  background: isSelected
                    ? 'var(--amex-surface, #ffffff)'
                    : 'var(--amex-surface-subtle, #ece8df)',
                  color:
                    count > 0
                      ? isSelected
                        ? 'var(--amex-brand, #1e40af)'
                        : 'var(--amex-ink-secondary, #475569)'
                      : 'var(--amex-ink-faint, #94a3b8)',
                }}
                title={`${count} bultos con los filtros actuales`}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>
    );
  };

  return (
    <div
      ref={containerRef}
      style={{ position: 'relative', display: 'inline-flex', alignItems: 'center' }}
    >
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        onClick={() => (isOpen ? closeDropdown() : setIsOpen(true))}
        title={fullTooltip}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 6,
          padding: '5px 9px',
          minHeight: 30,
          maxWidth: 270,
          borderRadius: 7,
          border: hasSelection
            ? '1px solid var(--amex-brand-border, #93c5fd)'
            : '1px solid var(--amex-border-strong, #cbd5e1)',
          background: hasSelection
            ? 'var(--amex-brand-subtle, #eff6ff)'
            : 'var(--amex-surface, #ffffff)',
          color: hasSelection
            ? 'var(--amex-brand, #1e40af)'
            : 'var(--amex-ink, #1e293b)',
          fontSize: 12,
          fontWeight: hasSelection ? 700 : 600,
          cursor: 'pointer',
          transition: 'border-color 0.15s ease, background 0.15s ease',
        }}
      >
        <MapPin
          size={13}
          strokeWidth={2}
          style={{
            flexShrink: 0,
            color: hasSelection
              ? 'var(--amex-brand, #1e40af)'
              : 'var(--amex-ink-muted, #64748b)',
          }}
        />
        <span
          style={{
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          {summaryText}
        </span>

        {selectedShelves.length > 1 && (
          <span
            className="amex-mono"
            style={{
              background: 'var(--amex-brand, #244b85)',
              color: 'var(--amex-paper-bg, #ffffff)',
              fontSize: 10,
              fontWeight: 700,
              padding: '0 5px',
              borderRadius: 4,
              lineHeight: 1.5,
              flexShrink: 0,
            }}
          >
            {selectedShelves.length}
          </span>
        )}

        {hasSelection && (
          <span
            role="button"
            tabIndex={0}
            aria-label="Limpiar ubicaciones seleccionadas"
            title="Quitar filtro de ubicación"
            onClick={e => {
              e.stopPropagation();
              handleClearAll();
            }}
            onKeyDown={e => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                e.stopPropagation();
                handleClearAll();
              }
            }}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: 1,
              borderRadius: 4,
              color: 'var(--amex-brand, #1e40af)',
              flexShrink: 0,
            }}
          >
            <X size={12} strokeWidth={2.4} />
          </span>
        )}

        <ChevronDown
          size={13}
          strokeWidth={2}
          style={{
            flexShrink: 0,
            color: hasSelection
              ? 'var(--amex-brand, #1e40af)'
              : 'var(--amex-ink-muted, #64748b)',
            transform: isOpen ? 'rotate(180deg)' : 'rotate(0deg)',
            transition: 'transform 0.15s ease',
          }}
        />
      </button>

      {isOpen && (
        <div
          role="listbox"
          aria-multiselectable="true"
          aria-label="Seleccionar ubicaciones"
          style={{
            position: 'absolute',
            top: 'calc(100% + 6px)',
            left: 0,
            zIndex: 60,
            width: 300,
            maxWidth: 'calc(100vw - 32px)',
            background: 'var(--amex-surface-elevated, var(--amex-surface, #ffffff))',
            border: '1px solid var(--amex-border-strong, #cbd5e1)',
            borderRadius: 10,
            boxShadow: 'var(--amex-shadow-overlay, 0 12px 32px -6px rgba(15, 23, 42, 0.18))',
            padding: 8,
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
          }}
        >
          {/* Buscador rápido cuando hay múltiples ubicaciones */}
          {orderedKeys.length > 5 && (
            <div style={{ position: 'relative' }}>
              <Search
                size={13}
                style={{
                  position: 'absolute',
                  left: 9,
                  top: '50%',
                  transform: 'translateY(-50%)',
                  color: 'var(--amex-ink-faint, #94a3b8)',
                  pointerEvents: 'none',
                }}
              />
              <input
                ref={searchInputRef}
                type="text"
                value={filterQuery}
                onChange={e => setFilterQuery(e.target.value)}
                placeholder="Filtrar ubicación (ej. DSP, A1, OFI)..."
                style={{
                  width: '100%',
                  height: 30,
                  padding: '0 26px 0 28px',
                  borderRadius: 6,
                  border: '1px solid var(--amex-border-strong, #cbd5e1)',
                  background: 'var(--amex-surface, #ffffff)',
                  color: 'var(--amex-ink, #1e293b)',
                  fontSize: 11.5,
                  outline: 'none',
                }}
              />
              {filterQuery && (
                <button
                  type="button"
                  onClick={() => setFilterQuery('')}
                  aria-label="Limpiar búsqueda de ubicaciones"
                  style={{
                    position: 'absolute',
                    right: 6,
                    top: '50%',
                    transform: 'translateY(-50%)',
                    background: 'transparent',
                    border: 'none',
                    color: 'var(--amex-ink-faint, #94a3b8)',
                    cursor: 'pointer',
                    padding: 2,
                    display: 'inline-flex',
                  }}
                >
                  <X size={12} />
                </button>
              )}
            </div>
          )}

          {/* Barra superior de acciones rápidas */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 6,
              paddingBottom: 6,
              borderBottom: '1px dashed var(--amex-border, #e2e8f0)',
            }}
          >
            <button
              type="button"
              onClick={handleClearAll}
              disabled={!hasSelection}
              style={{
                padding: '4px 8px',
                borderRadius: 6,
                border: !hasSelection
                  ? '1px solid var(--amex-brand-border, #bfdbfe)'
                  : '1px solid var(--amex-border, #e2e8f0)',
                background: !hasSelection
                  ? 'var(--amex-brand-subtle, #eff6ff)'
                  : 'var(--amex-surface-subtle, #f1f5f9)',
                color: !hasSelection
                  ? 'var(--amex-brand, #1e40af)'
                  : 'var(--amex-ink-secondary, #475569)',
                fontSize: 11,
                fontWeight: 700,
                cursor: hasSelection ? 'pointer' : 'default',
              }}
            >
              Todas (sin filtro)
            </button>

            <button
              type="button"
              onClick={handleSelectAllVisible}
              disabled={visibleKeys.length === 0}
              style={{
                padding: '4px 8px',
                borderRadius: 6,
                border: '1px solid var(--amex-border, #e2e8f0)',
                background: 'var(--amex-surface, #ffffff)',
                color: 'var(--amex-ink-secondary, #475569)',
                fontSize: 11,
                fontWeight: 600,
                cursor: visibleKeys.length > 0 ? 'pointer' : 'default',
              }}
            >
              Marcar todas
            </button>
          </div>

          {/* Lista agrupada con scroll */}
          <div
            style={{
              maxHeight: 260,
              overflowY: 'auto',
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
              paddingRight: 2,
            }}
          >
            {visibleKeys.length === 0 ? (
              <div
                style={{
                  padding: '14px 8px',
                  textAlign: 'center',
                  fontSize: 11.5,
                  color: 'var(--amex-ink-muted, #64748b)',
                }}
              >
                No hay ubicaciones que coincidan con &ldquo;{filterQuery}&rdquo;.
              </div>
            ) : (
              <>
                {renderGroupSection('Anaqueles', groupedKeys.anaqueles)}
                {renderGroupSection('Zonas y Oficina', groupedKeys.zonas)}
              </>
            )}
          </div>

          {/* Pie del menú con resumen y botón Listo */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
              paddingTop: 6,
              borderTop: '1px dashed var(--amex-border, #e2e8f0)',
              fontSize: 11,
              color: 'var(--amex-ink-muted, #64748b)',
            }}
          >
            <span>
              {hasSelection ? (
                <>
                  <strong style={{ color: 'var(--amex-ink, #1e293b)' }}>
                    {selectedShelves.length}
                  </strong>{' '}
                  {selectedShelves.length === 1 ? 'ubic.' : 'ubics.'} ·{' '}
                  <strong className="amex-mono" style={{ color: 'var(--amex-brand, #1e40af)' }}>
                    {selectedPackagesTotal ?? 0}
                  </strong>{' '}
                  bultos
                </>
              ) : (
                'Mostrando todas las ubicaciones'
              )}
            </span>

            <button
              type="button"
              onClick={closeDropdown}
              style={{
                padding: '4px 10px',
                borderRadius: 6,
                border: '1px solid var(--amex-brand-border, #93c5fd)',
                background: 'var(--amex-brand-subtle, #eff6ff)',
                color: 'var(--amex-brand, #1e40af)',
                fontSize: 11,
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              Listo
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
