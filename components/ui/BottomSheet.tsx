'use client';

import React from 'react';
import { X } from 'lucide-react';
import { useMobileOverlayLock } from '@/lib/ui/useMobileOverlayLock';

export interface BottomSheetProps {
  isOpen: boolean;
  onClose: () => void;
  title?: React.ReactNode;
  subtitle?: string;
  tone?: 'light' | 'dark';
  children: React.ReactNode;
  footer?: React.ReactNode;
  className?: string;
  preventBackdropClose?: boolean;
}

/**
 * Hoja inferior táctil para acciones rápidas, selectores y filtros en móvil.
 * Usa `useMobileOverlayLock` y scrim sólido sin `backdrop-filter` para evitar bugs en iOS WKWebView.
 */
export default function BottomSheet({
  isOpen,
  onClose,
  title,
  subtitle,
  tone = 'light',
  children,
  footer,
  className = '',
  preventBackdropClose = false,
}: BottomSheetProps) {
  useMobileOverlayLock(isOpen, {
    onEscape: onClose,
    preventEscape: preventBackdropClose,
  });

  if (!isOpen) return null;

  return (
    <div
      className="amex-sheet-backdrop"
      role="dialog"
      aria-modal="true"
      onClick={(e) => {
        if (e.target === e.currentTarget && !preventBackdropClose) {
          onClose();
        }
      }}
    >
      <div
        className={`amex-sheet-panel amex-sheet-panel--${tone} ${className}`.trim()}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="amex-sheet-handle-wrap" aria-hidden="true">
          <span className="amex-sheet-handle" />
        </div>

        {(title || subtitle) && (
          <div className="amex-sheet-header">
            <div style={{ minWidth: 0 }}>
              {typeof title === 'string' ? (
                <h3 className="amex-sheet-title">{title}</h3>
              ) : (
                title
              )}
              {subtitle && <p className="amex-sheet-subtitle">{subtitle}</p>}
            </div>
            <button
              type="button"
              onClick={onClose}
              className="amex-sheet-close"
              aria-label="Cerrar panel"
            >
              <X size={18} strokeWidth={2.2} />
            </button>
          </div>
        )}

        <div className="amex-sheet-body">{children}</div>

        {footer && <div className="amex-sheet-footer">{footer}</div>}
      </div>
    </div>
  );
}
