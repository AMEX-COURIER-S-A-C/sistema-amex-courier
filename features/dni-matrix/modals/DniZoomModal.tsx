import React from 'react';
import { ZoomIn, RotateCw } from 'lucide-react';
import { ZoomImageState } from '../types';

interface DniZoomModalProps {
  zoomImage: ZoomImageState | null;
  onClose: () => void;
  onRotate?: (degrees: number) => void;
  onSetRotation?: (degrees: number) => void;
}

export function DniZoomModal({ zoomImage, onClose, onRotate, onSetRotation }: DniZoomModalProps) {
  if (!zoomImage) return null;

  const currentRot = zoomImage.rotation || 0;
  const displayDeg = currentRot > 180 ? currentRot - 360 : currentRot;

  return (
    <div
      className="dni-modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={zoomImage.title || 'Vista ampliada de DNI'}
      onClick={onClose}
      style={{ zIndex: 1500 }}
    >
      <div
        className="zoom-lightbox-card dni-zoom-card"
        onClick={(e) => e.stopPropagation()}
        style={{
          maxWidth: '94vw',
          maxHeight: '94vh',
          width: '880px',
          background: 'var(--amex-surface, #ffffff)',
          border: '1px solid var(--amex-border-strong, #cbd2df)',
          borderRadius: '10px',
          padding: '16px',
          display: 'flex',
          flexDirection: 'column',
          boxShadow: '0 20px 48px -12px rgba(15, 23, 42, 0.28)',
          color: 'var(--amex-ink, #0f172a)'
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px', flexWrap: 'wrap', gap: '8px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <ZoomIn size={18} style={{ color: 'var(--amex-brand, #1e40af)' }} />
            <h3 style={{ fontSize: '0.95rem', color: 'var(--amex-ink, #0f172a)', margin: 0, fontWeight: 700 }}>{zoomImage.title}</h3>
            <span
              style={{
                fontFamily: 'var(--amex-font-mono, monospace)',
                fontSize: '0.75rem',
                padding: '2px 8px',
                borderRadius: '4px',
                background: currentRot !== 0 ? 'var(--amex-brand-subtle, #dbeafe)' : 'var(--amex-surface-subtle, #f1f5f9)',
                color: currentRot !== 0 ? 'var(--amex-brand, #1e40af)' : 'var(--amex-ink-secondary, #475569)',
                fontWeight: 700,
                border: currentRot !== 0 ? '1px solid var(--amex-brand-border, #93c5fd)' : '1px solid var(--amex-border-strong, #cbd2df)'
              }}
            >
              Rotación: {Math.round(displayDeg)}°
            </span>
          </div>

          {/* BARRA DE HERRAMIENTAS DE ROTACIÓN RÁPIDA EN EL ZOOM */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            {onRotate && (
              <>
                <button
                  type="button"
                  onClick={() => onRotate(-90)}
                  className="action-btn"
                  title="Girar 90° a la izquierda"
                  style={{ width: '32px', height: '28px', fontSize: '0.9rem' }}
                >
                  ↺
                </button>
                <button
                  type="button"
                  onClick={() => onRotate(-1)}
                  className="action-btn"
                  title="Ajuste fino -1°"
                  style={{ width: '32px', height: '28px', fontSize: '0.75rem', fontWeight: 700 }}
                >
                  −1°
                </button>
                <button
                  type="button"
                  onClick={() => onRotate(1)}
                  className="action-btn"
                  title="Ajuste fino +1°"
                  style={{ width: '32px', height: '28px', fontSize: '0.75rem', fontWeight: 700 }}
                >
                  +1°
                </button>
                <button
                  type="button"
                  onClick={() => onRotate(90)}
                  className="action-btn"
                  title="Girar 90° a la derecha"
                  style={{ width: '32px', height: '28px', fontSize: '0.9rem' }}
                >
                  ↻
                </button>
                <button
                  type="button"
                  onClick={() => onRotate(180)}
                  className="action-btn"
                  title="Voltear 180° (de cabeza)"
                  style={{ width: 'auto', padding: '0 8px', height: '28px', fontSize: '0.75rem', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                >
                  <RotateCw size={12} />
                  <span>180°</span>
                </button>
              </>
            )}
            {onSetRotation && (
              <button
                type="button"
                onClick={() => onSetRotation(0)}
                className="action-btn"
                title="Restablecer a 0°"
                disabled={currentRot === 0}
                style={{ width: 'auto', padding: '0 8px', height: '28px', fontSize: '0.75rem', fontWeight: 600, opacity: currentRot === 0 ? 0.45 : 1 }}
              >
                0° Reset
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="dni-modal-close-btn"
              title="Cerrar"
            >
              &times;
            </button>
          </div>
        </div>

        <div
          style={{
            flex: 1,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            overflow: 'hidden',
            minHeight: '380px',
            maxHeight: '76vh',
            background: 'var(--amex-surface-subtle, #e9edf2)',
            border: '1px solid var(--amex-border-strong, #cbd2df)',
            borderRadius: '6px',
            position: 'relative'
          }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={zoomImage.url}
            alt="DNI Zoom"
            style={{
              maxWidth: '100%',
              maxHeight: '75vh',
              objectFit: 'contain',
              transform: `rotate(${zoomImage.rotation || 0}deg)`,
              transition: 'transform 0.2s ease',
              borderRadius: '4px'
            }}
          />
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '10px', fontSize: '0.74rem', color: 'var(--amex-ink-secondary, #475569)' }}>
          <span>Puedes rotar y nivelar la imagen con los botones superiores antes de exportar.</span>
          <span>Presiona Esc o haz clic fuera para cerrar.</span>
        </div>
      </div>
    </div>
  );
}
