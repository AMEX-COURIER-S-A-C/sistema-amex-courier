'use client';

import React, { useEffect, useRef, useCallback, useState } from 'react';
import {
  AlertTriangle,
  AlertCircle,
  CheckCircle2,
  Info,
  HelpCircle,
  X
} from 'lucide-react';
import { DialogItem, DialogVariant } from '@/lib/dialog';

interface GlobalDialogModalProps {
  dialog: DialogItem | null;
}

const VARIANT_ICONS: Record<DialogVariant, React.ComponentType<{ size?: number; strokeWidth?: number }>> = {
  danger: AlertTriangle,
  warning: AlertCircle,
  success: CheckCircle2,
  info: Info,
  default: HelpCircle
};

const VARIANT_DEFAULT_TITLES: Record<DialogVariant, string> = {
  danger: 'Confirmar eliminación',
  warning: 'Advertencia',
  success: 'Operación exitosa',
  info: 'Información del sistema',
  default: 'Confirmación'
};

export default function GlobalDialogModal({ dialog }: GlobalDialogModalProps) {
  const cancelBtnRef = useRef<HTMLButtonElement | null>(null);
  const confirmBtnRef = useRef<HTMLButtonElement | null>(null);
  const promptInputRef = useRef<HTMLInputElement | null>(null);
  const [promptValue, setPromptValue] = useState('');

  useEffect(() => {
    if (dialog && dialog.type === 'prompt') {
      const nextVal = dialog.defaultValue || '';
      const timer = setTimeout(() => setPromptValue(nextVal), 0);
      return () => clearTimeout(timer);
    }
  }, [dialog]);

  const handleConfirm = useCallback(() => {
    if (!dialog) return;
    if (dialog.type === 'confirm') {
      dialog.resolve(true);
    } else if (dialog.type === 'prompt') {
      dialog.resolve(promptValue);
    } else {
      dialog.resolve();
    }
  }, [dialog, promptValue]);

  const handleCancel = useCallback(() => {
    if (!dialog) return;
    if (dialog.type === 'confirm') {
      dialog.resolve(false);
    } else if (dialog.type === 'prompt') {
      dialog.resolve(null);
    } else {
      dialog.resolve();
    }
  }, [dialog]);

  useEffect(() => {
    if (!dialog) return;

    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const timer = setTimeout(() => {
      if (dialog.type === 'prompt') {
        promptInputRef.current?.focus();
        promptInputRef.current?.select();
      } else if (dialog.type === 'confirm' && dialog.safeFocusCancel) {
        cancelBtnRef.current?.focus();
      } else {
        confirmBtnRef.current?.focus();
      }
    }, 35);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        handleCancel();
      }
    };

    document.addEventListener('keydown', onKeyDown);

    return () => {
      clearTimeout(timer);
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = originalOverflow;
    };
  }, [dialog, handleCancel]);

  if (!dialog) return null;

  const variant: DialogVariant = dialog.variant || 'default';
  const IconComponent = VARIANT_ICONS[variant] || VARIANT_ICONS.default;
  const displayTitle = dialog.title || VARIANT_DEFAULT_TITLES[variant] || 'Confirmación';

  return (
    <div
      className="amex-dialog-backdrop"
      onClick={e => {
        if (e.target === e.currentTarget) {
          handleCancel();
        }
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="global-dialog-title"
      aria-describedby="global-dialog-message"
    >
      <div
        className={`amex-dialog-card amex-dialog-card--${variant}`}
        onClick={e => e.stopPropagation()}
      >
        <div className="amex-dialog-rim" aria-hidden="true" />

        <button
          type="button"
          onClick={handleCancel}
          className="amex-dialog-close"
          aria-label="Cerrar diálogo"
          title="Cerrar (Esc)"
        >
          <X size={16} strokeWidth={2.2} />
        </button>

        <div className="amex-dialog-body">
          <div className={`amex-dialog-icon amex-dialog-icon--${variant}`} aria-hidden="true">
            <IconComponent size={26} strokeWidth={2.1} />
          </div>

          <h3 id="global-dialog-title" className="amex-dialog-title">
            {displayTitle}
          </h3>

          <div id="global-dialog-message" className="amex-dialog-message">
            {dialog.message}
          </div>

          {dialog.type === 'prompt' && (
            <input
              ref={promptInputRef}
              type="text"
              value={promptValue}
              onChange={e => setPromptValue(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleConfirm();
                }
              }}
              placeholder={dialog.placeholder}
              className="amex-dialog-input"
            />
          )}
        </div>

        <div className="amex-dialog-footer">
          {dialog.type === 'confirm' || dialog.type === 'prompt' ? (
            <>
              <button
                ref={cancelBtnRef}
                type="button"
                onClick={handleCancel}
                className="amex-dialog-btn amex-dialog-btn--cancel"
              >
                {dialog.cancelText}
              </button>
              <button
                ref={confirmBtnRef}
                type="button"
                onClick={handleConfirm}
                className={`amex-dialog-btn amex-dialog-btn--${variant}`}
              >
                {dialog.confirmText}
              </button>
            </>
          ) : (
            <button
              ref={confirmBtnRef}
              type="button"
              onClick={handleConfirm}
              className={`amex-dialog-btn amex-dialog-btn--${variant}`}
            >
              {dialog.confirmText}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
