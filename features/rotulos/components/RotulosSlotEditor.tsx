'use client';

import React from 'react';
import { RotuloSlotData } from '@/lib/rotulos/rotulos-pdf';
import {
  MAX_DESTINO_LENGTH,
  MAX_ROTULO_SLOTS,
  MAX_SHEETS,
  generarTextoBulto,
  hasSlotData,
  parseCajasCount
} from '../types';
import { RotulosToolbar } from './RotulosToolbar';

interface RotulosSlotEditorProps {
  activeSlot: RotuloSlotData;
  activeSheetNum: number;
  totalSheets: number;
  currentSheet: number;
  currentSheetSlots: RotuloSlotData[];
  activeSlotId: number;
  setActiveSlotId: (id: number) => void;
  updateActiveSlot: (fields: Partial<RotuloSlotData>) => void;
  handleSmartCopyToNextFreeSlot: () => void;
  handleClearActiveSlot: () => void;
  playSound: (type: 'complete' | 'paste' | 'click' | 'error') => void;
  // Deshacer
  canUndo?: boolean;
  handleUndo?: () => void;
  // AI Slot Data
  slotsAiData?: Record<number, { text: string; image: string | null }>;
  // Toolbar props
  isAiCardExpanded: boolean;
  setIsAiCardExpanded: (expanded: boolean) => void;
  aiInputText: string;
  setAiInputText: (text: string) => void;
  aiImagePreview: string | null;
  setAiImagePreview: (preview: string | null) => void;
  isAiProcessing: boolean;
  handleProcessWithAmexito: () => void;
  handlePasteCapture: (e: React.ClipboardEvent<HTMLTextAreaElement | HTMLDivElement>) => void;
  amexitoRef: React.RefObject<HTMLDivElement | null>;
  isAgencyDropdownOpen: boolean;
  setIsAgencyDropdownOpen: (open: boolean) => void;
  agencyDropdownRef: React.RefObject<HTMLDivElement | null>;
  isMasterActionsOpen: boolean;
  setIsMasterActionsOpen: (open: boolean) => void;
  masterActionsRef: React.RefObject<HTMLDivElement | null>;
  isExportingPdf: boolean;
  handlePrintDirect: () => void;
  handleDownloadPdf: () => void;
  handleAddNewSheet: () => void;
  handleDeleteCurrentSheet: () => void;
  handleClearCurrentSheet: () => void;
  handleClearAll: () => void;
  // Counters
  totalRotulos: string;
  totalCajas: string;
  cajasErrorSlotIds?: Set<number>;
  totalCajasInputRef?: React.RefObject<HTMLInputElement | null>;
  handleTotalRotulosChange: (val: string) => void;
  handleTotalRotulosBlur: () => void;
  handleTotalCajasChange: (val: string) => void;
  handleTotalCajasBlur: () => void;
  handleNumericKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => void;
  handleNumericPaste: (e: React.ClipboardEvent<HTMLInputElement>) => void;
  onOpenHistory?: () => void;
  todayPrintedCount?: number;
}

export const RotulosSlotEditor: React.FC<RotulosSlotEditorProps> = ({
  activeSlot,
  activeSheetNum,
  totalSheets,
  currentSheet,
  currentSheetSlots,
  activeSlotId,
  setActiveSlotId,
  updateActiveSlot,
  handleSmartCopyToNextFreeSlot,
  handleClearActiveSlot,
  playSound,
  canUndo = false,
  handleUndo,
  slotsAiData,
  isAiCardExpanded,
  setIsAiCardExpanded,
  aiInputText,
  setAiInputText,
  aiImagePreview,
  setAiImagePreview,
  isAiProcessing,
  handleProcessWithAmexito,
  handlePasteCapture,
  amexitoRef,
  isAgencyDropdownOpen,
  setIsAgencyDropdownOpen,
  agencyDropdownRef,
  isMasterActionsOpen,
  setIsMasterActionsOpen,
  masterActionsRef,
  isExportingPdf,
  handlePrintDirect,
  handleDownloadPdf,
  handleAddNewSheet,
  handleDeleteCurrentSheet,
  handleClearCurrentSheet,
  handleClearAll,
  totalRotulos,
  totalCajas,
  cajasErrorSlotIds,
  totalCajasInputRef,
  handleTotalRotulosChange,
  handleTotalRotulosBlur,
  handleTotalCajasChange,
  handleTotalCajasBlur,
  handleNumericKeyDown,
  handleNumericPaste,
  onOpenHistory,
  todayPrintedCount = 0
}) => {
  // Validaciones reactivas visuales
  const dniLength = activeSlot.dni?.length || 0;
  let dniBadgeText = `${dniLength} / 11 dígitos`;
  let dniBadgeColor = '#94a3b8';
  if (dniLength === 8) {
    dniBadgeText = '✓ DNI Válido (8)';
    dniBadgeColor = '#34d399';
  } else if (dniLength === 11) {
    dniBadgeText = '✓ RUC Válido (11)';
    dniBadgeColor = '#34d399';
  } else if (dniLength > 0) {
    dniBadgeText = `⚠️ Incompleto (${dniLength} díg.)`;
    dniBadgeColor = '#f59e0b';
  }

  const celLength = activeSlot.celular?.length || 0;
  const startsWithNine = activeSlot.celular ? activeSlot.celular.startsWith('9') : true;
  let celBadgeText = `${celLength} / 9 dígitos`;
  let celBadgeColor = '#94a3b8';
  if (celLength > 0 && !startsWithNine) {
    celBadgeText = '⚠️ Debe iniciar con 9';
    celBadgeColor = '#f59e0b';
  } else if (celLength === 9) {
    celBadgeText = '✓ Celular Válido (9)';
    celBadgeColor = '#34d399';
  } else if (celLength > 0) {
    celBadgeText = `⚠️ Faltan dígitos (${celLength}/9)`;
    celBadgeColor = '#f59e0b';
  }

  return (
    <div className="rotulos-editor-card">
      {/* 1. Barra Superior del Editor: Selector de Espacios (1-5) + Acciones Rápidas Unificadas */}
      <div className="rotulos-editor-top-bar">
        <div className="slot-segmented-control" title={`Espacios de la Hoja ${activeSheetNum} de ${totalSheets}`}>
          {currentSheetSlots.map((s) => {
            const isSelected = s.id === activeSlotId;
            const hasData = Boolean(s.nombre?.trim() || s.destino?.trim());
            const hasAiData = Boolean(slotsAiData?.[s.id]?.text || slotsAiData?.[s.id]?.image);
            const inSheetNum = ((s.id - 1) % 5) + 1;
            return (
              <button
                key={s.id}
                type="button"
                className={`slot-segmented-btn ${isSelected ? 'active' : ''} ${hasData ? 'has-data' : ''} ${hasAiData ? 'has-ai' : ''}`}
                onClick={() => {
                  setActiveSlotId(s.id);
                  playSound('click');
                }}
                title={`Hoja ${currentSheet} • Espacio #${inSheetNum} ${hasData ? `(${s.nombre || 'Con datos'})` : '(Vacío)'}${hasAiData ? ' • AMEXito IA listo' : ''}`}
              >
                <span className="slot-btn-num">#{inSheetNum}</span>
                {hasAiData && <span className="slot-ai-mini">🤖</span>}
                <span className={`slot-dot ${hasData ? 'filled' : ''}`}></span>
              </button>
            );
          })}
          <span
            className="slot-kbd-hint"
            title="Atajos de teclado: ↑ / ↓ para cambiar de espacio • PageUp / PageDown o Alt + ← / → para cambiar de hoja"
            aria-hidden="true"
          >
            ↑↓
          </span>
        </div>

        <div className="slot-top-actions">
          {handleUndo && (
            <button
              type="button"
              className="btn-slot-action undo"
              onClick={handleUndo}
              disabled={!canUndo}
              title="Deshacer (Ctrl + Z)"
            >
              <i className="fa-solid fa-arrow-rotate-left"></i>
              <span className="btn-action-text">Deshacer</span>
            </button>
          )}

          <button
            type="button"
            className="btn-slot-action clear"
            onClick={handleClearActiveSlot}
            title={`Limpiar espacio #${((activeSlot.id - 1) % 5) + 1}`}
          >
            <i className="fa-solid fa-eraser"></i>
            <span className="btn-action-text">Limpiar</span>
          </button>

          <button
            type="button"
            className="btn-slot-action smart-copy"
            onClick={handleSmartCopyToNextFreeSlot}
            title="Copiar datos al siguiente espacio libre"
          >
            <i className="fa-solid fa-bolt-lightning"></i>
            <span>Copiar siguiente</span>
          </button>
        </div>
      </div>

      {/* 2. Barra de Herramientas: IA + Agencia + Acciones */}
      <RotulosToolbar
        activeSlot={activeSlot}
        updateActiveSlot={updateActiveSlot}
        isAiCardExpanded={isAiCardExpanded}
        setIsAiCardExpanded={setIsAiCardExpanded}
        aiInputText={aiInputText}
        setAiInputText={setAiInputText}
        aiImagePreview={aiImagePreview}
        setAiImagePreview={setAiImagePreview}
        isAiProcessing={isAiProcessing}
        handleProcessWithAmexito={handleProcessWithAmexito}
        handlePasteCapture={handlePasteCapture}
        playSound={playSound}
        amexitoRef={amexitoRef}
        isAgencyDropdownOpen={isAgencyDropdownOpen}
        setIsAgencyDropdownOpen={setIsAgencyDropdownOpen}
        agencyDropdownRef={agencyDropdownRef}
        isMasterActionsOpen={isMasterActionsOpen}
        setIsMasterActionsOpen={setIsMasterActionsOpen}
        masterActionsRef={masterActionsRef}
        totalSheets={totalSheets}
        currentSheet={currentSheet}
        isExportingPdf={isExportingPdf}
        handlePrintDirect={handlePrintDirect}
        handleDownloadPdf={handleDownloadPdf}
        handleAddNewSheet={handleAddNewSheet}
        handleDeleteCurrentSheet={handleDeleteCurrentSheet}
        handleClearActiveSlot={handleClearActiveSlot}
        handleClearCurrentSheet={handleClearCurrentSheet}
        handleClearAll={handleClearAll}
        canUndo={canUndo}
        handleUndo={handleUndo}
        onOpenHistory={onOpenHistory}
        todayPrintedCount={todayPrintedCount}
      />

      {/* Banner si seleccionó 'OTRA' agencia personalizada */}
      {activeSlot.agencia === 'OTRA' && (
        <div className="rotulo-otra-agencia-banner">
          <label className="rotulo-label">Nombre de Agencia Personalizada:</label>
          <input
            type="text"
            className="rotulo-input"
            placeholder="Escribe el nombre de la agencia (ej: Marvisur, Cavassa, Chancas...)"
            value={activeSlot.agenciaOtra || ''}
            onChange={(e) => updateActiveSlot({ agenciaOtra: e.target.value.toUpperCase() })}
            autoFocus
          />
        </div>
      )}

      {/* 3. Formulario de Entrada en Grid Compacto (Cero Scroll) */}
      <div className="rotulo-form">
        {/* Fila 1: Destinatario (Ancho Completo) */}
        <div className="rotulo-field-group">
          <label className="rotulo-label">Destinatario:</label>
          <input
            type="text"
            className="rotulo-input"
            placeholder="Nombre completo del destinatario..."
            value={activeSlot.nombre}
            onChange={(e) => {
              const val = e.target.value.toUpperCase();
              updateActiveSlot({ nombre: val });
            }}
            autoFocus
          />
        </div>

        {/* Fila 2: Grid 2 Columnas: DNI y Celular */}
        <div className="rotulo-grid-2col">
          <div className="rotulo-field-group">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <label className="rotulo-label">DNI / RUC / CE:</label>
              <span style={{ fontSize: '0.70rem', fontWeight: 700, color: dniBadgeColor }}>
                {dniBadgeText}
              </span>
            </div>
            <input
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              maxLength={11}
              className="rotulo-input rotulo-input-dni"
              placeholder="8 (DNI) u 11 (RUC)"
              value={activeSlot.dni}
              onChange={(e) => {
                const onlyNums = e.target.value.replace(/\D/g, '').slice(0, 11);
                updateActiveSlot({ dni: onlyNums });
              }}
            />
          </div>

          <div className="rotulo-field-group">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <label className="rotulo-label">Celular / Teléfono:</label>
              <span style={{ fontSize: '0.70rem', fontWeight: 700, color: celBadgeColor }}>
                {celBadgeText}
              </span>
            </div>
            <input
              type="tel"
              inputMode="numeric"
              pattern="[0-9]*"
              maxLength={9}
              className="rotulo-input rotulo-input-cel"
              placeholder="9 dígitos (inicia en 9)"
              value={activeSlot.celular}
              onChange={(e) => {
                const onlyNums = e.target.value.replace(/\D/g, '').slice(0, 9);
                updateActiveSlot({ celular: onlyNums });
              }}
            />
          </div>
        </div>

        {/* Fila 3: Grid 2 Columnas: Destino y Siglas */}
        <div className="rotulo-grid-2col">
          <div className="rotulo-field-group">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <label className="rotulo-label">Ciudad / Destino:</label>
              <span
                style={{
                  fontSize: '0.70rem',
                  fontWeight: 700,
                  color: (activeSlot.destino?.length || 0) >= MAX_DESTINO_LENGTH - 10 ? '#f87171' : '#94a3b8'
                }}
              >
                {activeSlot.destino?.length || 0}/{MAX_DESTINO_LENGTH}
              </span>
            </div>
            <input
              type="text"
              className="rotulo-input"
              maxLength={MAX_DESTINO_LENGTH}
              placeholder="Agencia o ciudad de destino..."
              value={activeSlot.destino}
              onChange={(e) => updateActiveSlot({ destino: e.target.value.toUpperCase() })}
            />
          </div>

          <div className="rotulo-field-group">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <label className="rotulo-label">Siglas / Código:</label>
              <span style={{ fontSize: '0.70rem', color: '#64748b' }}>Opcional</span>
            </div>
            <input
              type="text"
              className="rotulo-input rotulo-input-siglas"
              placeholder="Ej: CE150, CP68"
              value={activeSlot.siglas || ''}
              onChange={(e) => updateActiveSlot({ siglas: e.target.value.toUpperCase() })}
            />
          </div>
        </div>

        {/* Fila 4: Bultos, Cajas y Modalidad de Envío en Formato Compacto (Cero Scroll) */}
        <div className="rotulo-embalaje-card-compact">
          <div className="rotulo-embalaje-grid-3col">
            <div className="rotulo-field-group" style={{ marginBottom: 0 }}>
              <label className="rotulo-label" style={{ fontSize: '0.73rem' }}>Cant. Rótulos:</label>
              <input
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                className="rotulo-input rotulo-input-sm"
                value={totalRotulos}
                onKeyDown={handleNumericKeyDown}
                onChange={(e) => handleTotalRotulosChange(e.target.value)}
                onBlur={handleTotalRotulosBlur}
                onPaste={handleNumericPaste}
                title={`Cantidad de rótulos (1 a ${MAX_ROTULO_SLOTS} rótulos • máx. ${MAX_SHEETS} hojas A4)`}
              />
            </div>

            <div className="rotulo-field-group" style={{ marginBottom: 0 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <label className="rotulo-label" style={{ fontSize: '0.73rem' }}>Total Cajas:</label>
                {hasSlotData(activeSlot) && parseCajasCount(totalCajas) < 1 && (
                  <span style={{ fontSize: '0.67rem', fontWeight: 800, color: '#f87171' }}>
                    Mín. 1
                  </span>
                )}
              </div>
              <input
                ref={totalCajasInputRef}
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                className={`rotulo-input rotulo-input-sm ${
                  (cajasErrorSlotIds?.has(activeSlot.id) || (hasSlotData(activeSlot) && parseCajasCount(totalCajas) < 1))
                    ? 'rotulo-input-error'
                    : ''
                }`}
                value={totalCajas}
                onFocus={(e) => e.currentTarget.select()}
                onKeyDown={handleNumericKeyDown}
                onChange={(e) => handleTotalCajasChange(e.target.value)}
                onBlur={handleTotalCajasBlur}
                onPaste={handleNumericPaste}
                title="Cantidad total de cajas/bultos enviadas (mínimo 1 para imprimir o descargar PDF)"
              />
            </div>

            <div className="rotulo-field-group" style={{ marginBottom: 0 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <label className="rotulo-label" style={{ fontSize: '0.73rem' }}>Modalidad:</label>
                <span style={{ fontSize: '0.68rem', color: '#64748b' }}>Opcional</span>
              </div>
              <div className="rotulo-modalidad-toggle" role="group" aria-label="Modalidad de envío">
                <button
                  type="button"
                  className={`rotulo-modalidad-btn terrestre ${activeSlot.modalidad === 'TERRESTRE' ? 'active' : ''}`}
                  aria-pressed={activeSlot.modalidad === 'TERRESTRE'}
                  onClick={() => {
                    updateActiveSlot({
                      modalidad: activeSlot.modalidad === 'TERRESTRE' ? '' : 'TERRESTRE'
                    });
                    playSound('click');
                  }}
                  title="Marcar o desmarcar envío Terrestre"
                >
                  <i className="fa-solid fa-truck"></i>
                  <span>Terrestre</span>
                </button>
                <button
                  type="button"
                  className={`rotulo-modalidad-btn aereo ${activeSlot.modalidad === 'AEREO' ? 'active' : ''}`}
                  aria-pressed={activeSlot.modalidad === 'AEREO'}
                  onClick={() => {
                    updateActiveSlot({
                      modalidad: activeSlot.modalidad === 'AEREO' ? '' : 'AEREO'
                    });
                    playSound('click');
                  }}
                  title="Marcar o desmarcar envío Aéreo"
                >
                  <i className="fa-solid fa-plane"></i>
                  <span>Aéreo</span>
                </button>
              </div>
            </div>
          </div>

          <div
            className={`embalaje-preview-bar-compact ${
              hasSlotData(activeSlot) && parseCajasCount(totalCajas) < 1 ? 'warning-missing-cajas' : ''
            }`}
          >
            <i
              className={`fa-solid ${
                hasSlotData(activeSlot) && parseCajasCount(totalCajas) < 1
                  ? 'fa-triangle-exclamation'
                  : 'fa-box-archive'
              }`}
              style={{
                color: hasSlotData(activeSlot) && parseCajasCount(totalCajas) < 1 ? '#f87171' : '#38bdf8'
              }}
            ></i>
            <span className="embalaje-preview-label">Formato:</span>
            <strong className="embalaje-preview-value">
              {generarTextoBulto(activeSlot.numeroRotulo || 1, Number(totalRotulos) || 1, totalCajas || '0')}
              {activeSlot.siglas?.trim() ? ` • [${activeSlot.siglas.trim().toUpperCase()}]` : ''}
              {activeSlot.modalidad === 'AEREO'
                ? ' • AÉREO'
                : activeSlot.modalidad === 'TERRESTRE'
                  ? ' • TERRESTRE'
                  : ''}
              {hasSlotData(activeSlot) && parseCajasCount(totalCajas) < 1 ? ' — FALTA CAJAS (MÍN. 1)' : ''}
            </strong>
          </div>
        </div>

        {/* Pie Sutil: Remitente Predeterminado (Informativo, 0 estorbo) */}
        <div className="rotulo-fixed-remitente-micro">
          <i className="fa-solid fa-shield-halved" style={{ color: '#38bdf8' }}></i>
          <span>Remitente: <strong>AMEX COURIER PERÚ</strong> (automático)</span>
        </div>
      </div>
    </div>
  );
};
