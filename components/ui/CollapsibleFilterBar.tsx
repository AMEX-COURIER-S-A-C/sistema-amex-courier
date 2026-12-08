'use client';

import React, { useState } from 'react';
import { SlidersHorizontal, RotateCcw } from 'lucide-react';
import BottomSheet from './BottomSheet';

export interface CollapsibleFilterBarProps {
  /** Barra de búsqueda principal siempre visible (tanto en PC como en móvil). */
  searchSlot?: React.ReactNode;
  /** Controles de filtro: en PC se muestran en línea; en móvil dentro de un BottomSheet. */
  filtersSlot: React.ReactNode;
  /** Acciones rápidas a la derecha (1-2 botones primarios / ActionMenu). */
  actionsSlot?: React.ReactNode;
  /** Cantidad de filtros actualmente activos para mostrar badge en el botón móvil `Filtros (N)`. */
  activeFilterCount?: number;
  /** Callback opcional para limpiar filtros desde el footer del BottomSheet móvil. */
  onClearFilters?: () => void;
  /** Título del BottomSheet de filtros en móvil. */
  mobileTitle?: string;
  /** Tema visual del BottomSheet móvil. */
  tone?: 'light' | 'dark';
  className?: string;
}

/**
 * Barra de búsqueda y filtros adaptativa:
 * - Escritorio (> 768px): muestra búsqueda, filtros y acciones en línea sin alterar el flujo de PC.
 * - Móvil (<= 768px): compacta a búsqueda + botón táctil `Filtros (N)` que abre un BottomSheet.
 */
export default function CollapsibleFilterBar({
  searchSlot,
  filtersSlot,
  actionsSlot,
  activeFilterCount = 0,
  onClearFilters,
  mobileTitle = 'Filtros de búsqueda',
  tone = 'light',
  className = '',
}: CollapsibleFilterBarProps) {
  const [isSheetOpen, setIsSheetOpen] = useState(false);

  return (
    <>
      <div className={`amex-filter-bar ${className}`.trim()}>
        <div className="amex-filter-bar__primary-row">
          {searchSlot && <div className="amex-filter-bar__search">{searchSlot}</div>}

          <button
            type="button"
            className={`amex-filter-bar__mobile-trigger ${activeFilterCount > 0 ? 'has-active' : ''}`}
            onClick={() => setIsSheetOpen(true)}
            aria-expanded={isSheetOpen}
            aria-label={
              activeFilterCount > 0
                ? `Abrir filtros (${activeFilterCount} activos)`
                : 'Abrir filtros'
            }
          >
            <SlidersHorizontal size={16} strokeWidth={2.2} aria-hidden="true" />
            <span>Filtros</span>
            {activeFilterCount > 0 && (
              <span className="amex-filter-bar__badge">{activeFilterCount}</span>
            )}
          </button>

          {actionsSlot && <div className="amex-filter-bar__actions">{actionsSlot}</div>}
        </div>

        <div className="amex-filter-bar__desktop-filters">{filtersSlot}</div>
      </div>

      <BottomSheet
        isOpen={isSheetOpen}
        onClose={() => setIsSheetOpen(false)}
        title={mobileTitle}
        subtitle={
          activeFilterCount > 0
            ? `${activeFilterCount} filtro${activeFilterCount === 1 ? '' : 's'} activo${activeFilterCount === 1 ? '' : 's'}`
            : 'Ajusta los criterios para refinar los resultados'
        }
        tone={tone}
        footer={
          <div className="amex-filter-sheet-footer">
            {onClearFilters && activeFilterCount > 0 && (
              <button
                type="button"
                className="amex-modal-btn-secondary"
                onClick={() => {
                  onClearFilters();
                }}
              >
                <RotateCcw size={15} />
                Limpiar
              </button>
            )}
            <button
              type="button"
              className="amex-modal-btn-primary"
              style={{ flex: 1 }}
              onClick={() => setIsSheetOpen(false)}
            >
              Aplicar filtros
            </button>
          </div>
        }
      >
        <div className="amex-filter-sheet-content">{filtersSlot}</div>
      </BottomSheet>
    </>
  );
}
