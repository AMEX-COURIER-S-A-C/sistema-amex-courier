'use client';

import AppIcon from '@/components/ui/AppIcon';
import React, { useState, useRef, useEffect } from 'react';
import { MAX_ROTULO_SLOTS, MAX_SHEETS, SLOTS_PER_SHEET, type RotuloSlotData } from '../types';

interface RotulosSheetDropdownProps {
  currentSheet: number;
  totalSheets: number;
  slots: RotuloSlotData[];
  handleSelectSheet: (sheetNum: number) => void;
  handleAddNewSheet: () => void;
  handleDeleteCurrentSheet: () => void;
}

export const RotulosSheetDropdown: React.FC<RotulosSheetDropdownProps> = ({
  currentSheet,
  totalSheets,
  slots,
  handleSelectSheet,
  handleAddNewSheet,
  handleDeleteCurrentSheet
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const activeItemRef = useRef<HTMLButtonElement>(null);

  // Cerrar al hacer clic fuera o presionar Escape
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  // Mantener visible la hoja activa al abrir el menú (útil con hasta 10 hojas)
  useEffect(() => {
    if (isOpen && activeItemRef.current) {
      activeItemRef.current.scrollIntoView({ block: 'nearest' });
    }
  }, [isOpen, currentSheet]);

  // Calcular conteo de llenado de la hoja actual y total del lote
  const currentSheetSlots = slots.slice((currentSheet - 1) * SLOTS_PER_SHEET, currentSheet * SLOTS_PER_SHEET);
  const currentFilledCount = currentSheetSlots.filter(
    (s) => Boolean(s.nombre?.trim() || s.destino?.trim())
  ).length;
  const totalFilledCount = slots.filter(
    (s) => Boolean(s.nombre?.trim() || s.destino?.trim())
  ).length;
  const isAtSheetLimit = totalSheets >= MAX_SHEETS;

  return (
    <div className="rotulo-header-sheet-group" ref={dropdownRef}>
      {/* Navegación rápida Anterior / Siguiente cuando hay múltiples hojas */}
      {totalSheets > 1 && (
        <button
          type="button"
          className="btn-rotulo-sheet-step"
          onClick={() => handleSelectSheet(currentSheet - 1)}
          disabled={currentSheet <= 1}
          title={currentSheet > 1 ? `Ir a Hoja ${currentSheet - 1} (PageUp / Alt + ←)` : 'Ya estás en la primera hoja'}
          aria-label="Hoja anterior"
        >
          <AppIcon className="fa-solid fa-chevron-left" />
        </button>
      )}

      {/* Botón Principal Desplegable de Hojas */}
      <button
        type="button"
        className={`btn-rotulo-sheet-dropdown ${isOpen ? 'active' : ''}`}
        onClick={() => setIsOpen((prev) => !prev)}
        title={`Hoja actual #${currentSheet} de ${totalSheets} (${totalFilledCount}/${slots.length} rótulos llenados) — Clic para gestionar hojas`}
        aria-expanded={isOpen}
      >
        <AppIcon className="fa-solid fa-layer-group sheet-dropdown-icon" />
        <span className="sheet-dropdown-title">
          Hoja {currentSheet}
          <span className="sheet-dropdown-total-sub">/{totalSheets}</span>
        </span>
        <span
          className={`sheet-dropdown-badge ${
            currentFilledCount === SLOTS_PER_SHEET ? 'full' : currentFilledCount > 0 ? 'partial' : 'empty'
          }`}
          title={`${currentFilledCount} de ${SLOTS_PER_SHEET} rótulos llenados en esta hoja`}
        >
          {currentFilledCount}/{SLOTS_PER_SHEET}
        </span>
        <AppIcon className={`fa-solid fa-chevron-down sheet-dropdown-chevron ${isOpen ? 'open' : ''}`} />
      </button>

      {totalSheets > 1 && (
        <button
          type="button"
          className="btn-rotulo-sheet-step"
          onClick={() => handleSelectSheet(currentSheet + 1)}
          disabled={currentSheet >= totalSheets}
          title={currentSheet < totalSheets ? `Ir a Hoja ${currentSheet + 1} (PageDown / Alt + →)` : 'Ya estás en la última hoja'}
          aria-label="Hoja siguiente"
        >
          <AppIcon className="fa-solid fa-chevron-right" />
        </button>
      )}

      {/* Menú Desplegable Vertical */}
      {isOpen && (
        <div className="rotulo-sheet-dropdown-menu" data-rotulos-keyboard-lock="true">
          <div className="sheet-dropdown-menu-header">
            <span>GESTIÓN DE HOJAS A4</span>
            <span className={`sheet-dropdown-header-count ${isAtSheetLimit ? 'at-limit' : ''}`}>
              {totalSheets} de {MAX_SHEETS}
            </span>
          </div>

          <div className="sheet-dropdown-summary-bar">
            <span>Lote activo</span>
            <strong>
              {totalFilledCount} / {slots.length} rótulos
            </strong>
          </div>

          <div className="sheet-dropdown-items-list">
            {Array.from({ length: totalSheets }, (_, i) => {
              const sheetNum = i + 1;
              const sheetSlots = slots.slice(i * SLOTS_PER_SHEET, (i + 1) * SLOTS_PER_SHEET);
              const filled = sheetSlots.filter(
                (s) => Boolean(s.nombre?.trim() || s.destino?.trim())
              ).length;
              const isCurrent = sheetNum === currentSheet;

              return (
                <button
                  key={sheetNum}
                  ref={isCurrent ? activeItemRef : undefined}
                  type="button"
                  className={`sheet-dropdown-item ${isCurrent ? 'selected' : ''}`}
                  onClick={() => {
                    handleSelectSheet(sheetNum);
                    setIsOpen(false);
                  }}
                  title={`Seleccionar Hoja #${sheetNum}`}
                >
                  <div className="sheet-dropdown-item-info">
                    <AppIcon
                      className={
                        isCurrent
                          ? 'fa-solid fa-file-lines item-icon active'
                          : 'fa-regular fa-file item-icon'
                      }
                     />
                    <span className="sheet-dropdown-item-name">Hoja {sheetNum}</span>
                  </div>
                  <div className="sheet-dropdown-item-meta">
                    <span
                      className={`sheet-dropdown-pill ${
                        filled === SLOTS_PER_SHEET ? 'full' : filled > 0 ? 'partial' : 'empty'
                      }`}
                    >
                      {filled}/{SLOTS_PER_SHEET}
                    </span>
                    {isCurrent && <AppIcon className="fa-solid fa-check checkmark-icon" />}
                  </div>
                </button>
              );
            })}
          </div>

          <div className="sheet-dropdown-menu-divider"></div>

          <div className="sheet-dropdown-menu-actions">
            {totalSheets < MAX_SHEETS ? (
              <button
                type="button"
                className="sheet-dropdown-action-btn add-btn"
                onClick={handleAddNewSheet}
                title={`Añadir una nueva hoja A4 vacía (máx. ${MAX_SHEETS} hojas / ${MAX_ROTULO_SLOTS} rótulos)`}
              >
                <AppIcon className="fa-solid fa-plus" />
                <span>Nueva Hoja (+{SLOTS_PER_SHEET} rótulos)</span>
              </button>
            ) : (
              <div className="sheet-dropdown-limit-note">
                <AppIcon className="fa-solid fa-circle-check" />
                <span>Límite máximo ({MAX_SHEETS} hojas • {MAX_ROTULO_SLOTS} rótulos)</span>
              </div>
            )}

            {totalSheets > 1 && (
              <button
                type="button"
                className="sheet-dropdown-action-btn delete-btn"
                onClick={handleDeleteCurrentSheet}
                title={`Eliminar Hoja #${currentSheet}`}
              >
                <AppIcon className="fa-solid fa-trash-can" />
                <span>Borrar Hoja Actual (#{currentSheet})</span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
