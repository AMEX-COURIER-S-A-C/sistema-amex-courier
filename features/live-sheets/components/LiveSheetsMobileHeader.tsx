'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Camera,
  Check,
  ClipboardPaste,
  CloudUpload,
  Download,
  FileSpreadsheet,
  Gauge,
  ListChecks,
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  MoreHorizontal,
  Undo2,
  Volume2,
  VolumeX,
  WifiOff,
  X,
  Zap
} from 'lucide-react';
import { Collaborator, SheetStats, SheetTemplateMode } from '../types';
import type { CotejoExtractionCategory } from '../utils/extractCotejoWrs';
import { SHEET_TEMPLATE_META } from '../utils/sheetTemplateMeta';
import { soundEffects, type VoiceSpeedPreset } from '@/lib/audio/soundEffects';
import {
  BURST_AUTO_COMMIT_DELAY_MS,
  createBurstTrackerState,
  extractBarcodeFromInputBurst,
  markAutoCommit,
  recordPrintableKey,
  resetBurstStreak,
  shouldAbsorbTrailingTerminator,
  shouldCommitOnSpace,
  shouldScheduleAutoBurstCommit
} from '../utils/mobileBarcodeBuffer';

export interface LiveSheetsMobileHeaderProps {
  templateMode?: SheetTemplateMode;
  docTitle: string;
  setDocTitle: (val: string) => void;
  onTitleBlur: () => void | Promise<boolean>;
  realtimeStatus: 'CONNECTING' | 'CONNECTED' | 'DISCONNECTED';
  collaborators: Collaborator[];
  stats: SheetStats;
  onBackToHub: () => void;
  onExportExcel: () => void;
  onOpenPasteModal: () => void;
  onResetScans: () => void;
  barcodeInput?: string;
  setBarcodeInput?: (val: string) => void;
  barcodeInputRef?: React.RefObject<HTMLInputElement | null>;
  onManualScanSubmit?: (e: React.FormEvent) => void;
  onOpenCameraScanner?: () => void;
  isMuted?: boolean;
  setIsMuted?: (val: boolean) => void;
  isVoiceEnabled?: boolean;
  setIsVoiceEnabled?: (val: boolean) => void;
  voiceSpeed?: VoiceSpeedPreset;
  setVoiceSpeed?: (val: VoiceSpeedPreset) => void;
  onSyncToMainPackages?: () => void;
  onOpenExtractWrsModal?: (category?: CotejoExtractionCategory) => void;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
  isOnline?: boolean;
  pendingOfflineCount?: number;
  onRetryOfflineSync?: () => void;
}

const SPEED_OPTIONS: Array<{ value: VoiceSpeedPreset; label: string; sample: string }> = [
  { value: 'normal', label: 'Normal', sample: 'Velocidad normal' },
  { value: 'rapido', label: 'Rápido', sample: 'Velocidad rápida' },
  { value: 'turbo', label: 'Turbo', sample: 'Velocidad turbo' }
];

export function LiveSheetsMobileHeader({
  templateMode = 'COTEJO',
  docTitle,
  setDocTitle,
  onTitleBlur,
  realtimeStatus,
  collaborators,
  stats,
  onBackToHub,
  onExportExcel,
  onOpenPasteModal,
  onResetScans,
  barcodeInput = '',
  setBarcodeInput,
  barcodeInputRef,
  onManualScanSubmit,
  onOpenCameraScanner,
  isMuted = false,
  setIsMuted,
  isVoiceEnabled = true,
  setIsVoiceEnabled,
  voiceSpeed = 'rapido',
  setVoiceSpeed,
  onSyncToMainPackages,
  onOpenExtractWrsModal,
  isFullscreen,
  onToggleFullscreen,
  isOnline = true,
  pendingOfflineCount = 0,
  onRetryOfflineSync
}: LiveSheetsMobileHeaderProps) {
  const isBlankMode = templateMode === 'BLANK';
  const isWrLookupMode = templateMode === 'WR_LOOKUP';
  const templateMeta = SHEET_TEMPLATE_META[templateMode] || SHEET_TEMPLATE_META.COTEJO;

  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [titleSavedFeedback, setTitleSavedFeedback] = useState(false);
  const headerBurstTrackerRef = useRef(createBurstTrackerState());
  const headerBurstTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scanFormRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    return () => {
      if (headerBurstTimerRef.current) clearTimeout(headerBurstTimerRef.current);
    };
  }, []);

  const triggerHeaderAutoSubmit = (rawValue: string, isAutoBurst = false) => {
    if (headerBurstTimerRef.current) {
      clearTimeout(headerBurstTimerRef.current);
      headerBurstTimerRef.current = null;
    }
    const clean = extractBarcodeFromInputBurst(rawValue);
    if (!clean) return;
    if (isAutoBurst) {
      markAutoCommit(headerBurstTrackerRef.current, performance.now());
    } else {
      resetBurstStreak(headerBurstTrackerRef.current);
    }
    if (barcodeInputRef?.current) {
      barcodeInputRef.current.value = clean;
    }
    setBarcodeInput?.(clean);
    requestAnimationFrame(() => {
      scanFormRef.current?.requestSubmit();
    });
  };

  const commitTitleChange = async () => {
    const saved = await onTitleBlur();
    if (saved) {
      setTitleSavedFeedback(true);
      setTimeout(() => setTitleSavedFeedback(false), 1800);
    }
  };

  return (
    <>
      <header className="msheet-header">
        {/* Fila 1: Volver + Título + Presencia + Voz + Pantalla completa + Más */}
        <div className="msheet-header__row1">
          <button
            type="button"
            className="msheet-icon-btn"
            onClick={onBackToHub}
            aria-label="Volver a libros"
            title="Volver a libros"
          >
            <ArrowLeft size={18} />
          </button>

          <div
            className="msheet-template-badge"
            style={{ background: templateMeta.iconColor }}
            title={`Tipo fijo: ${templateMeta.label}`}
          >
            <FileSpreadsheet size={14} />
          </div>

          <input
            type="text"
            className="msheet-title-input"
            value={docTitle}
            onChange={(e) => setDocTitle(e.target.value)}
            onBlur={() => {
              void commitTitleChange();
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                e.currentTarget.blur();
              }
            }}
            aria-label="Nombre del libro"
          />

          {titleSavedFeedback && (
            <span className="msheet-saved-chip" aria-live="polite">
              <Check size={12} />
            </span>
          )}

          {!isOnline || pendingOfflineCount > 0 ? (
            <button
              type="button"
              className={`msheet-offline-chip ${!isOnline ? 'is-offline' : 'is-pending'}`}
              onClick={() => {
                if (isOnline && onRetryOfflineSync) onRetryOfflineSync();
              }}
              title={
                !isOnline
                  ? 'Sin internet · Guardado en el dispositivo'
                  : 'Pendientes de subir — tocar para sincronizar'
              }
            >
              {!isOnline ? <WifiOff size={12} /> : <CloudUpload size={12} />}
              <span>{pendingOfflineCount > 0 ? pendingOfflineCount : 'Off'}</span>
            </button>
          ) : (
            <span
              className="msheet-presence-mini"
              title={`${collaborators.length} conectado(s)`}
            >
              <span
                className={`gsheet-presence-dot ${
                  realtimeStatus === 'CONNECTED'
                    ? 'online'
                    : realtimeStatus === 'CONNECTING'
                    ? 'connecting'
                    : 'offline'
                }`}
              />
              <span>{collaborators.length}</span>
            </span>
          )}

          {!isBlankMode && setIsVoiceEnabled && (
            <button
              type="button"
              className={`msheet-icon-btn ${isVoiceEnabled && !isMuted ? 'is-voice-on' : ''}`}
              onClick={() => {
                const next = !isVoiceEnabled;
                setIsVoiceEnabled(next);
                if (next) {
                  if (setIsMuted && isMuted) setIsMuted(false);
                  soundEffects.primeAudio();
                }
              }}
              aria-label={isVoiceEnabled ? 'Desactivar voz' : 'Activar voz'}
              title={isVoiceEnabled ? 'Voz activada' : 'Voz desactivada'}
            >
              {isVoiceEnabled && !isMuted ? <Mic size={17} /> : <MicOff size={17} />}
            </button>
          )}

          <button
            type="button"
            className={`msheet-icon-btn ${isFullscreen ? 'is-active' : ''}`}
            onClick={onToggleFullscreen}
            aria-label={isFullscreen ? 'Salir de pantalla completa' : 'Pantalla completa'}
            title={isFullscreen ? 'Salir de pantalla completa' : 'Pantalla completa'}
          >
            {isFullscreen ? <Minimize2 size={17} /> : <Maximize2 size={17} />}
          </button>

          <button
            type="button"
            className="msheet-icon-btn"
            onClick={() => setIsMenuOpen(true)}
            aria-label="Más opciones"
            title="Más opciones"
          >
            <MoreHorizontal size={18} />
          </button>
        </div>

        {/* Fila 2 (Cotejo / Consulta WR): Campo rápido de escaneo + Cámara + Progreso */}
        {!isBlankMode && onManualScanSubmit && setBarcodeInput && (
          <div className="msheet-header__row2">
            <form
              ref={scanFormRef}
              onSubmit={(e) => {
                if (headerBurstTimerRef.current) {
                  clearTimeout(headerBurstTimerRef.current);
                  headerBurstTimerRef.current = null;
                }
                resetBurstStreak(headerBurstTrackerRef.current);
                onManualScanSubmit(e);
              }}
              className="msheet-scan-form"
            >
              <Zap size={15} className="msheet-scan-form__icon" aria-hidden="true" />
              <input
                ref={barcodeInputRef as React.RefObject<HTMLInputElement>}
                type="text"
                inputMode="text"
                enterKeyHint="done"
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="characters"
                spellCheck={false}
                className="msheet-scan-form__input"
                value={barcodeInput}
                onFocus={() => {
                  soundEffects.primeAudio();
                  resetBurstStreak(headerBurstTrackerRef.current);
                }}
                onKeyDown={(e) => {
                  const now = performance.now();
                  if (shouldAbsorbTrailingTerminator(headerBurstTrackerRef.current, e.key, now)) {
                    e.preventDefault();
                    return;
                  }
                  if (
                    e.key === ' ' &&
                    shouldCommitOnSpace(headerBurstTrackerRef.current, barcodeInput, now)
                  ) {
                    e.preventDefault();
                    triggerHeaderAutoSubmit(barcodeInput, false);
                  }
                }}
                onChange={(e) => {
                  const nextVal = e.target.value;
                  const prevLen = barcodeInput.length;
                  setBarcodeInput(nextVal);

                  if (nextVal.length === prevLen + 1) {
                    const now = performance.now();
                    recordPrintableKey(headerBurstTrackerRef.current, now);
                    if (headerBurstTimerRef.current) {
                      clearTimeout(headerBurstTimerRef.current);
                      headerBurstTimerRef.current = null;
                    }
                    if (shouldScheduleAutoBurstCommit(headerBurstTrackerRef.current)) {
                      headerBurstTimerRef.current = setTimeout(() => {
                        headerBurstTimerRef.current = null;
                        triggerHeaderAutoSubmit(nextVal, true);
                      }, BURST_AUTO_COMMIT_DELAY_MS);
                    }
                  } else {
                    resetBurstStreak(headerBurstTrackerRef.current);
                    if (headerBurstTimerRef.current) {
                      clearTimeout(headerBurstTimerRef.current);
                      headerBurstTimerRef.current = null;
                    }
                  }
                }}
                placeholder={
                  isWrLookupMode ? 'Escanear o escribir WR...' : 'Pistolear o escribir WR...'
                }
              />
              {barcodeInput && (
                <button
                  type="button"
                  className="msheet-scan-form__clear"
                  onClick={() => setBarcodeInput('')}
                  aria-label="Limpiar código"
                >
                  <X size={14} />
                </button>
              )}
              <button
                type="submit"
                className="msheet-scan-form__go"
                disabled={!barcodeInput.trim()}
                aria-label="Registrar código"
              >
                <Check size={15} />
              </button>
            </form>

            {onOpenCameraScanner && (
              <button
                type="button"
                className="msheet-cam-btn"
                onClick={() => {
                  soundEffects.primeAudio();
                  onOpenCameraScanner();
                }}
                aria-label="Escanear con cámara"
                title="Escanear código de barras con cámara"
              >
                <Camera size={18} />
              </button>
            )}

            <button
              type="button"
              className="msheet-progress-pill"
              onClick={() => onOpenExtractWrsModal?.('total')}
              title="Ver resumen y extraer WRs"
            >
              <span className="msheet-progress-pill__ratio">
                {stats.encontrados}/{stats.total}
              </span>
              <span className="msheet-progress-pill__pct">{stats.progreso}%</span>
            </button>
          </div>
        )}
      </header>

      {/* Bottom Sheet de acciones secundarias (⋯) */}
      {isMenuOpen && (
        <div
          className="msheet-sheet-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Opciones de hoja"
          onClick={() => setIsMenuOpen(false)}
        >
          <div className="msheet-sheet-panel" onClick={(e) => e.stopPropagation()}>
            <div className="msheet-sheet-handle" />
            <div className="msheet-sheet-header">
              <div>
                <div className="msheet-sheet-title">{docTitle || 'Amex Excel'}</div>
                <div className="msheet-sheet-subtitle">{templateMeta.label}</div>
              </div>
              <button
                type="button"
                className="msheet-icon-btn"
                onClick={() => setIsMenuOpen(false)}
                aria-label="Cerrar menú"
              >
                <X size={18} />
              </button>
            </div>

            <div className="msheet-sheet-body">
              {templateMode === 'COTEJO' && (
                <button
                  type="button"
                  className="msheet-sheet-item is-primary"
                  onClick={() => {
                    setIsMenuOpen(false);
                    onOpenPasteModal();
                  }}
                >
                  <ClipboardPaste size={18} />
                  <span>Pegar lista de paquetes</span>
                </button>
              )}

              {!isBlankMode && onOpenExtractWrsModal && (
                <button
                  type="button"
                  className="msheet-sheet-item"
                  onClick={() => {
                    setIsMenuOpen(false);
                    onOpenExtractWrsModal('total');
                  }}
                >
                  <ListChecks size={18} className="text-emerald-700" />
                  <span>Extraer WRs ({stats.total})</span>
                </button>
              )}

              <button
                type="button"
                className="msheet-sheet-item"
                onClick={() => {
                  setIsMenuOpen(false);
                  onExportExcel();
                }}
              >
                <Download size={18} className="text-emerald-600" />
                <span>Descargar Excel (.XLSX)</span>
              </button>

              {templateMode === 'COTEJO' && onSyncToMainPackages && (
                <button
                  type="button"
                  className="msheet-sheet-item"
                  onClick={() => {
                    setIsMenuOpen(false);
                    onSyncToMainPackages();
                  }}
                >
                  <ArrowRight size={18} className="text-blue-600" />
                  <span>Sincronizar encontrados a Lince</span>
                </button>
              )}

              {!isBlankMode && (
                <div className="msheet-sheet-section">
                  <div className="msheet-sheet-section-label">
                    <Gauge size={14} />
                    <span>Audio y voz local</span>
                  </div>

                  {setVoiceSpeed && (
                    <div className="msheet-speed-segmented" role="group" aria-label="Velocidad de voz">
                      {SPEED_OPTIONS.map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          className={`msheet-speed-segmented__btn ${
                            voiceSpeed === opt.value ? 'is-active' : ''
                          }`}
                          onClick={() => {
                            setVoiceSpeed(opt.value);
                            if (!isMuted) {
                              soundEffects.primeAudio({ skipWarmupUtterance: true });
                              soundEffects.speak(opt.sample, { force: true, delayMs: 20 });
                            }
                          }}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  )}

                  <div className="msheet-sheet-row-btns">
                    <button
                      type="button"
                      className="msheet-sheet-mini-btn"
                      onClick={() => {
                        if (setIsMuted && isMuted) setIsMuted(false);
                        if (setIsVoiceEnabled && !isVoiceEnabled) setIsVoiceEnabled(true);
                        soundEffects.testVoice();
                      }}
                    >
                      <Volume2 size={16} />
                      <span>Probar voz</span>
                    </button>

                    {setIsMuted && (
                      <button
                        type="button"
                        className={`msheet-sheet-mini-btn ${isMuted ? 'is-muted' : ''}`}
                        onClick={() => setIsMuted(!isMuted)}
                      >
                        {isMuted ? <VolumeX size={16} /> : <Volume2 size={16} />}
                        <span>{isMuted ? 'Activar sonido' : 'Silenciar'}</span>
                      </button>
                    )}
                  </div>
                </div>
              )}

              {!isBlankMode && (
                <button
                  type="button"
                  className="msheet-sheet-item is-danger"
                  onClick={() => {
                    setIsMenuOpen(false);
                    onResetScans();
                  }}
                >
                  <Undo2 size={18} />
                  <span>
                    {isWrLookupMode ? 'Limpiar códigos consultados' : 'Reiniciar escaneos (Col D)'}
                  </span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
