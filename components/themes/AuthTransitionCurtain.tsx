'use client';

import React from 'react';
import { getLoginThemeTokens, type LoginThemeTokens } from '@/lib/themes/seasonalConfig';
import { WinterSnowBackdrop } from '@/components/themes/WinterSnowBackdrop';

export interface AuthTransitionCurtainProps {
  variant: 'entering' | 'leaving';
  theme?: LoginThemeTokens;
}

export function AuthTransitionCurtain({
  variant,
  theme = getLoginThemeTokens(),
}: AuthTransitionCurtainProps) {
  const isLeaving = variant === 'leaving';

  return (
    <div
      role="status"
      aria-live="polite"
      style={{
        position: isLeaving ? 'fixed' : 'relative',
        inset: isLeaving ? 0 : undefined,
        zIndex: isLeaving ? 99999 : undefined,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        minHeight: '100dvh',
        width: '100%',
        background: isLeaving ? theme.curtainOverlayBackground : theme.pageBackground,
        color: '#f8fafc',
        fontFamily: "'Inter', system-ui, -apple-system, sans-serif",
        padding: 24,
        overflow: 'hidden',
      }}
    >
      {theme.isChristmas && (
        <WinterSnowBackdrop mode="curtain" enableSantaFlight={false} showToggle={false} />
      )}

      <style>{`
        @keyframes amexCurtainCardIn {
          from { opacity: 0; transform: scale(0.97) translateY(6px); }
          to { opacity: 1; transform: scale(1) translateY(0); }
        }
        @keyframes amexCurtainProgressSlide {
          0% { transform: translateX(-100%); }
          100% { transform: translateX(250%); }
        }
        @media (prefers-reduced-motion: reduce) {
          .amex-curtain-card,
          .amex-curtain-progress {
            animation: none !important;
          }
        }
      `}</style>

      <div
        className="amex-curtain-card"
        style={{
          position: 'relative',
          zIndex: 2,
          padding: '28px 34px',
          borderRadius: 20,
          background: theme.cardBackground,
          border: theme.cardBorder,
          boxShadow: theme.cardShadow,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          maxWidth: 380,
          width: '100%',
          textAlign: 'center',
          animation: 'amexCurtainCardIn 0.22s cubic-bezier(0.16, 1, 0.3, 1) forwards',
        }}
      >
        <div
          style={{
            position: 'absolute',
            top: 0,
            left: 18,
            right: 18,
            height: 1,
            background: theme.cardTopHighlight,
            pointerEvents: 'none',
          }}
        />

        <div
          style={{
            padding: '12px 20px',
            borderRadius: 14,
            background: theme.logoBoxBackground,
            border: theme.logoBoxBorder,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            marginBottom: 18,
          }}
        >
          <img
            src="/images/logo-amex-clean.png"
            alt="AMEX Courier"
            style={{
              height: isLeaving ? 38 : 40,
              width: 'auto',
              objectFit: 'contain',
              filter: theme.logoDropShadow,
            }}
          />
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 9, marginBottom: 6 }}>
          {isLeaving ? (
            <i
              className="fa-solid fa-shield-halved"
              style={{ color: theme.logoutShieldColor, fontSize: 15 }}
            />
          ) : (
            <i
              className="fa-solid fa-circle-notch fa-spin"
              style={{ color: theme.spinnerColor, fontSize: 15 }}
            />
          )}
          <span
            style={{
              fontSize: 14.5,
              fontWeight: 800,
              letterSpacing: '-0.2px',
              color: '#f8fafc',
            }}
          >
            {isLeaving ? 'Cerrando sesión de forma segura' : 'Preparando estación de trabajo'}
          </span>
        </div>

        <p style={{ fontSize: 12, color: '#94a3b8', margin: '0 0 18px 0', lineHeight: 1.45 }}>
          {isLeaving
            ? 'Finalizando sesión encriptada y liberando estación de trabajo...'
            : 'Sincronizando credenciales y módulos operativos...'}
        </p>

        <div
          style={{
            width: '100%',
            height: 4,
            borderRadius: 999,
            background: 'rgba(255, 255, 255, 0.08)',
            overflow: 'hidden',
            position: 'relative',
          }}
        >
          <div
            className="amex-curtain-progress"
            style={{
              width: '45%',
              height: '100%',
              borderRadius: 999,
              background: theme.progressGradient,
              animation: `amexCurtainProgressSlide ${isLeaving ? '1s' : '1.15s'} cubic-bezier(0.4, 0, 0.2, 1) infinite`,
            }}
          />
        </div>
      </div>
    </div>
  );
}
