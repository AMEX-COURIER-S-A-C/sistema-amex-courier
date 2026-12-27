'use client';

import React, { useState, useEffect } from 'react';
import { Search, SlidersHorizontal, X, RotateCcw, Calendar, MapPin } from 'lucide-react';
import { EstanteriaPosicion } from '@/types';
import { DateFilterState } from '../types';
import { MONTH_NAMES, getDateFilterSummary, toLocalDateString } from '../utils/dateFilter';
import { formatShelfLabel, formatShelfShortLabel } from '../utils/shelfFilter';
import LocationMultiSelect from './LocationMultiSelect';

export interface InventoryFilterBarProps {
  searchTerm: string;
  setSearchTerm: (s: string) => void;
  shelfFilter: string[];
  setShelfFilter: (s: string[]) => void;
  shelfGroups: { [key: string]: EstanteriaPosicion[] };
  shelfPackageCounts?: Record<string, number>;
  floorFilter: string;
  setFloorFilter: (s: string) => void;
  statusAmexFilter?: string;
  setStatusAmexFilter?: (s: string) => void;
  deliveryTypeFilter?: string;
  setDeliveryTypeFilter?: (s: string) => void;
  amexStatusCounts?: {
    total: number;
    activas?: number;
    recibido?: number;
    en_almacen: number;
    en_ruta: number;
    entregado: number;
  };
  locationFilter: string;
  setLocationFilter: (s: string) => void;
  packageTypeFilter: string;
  setPackageTypeFilter: (s: string) => void;
  statusFilter?: string;
  setStatusFilter?: (s: string) => void;
  dateFilter?: DateFilterState;
  setDateFilter?: React.Dispatch<React.SetStateAction<DateFilterState>>;
  resetDateFilter?: () => void;
  totalPaquetesCount: number;
}

export default function InventoryFilterBar({
  searchTerm,
  setSearchTerm,
  shelfFilter,
  setShelfFilter,
  shelfGroups,
  shelfPackageCounts,
  floorFilter,
  setFloorFilter,
  statusAmexFilter = 'en_almacen',
  setStatusAmexFilter,
  deliveryTypeFilter = 'ALL',
  setDeliveryTypeFilter,
  amexStatusCounts,
  locationFilter,
  setLocationFilter,
  packageTypeFilter,
  setPackageTypeFilter,
  statusFilter = 'ALL',
  setStatusFilter,
  dateFilter,
  setDateFilter,
  resetDateFilter,
  totalPaquetesCount
}: InventoryFilterBarProps) {
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [localSearch, setLocalSearch] = useState(searchTerm);

  // Sincronizar estado local si searchTerm cambia externamente (ej: reset)
  useEffect(() => {
    setLocalSearch(searchTerm);
  }, [searchTerm]);

  // Búsqueda en vivo (Live Search) con debounce reactivo de 200ms
  useEffect(() => {
    const trimmed = localSearch.trim();
    if (trimmed === searchTerm) return;

    const timer = setTimeout(() => {
      setSearchTerm(trimmed);
    }, 200);

    return () => clearTimeout(timer);
  }, [localSearch, searchTerm, setSearchTerm]);

  const handleCommitSearch = () => {
    const trimmed = localSearch.trim();
    if (trimmed !== searchTerm) {
      setSearchTerm(trimmed);
    }
  };

  const handleClearSearch = () => {
    setLocalSearch('');
    setSearchTerm('');
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleCommitSearch();
    }
  };

  const isDateFilterActive = Boolean(dateFilter && dateFilter.type !== 'ALL');
  const currentYear = new Date().getFullYear();
  const yearsList = [currentYear + 1, currentYear, currentYear - 1, currentYear - 2, currentYear - 3];

  // Conteo de filtros desplegables activos dentro del panel de Filtros
  const activeSecondaryCount = [
    shelfFilter.length > 0,
    Boolean(statusAmexFilter && statusAmexFilter !== 'en_almacen'),
    Boolean(deliveryTypeFilter && deliveryTypeFilter !== 'ALL'),
    locationFilter !== 'ALL',
    floorFilter !== 'ALL',
    packageTypeFilter !== 'ALL',
    statusFilter !== 'ALL',
    isDateFilterActive
  ].filter(Boolean).length;

  const hasAnyFilterActive =
    Boolean(searchTerm) ||
    activeSecondaryCount > 0;

  const handleResetFilters = () => {
    setLocalSearch('');
    setSearchTerm('');
    setShelfFilter([]);
    setFloorFilter('ALL');
    setLocationFilter('ALL');
    setPackageTypeFilter('ALL');
    if (setStatusAmexFilter) setStatusAmexFilter('en_almacen');
    if (setDeliveryTypeFilter) setDeliveryTypeFilter('ALL');
    if (setStatusFilter) setStatusFilter('ALL');
    if (resetDateFilter) resetDateFilter();
  };

  return (
    <div
      style={{
        background: 'var(--amex-surface, #ffffff)',
        border: '1px solid var(--amex-border, #e2e6ed)',
        borderRadius: 8,
        padding: '8px 12px',
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
      }}
    >
      {/* Fila Principal de Búsqueda y Filtros Rápidos */}
      <div
        style={{
          display: 'flex',
          gap: 8,
          flexWrap: 'wrap',
          alignItems: 'center'
        }}
      >
        {/* Input de Búsqueda y Botón Buscar (Enter o Clic) */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            flex: '1 1 320px',
            minWidth: 240
          }}
        >
          <div style={{ position: 'relative', flex: 1 }}>
            <Search
              style={{
                position: 'absolute',
                left: 10,
                top: '50%',
                transform: 'translateY(-50%)',
                width: 14,
                height: 14,
                color: 'var(--amex-ink-faint, #94a3b8)',
                pointerEvents: 'none'
              }}
            />
            <input
              type="text"
              placeholder="Buscar por Guía WR#, Tracking o Consignatario..."
              value={localSearch}
              onChange={e => setLocalSearch(e.target.value)}
              onKeyDown={handleKeyDown}
              style={{
                width: '100%',
                height: 32,
                padding: '0 30px 0 32px',
                borderRadius: 6,
                border: '1px solid var(--amex-border-strong, #cbd2df)',
                fontSize: 12.5,
                color: 'var(--amex-ink, #0f172a)',
                background: 'var(--amex-surface, #ffffff)',
                outline: 'none',
              }}
            />
            {localSearch && (
              <button
                type="button"
                onClick={handleClearSearch}
                style={{
                  position: 'absolute',
                  right: 6,
                  top: '50%',
                  transform: 'translateY(-50%)',
                  background: 'none',
                  border: 'none',
                  color: 'var(--amex-ink-faint, #94a3b8)',
                  cursor: 'pointer',
                  padding: 2,
                  borderRadius: 4,
                  display: 'inline-flex',
                }}
                title="Borrar texto y restaurar lista"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={handleCommitSearch}
            className="amex-btn amex-btn--primary"
            title="Presiona Enter o haz clic para buscar"
          >
            <Search size={13} strokeWidth={2} />
            <span>Buscar</span>
          </button>
        </div>

        {/* Botón Filtros (muestra / oculta las barras desplegables) */}
        <button
          type="button"
          onClick={() => setShowAdvanced(prev => !prev)}
          className="amex-btn"
          style={
            showAdvanced || activeSecondaryCount > 0
              ? {
                  background: 'var(--amex-brand-subtle, #eff6ff)',
                  borderColor: 'var(--amex-brand-border, #bfdbfe)',
                  color: 'var(--amex-brand, #1e40af)',
                }
              : undefined
          }
          title={showAdvanced ? 'Ocultar barra de filtros desplegables' : 'Mostrar barra de filtros desplegables'}
        >
          <SlidersHorizontal size={13} strokeWidth={1.75} />
          <span>{showAdvanced ? 'Ocultar filtros' : 'Filtros'}</span>
          {activeSecondaryCount > 0 && (
            <span
              className="amex-mono"
              style={{
                background: '#1e40af',
                color: '#ffffff',
                fontSize: 10,
                fontWeight: 600,
                padding: '1px 5px',
                borderRadius: 4,
                lineHeight: 1.3,
              }}
            >
              {activeSecondaryCount}
            </span>
          )}
        </button>

        {/* Badges visibles cuando el drawer está colapsado pero hay filtros activos */}
        {!showAdvanced && shelfFilter.length > 0 && (
          <span
            title={shelfFilter.map(formatShelfLabel).join(', ')}
            style={{
              background: 'var(--amex-brand-subtle, #eff6ff)',
              border: '1px solid var(--amex-brand-border, #bfdbfe)',
              color: 'var(--amex-brand, #1d4ed8)',
              padding: '5px 9px',
              borderRadius: '7px',
              fontWeight: 700,
              fontSize: '11px',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px'
            }}
          >
            <MapPin className="w-3.5 h-3.5" />
            <span>
              {shelfFilter.length <= 2
                ? shelfFilter.map(formatShelfShortLabel).join(', ')
                : `${shelfFilter.length} ubicaciones`}
            </span>
            <button
              type="button"
              onClick={e => {
                e.stopPropagation();
                setShelfFilter([]);
              }}
              style={{
                background: 'transparent',
                border: 'none',
                color: 'var(--amex-brand, #3b82f6)',
                cursor: 'pointer',
                padding: '0 2px',
                fontSize: '12px',
                fontWeight: 800,
                lineHeight: 1
              }}
              title="Quitar filtro de ubicación"
            >
              ✕
            </button>
          </span>
        )}

        {!showAdvanced && isDateFilterActive && dateFilter && (
          <span
            style={{
              background: 'var(--amex-brand-subtle, #eff6ff)',
              border: '1px solid var(--amex-brand-border, #bfdbfe)',
              color: 'var(--amex-brand, #1d4ed8)',
              padding: '5px 9px',
              borderRadius: '7px',
              fontWeight: 700,
              fontSize: '11px',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px'
            }}
          >
            <Calendar className="w-3.5 h-3.5 text-blue-600" />
            <span>{getDateFilterSummary(dateFilter)}</span>
            <button
              type="button"
              onClick={e => {
                e.stopPropagation();
                resetDateFilter?.();
              }}
              style={{
                background: 'transparent',
                border: 'none',
                color: '#3b82f6',
                cursor: 'pointer',
                padding: '0 2px',
                fontSize: '12px',
                fontWeight: 800,
                lineHeight: 1
              }}
              title="Quitar filtro de fecha"
            >
              ✕
            </button>
          </span>
        )}

        {/* Botón Limpiar Filtros */}
        {hasAnyFilterActive && (
          <button
            type="button"
            onClick={handleResetFilters}
            style={{
              background: 'var(--amex-danger-bg, #fef2f2)',
              border: '1px solid var(--amex-danger-border, #fecaca)',
              color: 'var(--amex-danger, #dc2626)',
              fontSize: '11.5px',
              fontWeight: 700,
              padding: '6px 10px',
              borderRadius: '7px',
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
              cursor: 'pointer',
              marginLeft: 'auto'
            }}
            title="Restablecer todos los filtros y búsqueda"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Limpiar
          </button>
        )}
      </div>

      {/* Drawer Colapsable de Filtros Desplegables (controlado por el botón Filtros) */}
      {showAdvanced && (
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '10px',
            paddingTop: '10px',
            borderTop: '1px dashed var(--amex-border, #e2e8f0)',
            fontSize: '11.5px'
          }}
        >
          {/* FILA PRINCIPAL DE DESPLEGABLES: UBICACIÓN, ESTADO AMEX Y TIPO ENTREGA */}
          <div
            style={{
              display: 'flex',
              gap: '12px',
              flexWrap: 'wrap',
              alignItems: 'center'
            }}
          >
            {/* Filtro: Ubicación (Multi-selección) */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <span style={{ fontSize: '11.5px', fontWeight: 700, color: 'var(--amex-ink-secondary, #475569)' }}>Ubicación:</span>
              <LocationMultiSelect
                shelfKeys={Object.keys(shelfGroups)}
                selectedShelves={shelfFilter}
                onChange={setShelfFilter}
                shelfPackageCounts={shelfPackageCounts}
              />
            </div>

            {/* Filtro: Estado AMEX */}
            {setStatusAmexFilter && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                <span style={{ fontSize: '11.5px', fontWeight: 800, color: 'var(--amex-info, #0369a1)' }}>Estado AMEX:</span>
                <select
                  value={statusAmexFilter}
                  onChange={e => setStatusAmexFilter(e.target.value)}
                  style={{
                    padding: '6px 10px',
                    borderRadius: '7px',
                    border: '1px solid var(--amex-brand-border, #93c5fd)',
                    fontSize: '12px',
                    background: 'var(--amex-info-bg, #f0f9ff)',
                    fontWeight: 700,
                    color: 'var(--amex-info, #0369a1)'
                  }}
                >
                  <option value="ALL">Todos los Estados ({amexStatusCounts?.total ?? totalPaquetesCount})</option>
                  <option value="en_almacen">📦 En Almacén ({amexStatusCounts?.en_almacen ?? 0})</option>
                  <option value="en_ruta">🚚 En Ruta ({amexStatusCounts?.en_ruta ?? 0})</option>
                  <option value="entregado">✅ Entregado ({amexStatusCounts?.entregado ?? 0})</option>
                </select>
              </div>
            )}

            {/* Filtro: Tipo de Entrega */}
            {setDeliveryTypeFilter && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                <span style={{ fontSize: '11.5px', fontWeight: 800, color: 'var(--amex-ink-secondary, #475569)' }}>Tipo Entrega:</span>
                <select
                  value={deliveryTypeFilter || 'ALL'}
                  onChange={e => setDeliveryTypeFilter(e.target.value)}
                  style={{
                    padding: '6px 10px',
                    borderRadius: '7px',
                    border: '1px solid var(--amex-border-strong, #cbd5e1)',
                    fontSize: '12px',
                    background: 'var(--amex-surface, #ffffff)',
                    fontWeight: 700,
                    color: 'var(--amex-ink-secondary, #334155)'
                  }}
                >
                  <option value="ALL">Todas las Modalidades</option>
                  <option value="Presencial">🏢 Presencial</option>
                  <option value="Agencia">📦 Agencia</option>
                  <option value="Domicilio">🚐 A Domicilio</option>
                  <option value="Motorizado o Carro">🛵 Motorizado o Carro (Cliente)</option>
                </select>
              </div>
            )}
          </div>
          {/* FILA 1: FILTRO PROFESIONAL DE FECHAS (Día, Mes, Año, Rango) */}
          {dateFilter && setDateFilter && (
            <div
              style={{
                display: 'flex',
                gap: '10px',
                flexWrap: 'wrap',
                alignItems: 'center',
                background: isDateFilterActive ? 'var(--amex-brand-subtle, #f0f7ff)' : 'var(--amex-canvas, #f8fafc)',
                padding: '7px 11px',
                borderRadius: '8px',
                border: isDateFilterActive ? '1px solid var(--amex-brand-border, #bfdbfe)' : '1px solid var(--amex-border, #e2e8f0)',
                transition: 'all 0.15s ease'
              }}
            >
              {/* Etiqueta, Icono y Campo de Fecha (Registrado / Modificado) */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <Calendar className="w-3.5 h-3.5 text-blue-600" />
                <span style={{ fontWeight: 800, color: 'var(--amex-ink, #1e293b)' }}>Fecha:</span>
                <select
                  value={dateFilter.field || 'registrado'}
                  onChange={e =>
                    setDateFilter(prev => ({
                      ...prev,
                      field: e.target.value === 'modificado' ? 'modificado' : 'registrado'
                    }))
                  }
                  title="Elige si deseas filtrar por fecha de Registrado o de Modificado"
                  style={{
                    padding: '5px 8px',
                    borderRadius: '6px',
                    border: '1px solid var(--amex-border-strong, #cbd5e1)',
                    background: 'var(--amex-surface, #ffffff)',
                    color: 'var(--amex-ink, #0f172a)',
                    fontWeight: 700,
                    fontSize: '11.5px',
                    outline: 'none'
                  }}
                >
                  <option value="registrado">Registrado</option>
                  <option value="modificado">Modificado</option>
                </select>
              </div>

              {/* Selector de Modo / Preset */}
              <select
                value={dateFilter.type}
                onChange={e => {
                  const newType = e.target.value as any;
                  setDateFilter(prev => ({
                    ...prev,
                    type: newType,
                    exactDate:
                      newType === 'EXACT_DAY' && !prev.exactDate
                        ? toLocalDateString(new Date())
                        : prev.exactDate,
                    startDate:
                      newType === 'CUSTOM_RANGE' && !prev.startDate
                        ? toLocalDateString(new Date(Date.now() - 7 * 86400000))
                        : prev.startDate,
                    endDate:
                      newType === 'CUSTOM_RANGE' && !prev.endDate
                        ? toLocalDateString(new Date())
                        : prev.endDate
                  }));
                }}
                style={{
                  padding: '5px 9px',
                  borderRadius: '6px',
                  border: isDateFilterActive ? '1px solid var(--amex-brand-border, #93c5fd)' : '1px solid var(--amex-border-strong, #cbd5e1)',
                  background: 'var(--amex-surface, #ffffff)',
                  color: isDateFilterActive ? 'var(--amex-brand, #1d4ed8)' : 'var(--amex-ink, #1e293b)',
                  fontWeight: isDateFilterActive ? 700 : 600,
                  fontSize: '11.5px',
                  outline: 'none'
                }}
              >
                <option value="ALL">Todas las fechas (Sin filtro)</option>
                <optgroup label="Atajos Rápidos">
                  <option value="TODAY">📅 Hoy</option>
                  <option value="YESTERDAY">📅 Ayer</option>
                  <option value="LAST_7_DAYS">📅 Últimos 7 días</option>
                  <option value="THIS_MONTH">📅 Este Mes</option>
                  <option value="LAST_MONTH">📅 Mes Pasado</option>
                  <option value="THIS_YEAR">📅 Este Año</option>
                </optgroup>
                <optgroup label="Filtrar por Período Exacto">
                  <option value="EXACT_DAY">🎯 Por Día Específico</option>
                  <option value="MONTH_YEAR">🗓️ Por Mes y Año</option>
                  <option value="YEAR">📆 Por Año Específico</option>
                  <option value="CUSTOM_RANGE">⏱️ Rango de Fechas (Desde - Hasta)</option>
                </optgroup>
              </select>

              {/* Controles Dinámicos según Modo */}
              {dateFilter.type === 'EXACT_DAY' && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                  <span style={{ fontWeight: 600, color: 'var(--amex-ink-muted, #64748b)' }}>Día:</span>
                  <input
                    type="date"
                    value={dateFilter.exactDate || ''}
                    onChange={e => setDateFilter(prev => ({ ...prev, exactDate: e.target.value }))}
                    style={{
                      padding: '4px 8px',
                      borderRadius: '6px',
                      border: '1px solid var(--amex-border-strong, #cbd5e1)',
                      fontSize: '11.5px',
                      background: 'var(--amex-surface, #ffffff)',
                      color: 'var(--amex-ink, #0f172a)',
                      fontWeight: 600
                    }}
                  />
                </div>
              )}

              {dateFilter.type === 'MONTH_YEAR' && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <span style={{ fontWeight: 600, color: 'var(--amex-ink-muted, #64748b)' }}>Mes:</span>
                  <select
                    value={dateFilter.month || new Date().getMonth() + 1}
                    onChange={e => setDateFilter(prev => ({ ...prev, month: Number(e.target.value) }))}
                    style={{
                      padding: '4px 8px',
                      borderRadius: '6px',
                      border: '1px solid var(--amex-border-strong, #cbd5e1)',
                      fontSize: '11.5px',
                      background: 'var(--amex-surface, #ffffff)',
                      color: 'var(--amex-ink, #0f172a)',
                      fontWeight: 600
                    }}
                  >
                    {MONTH_NAMES.map((name, idx) => (
                      <option key={idx + 1} value={idx + 1}>
                        {name}
                      </option>
                    ))}
                  </select>

                  <span style={{ fontWeight: 600, color: 'var(--amex-ink-muted, #64748b)' }}>Año:</span>
                  <select
                    value={dateFilter.year || new Date().getFullYear()}
                    onChange={e => setDateFilter(prev => ({ ...prev, year: Number(e.target.value) }))}
                    style={{
                      padding: '4px 8px',
                      borderRadius: '6px',
                      border: '1px solid var(--amex-border-strong, #cbd5e1)',
                      fontSize: '11.5px',
                      background: 'var(--amex-surface, #ffffff)',
                      color: 'var(--amex-ink, #0f172a)',
                      fontWeight: 600
                    }}
                  >
                    {yearsList.map(y => (
                      <option key={y} value={y}>
                        {y}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {dateFilter.type === 'YEAR' && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                  <span style={{ fontWeight: 600, color: 'var(--amex-ink-muted, #64748b)' }}>Año:</span>
                  <select
                    value={dateFilter.year || new Date().getFullYear()}
                    onChange={e => setDateFilter(prev => ({ ...prev, year: Number(e.target.value) }))}
                    style={{
                      padding: '4px 8px',
                      borderRadius: '6px',
                      border: '1px solid var(--amex-border-strong, #cbd5e1)',
                      fontSize: '11.5px',
                      background: 'var(--amex-surface, #ffffff)',
                      color: 'var(--amex-ink, #0f172a)',
                      fontWeight: 600
                    }}
                  >
                    {yearsList.map(y => (
                      <option key={y} value={y}>
                        {y}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {dateFilter.type === 'CUSTOM_RANGE' && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                    <span style={{ fontWeight: 600, color: 'var(--amex-ink-muted, #64748b)' }}>Desde:</span>
                    <input
                      type="date"
                      value={dateFilter.startDate || ''}
                      onChange={e => setDateFilter(prev => ({ ...prev, startDate: e.target.value }))}
                      style={{
                        padding: '4px 8px',
                        borderRadius: '6px',
                        border: '1px solid var(--amex-border-strong, #cbd5e1)',
                        fontSize: '11.5px',
                        background: 'var(--amex-surface, #ffffff)',
                        color: 'var(--amex-ink, #0f172a)',
                        fontWeight: 600
                      }}
                    />
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                    <span style={{ fontWeight: 600, color: 'var(--amex-ink-muted, #64748b)' }}>Hasta:</span>
                    <input
                      type="date"
                      value={dateFilter.endDate || ''}
                      onChange={e => setDateFilter(prev => ({ ...prev, endDate: e.target.value }))}
                      style={{
                        padding: '4px 8px',
                        borderRadius: '6px',
                        border: '1px solid var(--amex-border-strong, #cbd5e1)',
                        fontSize: '11.5px',
                        background: 'var(--amex-surface, #ffffff)',
                        color: 'var(--amex-ink, #0f172a)',
                        fontWeight: 600
                      }}
                    />
                  </div>
                </div>
              )}

              {/* Badge descriptivo y botón de borrado rápido si hay filtro de fecha activo */}
              {isDateFilterActive && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginLeft: 'auto' }}>
                  <span
                    style={{
                      background: 'var(--amex-brand-subtle, #eff6ff)',
                      border: '1px solid var(--amex-brand-border, #bfdbfe)',
                      color: 'var(--amex-brand, #1d4ed8)',
                      padding: '3px 8px',
                      borderRadius: '6px',
                      fontWeight: 700,
                      fontSize: '11px',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px'
                    }}
                  >
                    <Calendar className="w-3 h-3 text-blue-600" />
                    {getDateFilterSummary(dateFilter)}
                  </span>
                  <button
                    type="button"
                    onClick={() => resetDateFilter?.()}
                    title="Quitar filtro de fecha"
                    style={{
                      background: 'var(--amex-danger-bg, #fee2e2)',
                      border: '1px solid var(--amex-danger-border, #fca5a5)',
                      color: 'var(--amex-danger, #b91c1c)',
                      borderRadius: '5px',
                      padding: '2px 6px',
                      fontSize: '10.5px',
                      fontWeight: 700,
                      cursor: 'pointer'
                    }}
                  >
                    ✕
                  </button>
                </div>
              )}
            </div>
          )}

          {/* FILA 2: FILTROS DE UBICACIÓN, PISO, EMPAQUE Y ESTADO TIB */}
          <div
            style={{
              display: 'flex',
              gap: '12px',
              flexWrap: 'wrap',
              alignItems: 'center'
            }}
          >
            {/* Sede */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
              <span style={{ fontWeight: 700, color: 'var(--amex-ink-muted, #64748b)' }}>Sede:</span>
              <select
                value={locationFilter}
                onChange={e => setLocationFilter(e.target.value)}
                style={{
                  padding: '4px 8px',
                  borderRadius: '6px',
                  border: '1px solid var(--amex-border-strong, #cbd5e1)',
                  fontSize: '11.5px',
                  background: 'var(--amex-surface, #ffffff)'
                }}
              >
                <option value="ALL">Todas las Sedes</option>
                <option value="AmexLince">Almacén Central Lince</option>
                <option value="Entregado">Entregados / Salidas</option>
              </select>
            </div>

            {/* Piso */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
              <span style={{ fontWeight: 700, color: 'var(--amex-ink-muted, #64748b)' }}>Piso:</span>
              <select
                value={floorFilter}
                onChange={e => setFloorFilter(e.target.value)}
                style={{
                  padding: '4px 8px',
                  borderRadius: '6px',
                  border: '1px solid var(--amex-border-strong, #cbd5e1)',
                  fontSize: '11.5px',
                  background: 'var(--amex-surface, #ffffff)'
                }}
              >
                <option value="ALL">Todos los Pisos</option>
                <option value="P1">P1 (Piso 1 · Inferior)</option>
                <option value="P2">P2 (Piso 2 · Medio)</option>
                <option value="P3">P3 (Piso 3 · Medio Alto)</option>
                <option value="P4">P4 (Piso 4 · Superior)</option>
              </select>
            </div>

            {/* Tipo de Caja */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
              <span style={{ fontWeight: 700, color: 'var(--amex-ink-muted, #64748b)' }}>Tipo de Caja:</span>
              <select
                value={packageTypeFilter}
                onChange={e => setPackageTypeFilter(e.target.value)}
                style={{
                  padding: '4px 8px',
                  borderRadius: '6px',
                  border: '1px solid var(--amex-border-strong, #cbd5e1)',
                  fontSize: '11.5px',
                  background: 'var(--amex-surface, #ffffff)'
                }}
              >
                <option value="ALL">Todos los Tipos</option>
                <option value="CAJA">CAJA</option>
                <option value="SOBRE">SOBRE</option>
                <option value="BOLSA">BOLSA</option>
                <option value="SACA">SACA</option>
              </select>
            </div>

            {/* Estado TIB */}
            {setStatusFilter && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                <span style={{ fontWeight: 700, color: 'var(--amex-ink-muted, #64748b)' }}>Estado TIB:</span>
                <select
                  value={statusFilter}
                  onChange={e => setStatusFilter(e.target.value)}
                  style={{
                    padding: '4px 8px',
                    borderRadius: '6px',
                    border: '1px solid var(--amex-border-strong, #cbd5e1)',
                    fontSize: '11.5px',
                    background: 'var(--amex-surface, #ffffff)'
                  }}
                >
                  <option value="ALL">Todos los Estados TIB</option>
                  <option value="Enviado">Enviado</option>
                  <option value="Recibido">Recibido</option>
                  <option value="EnAlmacen">En Almacén</option>
                  <option value="EnRutaCarroAmex">En Ruta Carro</option>
                  <option value="EnRutaMotorizado">En Ruta Moto</option>
                  <option value="Entregado">Entregado</option>
                </select>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

