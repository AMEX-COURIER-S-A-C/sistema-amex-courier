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
        background: isUrgent
          ? 'linear-gradient(135deg, rgba(127, 29, 29, 0.96), rgba(69, 10, 10, 0.96))'
          : 'linear-gradient(135deg, rgba(15, 23, 42, 0.96), rgba(30, 41, 59, 0.96))',
        border: isUrgent
          ? '1px solid rgba(248, 113, 113, 0.55)'
          : '1px solid rgba(251, 191, 36, 0.48)',
        borderRadius: '14px',
        padding: '10px 14px',
        boxShadow: '0 16px 40px rgba(0, 0, 0, 0.45)',
        backdropFilter: 'blur(12px)',
        display: 'flex',
        alignItems: 'center',
        gap: '12px',
        color: '#f8fafc',
      }}
    >
      <div
        aria-hidden="true"
        style={{
          width: '34px',
          height: '34px',
          borderRadius: '10px',
          background: isUrgent ? 'rgba(239, 68, 68, 0.22)' : 'rgba(245, 158, 11, 0.18)',
          border: isUrgent
            ? '1px solid rgba(248, 113, 113, 0.45)'
            : '1px solid rgba(251, 191, 36, 0.4)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: isUrgent ? '#fca5a5' : '#fbbf24',
          flexShrink: 0,
        }}
      >
        <Clock size={17} />
      </div>

      <div style={{ flex: 1, minWidth: 0, lineHeight: 1.35 }}>
        <div style={{ fontSize: '0.82rem', fontWeight: 700, color: '#ffffff' }}>
          Tu sesión de {SESSION_DURATION_HOURS} h cierra en{' '}
          <span style={{ color: isUrgent ? '#fca5a5' : '#fcd34d' }}>
            {remainingMinutes} {remainingMinutes === 1 ? 'minuto' : 'minutos'}
          </span>
        </div>
        <div style={{ fontSize: '0.73rem', color: '#cbd5e1', marginTop: '1px' }}>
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
          borderRadius: '8px',
          border: 'none',
          background: isUrgent ? '#ef4444' : '#f59e0b',
          color: isUrgent ? '#ffffff' : '#0f172a',
          fontWeight: 700,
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
