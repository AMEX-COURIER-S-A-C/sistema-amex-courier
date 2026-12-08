'use client';

import React from 'react';
import { X } from 'lucide-react';
import { useMobileOverlayLock } from '@/lib/ui/useMobileOverlayLock';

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
  /** En móvil (<= 768px): 'fullscreen' (predeterminado) ocupa 100dvh opaco sin blur; 'dialog' mantiene tarjeta centrada. */
  mobileBehavior?: 'fullscreen' | 'dialog';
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
  mobileBehavior = 'fullscreen',
  showCloseButton = true,
  className = '',
  preventBackdropClose = false
}: ModalProps) {
  useMobileOverlayLock(isOpen, {
    onEscape: onClose,
    preventEscape: preventBackdropClose,
  });

  if (!isOpen) return null;

  const iconToneClass =
    iconTone === 'emerald'
      ? 'amex-modal-icon-badge--emerald'
      : iconTone === 'amber'
        ? 'amex-modal-icon-badge--amber'
        : iconTone === 'danger'
          ? 'amex-modal-icon-badge--danger'
          : '';

  const mobileBackdropClass =
    mobileBehavior === 'fullscreen' ? 'amex-modal-backdrop--mobile-full' : '';
  const mobileCardClass =
    mobileBehavior === 'fullscreen' ? 'amex-modal-card--mobile-full' : '';

  return (
    <div
      className={`amex-modal-backdrop ${mobileBackdropClass}`.trim()}
      onClick={e => {
        if (e.target === e.currentTarget && !preventBackdropClose) {
          onClose();
        }
      }}
      role="dialog"
      aria-modal="true"
    >
      <div
        className={`amex-modal-card amex-modal-card--${tone} amex-modal-size-${maxWidth} ${mobileCardClass} ${className}`.trim()}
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
