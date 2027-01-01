'use client';

import AppIcon from '@/components/ui/AppIcon';
import React, { useState } from 'react';
import './rotulos-a4.css';
import '../styles/rotulos-mobile.css';
import '../styles/rotulos-light.css';
import { useRotulosState } from '../hooks/useRotulosState';
import { useMobileOverlayLock } from '@/lib/ui/useMobileOverlayLock';
import { RotulosSlotEditor } from './RotulosSlotEditor';
import { RotulosSheetPreview } from './RotulosSheetPreview';
import { RotulosSheetDropdown } from './RotulosSheetDropdown';
import { RotulosHistoryModal } from './RotulosHistoryModal';
import { RotulosPortalBridgeModal } from './RotulosPortalBridgeModal';
import {
  generarTextoBulto,
  SLOTS_PER_SHEET,
  MAX_SHEETS,
  MAX_ROTULO_SLOTS,
  AVAILABLE_AGENCIES,
  type AgencyOption,
  type RotuloSlotData
} from '../types';

// Re-exportar tipos y utilidades para compatibilidad retroactiva
export { generarTextoBulto, SLOTS_PER_SHEET, MAX_SHEETS, MAX_ROTULO_SLOTS, AVAILABLE_AGENCIES };
export type { AgencyOption, RotuloSlotData };

interface RotulosA4TabProps {
  currentUser?: { nombre?: string; email?: string; rol?: string; id?: string } | null;
}

export default function RotulosA4Tab({ currentUser }: RotulosA4TabProps) {
  const state = useRotulosState(currentUser);
  const [mobilePane, setMobilePane] = useState<'editor' | 'preview'>('editor');

  useMobileOverlayLock(state.isHistoryModalOpen || state.isPortalBridgeModalOpen, {
    onEscape: () => {
      if (state.isPortalBridgeModalOpen) state.setIsPortalBridgeModalOpen(false);
      else if (state.isHistoryModalOpen) state.setIsHistoryModalOpen(false);
    },
  });

  return (
    <div className={`rotulos-module-wrapper rotulos-mobile-show-${mobilePane}`}>
      {/* Toast flotante */}
      {state.feedbackToast && (() => {
        const isAlertToast =
          state.feedbackToast.startsWith('⚠️') || state.feedbackToast.startsWith('❌');
        return (
          <div
            className="rotulo-toast-feedback no-print"
            role={isAlertToast ? 'alert' : 'status'}
            style={{
              position: 'fixed',
              top: '20px',
              right: '20px',
              maxWidth: '520px',
              background: isAlertToast ? '#450a0a' : '#0f172a',
              border: isAlertToast ? '1.5px solid #f87171' : '1.5px solid #38bdf8',
              color: '#ffffff',
              padding: '12px 18px',
              borderRadius: '10px',
              boxShadow: '0 10px 34px rgba(0,0,0,0.75)',
              zIndex: 9999,
              fontWeight: 700,
              fontSize: '0.86rem',
              lineHeight: 1.4
            }}
          >
            {state.feedbackToast}
          </div>
        );
      })()}

      {/* Barra Superior del Módulo: Título, Cloud Sync y Botón Historial */}
      <div className="rotulos-header-banner no-print">
        <div className="rotulos-header-title-box">
          <div className="rotulos-header-icon-badge">
            <AppIcon className="fa-solid fa-tags" />
          </div>
          <div>
            <h1 className="rotulos-header-title">Módulo 8: Rótulos A4 de Agencias</h1>
            <p className="rotulos-header-subtitle">
              Generador dinámico para Shalom, Olva Courier, Cruz del Sur y agencias nacionales
            </p>
          </div>
        </div>

        <div className="rotulos-header-actions-box">
          {/* Indicador de sincronización en tiempo real en la nube */}
          <div
            className={`rotulo-cloud-sync-pill status-${state.cloudSyncStatus}`}
            title={
              state.cloudSyncStatus === 'saving'
                ? 'Sincronizando cambios con Supabase...'
                : state.cloudSyncStatus === 'synced'
                ? 'Borrador respaldado en la nube en tiempo real'
                : 'Trabajando en modo local'
            }
          >
            {state.cloudSyncStatus === 'saving' && (
              <>
                <AppIcon className="fa-solid fa-arrows-rotate fa-spin" />
                <span>Sincronizando...</span>
              </>
            )}
            {state.cloudSyncStatus === 'synced' && (
              <>
                <AppIcon className="fa-solid fa-cloud-arrow-up" />
                <span>Nube al día</span>
              </>
            )}
            {state.cloudSyncStatus === 'error' && (
              <>
                <AppIcon className="fa-solid fa-triangle-exclamation" />
                <span>Error nube</span>
              </>
            )}
            {state.cloudSyncStatus === 'offline' && (
              <>
                <AppIcon className="fa-solid fa-hard-drive" />
                <span>Borrador local</span>
              </>
            )}
          </div>

          {/* Botón Puente Portal: Avisos En Preparación */}
          <button
            type="button"
            className="btn-rotulo-portal-trigger"
            onClick={() => state.setIsPortalBridgeModalOpen(true)}
            title="Importar avisos En Preparación enviados desde el Portal de Clientes"
          >
            <AppIcon className="fa-solid fa-cloud-arrow-down" />
            <span>Avisos del Portal</span>
            {state.portalPendingCount > 0 && (
              <span
                className="portal-trigger-badge"
                title={`${state.portalPendingCount} avisos En Preparación sin importar`}
              >
                {state.portalPendingCount}
              </span>
            )}
          </button>

          {/* Botón Destacado: Historial de Rótulos */}
          <button
            type="button"
            className="btn-rotulo-history-trigger"
            onClick={() => state.setIsHistoryModalOpen(true)}
            title="Abrir historial de impresiones y reimpresión rápida"
          >
            <AppIcon className="fa-solid fa-clock-rotate-left" />
            <span>Historial</span>
            {state.todayPrintedCount > 0 && (
              <span className="history-trigger-badge" title={`${state.todayPrintedCount} rótulos impresos hoy`}>
                {state.todayPrintedCount} hoy
              </span>
            )}
          </button>

          {/* Selector Desplegable Vertical de Hoja + Añadir Hoja */}
          <RotulosSheetDropdown
            currentSheet={state.currentSheet}
            totalSheets={state.totalSheets}
            slots={state.slots}
            handleSelectSheet={state.handleSelectSheet}
            handleAddNewSheet={state.handleAddNewSheet}
            handleDeleteCurrentSheet={state.handleDeleteCurrentSheet}
          />
        </div>
      </div>

      {/* Selector móvil Editor / Vista Previa A4 (oculto en PC) */}
      <div className="rotulos-mobile-pane-tabs no-print" role="tablist" aria-label="Vista móvil de rótulos">
        <button
          type="button"
          role="tab"
          aria-selected={mobilePane === 'editor'}
          className={`rotulos-mobile-pane-tab ${mobilePane === 'editor' ? 'is-active' : ''}`}
          onClick={() => setMobilePane('editor')}
        >
          <AppIcon className="fa-solid fa-pen-to-square" aria-hidden="true" /> Editor
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mobilePane === 'preview'}
          className={`rotulos-mobile-pane-tab ${mobilePane === 'preview' ? 'is-active' : ''}`}
          onClick={() => setMobilePane('preview')}
        >
          <AppIcon className="fa-solid fa-tags" aria-hidden="true" /> Vista Previa A4
        </button>
      </div>

      {/* Grid de Trabajo: Editor Lateral + Vista Previa A4 */}
      <div className="rotulos-workspace-grid">
        <RotulosSlotEditor
          slots={state.slots}
          activeSlot={state.activeSlot}
          activeSheetNum={state.activeSheetNum}
          totalSheets={state.totalSheets}
          currentSheet={state.currentSheet}
          currentSheetSlots={state.currentSheetSlots}
          activeSlotId={state.activeSlotId}
          setActiveSlotId={state.setActiveSlotId}
          updateActiveSlot={state.updateActiveSlot}
          handleSmartCopyToNextFreeSlot={state.handleSmartCopyToNextFreeSlot}
          handleClearActiveSlot={state.handleClearActiveSlot}
          onReorderSheetSlots={state.handleReorderSheetSlots}
          onMoveSlotToSheet={state.handleMoveSlotToSheet}
          playSound={state.playSound}
          canUndo={state.canUndo}
          handleUndo={state.handleUndo}
          slotsAiData={state.slotsAiData}
          isAiCardExpanded={state.isAiCardExpanded}
          setIsAiCardExpanded={state.setIsAiCardExpanded}
          aiInputText={state.aiInputText}
          setAiInputText={state.setAiInputText}
          aiImagePreview={state.aiImagePreview}
          setAiImagePreview={state.setAiImagePreview}
          isAiProcessing={state.isAiProcessing}
          handleProcessWithAmexito={state.handleProcessWithAmexito}
          handlePasteCapture={state.handlePasteCapture}
          amexitoRef={state.amexitoRef}
          isAgencyDropdownOpen={state.isAgencyDropdownOpen}
          setIsAgencyDropdownOpen={state.setIsAgencyDropdownOpen}
          agencyDropdownRef={state.agencyDropdownRef}
          isMasterActionsOpen={state.isMasterActionsOpen}
          setIsMasterActionsOpen={state.setIsMasterActionsOpen}
          masterActionsRef={state.masterActionsRef}
          isExportingPdf={state.isExportingPdf}
          handlePrintDirect={state.handlePrintDirect}
          handleDownloadPdf={state.handleDownloadPdf}
          handleAddNewSheet={state.handleAddNewSheet}
          handleDeleteCurrentSheet={state.handleDeleteCurrentSheet}
          handleClearCurrentSheet={state.handleClearCurrentSheet}
          handleClearAll={state.handleClearAll}
          totalRotulos={state.totalRotulos}
          totalCajas={state.totalCajas}
          cajasErrorSlotIds={state.cajasErrorSlotIds}
          modalidadErrorSlotIds={state.modalidadErrorSlotIds}
          totalCajasInputRef={state.totalCajasInputRef}
          modalidadGroupRef={state.modalidadGroupRef}
          handleTotalRotulosChange={state.handleTotalRotulosChange}
          handleTotalRotulosBlur={state.handleTotalRotulosBlur}
          handleTotalCajasChange={state.handleTotalCajasChange}
          handleTotalCajasBlur={state.handleTotalCajasBlur}
          handleNumericKeyDown={state.handleNumericKeyDown}
          handleNumericPaste={state.handleNumericPaste}
          onOpenHistory={() => state.setIsHistoryModalOpen(true)}
          todayPrintedCount={state.todayPrintedCount}
        />

        <RotulosSheetPreview
          slots={state.slots}
          currentSheetSlots={state.currentSheetSlots}
          currentSheet={state.currentSheet}
          totalSheets={state.totalSheets}
          activeSlotId={state.activeSlotId}
          setActiveSlotId={state.setActiveSlotId}
          setCurrentSheet={state.setCurrentSheet}
          slotsAiData={state.slotsAiData}
          currentUser={currentUser}
          onReorderSheetSlots={state.handleReorderSheetSlots}
          playSound={state.playSound}
          lastReorderPulse={state.lastReorderPulse}
        />
      </div>

      {/* Modal de Historial de Rótulos */}
      <RotulosHistoryModal
        isOpen={state.isHistoryModalOpen}
        onClose={() => state.setIsHistoryModalOpen(false)}
        onLoadIntoEditor={state.handleLoadFromHistory}
        currentUser={currentUser}
      />

      {/* Modal Puente Portal AMEX */}
      <RotulosPortalBridgeModal
        isOpen={state.isPortalBridgeModalOpen}
        onClose={() => state.setIsPortalBridgeModalOpen(false)}
        activeSlotId={state.activeSlotId}
        onImportItems={state.handleImportFromPortal}
      />
    </div>
  );
}
