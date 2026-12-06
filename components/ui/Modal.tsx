'use client';

import React, { useEffect, useCallback } from 'react';
import { X } from 'lucide-react';

export interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title?: React.ReactNode;
  subtitle?: string;
  icon?: React.ReactNode;
  iconTone?: 'info' | 'emerald' | 'amber' | 'danger';
  tone?: 'light' | 'dark';
  children: React.ReactNode;
  footer?: React.ReactNode;
  maxWidth?: 'sm' | 'md' | 'lg' | 'xl' | '2xl' | '3xl' | '4xl' | 'full';
  showCloseButton?: boolean;
  className?: string;
  preventBackdropClose?: boolean;
}

export default function Modal({
  isOpen,
  onClose,
  title,
  subtitle,
  icon,
  iconTone = 'info',
  tone = 'light',
  children,
  footer,
  maxWidth = 'lg',
  showCloseButton = true,
  className = '',
  preventBackdropClose = false
}: ModalProps) {
  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !preventBackdropClose) {
        onClose();
      }
    },
    [onClose, preventBackdropClose]
  );

  useEffect(() => {
    if (!isOpen) return;

    document.addEventListener('keydown', handleKeyDown);
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = originalOverflow;
    };
  }, [isOpen, handleKeyDown]);

  if (!isOpen) return null;

  const iconToneClass =
    iconTone === 'emerald'
      ? 'amex-modal-icon-badge--emerald'
      : iconTone === 'amber'
        ? 'amex-modal-icon-badge--amber'
        : iconTone === 'danger'
          ? 'amex-modal-icon-badge--danger'
          : '';

  return (
    <div
      className="amex-modal-backdrop"
      onClick={e => {
        if (e.target === e.currentTarget && !preventBackdropClose) {
          onClose();
        }
      }}
      role="dialog"
      aria-modal="true"
    >
      <div
        className={`amex-modal-card amex-modal-card--${tone} amex-modal-size-${maxWidth} ${className}`.trim()}
        style={{ position: 'relative' }}
        onClick={e => e.stopPropagation()}
      >
        {title ? (
          <div className="amex-modal-header">
            <div className="amex-modal-header-left">
              {icon && (
                <div className={`amex-modal-icon-badge ${iconToneClass}`.trim()} aria-hidden="true">
                  {icon}
                </div>
              )}
              <div style={{ minWidth: 0 }}>
                {typeof title === 'string' ? (
                  <h3 className="amex-modal-title">{title}</h3>
                ) : (
                  title
                )}
                {subtitle && <p className="amex-modal-subtitle">{subtitle}</p>}
              </div>
            </div>

            {showCloseButton && (
              <button
                type="button"
                onClick={onClose}
                className="amex-modal-close"
                aria-label="Cerrar modal"
                title="Cerrar (Esc)"
              >
                <X size={18} strokeWidth={2.2} />
              </button>
            )}
          </div>
        ) : (
          showCloseButton && (
            <button
              type="button"
              onClick={onClose}
              className="amex-modal-close amex-modal-close--floating"
              aria-label="Cerrar modal"
              title="Cerrar (Esc)"
            >
              <X size={18} strokeWidth={2.2} />
            </button>
          )
        )}

        <div className="amex-modal-body">{children}</div>

        {footer && <div className="amex-modal-footer">{footer}</div>}
      </div>
    </div>
  );
}
