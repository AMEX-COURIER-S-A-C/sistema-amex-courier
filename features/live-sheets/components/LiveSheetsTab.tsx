'use client';

import React, { useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { soundEffects } from '@/lib/audio/soundEffects';
import PasteWrListModal from '@/components/modals/PasteWrListModal';
import NewSheetModal from '@/components/modals/NewSheetModal';
import MobileScannerModal from '@/components/scanner/MobileScannerModal';
import SheetsHub from './SheetsHub';
import './live-sheets.css';
import '../styles/live-sheets-mobile.css';
import { useMobileOverlayLock } from '@/lib/ui/useMobileOverlayLock';

import type { LiveSheetsTabProps } from '../types';
import { useLiveSheetsData } from '../hooks/useLiveSheetsData';
import { useLiveSheetsPresence } from '../hooks/useLiveSheetsPresence';
import { useLiveSheetsKeyboard } from '../hooks/useLiveSheetsKeyboard';
import { useSheetOfflineSync } from '../hooks/useSheetOfflineSync';
import { sheetsService } from '../services/sheets.service';
import { LiveSheetsHeader } from './LiveSheetsHeader';
import { LiveSheetsMobileHeader } from './LiveSheetsMobileHeader';
import MobileAmexSheet from './MobileAmexSheet';
import { LiveSheetsBottomBar } from './LiveSheetsBottomBar';
import ExtractCotejoWrsModal from './ExtractCotejoWrsModal';
import type { CotejoExtractionCategory } from '../utils/extractCotejoWrs';
import { useIsMobileSheet } from '../utils/mobileViewport';

const UniverAmexSheet = dynamic(() => import('./UniverAmexSheet'), {
  ssr: false,
  loading: () => (
    <div
      style={{
        flex: 1,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        background: 'var(--amex-canvas, #f8fafc)',
        color: 'var(--amex-ink-secondary, #475569)',
        gap: '10px',
        fontSize: '13px',
        fontWeight: 600
      }}
    >
      <div className="gsheet-spinner" />
      <span>Cargando motor de hoja de cálculo Univer...</span>
    </div>
  )
});

// Re-export types and constants for backwards compatibility
export * from '@/features/live-sheets/types';

export default function LiveSheetsTab({
  paquetes = [],
  clientes = [],
  currentUser
}: LiveSheetsTabProps) {
  const operatorName = currentUser?.nombre || 'Operador Lince';
  const isMobileSheet = useIsMobileSheet();
  const [isMobileCanvasFullscreen, setIsMobileCanvasFullscreen] = useState(false);
  const openUniverFindRef = useRef<(() => void) | null>(null);
  const [formatRibbonPref, setFormatRibbonPref] = useState<boolean | null>(() => {
    if (typeof window === 'undefined') return null;
    try {
      const saved = window.localStorage?.getItem('amex_excel_show_format_ribbon');
      if (saved === 'true') return true;
      if (saved === 'false') return false;
    } catch {
      // ignore
    }
    return null;
  });
  const [extractModalState, setExtractModalState] = useState<{
    open: boolean;
    category: CotejoExtractionCategory;
  }>({ open: false, category: 'total' });

  const toggleMobileFullscreen = () => {
    setIsMobileCanvasFullscreen((prev) => {
      const next = !prev;
      setTimeout(() => {
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new Event('resize'));
        }
      }, 80);
      return next;
    });
  };

  useMobileOverlayLock(isMobileCanvasFullscreen, {
    onEscape: () => setIsMobileCanvasFullscreen(false),
  });

  // 1. Hook para datos, cálculos de filas 1:1 y estadísticas
  const data = useLiveSheetsData({
    paquetes,
    operatorName
  });

  // 2. Hook para presencia en tiempo real y cursores remotos
  const presence = useLiveSheetsPresence({
    activeHojaId: data.activeHojaId,
    currentUser,
    activeCell: { col: 'D', row: 2, val: '' },
    setItems: data.setItems,
    setHojas: data.setHojas,
    setDocTitle: data.setDocTitle
  });

  // 2.5. Hook de cola offline persistente (resiste cortes de internet en PC y móvil + precache WASM cámara)
  const offlineSync = useSheetOfflineSync({
    activeHojaId: data.activeHojaId,
    templateMode: data.activeTemplateMode,
    items: data.items,
    setItems: data.setItems
  });

  // 3. Hook para lógica de escaneo por pistola láser, voz TTS y sincronización de celdas
  const keyboard = useLiveSheetsKeyboard({
    activeHojaId: data.activeHojaId,
    templateMode: data.activeTemplateMode,
    hojas: data.hojas,
    setHojas: data.setHojas,
    items: data.items,
    setItems: data.setItems,
    visibleRows: data.visibleRows,
    paquetes,
    operatorName: presence.operatorName,
    checkCodeInManifest: data.checkCodeInManifest,
    handleClearScanAtRow: data.handleClearScanAtRow,
    broadcastActiveCell: presence.broadcastActiveCell,
    fetchItems: data.fetchItems,
    onEnqueueRows: offlineSync.enqueueRows,
    onEnqueueExtraCells: offlineSync.enqueueExtraCells
  });

  const showFormatRibbon =
    data.activeTemplateMode === 'BLANK'
      ? formatRibbonPref ?? true
      : formatRibbonPref ?? false;

  const handleToggleFormatRibbon = () => {
    const next = !showFormatRibbon;
    setFormatRibbonPref(next);
    if (typeof window !== 'undefined') {
      try {
        window.localStorage?.setItem('amex_excel_show_format_ribbon', String(next));
      } catch {
        // ignore
      }
    }
  };

  // Si no hay hoja o libro abierto, mostrar el Hub de Hojas de Cálculo
  if (!data.activeHojaId && !data.activeLibroId) {
    return (
      <SheetsHub
        hojas={data.libros}
        allActiveHojas={data.hojas}
        trashedHojas={data.trashedHojas}
        isLoading={data.isLoadingSheets}
        isLoadingTrash={data.isLoadingTrash}
        currentUser={currentUser}
        onOpenSheet={sheetId => {
          data.openWorkbook(sheetId);
        }}
        onCreateSheet={data.handleCreateSheetFromHub}
        onRenameSheet={data.handleRenameSheetFromHub}
        onDeleteSheet={data.handleDeleteSheetFromHub}
        onRestoreSheet={data.handleRestoreSheetFromHub}
        onPermanentDeleteSheet={data.handlePermanentDeleteSheetFromHub}
        onDuplicateSheet={data.handleDuplicateSheetFromHub}
      />
    );
  }

  return (
    <div
      className={`gsheet-container ${
        isMobileSheet ? 'gsheet-container--mobile-native' : ''
      } ${isMobileCanvasFullscreen ? 'gsheet-container--mobile-fullscreen' : ''}`}
    >
      {isMobileSheet ? (
        <>
          <LiveSheetsMobileHeader
            templateMode={data.activeTemplateMode}
            docTitle={data.docTitle}
            setDocTitle={data.setDocTitle}
            onTitleBlur={data.handleTitleBlur}
            realtimeStatus={presence.realtimeStatus}
            collaborators={presence.collaborators}
            stats={data.stats}
            onBackToHub={data.closeWorkbook}
            onExportExcel={data.handleExportExcel}
            onOpenPasteModal={() => keyboard.setIsPasteModalOpen(true)}
            onResetScans={data.handleResetScans}
            barcodeInput={keyboard.barcodeInput}
            setBarcodeInput={keyboard.setBarcodeInput}
            barcodeInputRef={keyboard.barcodeInputRef}
            onManualScanSubmit={keyboard.handleManualScanSubmit}
            onOpenCameraScanner={() => keyboard.setIsCameraScannerOpen(true)}
            isMuted={keyboard.isMuted}
            setIsMuted={keyboard.setIsMuted}
            isVoiceEnabled={keyboard.isVoiceEnabled}
            setIsVoiceEnabled={keyboard.setIsVoiceEnabled}
            voiceSpeed={keyboard.voiceSpeed}
            setVoiceSpeed={keyboard.setVoiceSpeed}
            onSyncToMainPackages={data.handleSyncToMainPackages}
            onOpenExtractWrsModal={(category = 'total') =>
              setExtractModalState({ open: true, category })
            }
            isFullscreen={isMobileCanvasFullscreen}
            onToggleFullscreen={toggleMobileFullscreen}
            isOnline={offlineSync.isOnline}
            pendingOfflineCount={offlineSync.pendingCount}
            onRetryOfflineSync={offlineSync.retryNow}
          />

          <MobileAmexSheet
            activeHojaId={data.activeHojaId || ''}
            templateMode={data.activeTemplateMode}
            isLoadingItems={data.isLoadingItems}
            items={data.items}
            setItems={data.setItems}
            sheetRows={data.sheetRows}
            paquetes={paquetes}
            operatorName={presence.operatorName}
            extraCells={keyboard.extraCells}
            setExtraCells={keyboard.setExtraCells}
            persistExtraCells={keyboard.persistExtraCells}
            playScanFeedback={keyboard.playScanFeedback}
            activeCell={keyboard.activeCell}
            setActiveCell={keyboard.setActiveCell}
            setSelectionRange={keyboard.setSelectionRange}
            broadcastActiveCell={presence.broadcastActiveCell}
            offlineSync={offlineSync}
          />
        </>
      ) : (
        <>
          {/* Barra superior minimalista de control AMEX WR (Desktop) */}
          <LiveSheetsHeader
            activeHojaId={data.activeLibroId || data.activeHojaId || ''}
            templateMode={data.activeTemplateMode}
            docTitle={data.docTitle}
            setDocTitle={data.setDocTitle}
            onTitleBlur={data.handleTitleBlur}
            isStarred={data.isStarred}
            setIsStarred={data.setIsStarred}
            realtimeStatus={presence.realtimeStatus}
            collaborators={presence.collaborators}
            stats={data.stats}
            onBackToHub={data.closeWorkbook}
            onExportExcel={data.handleExportExcel}
            onOpenPasteModal={() => keyboard.setIsPasteModalOpen(true)}
            onFocusBarcodeInput={keyboard.focusBarcodeInput}
            onLoadFromDatabase={data.handleLoadFromDatabase}
            onResetScans={data.handleResetScans}
            barcodeInput={keyboard.barcodeInput}
            setBarcodeInput={keyboard.setBarcodeInput}
            barcodeInputRef={keyboard.barcodeInputRef}
            onManualScanSubmit={keyboard.handleManualScanSubmit}
            onOpenCameraScanner={() => keyboard.setIsCameraScannerOpen(true)}
            isMuted={keyboard.isMuted}
            setIsMuted={keyboard.setIsMuted}
            isVoiceEnabled={keyboard.isVoiceEnabled}
            setIsVoiceEnabled={keyboard.setIsVoiceEnabled}
            voiceSpeed={keyboard.voiceSpeed}
            setVoiceSpeed={keyboard.setVoiceSpeed}
            onSyncToMainPackages={data.handleSyncToMainPackages}
            onOpenExtractWrsModal={(category = 'total') =>
              setExtractModalState({ open: true, category })
            }
            onOpenFindDialog={() => openUniverFindRef.current?.()}
            showFormatRibbon={showFormatRibbon}
            onToggleFormatRibbon={handleToggleFormatRibbon}
            isOnline={offlineSync.isOnline}
            pendingOfflineCount={offlineSync.pendingCount}
            onRetryOfflineSync={offlineSync.retryNow}
          />

          {/* Motor de hoja de cálculo Univer (Desktop: Canvas de alto rendimiento, barra de herramientas y fx nativos) */}
          <UniverAmexSheet
            activeHojaId={data.activeHojaId || ''}
            templateMode={data.activeTemplateMode}
            docTitle={data.docTitle}
            isLoadingItems={data.isLoadingItems}
            items={data.items}
            setItems={data.setItems}
            sheetRows={data.sheetRows}
            paquetes={paquetes}
            operatorName={presence.operatorName}
            extraCells={keyboard.extraCells}
            setExtraCells={keyboard.setExtraCells}
            persistExtraCells={keyboard.persistExtraCells}
            resolveScannedCodeMatch={keyboard.resolveScannedCodeMatch}
            playScanFeedback={keyboard.playScanFeedback}
            activeCell={keyboard.activeCell}
            setActiveCell={keyboard.setActiveCell}
            setSelectionRange={keyboard.setSelectionRange}
            broadcastActiveCell={presence.broadcastActiveCell}
            offlineSync={offlineSync}
            showFormatRibbon={showFormatRibbon}
            openFindRef={openUniverFindRef}
          />
        </>
      )}

      {/* Barra inferior de pestañas de hojas + estadísticas rápidas */}
      <LiveSheetsBottomBar
        hojas={data.activeBookSheets}
        activeHojaId={data.activeHojaId || ''}
        setActiveHojaId={data.setActiveHojaId}
        onAddSheet={() => data.handleAddSubSheet()}
        onRenameSheet={data.handleRenameTab}
        onDuplicateSheet={data.handleDuplicateTab}
        onDeleteSheet={data.handleDeleteTab}
        totalRows={data.items.length}
        stats={data.stats}
        selectionStats={keyboard.selectionStats}
      />

      {/* Modales */}
      <PasteWrListModal
        isOpen={keyboard.isPasteModalOpen}
        onClose={() => keyboard.setIsPasteModalOpen(false)}
        paquetes={paquetes}
        onImport={async importedItems => {
          if (!data.activeHojaId || importedItems.length === 0) return;

          const rowsToInsert = importedItems.map((it, idx) => ({
            hoja_id: data.activeHojaId!,
            codigo_wr: it.codigoWr,
            casillero: it.casillero || it.codigoWr.replace(/^[A-Za-z]+0*/, ''),
            tracking: '',
            consignatario: it.consignatario || '',
            peso_kg: it.pesoKg || 0,
            posicion_estante: it.posicionEstante || 'REC',
            notas: '',
            estado: 'PENDIENTE',
            veces_escaneado: 0,
            orden: data.items.length + idx + 1
          }));

          try {
            await sheetsService.insertItems(rowsToInsert);
            soundEffects.playBulkLoaded();
            data.fetchItems(data.activeHojaId);
            keyboard.setIsPasteModalOpen(false);
          } catch (error) {
            console.error('[LiveSheetsTab] Error importando filas:', error);
          }
        }}
      />

      <NewSheetModal
        isOpen={keyboard.isNewSheetModalOpen}
        onClose={() => keyboard.setIsNewSheetModalOpen(false)}
        operatorName={presence.operatorName}
        onCreated={newSheet => {
          data.fetchHojas();
          data.setActiveHojaId(newSheet.id);
          data.setDocTitle(newSheet.titulo || 'AMEX WR');
          keyboard.setIsNewSheetModalOpen(false);
        }}
      />

      <MobileScannerModal
        isOpen={keyboard.isCameraScannerOpen}
        onClose={() => keyboard.setIsCameraScannerOpen(false)}
        onConfirm={code => {
          keyboard.processBarcodeScan(code);
        }}
        paquetes={paquetes}
        clientes={clientes}
      />

      <ExtractCotejoWrsModal
        isOpen={extractModalState.open}
        initialCategory={extractModalState.category}
        docTitle={data.docTitle}
        templateMode={data.activeTemplateMode}
        sheetRows={data.sheetRows}
        inheritedConsignees={data.inheritedConsignees}
        onClose={() => setExtractModalState(prev => ({ ...prev, open: false }))}
      />
    </div>
  );
}
