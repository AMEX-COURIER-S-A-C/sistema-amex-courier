import React from 'react';
import { AlertTriangle, CheckCircle2, RotateCcw, Sparkles, X, XCircle } from 'lucide-react';
import { DniSlotData, BatchAiProgress } from '../types';
import { slotHasSideImage } from '@/lib/dni-matrix/export-utils';
import {
  DuplicateDniIndex,
  normalizeDniForComparison,
  validateDniNumber,
} from '@/lib/dni-matrix/validators';

interface DniSlotEditorProps {
  activeSlot: DniSlotData;
  activeSlotId: number;
  totalSlots: number;
  activeStatus: 'ready' | 'partial' | 'empty';
  isExtractingName: boolean;
  isBatchRunning: boolean;
  batchProgress: BatchAiProgress;
  pendingBatchCount: number;
  failedBatchSlotIds: number[];
  reviewBatchSlotIds: number[];
  duplicateIndex: DuplicateDniIndex;
  padNum: (num: number) => string;
  updateSlotText: (slot: DniSlotData) => void;
  flushPendingTextSaves: () => void;
  jumpToNextIncompleteSlot: () => void;
  handleExtractNameWithAi: () => Promise<void>;
  startBatchExtract: () => Promise<void>;
  retryFailedExtract: () => Promise<void>;
  dismissBatchIssues: () => void;
  cancelBatchExtract: () => void;
  setActiveSlotId: (idOrFn: number | ((prev: number) => number)) => void;
  playSound: (type: 'complete' | 'paste' | 'click' | 'error') => void;
}

export function DniSlotEditor({
  activeSlot,
  activeSlotId,
  totalSlots,
  activeStatus,
  isExtractingName,
  isBatchRunning,
  batchProgress,
  pendingBatchCount,
  failedBatchSlotIds = [],
  reviewBatchSlotIds = [],
  duplicateIndex,
  padNum,
  updateSlotText,
  flushPendingTextSaves,
  jumpToNextIncompleteSlot,
  handleExtractNameWithAi,
  startBatchExtract,
  retryFailedExtract,
  dismissBatchIssues,
  cancelBatchExtract,
  setActiveSlotId,
  playSound,
}: DniSlotEditorProps) {
  const dniValidation = validateDniNumber(activeSlot.dni);
  const normalizedDni = normalizeDniForComparison(activeSlot.dni);
  const duplicatePeerSlots =
    normalizedDni.length >= 6
      ? (duplicateIndex.duplicatesByDni.get(normalizedDni) || []).filter((id) => id !== activeSlotId)
      : [];

  const hasAnverso = slotHasSideImage(activeSlot, 'anverso');
  const batchPercent =
    batchProgress.total > 0
      ? Math.round((batchProgress.completed / batchProgress.total) * 100)
      : 0;

  return (
    <>
      {/* Indicador de Expediente Activo */}
      <div className="matrix-active-slot-header">
        <div className="active-badge-group">
          <div className="active-slot-info">
            <span className="active-tag">EXPEDIENTE ACTIVO</span>
            <h2 className="active-number">#{padNum(activeSlotId)}</h2>
          </div>
          <span
            className={`status-badge ${
              activeStatus === 'ready'
                ? 'status-ready'
                : activeStatus === 'partial'
                ? 'status-partial'
                : 'status-empty'
            }`}
          >
            {activeStatus === 'ready'
              ? 'COMPLETO (2/2) • Presiona ENTER ⏎'
              : activeStatus === 'partial'
              ? '1 CARA (1/2)'
              : 'VACÍO (0/2)'}
          </span>
        </div>
      </div>

      {/* Metadatos del expediente (Nombres y Apellidos) */}
      <div className="matrix-slot-metadata">
        <label className="metadata-label">Nombres y Apellidos:</label>
        <input
          type="text"
          className="metadata-input"
          placeholder="Ej: LUIS JUAN PEREZ ROJAS"
          value={activeSlot.label || ''}
          onChange={(e) => updateSlotText({ ...activeSlot, label: e.target.value.toUpperCase() })}
          onBlur={flushPendingTextSaves}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              flushPendingTextSaves();
              (e.target as HTMLInputElement).blur();
              jumpToNextIncompleteSlot();
            }
          }}
          maxLength={60}
        />
      </div>

      {/* Campo DNI del expediente con validación inteligente */}
      <div className="matrix-slot-metadata">
        <label className="metadata-label">DNI / CE:</label>
        <input
          type="text"
          className={`metadata-input ${
            duplicatePeerSlots.length > 0
              ? 'input-dup-warning'
              : dniValidation.status === 'suspicious_ubigeo' || dniValidation.status === 'invalid_length'
              ? 'input-format-warning'
              : ''
          }`}
          placeholder="Ej: 12345678 (DNI) o 9 dígitos (CE)"
          value={activeSlot.dni || ''}
          onChange={(e) =>
            updateSlotText({
              ...activeSlot,
              dni: e.target.value.replace(/[^0-9A-Za-z]/g, '').toUpperCase().slice(0, 15),
            })
          }
          onBlur={flushPendingTextSaves}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              flushPendingTextSaves();
              (e.target as HTMLInputElement).blur();
              jumpToNextIncompleteSlot();
            }
          }}
          maxLength={15}
        />

        {/* Indicador de formato DNI/CE */}
        {dniValidation.status !== 'empty' && (
          <div className={`dni-validation-row status-${dniValidation.status}`}>
            {dniValidation.status === 'valid_dni' || dniValidation.status === 'valid_ce' ? (
              <CheckCircle2 size={12} />
            ) : (
              <AlertTriangle size={12} />
            )}
            <span>{dniValidation.message}</span>
          </div>
        )}

        {/* Alerta interactiva de DNI duplicado en el lote */}
        {duplicatePeerSlots.length > 0 && (
          <div className="dni-dup-alert">
            <div className="dni-dup-alert-text">
              <AlertTriangle size={13} />
              <span>DNI duplicado en:</span>
            </div>
            <div className="dni-dup-chips">
              {duplicatePeerSlots.map((peerId) => (
                <button
                  key={peerId}
                  type="button"
                  className="dni-dup-jump-btn"
                  onClick={() => {
                    playSound('click');
                    setActiveSlotId(peerId);
                  }}
                  title={`Ir al expediente duplicado #${padNum(peerId)}`}
                >
                  #{padNum(peerId)}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Botón Inteligente AMEXito: Lectura Automática del Anverso */}
      <button
        type="button"
        className={`btn-ai-extract ${isExtractingName ? 'loading' : ''} ${!hasAnverso ? 'unready' : ''}`}
        onClick={handleExtractNameWithAi}
        disabled={isExtractingName || isBatchRunning}
        title={
          hasAnverso
            ? 'Extraer automáticamente nombres, apellidos y DNI del Anverso con AMEXito'
            : 'Carga primero la imagen del anverso del DNI para usar a AMEXito'
        }
      >
        {isExtractingName ? (
          <>
            <div className="spinner-ai"></div>
            <span className="ai-btn-text">AMEXito está leyendo nombres y DNI...</span>
          </>
        ) : (
          <>
            <div className="ai-btn-left">
              <Sparkles size={15} strokeWidth={1.85} />
              <span className="ai-btn-text">Extraer Nombres y DNI con AMEXito</span>
            </div>
            <span className="ai-badge-chip">AMEXito IA</span>
          </>
        )}
      </button>

      {/* Extracción Masiva en Lote (Paquetes multi-imagen + Fallback alta nitidez) */}
      {isBatchRunning ? (
        <div className="dni-batch-ai-card">
          <div className="dni-batch-ai-header">
            <div className="dni-batch-ai-title">
              <div className="spinner-ai" style={{ marginRight: 0 }} />
              <span>
                Extrayendo lote: {batchProgress.completed}/{batchProgress.total}
              </span>
              <span className="dni-batch-ok-pill">{batchProgress.succeeded} OK</span>
              {batchProgress.failed > 0 && (
                <span className="dni-batch-fail-pill">{batchProgress.failed} fall.</span>
              )}
            </div>
            <button
              type="button"
              onClick={cancelBatchExtract}
              className="dni-batch-cancel-btn"
              title="Cancelar extracción masiva"
            >
              <XCircle size={13} />
              <span>Cancelar</span>
            </button>
          </div>
          <div className="dni-batch-track">
            <div className="dni-batch-fill" style={{ width: `${batchPercent}%` }} />
          </div>
        </div>
      ) : (
        <>
          {pendingBatchCount > 0 && (
            <button
              type="button"
              className="btn-ai-batch"
              onClick={startBatchExtract}
              disabled={isExtractingName}
              title="Procesa en paquetes balanceados (hasta 4 DNIs por llamada, 3 en paralelo) con verificación MRZ y reintento automático en alta nitidez"
            >
              <Sparkles size={14} />
              <span>Extraer todos los pendientes ({pendingBatchCount})</span>
            </button>
          )}

          {(failedBatchSlotIds.length > 0 || reviewBatchSlotIds.length > 0) && (
            <div className="dni-batch-issues-card">
              <div className="dni-batch-issues-header">
                <div className="dni-batch-issues-title">
                  <AlertTriangle size={13} />
                  <span>
                    {[
                      failedBatchSlotIds.length > 0
                        ? `${failedBatchSlotIds.length} fallido${failedBatchSlotIds.length === 1 ? '' : 's'}`
                        : '',
                      reviewBatchSlotIds.length > 0
                        ? `${reviewBatchSlotIds.length} por revisar`
                        : '',
                    ]
                      .filter(Boolean)
                      .join(' • ')}
                  </span>
                </div>
                <div className="dni-batch-issues-actions">
                  <button
                    type="button"
                    className="dni-batch-retry-btn"
                    onClick={retryFailedExtract}
                    disabled={isExtractingName}
                    title="Reintentar únicamente estos expedientes en máxima nitidez"
                  >
                    <RotateCcw size={12} />
                    <span>
                      Reintentar ({failedBatchSlotIds.length + reviewBatchSlotIds.length})
                    </span>
                  </button>
                  <button
                    type="button"
                    className="dni-batch-dismiss-btn"
                    onClick={dismissBatchIssues}
                    title="Ocultar aviso"
                  >
                    <X size={13} />
                  </button>
                </div>
              </div>
              <div className="dni-batch-issue-chips">
                {failedBatchSlotIds.map((id) => (
                  <button
                    key={`fail-${id}`}
                    type="button"
                    className="dni-issue-chip chip-failed"
                    onClick={() => {
                      playSound('click');
                      setActiveSlotId(id);
                    }}
                    title={`Ir al expediente fallido #${padNum(id)}`}
                  >
                    #{padNum(id)}
                  </button>
                ))}
                {reviewBatchSlotIds.map((id) => (
                  <button
                    key={`rev-${id}`}
                    type="button"
                    className="dni-issue-chip chip-review"
                    onClick={() => {
                      playSound('click');
                      setActiveSlotId(id);
                    }}
                    title={`Ir al expediente #${padNum(id)} para verificación visual rápida`}
                  >
                    #{padNum(id)} ⚠
                  </button>
                ))}
              </div>
            </div>
          )}
        </>
      )}

      {/* Barra de Navegación del Expediente Activo */}
      <div className="matrix-active-nav-bar">
        <div className="matrix-nav-row">
          <button
            type="button"
            className="btn btn-secondary nav-btn"
            disabled={activeSlotId <= 1}
            onClick={() => {
              if (activeSlotId > 1) {
                playSound('click');
                setActiveSlotId((prev) => prev - 1);
              }
            }}
            title="Ir al cupo anterior (Flecha Izquierda)"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <polyline points="15 18 9 12 15 6"></polyline>
            </svg>
            <span>
              Anterior <kbd>&larr;</kbd>
            </span>
          </button>

          <div className="nav-center-info">
            <span>
              Cupo {activeSlotId} de {totalSlots}
            </span>
          </div>

          <button
            type="button"
            className="btn btn-secondary nav-btn"
            disabled={activeSlotId >= totalSlots}
            onClick={() => {
              if (activeSlotId < totalSlots) {
                playSound('click');
                setActiveSlotId((prev) => prev + 1);
              }
            }}
            title="Ir al siguiente cupo (Flecha Derecha)"
          >
            <span>
              Siguiente <kbd>&rarr;</kbd>
            </span>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <polyline points="9 18 15 12 9 6"></polyline>
            </svg>
          </button>
        </div>

        <button
          type="button"
          className="btn btn-success nav-btn-cta full-cta"
          onClick={jumpToNextIncompleteSlot}
          title="Saltar de inmediato al próximo cupo vacío o incompleto (Enter)"
        >
          <div className="cta-content">
            <span className="pulse-dot"></span>
            <span className="cta-text">Siguiente Incompleto</span>
          </div>
          <kbd className="cta-kbd">Enter ⏎</kbd>
        </button>
      </div>
    </>
  );
}
