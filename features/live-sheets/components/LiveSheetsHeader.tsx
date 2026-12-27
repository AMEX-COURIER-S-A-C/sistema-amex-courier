import React from 'react';
import {
  FileSpreadsheet,
  Star,
  CloudCheck,
  CheckCircle2,
  AlertTriangle,
  ArrowLeft,
  ClipboardPaste,
  Sparkles,
  Download,
  Zap,
  Camera,
  Volume2,
  VolumeX,
  Mic,
  Gauge,
  ArrowRight,
  Undo2,
  ListChecks,
  Lock,
  Check
} from 'lucide-react';
import { Collaborator, SheetStats, SheetTemplateMode } from '../types';
import type { CotejoExtractionCategory } from '../utils/extractCotejoWrs';
import { SHEET_TEMPLATE_META } from '../utils/sheetTemplateMeta';
import { soundEffects, type VoiceSpeedPreset } from '@/lib/audio/soundEffects';

interface LiveSheetsHeaderProps {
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
}

const VOICE_SPEED_CYCLE: VoiceSpeedPreset[] = ['rapido', 'turbo', 'normal'];

const VOICE_SPEED_META: Record<
  VoiceSpeedPreset,
  { label: string; sample: string; border: string; bg: string; color: string; title: string }
> = {
  normal: {
    label: 'Normal',
    sample: 'Velocidad normal',
    border: '#cbd5e1',
    bg: '#f8fafc',
    color: '#334155',
    title: 'Velocidad Normal (1.15x) — clic para cambiar a Rápido'
  },
  rapido: {
    label: 'Rápido',
    sample: 'Velocidad rápida',
    border: '#7dd3fc',
    bg: '#f0f9ff',
    color: '#0369a1',
    title: 'Velocidad Rápida (1.32x) — clic para cambiar a Turbo'
  },
  turbo: {
    label: 'Turbo',
    sample: 'Velocidad turbo',
    border: '#fdba74',
    bg: '#fff7ed',
    color: '#c2410c',
    title: 'Velocidad Turbo (1.48x) — clic para cambiar a Normal'
  }
};

export function LiveSheetsHeader({
  templateMode = 'COTEJO',
  docTitle,
  setDocTitle,
  onTitleBlur,
  isStarred,
  setIsStarred,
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
  onOpenExtractWrsModal
}: LiveSheetsHeaderProps) {
  const isBlankMode = templateMode === 'BLANK';
  const isWrLookupMode = templateMode === 'WR_LOOKUP';
  const templateMeta = SHEET_TEMPLATE_META[templateMode] || SHEET_TEMPLATE_META.COTEJO;
  const [titleSavedFeedback, setTitleSavedFeedback] = React.useState(false);

  const commitTitleChange = async () => {
    const saved = await onTitleBlur();
    if (saved) {
      setTitleSavedFeedback(true);
      setTimeout(() => setTitleSavedFeedback(false), 2000);
    }
  };
  return (
    <header
      className="gsheet-header-top"
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '8px',
        padding: '6px 12px',
        background: '#ffffff',
        borderBottom: '1px solid var(--amex-border, #e2e6ed)',
        flexWrap: 'wrap',
        minHeight: '44px'
      }}
    >
      {/* Izquierda: Volver al Hub + Título + Operadores en Vivo */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0 }}>
        <button
          type="button"
          onClick={onBackToHub}
          title="Volver a la galería de libros Amex Excel"
          style={{
            background: '#ffffff',
            border: '1px solid var(--amex-border-strong, #cbd2df)',
            cursor: 'pointer',
            padding: '4px 8px',
            borderRadius: '6px',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '4px',
            color: '#0f172a',
            fontSize: '12px',
            fontWeight: 600
          }}
        >
          <ArrowLeft size={14} />
          <span>Libros</span>
        </button>

        <div
          className="gsheet-logo-icon"
          onClick={onBackToHub}
          style={{ cursor: 'pointer', width: '28px', height: '28px', flexShrink: 0, background: templateMeta.iconColor }}
          title={`AMEX Excel · Tipo fijo: ${templateMeta.label}`}
        >
          <FileSpreadsheet size={16} />
        </div>

        <span
          title={`Tipo fijo de archivo (no se puede modificar): ${templateMeta.label}`}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '4px',
            padding: '2px 7px',
            borderRadius: '999px',
            border: `1px solid ${templateMeta.badgeBorder}`,
            background: templateMeta.badgeBg,
            color: templateMeta.badgeColor,
            fontSize: '10.5px',
            fontWeight: 700,
            whiteSpace: 'nowrap',
            userSelect: 'none',
            flexShrink: 0,
          }}
        >
          <Lock size={10} aria-hidden="true" />
          <span>{templateMeta.shortLabel}</span>
        </span>

        <input
          type="text"
          className="gsheet-doc-title"
          value={docTitle}
          onChange={e => setDocTitle(e.target.value)}
          onBlur={() => {
            void commitTitleChange();
          }}
          onKeyDown={e => {
            if (e.key === 'Enter') {
              e.preventDefault();
              e.currentTarget.blur();
            }
          }}
          title="Renombrar libro (presiona Enter o haz clic fuera para guardar)"
          style={{
            fontSize: '14px',
            fontWeight: 700,
            maxWidth: '200px',
            padding: '2px 6px'
          }}
        />

        {titleSavedFeedback && (
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '3px',
              fontSize: '11px',
              fontWeight: 700,
              color: '#15803d',
              background: '#f0fdf4',
              border: '1px solid #86efac',
              borderRadius: '999px',
              padding: '1px 7px',
              whiteSpace: 'nowrap',
            }}
          >
            <Check size={11} />
            <span>Guardado</span>
          </span>
        )}

        <button
          type="button"
          className="gsheet-star-btn"
          onClick={() => setIsStarred(!isStarred)}
          title={isStarred ? 'Destacado' : 'No destacado'}
          style={{ padding: '2px' }}
        >
          <Star size={14} fill={isStarred ? '#fbbc04' : 'none'} color={isStarred ? '#fbbc04' : '#64748b'} />
        </button>

        {/* Presencia en tiempo real compacta */}
        <div
          className="gsheet-presence-pill"
          style={{ padding: '2px 8px', fontSize: '11px' }}
          title={
            collaborators.length > 0
              ? `Operadores activos: ${collaborators.map(c => c.name).join(', ')}`
              : 'Conectando con Supabase Realtime...'
          }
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
          <CloudCheck size={12} className="text-emerald-600" />
          <span style={{ fontWeight: 600 }}>{collaborators.length}</span>
          <div className="gsheet-avatars-cluster">
            {collaborators.slice(0, 3).map(c => {
              const initials = c.name
                .split(' ')
                .map(w => w[0])
                .slice(0, 2)
                .join('')
                .toUpperCase();
              return (
                <div
                  key={c.id}
                  className="gsheet-avatar-badge"
                  style={{ backgroundColor: c.color, width: '20px', height: '20px', fontSize: '9px' }}
                  title={`${c.name}${c.activeCell ? ` • Celda ${c.activeCell}` : ''}`}
                >
                  <span>{initials}</span>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Centro: Pistola de código de barras + Acciones rápidas (adaptado a la plantilla) */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flex: 1, justifyContent: isBlankMode ? 'flex-end' : 'center', minWidth: '220px' }}>
        {!isBlankMode && onManualScanSubmit && setBarcodeInput && (
          <form
            onSubmit={onManualScanSubmit}
            className="gsheet-gun-input-wrap"
            style={{
              maxWidth: '320px',
              width: '100%',
              height: '32px',
              padding: '0 8px'
            }}
          >
            <Zap size={14} className="gsheet-gun-icon" />
            <input
              ref={barcodeInputRef as any}
              type="text"
              className="gsheet-gun-input"
              value={barcodeInput}
              onFocus={() => soundEffects.primeAudio()}
              onKeyDown={() => soundEffects.primeAudio()}
              onChange={e => setBarcodeInput(e.target.value)}
              placeholder={
                isWrLookupMode
                  ? 'Dispara la pistola WR aquí o en Col A...'
                  : 'Dispara la pistola WR aquí o en Col D...'
              }
              style={{ fontSize: '12px' }}
            />
            {onOpenCameraScanner && (
              <button
                type="button"
                onClick={onOpenCameraScanner}
                className="gsheet-btn-tool"
                title="Escanear con cámara"
                style={{ width: '24px', height: '24px' }}
              >
                <Camera size={13} />
              </button>
            )}
          </form>
        )}

        {templateMode === 'COTEJO' && (
          <button
            type="button"
            className="gsheet-btn-action paste"
            onClick={onOpenPasteModal}
            title="Pegar lista de paquetes de Excel / Google Sheets"
            style={{ height: '30px', padding: '0 10px', fontSize: '11.5px' }}
          >
            <ClipboardPaste size={13} />
            <span>Pegar Lista</span>
          </button>
        )}

        <button
          type="button"
          className="gsheet-btn-action export"
          onClick={onExportExcel}
          title="Descargar archivo .XLSX"
          style={{ height: '30px', padding: '0 9px', fontSize: '11.5px' }}
        >
          <Download size={13} />
          <span>XLSX</span>
        </button>

        {!isBlankMode && onOpenExtractWrsModal && (
          <button
            type="button"
            onClick={() => onOpenExtractWrsModal('total')}
            title={`Extraer WRs (Total: ${stats.total}, Correctos: ${stats.encontrados}, Faltantes: ${stats.noEncontrados + stats.pendientes})`}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              height: '30px',
              padding: '0 10px',
              borderRadius: '6px',
              border: '1px solid #15803d',
              background: '#f0fdf4',
              color: '#166534',
              fontSize: '11.5px',
              fontWeight: 700,
              cursor: 'pointer',
              whiteSpace: 'nowrap',
            }}
          >
            <ListChecks size={13} />
            <span>Extraer WRs ({stats.total})</span>
          </button>
        )}

        {!isBlankMode && (
          <button
            type="button"
            className="gsheet-btn-action secondary"
            onClick={onResetScans}
            title={
              isWrLookupMode
                ? 'Limpiar todos los códigos WR consultados en la hoja'
                : 'Reiniciar todos los códigos escaneados en Columna D'
            }
            style={{ height: '30px', padding: '0 8px', fontSize: '11.5px' }}
          >
            <Undo2 size={12} className="text-amber-600" />
          </button>
        )}
      </div>

      {/* Derecha: Estadísticas + Voz TTS + Sincronizar a Lince (solo en plantillas operativas) */}
      {!isBlankMode && (
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <div className="gsheet-stats-pill" style={{ padding: '3px 9px', fontSize: '11px', gap: '6px' }}>
            <button
              type="button"
              onClick={() => onOpenExtractWrsModal?.('total')}
              title="Clic para extraer todos los WRs (Total)"
              style={{
                background: 'none',
                border: 'none',
                padding: 0,
                cursor: onOpenExtractWrsModal ? 'pointer' : 'default',
                font: 'inherit',
                color: 'inherit',
              }}
            >
              Total: <strong>{stats.total}</strong>
            </button>
            <span className="text-slate-300">|</span>
            <button
              type="button"
              className="gsheet-stat-tag found"
              onClick={() => onOpenExtractWrsModal?.('correctos')}
              title="Clic para extraer los WRs correctos"
              style={{
                background: 'none',
                border: 'none',
                padding: 0,
                cursor: onOpenExtractWrsModal ? 'pointer' : 'default',
                font: 'inherit',
              }}
            >
              <CheckCircle2 size={12} /> <strong>{stats.encontrados}</strong>
            </button>
            <span className="text-slate-300">|</span>
            <button
              type="button"
              className="gsheet-stat-tag not-found"
              onClick={() => onOpenExtractWrsModal?.(templateMode === 'COTEJO' ? 'faltantes' : 'no_encontrados')}
              title="Clic para ver faltantes y no encontrados"
              style={{
                background: 'none',
                border: 'none',
                padding: 0,
                cursor: onOpenExtractWrsModal ? 'pointer' : 'default',
                font: 'inherit',
              }}
            >
              <AlertTriangle size={12} /> <strong>{stats.noEncontrados + stats.pendientes}</strong>
            </button>
            <span className="text-slate-300">|</span>
            <span className="text-sky-700 font-mono">
              <strong>{stats.progreso}%</strong>
            </span>
          </div>

          {/* Botón Activar/Desactivar Voz */}
          {setIsVoiceEnabled && (
            <button
              type="button"
              className={`gsheet-btn-tool ${isVoiceEnabled ? 'active' : ''}`}
              onClick={() => {
                const next = !isVoiceEnabled;
                setIsVoiceEnabled(next);
                if (next) {
                  soundEffects.primeAudio();
                }
              }}
              title={
                isVoiceEnabled
                  ? 'Voz activada: anuncia el nombre del cliente o no encontrado'
                  : 'Voz desactivada (clic para activar)'
              }
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                padding: '0 8px',
                height: '30px',
                borderRadius: '6px',
                border: isVoiceEnabled ? '1px solid #10b981' : '1px solid #cbd5e1',
                background: isVoiceEnabled ? '#ecfdf5' : '#f8fafc',
                color: isVoiceEnabled ? '#047857' : '#64748b',
                fontSize: '11px',
                fontWeight: 700
              }}
            >
              <Mic size={12} />
              <span>{isVoiceEnabled ? 'Voz ON' : 'Voz OFF'}</span>
            </button>
          )}

          {/* Selector rápido de velocidad de voz (Normal / Rápido / Turbo) */}
          {isVoiceEnabled && setVoiceSpeed && (
            <button
              type="button"
              onClick={() => {
                const idx = VOICE_SPEED_CYCLE.indexOf(voiceSpeed);
                const nextPreset = VOICE_SPEED_CYCLE[(idx + 1) % VOICE_SPEED_CYCLE.length];
                setVoiceSpeed(nextPreset);
                if (!isMuted) {
                  soundEffects.primeAudio({ skipWarmupUtterance: true });
                  soundEffects.speak(VOICE_SPEED_META[nextPreset].sample, {
                    force: true,
                    delayMs: 20
                  });
                }
              }}
              title={VOICE_SPEED_META[voiceSpeed].title}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                padding: '0 8px',
                height: '30px',
                borderRadius: '6px',
                border: `1px solid ${VOICE_SPEED_META[voiceSpeed].border}`,
                background: VOICE_SPEED_META[voiceSpeed].bg,
                color: VOICE_SPEED_META[voiceSpeed].color,
                fontSize: '11px',
                fontWeight: 700,
                cursor: 'pointer'
              }}
            >
              <Gauge size={12} />
              <span>{VOICE_SPEED_META[voiceSpeed].label}</span>
            </button>
          )}

          {/* Botón Probar Voz */}
          <button
            type="button"
            onClick={() => {
              if (setIsMuted && isMuted) setIsMuted(false);
              if (setIsVoiceEnabled && !isVoiceEnabled) setIsVoiceEnabled(true);
              soundEffects.testVoice();
            }}
            title="Probar y activar el altavoz de voz en español"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
              padding: '0 8px',
              height: '30px',
              borderRadius: '6px',
              border: '1px solid #bae6fd',
              background: '#f0f9ff',
              color: '#0369a1',
              fontSize: '11px',
              fontWeight: 600,
              cursor: 'pointer'
            }}
          >
            <Volume2 size={12} />
            <span>Probar Voz</span>
          </button>

          {setIsMuted && (
            <button
              type="button"
              className={`gsheet-btn-tool ${!isMuted ? 'active' : ''}`}
              onClick={() => setIsMuted(!isMuted)}
              title={isMuted ? 'Audio silenciado (clic para activar)' : 'Silenciar audio'}
              style={{ height: '30px', width: '30px' }}
            >
              {isMuted ? <VolumeX size={14} className="text-red-500" /> : <Volume2 size={14} />}
            </button>
          )}

          {templateMode === 'COTEJO' && onSyncToMainPackages && (
            <button
              type="button"
              className="gsheet-btn-action secondary"
              onClick={onSyncToMainPackages}
              title="Actualizar estado de los paquetes encontrados a 'En Almacén Central Lince'"
              style={{ height: '30px', padding: '0 10px', fontSize: '11.5px' }}
            >
              <ArrowRight size={13} className="text-blue-600" />
              <span>Sincronizar a Lince</span>
            </button>
          )}
        </div>
      )}
    </header>
  );
}
