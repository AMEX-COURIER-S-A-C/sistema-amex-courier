'use client';

import React from 'react';
import { CheckCircle2, AlertCircle, Info, AlertTriangle, X } from 'lucide-react';
import { ToastItem, ToastVariant, dismissToast } from '@/lib/toast';

interface ToastContainerProps {
  toasts: ToastItem[];
}

const VARIANT_CONFIG: Record<
  ToastVariant,
  {
    icon: React.ComponentType<{ size?: number; strokeWidth?: number }>;
    accentColor: string;
    borderColor: string;
    iconBg: string;
    iconColor: string;
  }
> = {
  success: {
    icon: CheckCircle2,
    accentColor: '#10b981',
    borderColor: 'rgba(16, 185, 129, 0.36)',
    iconBg: 'rgba(16, 185, 129, 0.16)',
    iconColor: '#34d399'
  },
  error: {
    icon: AlertCircle,
    accentColor: '#f43f5e',
    borderColor: 'rgba(244, 63, 94, 0.4)',
    iconBg: 'rgba(244, 63, 94, 0.16)',
    iconColor: '#fb7185'
  },
  info: {
    icon: Info,
    accentColor: '#38bdf8',
    borderColor: 'rgba(56, 189, 248, 0.36)',
    iconBg: 'rgba(56, 189, 248, 0.15)',
    iconColor: '#7dd3fc'
  },
  warning: {
    icon: AlertTriangle,
    accentColor: '#f59e0b',
    borderColor: 'rgba(245, 158, 11, 0.4)',
    iconBg: 'rgba(245, 158, 11, 0.16)',
    iconColor: '#fbbf24'
  }
};

export default function ToastContainer({ toasts }: ToastContainerProps) {
  if (toasts.length === 0) return null;

  return (
    <div className="amex-toast-stack" aria-live="polite" aria-atomic="true">
      {toasts.map(toast => {
        const config = VARIANT_CONFIG[toast.variant] || VARIANT_CONFIG.info;
        const IconComponent = config.icon;

        return (
          <div
            key={toast.id}
            className="amex-toast-card"
            style={
              {
                '--toast-accent': config.accentColor,
                '--toast-border': config.borderColor,
                '--toast-icon-bg': config.iconBg,
                '--toast-icon-color': config.iconColor,
              } as React.CSSProperties
            }
          >
            <div className="amex-toast-accent" aria-hidden="true" />

            <div className="amex-toast-icon" aria-hidden="true">
              <IconComponent size={17} strokeWidth={2.2} />
            </div>

            <div className="amex-toast-content">
              <div className="amex-toast-title">{toast.title}</div>

              {toast.description && (
                <div className="amex-toast-desc">{toast.description}</div>
              )}

              {toast.action && (
                <button
                  type="button"
                  onClick={toast.action.onClick}
                  className="amex-toast-action"
                >
                  {toast.action.label}
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => dismissToast(toast.id)}
              title="Cerrar notificación"
              aria-label="Cerrar notificación"
              className="amex-toast-close"
            >
              <X size={15} strokeWidth={2.2} />
            </button>

            {toast.duration > 0 && (
              <div
                className="amex-toast-progress"
                aria-hidden="true"
                style={{ animationDuration: `${toast.duration}ms` }}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}
