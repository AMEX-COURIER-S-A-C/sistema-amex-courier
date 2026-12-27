'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  ClipboardPaste,
  CloudUpload,
  Download,
  Gauge,
  ListChecks,
  Mic,
  MicOff,
  MoreHorizontal,
  Search,
  SlidersHorizontal,
  Undo2,
  Volume2,
  VolumeX,
  WifiOff
} from 'lucide-react';
import { Collaborator, SheetStats, SheetTemplateMode } from '../types';
import type { CotejoExtractionCategory } from '../utils/extractCotejoWrs';
import { SHEET_TEMPLATE_META } from '../utils/sheetTemplateMeta';
import { soundEffects, type VoiceSpeedPreset } from '@/lib/audio/soundEffects';

export interface LiveSheetsHeaderProps {
  activeHojaId: string;
  templateMode?: SheetTemplateMode;
  docTitle: string;
  setDocTitle: (val: string) => void;
  onTitleBlur: () => void | Promise<boolean>;
  isStarred: boolean;
  setIsStarred: (val: boolean) => void;
  realtimeStatus: 'CONNECTING' | 'CONNECTED' | 'DISCONNECTED';
  collaborators: Collaborator[];
  stats: SheetStats;
  onBackToHub: () => void;
  onExportExcel: () => void;
  onOpenPasteModal: () => void;
  onFocusBarcodeInput: () => void;
  onLoadFromDatabase: () => void;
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
  onOpenFindDialog?: () => void;
  showFormatRibbon?: boolean;
  onToggleFormatRibbon?: () => void;
  isOnline?: boolean;
  pendingOfflineCount?: number;
  onRetryOfflineSync?: () => void;
}

const SPEED_OPTIONS: Array<{
  value: VoiceSpeedPreset;
  label: string;
  short: string;
  rateLabel: string;
  sample: string;
}> = [
  { value: 'normal', label: 'Normal', short: '1.05x', rateLabel: '1.05x', sample: 'Velocidad normal' },
  { value: 'rapido', label: 'Rápido', short: '1.24x', rateLabel: '1.24x', sample: 'Velocidad rápida' },
  { value: 'turbo', label: 'Turbo', short: '1.42x', rateLabel: '1.42x', sample: 'Velocidad turbo' }
];

export function LiveSheetsHeader({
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
  onOpenCameraScanner,
  isMuted = false,
  setIsMuted,
  isVoiceEnabled = true,
  setIsVoiceEnabled,
  voiceSpeed = 'rapido',
  setVoiceSpeed,
  onSyncToMainPackages,
  onOpenExtractWrsModal,
  onOpenFindDialog,
  showFormatRibbon = false,
  onToggleFormatRibbon,
  isOnline = true,
  pendingOfflineCount = 0,
  onRetryOfflineSync
}: LiveSheetsHeaderProps) {
  const isBlankMode = templateMode === 'BLANK';
  const isWrLookupMode = templateMode === 'WR_LOOKUP';
  const templateMeta = SHEET_TEMPLATE_META[templateMode] || SHEET_TEMPLATE_META.COTEJO;

  const [titleSavedFeedback, setTitleSavedFeedback] = useState(false);
  const [openMenu, setOpenMenu] = useState<'none' | 'audio' | 'more'>('none');
  const menusRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (openMenu === 'none') return;
    const handleOutside = (e: PointerEvent) => {
      if (menusRef.current && !menusRef.current.contains(e.target as Node)) {
        setOpenMenu('none');
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenu('none');
    };
    window.addEventListener('pointerdown', handleOutside);
    window.addEventListener('keydown', handleKey);
    return () => {
      window.removeEventListener('pointerdown', handleOutside);
      window.removeEventListener('keydown', handleKey);
    };
  }, [openMenu]);

  const commitTitleChange = async () => {
    const saved = await onTitleBlur();
    if (saved) {
      setTitleSavedFeedback(true);
      setTimeout(() => setTitleSavedFeedback(false), 1800);
    }
  };

  const activeSpeedMeta = SPEED_OPTIONS.find((s) => s.value === voiceSpeed) || SPEED_OPTIONS[1];
  const isAudioActive = !isMuted && isVoiceEnabled;
  const missingCount = stats.noEncontrados + stats.pendientes;

  return (
    <header className="gsheet-header-minimal">
      {/* 1. Izquierda: Volver + Título + Estado compacto */}
      <div className="gsheet-hm-left">
        <button
          type="button"
          className="gsheet-hm-back"
          onClick={onBackToHub}
          title="Volver a la galería de libros Amex Excel"
        >
          <ArrowLeft size={14} />
          <span>Libros</span>
        </button>

        <span
          className="gsheet-hm-type-dot"
          style={{ backgroundColor: templateMeta.iconColor }}
          title={`Tipo fijo: ${templateMeta.label}`}
        />

        <input
          type="text"
          className="gsheet-hm-title"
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
          title={`${templateMeta.label} · Clic para renombrar`}
          aria-label="Nombre del libro"
        />

        {titleSavedFeedback && (
          <span className="gsheet-hm-saved" aria-live="polite">
            <Check size={11} />
          </span>
        )}

        <span
          className="gsheet-hm-presence"
          title={
            collaborators.length > 0
              ? `Conectados (${collaborators.length}): ${collaborators.map((c) => c.name).join(', ')}`
              : 'Conectando en vivo...'
          }
        >
          <span
            className={`gsheet-presence-dot ${
              !isOnline
                ? 'offline'
                : realtimeStatus === 'CONNECTED'
                ? 'online'
                : realtimeStatus === 'CONNECTING'
                ? 'connecting'
                : 'offline'
            }`}
          />
          <span>{collaborators.length}</span>
        </span>

        {(!isOnline || pendingOfflineCount > 0) && (
          <button
            type="button"
            className={`gsheet-hm-offline-pill ${!isOnline ? 'is-offline' : 'is-pending'}`}
            onClick={() => {
              if (isOnline && onRetryOfflineSync) onRetryOfflineSync();
            }}
            title={
              !isOnline
                ? 'Sin internet: bip, voz y cruce siguen activos. Los cambios se subirán al reconectar.'
                : 'Cambios locales pendientes — clic para sincronizar ahora'
            }
          >
            {!isOnline ? <WifiOff size={12} /> : <CloudUpload size={12} />}
            <span>
              {!isOnline
                ? pendingOfflineCount > 0
                  ? `Offline (${pendingOfflineCount})`
                  : 'Offline'
                : `Subiendo (${pendingOfflineCount})`}
            </span>
          </button>
        )}
      </div>

      {/* 2. Centro: Flujo principal (Buscar + Extraer WRs + Progreso) */}
      <div className="gsheet-hm-center">
        {onOpenFindDialog && (
          <button
            type="button"
            className="gsheet-hm-btn"
            onClick={onOpenFindDialog}
            title="Buscar en la hoja (Ctrl+F)"
          >
            <Search size={13} />
            <span>Buscar</span>
          </button>
        )}

        {!isBlankMode && onOpenExtractWrsModal && (
          <button
            type="button"
            className="gsheet-hm-btn is-primary"
            onClick={() => onOpenExtractWrsModal('total')}
            title={`Extraer WRs (Total: ${stats.total}, Encontrados: ${stats.encontrados}, Faltantes: ${missingCount})`}
          >
            <ListChecks size={14} />
            <span>Extraer WRs ({stats.total})</span>
          </button>
        )}

        {!isBlankMode && (
          <div className="gsheet-hm-kpi" title="Progreso de cotejo — clic en los contadores para extraer">
            <button
              type="button"
              className="gsheet-hm-kpi-item is-found"
              onClick={() => onOpenExtractWrsModal?.('correctos')}
              title="Ver WRs encontrados"
            >
              <CheckCircle2 size={12} />
              <strong>{stats.encontrados}</strong>
              <span className="gsheet-hm-kpi-total">/{stats.total}</span>
            </button>
            {missingCount > 0 && (
              <>
                <span className="gsheet-hm-kpi-sep">·</span>
                <button
                  type="button"
                  className="gsheet-hm-kpi-item is-warn"
                  onClick={() =>
                    onOpenExtractWrsModal?.(templateMode === 'COTEJO' ? 'faltantes' : 'no_encontrados')
                  }
                  title="Ver faltantes / no encontrados"
                >
                  <AlertTriangle size={12} />
                  <strong>{missingCount}</strong>
                </button>
              </>
            )}
            <span className="gsheet-hm-kpi-sep">·</span>
            <span className="gsheet-hm-kpi-pct">{stats.progreso}%</span>
          </div>
        )}
      </div>

      {/* 3. Derecha: 1 Control de Audio/Voz + 1 Menú '⋯' de acciones secundarias */}
      <div className="gsheet-hm-right" ref={menusRef}>
        {!isBlankMode && (
          <div className="gsheet-hm-menu-wrap">
            <button
              type="button"
              className={`gsheet-hm-btn ${isAudioActive ? 'is-audio-on' : 'is-audio-off'}`}
              onClick={() => setOpenMenu((prev) => (prev === 'audio' ? 'none' : 'audio'))}
              aria-expanded={openMenu === 'audio'}
              title={
                isMuted
                  ? 'Audio silenciado — clic para configurar voz y sonido'
                  : isVoiceEnabled
                  ? `Voz local activa (${activeSpeedMeta.label}) — clic para configurar`
                  : 'Solo bips (voz desactivada) — clic para configurar'
              }
            >
              {isMuted ? (
                <VolumeX size={14} />
              ) : isVoiceEnabled ? (
                <Mic size={13} />
              ) : (
                <Volume2 size={14} />
              )}
              <span>
                {isMuted ? 'Silencio' : isVoiceEnabled ? activeSpeedMeta.label : 'Solo bip'}
              </span>
              <ChevronDown size={12} />
            </button>

            {openMenu === 'audio' && (
              <div className="gsheet-hm-popover" role="menu" aria-label="Configuración de voz y audio">
                <div className="gsheet-hm-pop-title">Voz local y sonido</div>

                {setIsVoiceEnabled && (
                  <button
                    type="button"
                    className="gsheet-hm-pop-toggle"
                    onClick={() => {
                      const next = !isVoiceEnabled;
                      setIsVoiceEnabled(next);
                      if (next) {
                        if (setIsMuted && isMuted) setIsMuted(false);
                        soundEffects.primeAudio();
                      }
                    }}
                  >
                    <span className="gsheet-hm-pop-toggle-left">
                      {isVoiceEnabled ? <Mic size={14} /> : <MicOff size={14} />}
                      <span>Anunciar nombre por voz</span>
                    </span>
                    <span className={`gsheet-hm-pill-state ${isVoiceEnabled ? 'is-on' : ''}`}>
                      {isVoiceEnabled ? 'ON' : 'OFF'}
                    </span>
                  </button>
                )}

                {setIsMuted && (
                  <button
                    type="button"
                    className="gsheet-hm-pop-toggle"
                    onClick={() => setIsMuted(!isMuted)}
                  >
                    <span className="gsheet-hm-pop-toggle-left">
                      {isMuted ? <VolumeX size={14} /> : <Volume2 size={14} />}
                      <span>Bips y sonido general</span>
                    </span>
                    <span className={`gsheet-hm-pill-state ${!isMuted ? 'is-on' : ''}`}>
                      {!isMuted ? 'ON' : 'OFF'}
                    </span>
                  </button>
                )}

                {setVoiceSpeed && (
                  <div className="gsheet-hm-pop-section">
                    <div className="gsheet-hm-pop-label">
                      <Gauge size={12} />
                      <span>Velocidad de voz</span>
                    </div>
                    <div className="gsheet-hm-segmented">
                      {SPEED_OPTIONS.map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          className={`gsheet-hm-seg-btn ${voiceSpeed === opt.value ? 'is-active' : ''}`}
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
                  </div>
                )}

                <div className="gsheet-hm-pop-divider" />

                <button
                  type="button"
                  className="gsheet-hm-pop-item"
                  onClick={() => {
                    if (setIsMuted && isMuted) setIsMuted(false);
                    if (setIsVoiceEnabled && !isVoiceEnabled) setIsVoiceEnabled(true);
                    soundEffects.testVoice();
                  }}
                >
                  <Volume2 size={14} className="text-sky-600" />
                  <span>Probar voz ahora</span>
                </button>
              </div>
            )}
          </div>
        )}

        {isBlankMode && (
          <button
            type="button"
            className="gsheet-hm-btn"
            onClick={onExportExcel}
            title="Descargar archivo .XLSX"
          >
            <Download size={13} />
            <span>XLSX</span>
          </button>
        )}

        <div className="gsheet-hm-menu-wrap">
          <button
            type="button"
            className={`gsheet-hm-btn is-icon ${openMenu === 'more' ? 'is-open' : ''}`}
            onClick={() => setOpenMenu((prev) => (prev === 'more' ? 'none' : 'more'))}
            aria-expanded={openMenu === 'more'}
            aria-label="Más acciones de la hoja"
            title="Más acciones (Pegar lista, XLSX, Formato, Sincronizar, Reiniciar)"
          >
            <MoreHorizontal size={16} />
          </button>

          {openMenu === 'more' && (
            <div className="gsheet-hm-popover" role="menu" aria-label="Acciones secundarias">
              {!isBlankMode && onOpenCameraScanner && (
                <button
                  type="button"
                  className="gsheet-hm-pop-item"
                  onClick={() => {
                    setOpenMenu('none');
                    onOpenCameraScanner();
                  }}
                >
                  <Camera size={14} className="text-blue-600" />
                  <span>Escanear con cámara</span>
                </button>
              )}

              {templateMode === 'COTEJO' && (
                <button
                  type="button"
                  className="gsheet-hm-pop-item"
                  onClick={() => {
                    setOpenMenu('none');
                    onOpenPasteModal();
                  }}
                >
                  <ClipboardPaste size={14} className="text-blue-600" />
                  <span>Pegar lista de paquetes</span>
                </button>
              )}

              <button
                type="button"
                className="gsheet-hm-pop-item"
                onClick={() => {
                  setOpenMenu('none');
                  onExportExcel();
                }}
              >
                <Download size={14} className="text-emerald-600" />
                <span>Descargar Excel (.XLSX)</span>
              </button>

              {templateMode === 'COTEJO' && onSyncToMainPackages && (
                <button
                  type="button"
                  className="gsheet-hm-pop-item"
                  onClick={() => {
                    setOpenMenu('none');
                    onSyncToMainPackages();
                  }}
                >
                  <ArrowRight size={14} className="text-blue-600" />
                  <span>Sincronizar encontrados a Lince</span>
                </button>
              )}

              {onToggleFormatRibbon && (
                <>
                  <div className="gsheet-hm-pop-divider" />
                  <button
                    type="button"
                    className="gsheet-hm-pop-toggle"
                    onClick={() => {
                      onToggleFormatRibbon();
                      setOpenMenu('none');
                    }}
                  >
                    <span className="gsheet-hm-pop-toggle-left">
                      <SlidersHorizontal size={14} />
                      <span>Barra de formato Excel</span>
                    </span>
                    <span className={`gsheet-hm-pill-state ${showFormatRibbon ? 'is-on' : ''}`}>
                      {showFormatRibbon ? 'ON' : 'OFF'}
                    </span>
                  </button>
                </>
              )}

              {!isBlankMode && (
                <>
                  <div className="gsheet-hm-pop-divider" />
                  <button
                    type="button"
                    className="gsheet-hm-pop-item is-danger"
                    onClick={() => {
                      setOpenMenu('none');
                      onResetScans();
                    }}
                  >
                    <Undo2 size={14} />
                    <span>
                      {isWrLookupMode ? 'Limpiar códigos consultados' : 'Reiniciar escaneos (Col D)'}
                    </span>
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
