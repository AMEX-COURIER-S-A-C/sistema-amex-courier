'use client';

import React from 'react';
import { Clock, LogIn, X } from 'lucide-react';
import { SESSION_DURATION_HOURS } from '@/lib/auth/constants';

interface SessionExpiryBannerProps {
  visible: boolean;
  remainingMinutes: number;
  onDismiss: () => void;
  onReloginNow: () => void;
}

/**
 * Aviso preventivo 15 minutos antes de cumplirse la jornada de 12 horas.
 * No bloquea el trabajo en curso y permite reingresar cuando el colaborador lo decida
 * regresando automáticamente al mismo módulo (`next=...`).
 */
export default function SessionExpiryBanner({
  visible,
  remainingMinutes,
  onDismiss,
  onReloginNow,
}: SessionExpiryBannerProps) {
  if (!visible || remainingMinutes <= 0) return null;

  const isUrgent = remainingMinutes <= 3;

  return (
    <div
      role="status"
      aria-live="polite"
      style={{
        position: 'fixed',
        top: '50px',
        left: '50%',
        transform: 'translateX(-50%)',
        zIndex: 9500,
        maxWidth: 'min(94vw, 660px)',
        width: 'max-content',
        background: isUrgent ? '#fef2f2' : '#fffbeb',
        border: isUrgent ? '1px solid #fecaca' : '1px solid #fde68a',
        borderRadius: '8px',
        padding: '10px 14px',
        boxShadow: '0 8px 24px -6px rgba(15, 23, 42, 0.16)',
        display: 'flex',
        alignItems: 'center',
        gap: '12px',
        color: isUrgent ? '#991b1b' : '#92400e',
      }}
    >
      <div
        aria-hidden="true"
        style={{
          width: '34px',
          height: '34px',
          borderRadius: '6px',
          background: isUrgent ? '#fee2e2' : '#fef3c7',
          border: isUrgent ? '1px solid #fecaca' : '1px solid #fde68a',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: isUrgent ? '#b91c1c' : '#b45309',
          flexShrink: 0,
        }}
      >
        <Clock size={17} />
      </div>

      <div style={{ flex: 1, minWidth: 0, lineHeight: 1.35 }}>
        <div style={{ fontSize: '0.82rem', fontWeight: 700, color: '#0f172a' }}>
          Tu sesión de {SESSION_DURATION_HOURS} h cierra en{' '}
          <span style={{ color: isUrgent ? '#b91c1c' : '#b45309' }}>
            {remainingMinutes} {remainingMinutes === 1 ? 'minuto' : 'minutos'}
          </span>
        </div>
        <div style={{ fontSize: '0.73rem', color: '#475569', marginTop: '1px' }}>
          Guarda formularios abiertos. Tus DNIs en Matriz DNI permanecen guardados en esta PC.
        </div>
      </div>

      <button
        type="button"
        onClick={onReloginNow}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '6px',
          padding: '7px 11px',
          borderRadius: '6px',
          border: 'none',
          background: isUrgent ? '#b91c1c' : '#b45309',
          color: '#ffffff',
          fontWeight: 600,
          fontSize: '0.75rem',
          cursor: 'pointer',
          whiteSpace: 'nowrap',
          flexShrink: 0,
        }}
        title="Cerrar sesión ahora para iniciar una nueva jornada de 12 horas en este mismo módulo"
      >
        <LogIn size={13} />
        <span>Renovar ahora</span>
      </button>

      {!isUrgent && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Ocultar aviso temporalmente"
          title="Ocultar (volverá a avisar en los últimos 3 minutos)"
          style={{
            background: 'transparent',
            border: 'none',
            color: '#94a3b8',
            cursor: 'pointer',
            padding: '4px',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            borderRadius: '6px',
            flexShrink: 0,
          }}
        >
          <X size={15} />
        </button>
      )}
    </div>
  );
}
