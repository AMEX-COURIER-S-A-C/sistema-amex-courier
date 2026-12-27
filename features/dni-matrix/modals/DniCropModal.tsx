import React, { useEffect, useRef, useState, useCallback } from 'react';
import { Crop, Sparkles, Maximize2, Check, X, RotateCcw } from 'lucide-react';
import { CropTargetState } from '../types';
import {
  CropRect,
  DNI_CARD_ASPECT_RATIO,
  clampCropRect,
  detectDocumentCropRect,
  renderRotatedImageToCanvas,
  applyCropToImage,
} from '@/lib/dni-matrix/image-crop';

interface DniCropModalProps {
  cropTarget: CropTargetState | null;
  onClose: () => void;
  onApply: (side: 'anverso' | 'reverso', croppedDataUrl: string) => Promise<void>;
}

type DragMode = 'move' | 'nw' | 'ne' | 'sw' | 'se' | null;

const INITIAL_RECT: CropRect = { x: 0.04, y: 0.04, width: 0.92, height: 0.92 };

export function DniCropModal({ cropTarget, onClose, onApply }: DniCropModalProps) {
  if (!cropTarget) return null;
  return (
    <DniCropModalContent
      key={`${cropTarget.side}-${cropTarget.url.slice(0, 64)}-${cropTarget.rotation}`}
      cropTarget={cropTarget}
      onClose={onClose}
      onApply={onApply}
    />
  );
}

function DniCropModalContent({
  cropTarget,
  onClose,
  onApply,
}: {
  cropTarget: CropTargetState;
  onClose: () => void;
  onApply: (side: 'anverso' | 'reverso', croppedDataUrl: string) => Promise<void>;
}) {
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [imgDims, setImgDims] = useState<{ width: number; height: number }>({ width: 1, height: 1 });
  const [cropRect, setCropRect] = useState<CropRect>(INITIAL_RECT);
  const [lockDniRatio, setLockDniRatio] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isApplying, setIsApplying] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const stageRef = useRef<HTMLDivElement>(null);
  const renderedCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const dragStateRef = useRef<{
    mode: DragMode;
    startX: number;
    startY: number;
    startRect: CropRect;
  }>({
    mode: null,
    startX: 0,
    startY: 0,
    startRect: INITIAL_RECT,
  });

  // Renderizar imagen rotada en un canvas de previsualización limpia al montar el modal
  useEffect(() => {
    let cancelled = false;

    renderRotatedImageToCanvas(cropTarget.url, cropTarget.rotation || 0, 1400)
      .then((canvas) => {
        if (cancelled) return;
        renderedCanvasRef.current = canvas;
        setImgDims({ width: canvas.width, height: canvas.height });
        setPreviewUrl(canvas.toDataURL('image/jpeg', 0.9));
      })
      .catch((err) => {
        if (cancelled) return;
        setErrorMsg(err instanceof Error ? err.message : 'No se pudo cargar la imagen.');
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
      if (renderedCanvasRef.current) {
        renderedCanvasRef.current.width = 0;
        renderedCanvasRef.current.height = 0;
        renderedCanvasRef.current = null;
      }
    };
  }, [cropTarget.url, cropTarget.rotation]);

  const fitRectToDniRatio = useCallback(
    (base: CropRect): CropRect => {
      const imgAspect = imgDims.width / Math.max(1, imgDims.height);
      const targetNormRatio = DNI_CARD_ASPECT_RATIO / imgAspect;

      let width = base.width;
      let height = width / targetNormRatio;
      if (height > 0.96) {
        height = 0.96;
        width = height * targetNormRatio;
      }
      if (width > 0.96) {
        width = 0.96;
        height = width / targetNormRatio;
      }

      const cx = base.x + base.width / 2;
      const cy = base.y + base.height / 2;
      return clampCropRect({
        x: cx - width / 2,
        y: cy - height / 2,
        width,
        height,
      });
    },
    [imgDims.width, imgDims.height]
  );

  const handleAutoDetect = () => {
    if (!renderedCanvasRef.current) return;
    const detected = detectDocumentCropRect(renderedCanvasRef.current);
    setCropRect(lockDniRatio ? fitRectToDniRatio(detected) : detected);
  };

  const handleToggleDniRatio = () => {
    setLockDniRatio((prev) => {
      const next = !prev;
      if (next) {
        setCropRect((curr) => fitRectToDniRatio(curr));
      }
      return next;
    });
  };

  const startDrag = (mode: DragMode, clientX: number, clientY: number) => {
    dragStateRef.current = {
      mode,
      startX: clientX,
      startY: clientY,
      startRect: cropRect,
    };
  };

  useEffect(() => {
    if (!cropTarget) return;

    const handleMove = (clientX: number, clientY: number) => {
      const { mode, startX, startY, startRect } = dragStateRef.current;
      if (!mode || !stageRef.current) return;

      const bounds = stageRef.current.getBoundingClientRect();
      if (bounds.width <= 0 || bounds.height <= 0) return;

      const dx = (clientX - startX) / bounds.width;
      const dy = (clientY - startY) / bounds.height;
      const minSize = 0.1;

      if (mode === 'move') {
        const nextX = Math.min(1 - startRect.width, Math.max(0, startRect.x + dx));
        const nextY = Math.min(1 - startRect.height, Math.max(0, startRect.y + dy));
        setCropRect({ ...startRect, x: nextX, y: nextY });
        return;
      }

      let left = startRect.x;
      let top = startRect.y;
      let right = startRect.x + startRect.width;
      let bottom = startRect.y + startRect.height;

      if (mode === 'nw' || mode === 'sw') {
        left = Math.max(0, Math.min(right - minSize, left + dx));
      }
      if (mode === 'ne' || mode === 'se') {
        right = Math.min(1, Math.max(left + minSize, right + dx));
      }
      if (mode === 'nw' || mode === 'ne') {
        top = Math.max(0, Math.min(bottom - minSize, top + dy));
      }
      if (mode === 'sw' || mode === 'se') {
        bottom = Math.min(1, Math.max(top + minSize, bottom + dy));
      }

      let width = right - left;
      let height = bottom - top;

      if (lockDniRatio) {
        const imgAspect = imgDims.width / Math.max(1, imgDims.height);
        const targetNormRatio = DNI_CARD_ASPECT_RATIO / imgAspect;
        height = width / targetNormRatio;

        if (mode === 'nw' || mode === 'ne') {
          top = bottom - height;
          if (top < 0) {
            top = 0;
            height = bottom;
            width = height * targetNormRatio;
            if (mode === 'nw') left = right - width;
          }
        } else {
          if (top + height > 1) {
            height = 1 - top;
            width = height * targetNormRatio;
            if (mode === 'sw') left = right - width;
          }
        }
      }

      setCropRect(clampCropRect({ x: left, y: top, width, height }, minSize));
    };

    const onMouseMove = (e: MouseEvent) => handleMove(e.clientX, e.clientY);
    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length > 0) {
        handleMove(e.touches[0].clientX, e.touches[0].clientY);
      }
    };
    const onEnd = () => {
      dragStateRef.current.mode = null;
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onEnd);
    window.addEventListener('touchmove', onTouchMove, { passive: true });
    window.addEventListener('touchend', onEnd);

    return () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onEnd);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onEnd);
    };
  }, [cropTarget, lockDniRatio, imgDims.width, imgDims.height]);

  const handleConfirmCrop = async () => {
    if (!cropTarget || isApplying) return;
    try {
      setIsApplying(true);
      const croppedDataUrl = await applyCropToImage(
        cropTarget.url,
        cropTarget.rotation || 0,
        cropRect
      );
      await onApply(cropTarget.side, croppedDataUrl);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error al aplicar el recorte.');
    } finally {
      setIsApplying(false);
    }
  };

  if (!cropTarget) return null;

  return (
    <div
      className="dni-modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={`Recortar y encuadrar ${cropTarget.title}`}
      onClick={onClose}
      style={{ zIndex: 1550 }}
    >
      <div
        className="dni-crop-modal-card"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="dni-modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div className="dni-crop-header-icon">
              <Crop size={18} />
            </div>
            <div>
              <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 700, color: 'var(--amex-ink, #0f172a)' }}>
                Recortar y Encuadrar — {cropTarget.title}
              </h3>
              <p style={{ margin: 0, fontSize: '0.74rem', color: 'var(--amex-ink-secondary, #475569)' }}>
                Arrastra las esquinas o usa Auto-encuadrar para eliminar el fondo sobrante
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="dni-modal-close-btn"
            title="Cerrar (Esc)"
          >
            <X size={18} />
          </button>
        </div>

        <div className="dni-crop-toolbar">
          <button
            type="button"
            className="btn btn-primary dni-crop-tool-btn"
            onClick={handleAutoDetect}
            disabled={isLoading || isApplying}
            title="Detecta automáticamente los bordes del DNI eliminando el fondo"
          >
            <Sparkles size={14} />
            <span>Auto-encuadrar bordes</span>
          </button>

          <button
            type="button"
            className={`btn btn-secondary dni-crop-tool-btn ${lockDniRatio ? 'ratio-active' : ''}`}
            onClick={handleToggleDniRatio}
            disabled={isLoading || isApplying}
            title="Bloquea la proporción oficial del DNI (85.6 × 54 mm)"
          >
            <Maximize2 size={14} />
            <span>{lockDniRatio ? 'Proporción DNI: Activada' : 'Proporción DNI (1.59:1)'}</span>
          </button>

          <button
            type="button"
            className="btn btn-secondary dni-crop-tool-btn"
            onClick={() => {
              setLockDniRatio(false);
              setCropRect({ x: 0, y: 0, width: 1, height: 1 });
            }}
            disabled={isLoading || isApplying}
            title="Restablecer selección completa"
          >
            <RotateCcw size={14} />
            <span>Todo (100%)</span>
          </button>
        </div>

        <div className="dni-crop-body">
          {errorMsg && <div className="dni-crop-error">{errorMsg}</div>}

          {isLoading || !previewUrl ? (
            <div className="dni-crop-loading">
              <div className="spinner-sm" />
              <span>Preparando lienzo de recorte...</span>
            </div>
          ) : (
            <div className="dni-crop-stage-outer">
              <div className="dni-crop-stage" ref={stageRef}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={previewUrl}
                  alt="Vista de recorte"
                  draggable={false}
                  className="dni-crop-img"
                />

                {/* Máscara oscura exterior */}
                <div
                  className="dni-crop-selection"
                  style={{
                    left: `${cropRect.x * 100}%`,
                    top: `${cropRect.y * 100}%`,
                    width: `${cropRect.width * 100}%`,
                    height: `${cropRect.height * 100}%`,
                  }}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    startDrag('move', e.clientX, e.clientY);
                  }}
                  onTouchStart={(e) => {
                    if (e.touches.length > 0) {
                      startDrag('move', e.touches[0].clientX, e.touches[0].clientY);
                    }
                  }}
                >
                  <div className="dni-crop-grid-h1" />
                  <div className="dni-crop-grid-h2" />
                  <div className="dni-crop-grid-v1" />
                  <div className="dni-crop-grid-v2" />

                  {(['nw', 'ne', 'sw', 'se'] as const).map((corner) => (
                    <div
                      key={corner}
                      className={`dni-crop-handle handle-${corner}`}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        startDrag(corner, e.clientX, e.clientY);
                      }}
                      onTouchStart={(e) => {
                        e.stopPropagation();
                        if (e.touches.length > 0) {
                          startDrag(corner, e.touches[0].clientX, e.touches[0].clientY);
                        }
                      }}
                    />
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="dni-modal-footer">
          <span style={{ fontSize: '0.76rem', color: 'var(--amex-ink-secondary, #475569)', fontWeight: 600 }}>
            Selección: {Math.round(cropRect.width * 100)}% × {Math.round(cropRect.height * 100)}%
          </span>
          <div style={{ display: 'flex', gap: '8px' }}>
            <button type="button" onClick={onClose} className="btn btn-secondary" disabled={isApplying}>
              Cancelar
            </button>
            <button
              type="button"
              onClick={handleConfirmCrop}
              className="btn btn-success"
              disabled={isLoading || isApplying || !previewUrl}
            >
              <Check size={15} />
              <span>{isApplying ? 'Aplicando...' : 'Aplicar Recorte'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
