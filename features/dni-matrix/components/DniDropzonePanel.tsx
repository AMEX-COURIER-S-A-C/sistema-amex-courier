import React from 'react';
import { ZoomIn, Crop, RotateCw, Ruler } from 'lucide-react';
import { DniSlotData, ZoomImageState } from '../types';
import { isUsableSlotImage } from '@/lib/dni-matrix/export-utils';
import {
  DEFAULT_PREVIEW_ZOOM,
  MAX_PREVIEW_ZOOM,
  MIN_PREVIEW_ZOOM,
} from '@/lib/dni-matrix/validators';

interface DniDropzonePanelProps {
  activeSlot: DniSlotData;
  activeSlotId: number;
  focusedSide: 'anverso' | 'reverso' | null;
  setFocusedSide: (side: 'anverso' | 'reverso' | null) => void;
  dragHoverSide: 'anverso' | 'reverso' | 'surface' | null;
  setDragHoverSide: (side: 'anverso' | 'reverso' | 'surface' | null) => void;
  previewZoom: number;
  setPreviewZoom: React.Dispatch<React.SetStateAction<number>>;
  setZoomImage: (zoom: ZoomImageState | null) => void;
  onOpenCrop: (side: 'anverso' | 'reverso') => void;
  rotateSide: (side: 'anverso' | 'reverso', deg: number) => void;
  setSideRotation?: (side: 'anverso' | 'reverso', deg: number) => void;
  clearSide: (side: 'anverso' | 'reverso') => void;
  swapSides: () => void;
  padNum: (num: number) => string;
  extractBase64FromDataTransfer: (dt: DataTransfer) => Promise<string | null>;
  processImagePayload: (b64: string, side?: 'anverso' | 'reverso' | null) => Promise<void>;
}

function toDisplayAngle(deg: number): number {
  const norm = ((Math.round(deg * 10) / 10) % 360 + 360) % 360;
  return norm > 180 ? Math.round((norm - 360) * 10) / 10 : norm;
}

export function DniDropzonePanel({
  activeSlot,
  activeSlotId,
  focusedSide,
  setFocusedSide,
  dragHoverSide,
  setDragHoverSide,
  previewZoom,
  setPreviewZoom,
  setZoomImage,
  onOpenCrop,
  rotateSide,
  setSideRotation,
  clearSide,
  swapSides,
  padNum,
  extractBase64FromDataTransfer,
  processImagePayload
}: DniDropzonePanelProps) {
  const [rotateState, setRotateState] = React.useState<{
    slotId: number;
    side: 'anverso' | 'reverso';
  } | null>(null);
  const [showAlignmentGuide, setShowAlignmentGuide] = React.useState<boolean>(true);
  const [isDraggingSlider, setIsDraggingSlider] = React.useState<boolean>(false);

  const anversoSrc = isUsableSlotImage(activeSlot.anverso) ? activeSlot.anverso : null;
  const reversoSrc = isUsableSlotImage(activeSlot.reverso) ? activeSlot.reverso : null;

  const effectiveRotateSide: 'anverso' | 'reverso' | null =
    rotateState && rotateState.slotId === activeSlotId
      ? rotateState.side === 'anverso' && anversoSrc
        ? 'anverso'
        : rotateState.side === 'reverso' && reversoSrc
        ? 'reverso'
        : null
      : null;

  const closeRotatePanel = () => setRotateState(null);
  const toggleRotatePanel = (side: 'anverso' | 'reverso') => {
    setRotateState((prev) =>
      prev && prev.slotId === activeSlotId && prev.side === side
        ? null
        : { slotId: activeSlotId, side }
    );
  };

  const isAnversoRotating = effectiveRotateSide === 'anverso';
  const isReversoRotating = effectiveRotateSide === 'reverso';
  const isAnversoCollapsed = effectiveRotateSide === 'reverso';
  const isReversoCollapsed = effectiveRotateSide === 'anverso';

  const handleSetRotation = (side: 'anverso' | 'reverso', targetDeg: number) => {
    const normalized = ((targetDeg % 360) + 360) % 360;
    if (setSideRotation) {
      setSideRotation(side, normalized);
    } else {
      const current = (side === 'anverso' ? activeSlot.anversoRotation : activeSlot.reversoRotation) || 0;
      rotateSide(side, normalized - current);
    }
  };

  const renderRotate360Panel = (side: 'anverso' | 'reverso') => {
    const isAnverso = side === 'anverso';
    const currentRot = (isAnverso ? activeSlot.anversoRotation : activeSlot.reversoRotation) || 0;
    const displayDeg = toDisplayAngle(currentRot);

    return (
      <div className="rotate-360-panel" onClick={(e) => e.stopPropagation()}>
        <div className="rotate-360-header">
          <div className="rotate-360-title">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
              <path d="M21.5 2v6h-6M21.34 15.57a10 10 0 1 1-.57-8.38l5.67-5.67" />
            </svg>
            <span>Nivelación y Rotación 360°</span>
            <span className="current-angle-badge">{displayDeg}°</span>
          </div>
          <div className="rotate-360-actions">
            <button
              type="button"
              className="rotate-tool-btn flip"
              title="Voltear 180° (de cabeza)"
              onClick={() => rotateSide(side, 180)}
            >
              <RotateCw size={12} style={{ display: 'inline', marginRight: '4px', verticalAlign: '-2px' }} />
              180° Voltear
            </button>
            <button
              type="button"
              className="rotate-tool-btn reset"
              title="Restablecer a 0°"
              onClick={() => handleSetRotation(side, 0)}
              disabled={currentRot === 0}
            >
              0° Reset
            </button>
            <button
              type="button"
              className={`rotate-tool-btn ${showAlignmentGuide ? 'active' : ''}`}
              title="Mostrar / Ocultar guías de nivelación horizontal"
              onClick={() => setShowAlignmentGuide((g) => !g)}
            >
              <Ruler size={12} style={{ display: 'inline', marginRight: '4px', verticalAlign: '-2px' }} />
              {showAlignmentGuide ? 'Ocultar Guía' : 'Ver Guía'}
            </button>
            <button
              type="button"
              className="rotate-tool-close"
              title="Cerrar panel de rotación"
              onClick={closeRotatePanel}
            >
              &times;
            </button>
          </div>
        </div>

        <div className="rotate-slider-row">
          <button
            type="button"
            className="fine-step-btn"
            title="Girar 5° a la izquierda"
            onClick={() => rotateSide(side, -5)}
          >
            −5°
          </button>
          <button
            type="button"
            className="fine-step-btn"
            title="Girar 1° a la izquierda"
            onClick={() => rotateSide(side, -1)}
          >
            −1°
          </button>

          <div className="slider-container">
            <input
              type="range"
              min="-180"
              max="180"
              step="0.5"
              value={displayDeg}
              onMouseDown={() => setIsDraggingSlider(true)}
              onMouseUp={() => setIsDraggingSlider(false)}
              onTouchStart={() => setIsDraggingSlider(true)}
              onTouchEnd={() => setIsDraggingSlider(false)}
              onChange={(e) => {
                const val = parseFloat(e.target.value);
                handleSetRotation(side, val);
              }}
              className="rotate-range-slider"
            />
            <div className="slider-ticks">
              <span>−180°</span>
              <span>−90°</span>
              <span className="tick-center">0° (Nivel)</span>
              <span>+90°</span>
              <span>+180°</span>
            </div>
          </div>

          <button
            type="button"
            className="fine-step-btn"
            title="Girar 1° a la derecha"
            onClick={() => rotateSide(side, 1)}
          >
            +1°
          </button>
          <button
            type="button"
            className="fine-step-btn"
            title="Girar 5° a la derecha"
            onClick={() => rotateSide(side, 5)}
          >
            +5°
          </button>

          <div className="angle-input-wrapper" title="Ingresar ángulo exacto (-180° a +180°)">
            <input
              type="number"
              min="-180"
              max="180"
              step="0.5"
              value={displayDeg}
              onChange={(e) => {
                const val = parseFloat(e.target.value) || 0;
                handleSetRotation(side, val);
              }}
              className="angle-direct-input"
            />
            <span className="deg-symbol">°</span>
          </div>
        </div>

        <div className="quick-angles-bar">
          <span className="quick-angles-title">Ángulos Rápidos:</span>
          <button type="button" className="quick-angle-btn" onClick={() => handleSetRotation(side, 0)}>0° Normal</button>
          <button type="button" className="quick-angle-btn" onClick={() => handleSetRotation(side, 90)}>90° Vertical</button>
          <button type="button" className="quick-angle-btn" onClick={() => handleSetRotation(side, 180)}>180° Invertido</button>
          <button type="button" className="quick-angle-btn" onClick={() => handleSetRotation(side, 270)}>270° Vertical</button>
        </div>
      </div>
    );
  };
  return (
    <section className="active-panel">
      <div className="sheet-simulation-wrapper">
        <div
          className={`sheet-surface layout-vertical ${
            effectiveRotateSide ? `has-rotate-focus rotate-focus-${effectiveRotateSide}` : ''
          }`}
          onDragOver={(e) => {
            e.preventDefault();
            e.stopPropagation();
            e.dataTransfer.dropEffect = 'copy';
          }}
          onDrop={async (e) => {
            e.preventDefault();
            e.stopPropagation();
            setDragHoverSide(null);
            const b64 = await extractBase64FromDataTransfer(e.dataTransfer);
            if (b64) {
              await processImagePayload(b64, focusedSide);
            }
          }}
        >
          {/* CASILLA ANVERSO */}
          <div
            className={`dni-dropzone ${activeSlot.anverso ? 'has-image' : ''} ${
              focusedSide === 'anverso' ? 'active-target' : ''
            } ${dragHoverSide === 'anverso' ? 'drag-active' : ''} ${
              isAnversoRotating ? 'is-rotating-focus' : ''
            } ${isAnversoCollapsed ? 'is-collapsed-by-rotate' : ''}`}
            tabIndex={0}
            onClick={() => {
              setFocusedSide('anverso');
              if (isAnversoCollapsed) {
                closeRotatePanel();
              }
            }}
            onDragOver={(e) => {
              e.preventDefault();
              e.stopPropagation();
              e.dataTransfer.dropEffect = 'copy';
              if (dragHoverSide !== 'anverso') setDragHoverSide('anverso');
            }}
            onDragEnter={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setDragHoverSide('anverso');
            }}
            onDragLeave={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setDragHoverSide(null);
            }}
            onDrop={async (e) => {
              e.preventDefault();
              e.stopPropagation();
              setDragHoverSide(null);
              const b64 = await extractBase64FromDataTransfer(e.dataTransfer);
              if (b64) {
                await processImagePayload(b64, 'anverso');
              }
            }}
          >
            <div className="dropzone-header">
              <div className="dropzone-title">
                <span className="side-badge front">1</span>
                <strong>ANVERSO (FRENTE)</strong>
                {isAnversoCollapsed && (
                  <span className="collapsed-restore-pill">Clic para mostrar</span>
                )}
              </div>
              <div className="dropzone-actions">
                {anversoSrc && (
                  <>
                    <button
                      type="button"
                      className="action-btn"
                      title="Ver en grande / Pantalla Completa"
                      onClick={(e) => {
                        e.stopPropagation();
                        e.currentTarget.blur();
                        setZoomImage({
                          url: anversoSrc,
                          title: `Anverso • Cupo #${padNum(activeSlotId)}${activeSlot.label ? ` (${activeSlot.label})` : ''}`,
                          rotation: activeSlot.anversoRotation || 0,
                          side: 'anverso'
                        });
                      }}
                    >
                      <ZoomIn size={14} strokeWidth={2} />
                    </button>
                    <button
                      type="button"
                      className="action-btn"
                      title="Recortar y auto-encuadrar bordes"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenCrop('anverso');
                      }}
                    >
                      <Crop size={14} strokeWidth={2} />
                    </button>
                    <div className="zoom-pill-group" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        className="zoom-btn"
                        title="Reducir tamaño imagen"
                        onClick={() =>
                          setPreviewZoom((z) =>
                            Math.max(MIN_PREVIEW_ZOOM, Number((z - 0.05).toFixed(2)))
                          )
                        }
                      >
                        −
                      </button>
                      <span
                        className="zoom-value"
                        title="Clic para reiniciar tamaño (100%)"
                        onClick={() => setPreviewZoom(DEFAULT_PREVIEW_ZOOM)}
                      >
                        {Math.round(previewZoom * 100)}%
                      </span>
                      <button
                        type="button"
                        className="zoom-btn"
                        title="Agrandar imagen para ocupar más fondo"
                        onClick={() =>
                          setPreviewZoom((z) =>
                            Math.min(MAX_PREVIEW_ZOOM, Number((z + 0.05).toFixed(2)))
                          )
                        }
                      >
                        +
                      </button>
                    </div>
                  </>
                )}
                <button
                  type="button"
                  className="action-btn"
                  title="Rotar 90° izquierda"
                  onClick={(e) => {
                    e.stopPropagation();
                    rotateSide('anverso', 270);
                  }}
                >
                  ↺
                </button>
                <button
                  type="button"
                  className="action-btn"
                  title="Rotar 90° derecha"
                  onClick={(e) => {
                    e.stopPropagation();
                    rotateSide('anverso', 90);
                  }}
                >
                  ↻
                </button>
                <button
                  type="button"
                  className={`action-btn btn-rotate-360 ${isAnversoRotating ? 'active' : ''} ${(activeSlot.anversoRotation || 0) !== 0 ? 'rotated' : ''}`}
                  title="Rotar 360° a gusto (ajuste fino de inclinación y volteo)"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (!anversoSrc) return;
                    toggleRotatePanel('anverso');
                  }}
                >
                  <span className="btn-label-360">360°</span>
                  {(activeSlot.anversoRotation || 0) !== 0 && (
                    <span className="rotation-pill-badge">{Math.round(toDisplayAngle(activeSlot.anversoRotation || 0))}°</span>
                  )}
                </button>
                <button
                  type="button"
                  className="action-btn danger"
                  title="Eliminar anverso"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (isAnversoRotating) closeRotatePanel();
                    clearSide('anverso');
                  }}
                >
                  &times;
                </button>
              </div>
            </div>

            {/* PANEL DE ROTACIÓN Y NIVELACIÓN 360° */}
            {isAnversoRotating && renderRotate360Panel('anverso')}

            {anversoSrc ? (
              <div
                className="dropzone-preview"
                title="Haz clic para seleccionar el Anverso (Ctrl+V para pegar) o usa Ctrl+Rueda para zoom. Usa la lupa para ver en grande."
                onWheel={(e) => {
                  if (e.ctrlKey || e.altKey) {
                    e.preventDefault();
                    if (e.deltaY < 0) {
                      setPreviewZoom((z) =>
                        Math.min(MAX_PREVIEW_ZOOM, Number((z + 0.05).toFixed(2)))
                      );
                    } else {
                      setPreviewZoom((z) =>
                        Math.max(MIN_PREVIEW_ZOOM, Number((z - 0.05).toFixed(2)))
                      );
                    }
                  }
                }}
              >
                {/* Guías de alineación horizontal */}
                {isAnversoRotating && showAlignmentGuide && (
                  <div className="alignment-guide-overlay">
                    <div className="guide-line guide-horizontal-center"></div>
                    <div className="guide-line guide-horizontal-top"></div>
                    <div className="guide-line guide-horizontal-bottom"></div>
                    <div className="guide-line guide-vertical-center"></div>
                    <span className="guide-hint">Nivela el DNI alineando sus bordes con las líneas</span>
                  </div>
                )}

                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={anversoSrc}
                  alt="Anverso"
                  className={isDraggingSlider ? 'slider-dragging' : ''}
                  style={{
                    transform: `rotate(${activeSlot.anversoRotation || 0}deg) scale(${previewZoom})`
                  }}
                />
              </div>
            ) : (
              <div className="dropzone-placeholder">
                <div className="placeholder-icon">
                  <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                    <path d="M16 16v1a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h1" />
                    <rect x="8" y="3" width="12" height="14" rx="2" />
                    <path d="M12 8v4" />
                    <path d="M10 10h4" />
                  </svg>
                </div>
                <div className="placeholder-text">
                  <span className="placeholder-main">
                    Haz clic o pega el <strong>Anverso</strong> aquí
                  </span>
                  <span className="placeholder-sub">
                    Copia en WhatsApp Web &rarr; presiona <kbd>Ctrl + V</kbd>
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* BOTÓN CENTRAL DE INTERCAMBIO */}
          <div className="swap-bar">
            <div className="swap-line"></div>
            <button
              type="button"
              className="btn-swap"
              onClick={swapSides}
              title="Intercambiar Anverso y Reverso si se pegaron invertidos"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M7 16V4m0 0L3 8m4-4l4 4m6 4v12m0 0l4-4m-4 4l-4-4" />
              </svg>
              <span>Intercambiar Caras</span>
            </button>
            <div className="swap-line"></div>
          </div>

          {/* CASILLA REVERSO */}
          <div
            className={`dni-dropzone ${activeSlot.reverso ? 'has-image' : ''} ${
              focusedSide === 'reverso' ? 'active-target' : ''
            } ${dragHoverSide === 'reverso' ? 'drag-active' : ''} ${
              isReversoRotating ? 'is-rotating-focus' : ''
            } ${isReversoCollapsed ? 'is-collapsed-by-rotate' : ''}`}
            tabIndex={0}
            onClick={() => {
              setFocusedSide('reverso');
              if (isReversoCollapsed) {
                closeRotatePanel();
              }
            }}
            onDragOver={(e) => {
              e.preventDefault();
              e.stopPropagation();
              e.dataTransfer.dropEffect = 'copy';
              if (dragHoverSide !== 'reverso') setDragHoverSide('reverso');
            }}
            onDragEnter={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setDragHoverSide('reverso');
            }}
            onDragLeave={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setDragHoverSide(null);
            }}
            onDrop={async (e) => {
              e.preventDefault();
              e.stopPropagation();
              setDragHoverSide(null);
              const b64 = await extractBase64FromDataTransfer(e.dataTransfer);
              if (b64) {
                await processImagePayload(b64, 'reverso');
              }
            }}
          >
            <div className="dropzone-header">
              <div className="dropzone-title">
                <span className="side-badge back">2</span>
                <strong>REVERSO (POSTERIOR)</strong>
                {isReversoCollapsed && (
                  <span className="collapsed-restore-pill">Clic para mostrar</span>
                )}
              </div>
              <div className="dropzone-actions">
                {reversoSrc && (
                  <>
                    <button
                      type="button"
                      className="action-btn"
                      title="Ver en grande / Pantalla Completa"
                      onClick={(e) => {
                        e.stopPropagation();
                        e.currentTarget.blur();
                        setZoomImage({
                          url: reversoSrc,
                          title: `Reverso • Cupo #${padNum(activeSlotId)}${activeSlot.label ? ` (${activeSlot.label})` : ''}`,
                          rotation: activeSlot.reversoRotation || 0,
                          side: 'reverso'
                        });
                      }}
                    >
                      <ZoomIn size={14} strokeWidth={2} />
                    </button>
                    <button
                      type="button"
                      className="action-btn"
                      title="Recortar y auto-encuadrar bordes"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenCrop('reverso');
                      }}
                    >
                      <Crop size={14} strokeWidth={2} />
                    </button>
                    <div className="zoom-pill-group" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        className="zoom-btn"
                        title="Reducir tamaño imagen"
                        onClick={() =>
                          setPreviewZoom((z) =>
                            Math.max(MIN_PREVIEW_ZOOM, Number((z - 0.05).toFixed(2)))
                          )
                        }
                      >
                        −
                      </button>
                      <span
                        className="zoom-value"
                        title="Clic para reiniciar tamaño (100%)"
                        onClick={() => setPreviewZoom(DEFAULT_PREVIEW_ZOOM)}
                      >
                        {Math.round(previewZoom * 100)}%
                      </span>
                      <button
                        type="button"
                        className="zoom-btn"
                        title="Agrandar imagen para ocupar más fondo"
                        onClick={() =>
                          setPreviewZoom((z) =>
                            Math.min(MAX_PREVIEW_ZOOM, Number((z + 0.05).toFixed(2)))
                          )
                        }
                      >
                        +
                      </button>
                    </div>
                  </>
                )}
                <button
                  type="button"
                  className="action-btn"
                  title="Rotar 90° izquierda"
                  onClick={(e) => {
                    e.stopPropagation();
                    rotateSide('reverso', 270);
                  }}
                >
                  ↺
                </button>
                <button
                  type="button"
                  className="action-btn"
                  title="Rotar 90° derecha"
                  onClick={(e) => {
                    e.stopPropagation();
                    rotateSide('reverso', 90);
                  }}
                >
                  ↻
                </button>
                <button
                  type="button"
                  className={`action-btn btn-rotate-360 ${isReversoRotating ? 'active' : ''} ${(activeSlot.reversoRotation || 0) !== 0 ? 'rotated' : ''}`}
                  title="Rotar 360° a gusto (ajuste fino de inclinación y volteo)"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (!reversoSrc) return;
                    toggleRotatePanel('reverso');
                  }}
                >
                  <span className="btn-label-360">360°</span>
                  {(activeSlot.reversoRotation || 0) !== 0 && (
                    <span className="rotation-pill-badge">{Math.round(toDisplayAngle(activeSlot.reversoRotation || 0))}°</span>
                  )}
                </button>
                <button
                  type="button"
                  className="action-btn danger"
                  title="Eliminar reverso"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (isReversoRotating) closeRotatePanel();
                    clearSide('reverso');
                  }}
                >
                  &times;
                </button>
              </div>
            </div>

            {/* PANEL DE ROTACIÓN Y NIVELACIÓN 360° */}
            {isReversoRotating && renderRotate360Panel('reverso')}

            {reversoSrc ? (
              <div
                className="dropzone-preview"
                title="Haz clic para seleccionar el Reverso (Ctrl+V para pegar) o usa Ctrl+Rueda para zoom. Usa la lupa para ver en grande."
                onWheel={(e) => {
                  if (e.ctrlKey || e.altKey) {
                    e.preventDefault();
                    if (e.deltaY < 0) {
                      setPreviewZoom((z) =>
                        Math.min(MAX_PREVIEW_ZOOM, Number((z + 0.05).toFixed(2)))
                      );
                    } else {
                      setPreviewZoom((z) =>
                        Math.max(MIN_PREVIEW_ZOOM, Number((z - 0.05).toFixed(2)))
                      );
                    }
                  }
                }}
              >
                {/* Guías de alineación horizontal */}
                {isReversoRotating && showAlignmentGuide && (
                  <div className="alignment-guide-overlay">
                    <div className="guide-line guide-horizontal-center"></div>
                    <div className="guide-line guide-horizontal-top"></div>
                    <div className="guide-line guide-horizontal-bottom"></div>
                    <div className="guide-line guide-vertical-center"></div>
                    <span className="guide-hint">Nivela el DNI alineando sus bordes con las líneas</span>
                  </div>
                )}

                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={reversoSrc}
                  alt="Reverso"
                  className={isDraggingSlider ? 'slider-dragging' : ''}
                  style={{
                    transform: `rotate(${activeSlot.reversoRotation || 0}deg) scale(${previewZoom})`
                  }}
                />
              </div>
            ) : (
              <div className="dropzone-placeholder">
                <div className="placeholder-icon">
                  <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                    <path d="M16 16v1a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h1" />
                    <rect x="8" y="3" width="12" height="14" rx="2" />
                    <path d="M12 8v4" />
                    <path d="M10 10h4" />
                  </svg>
                </div>
                <div className="placeholder-text">
                  <span className="placeholder-main">
                    Haz clic o pega el <strong>Reverso</strong> aquí
                  </span>
                  <span className="placeholder-sub">
                    Copia en WhatsApp Web &rarr; presiona <kbd>Ctrl + V</kbd>
                  </span>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
