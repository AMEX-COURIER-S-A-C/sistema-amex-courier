'use client';

import AppIcon from '@/components/ui/AppIcon';
import { SistemaAmexLogo } from '@/components/ui/SistemaAmexLogo';
import React from 'react';
import { getLoginThemeTokens, type LoginThemeTokens } from '@/lib/themes/seasonalConfig';
import { WinterSnowBackdrop } from '@/components/themes/WinterSnowBackdrop';
import { useTheme } from '@/components/providers/ThemeProvider';

export interface AuthTransitionCurtainProps {
  variant: 'entering' | 'leaving';
  theme?: LoginThemeTokens;
}

export function AuthTransitionCurtain({
  variant,
  theme: propTheme,
}: AuthTransitionCurtainProps) {
  const { isDark } = useTheme();
  const theme = propTheme ?? getLoginThemeTokens(undefined, isDark ? 'dark' : 'light');
  const isLeaving = variant === 'leaving';
  const isCorporate = !theme.isChristmas;
  const useLightLogo = isCorporate && !isDark;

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
        color: useLightLogo ? '#0f172a' : '#f5f7fa',
        fontFamily: "var(--amex-font-sans, 'Inter', system-ui, sans-serif)",
        padding: 24,
        overflow: 'hidden',
      }}
    >
      {theme.isChristmas && (
        <WinterSnowBackdrop mode="curtain" enableSantaFlight={false} showToggle={false} />
      )}

      <style>{`
        @keyframes amexCurtainCardIn {
          from { opacity: 0; transform: translateY(4px); }
          to { opacity: 1; transform: translateY(0); }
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
          padding: '28px 32px',
          borderRadius: isCorporate ? 10 : 20,
          background: theme.cardBackground,
          border: theme.cardBorder,
          boxShadow: theme.cardShadow,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          maxWidth: 360,
          width: '100%',
          textAlign: 'center',
          animation: 'amexCurtainCardIn 0.18s cubic-bezier(0.16, 1, 0.3, 1) forwards',
        }}
      >
        {!isCorporate && (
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
        )}

        <div
          style={{
            padding: isCorporate ? '4px 8px' : '10px 18px',
            borderRadius: isCorporate ? 8 : 14,
            background: theme.logoBoxBackground,
            border: theme.logoBoxBorder,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            marginBottom: 16,
          }}
        >
          <SistemaAmexLogo
            variant="full"
            tone={useLightLogo ? 'on-light' : 'on-dark'}
            height={32}
            style={{ filter: theme.logoDropShadow }}
          />
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
          {isLeaving ? (
            <AppIcon
              className="fa-solid fa-shield-halved"
              style={{ color: theme.logoutShieldColor, fontSize: 14 }} />
          ) : (
            <AppIcon
              className="fa-solid fa-circle-notch fa-spin"
              style={{ color: theme.spinnerColor, fontSize: 14 }} />
          )}
          <span
            style={{
              fontSize: 14,
              fontWeight: 600,
              letterSpacing: '-0.01em',
              color: useLightLogo ? '#0f172a' : '#f5f7fa',
            }}
          >
            {isLeaving ? 'Cerrando sesión' : 'Preparando estación de trabajo'}
          </span>
        </div>

        <p style={{ fontSize: 12, color: useLightLogo ? '#64748b' : '#8a93a2', margin: '0 0 16px 0', lineHeight: 1.45 }}>
          {isLeaving
            ? 'Finalizando sesión y liberando el equipo...'
            : 'Sincronizando credenciales y módulos operativos...'}
        </p>

        <div
          style={{
            width: '100%',
            height: 3,
            borderRadius: 999,
            background: useLightLogo ? '#e2e6ed' : 'rgba(255, 255, 255, 0.1)',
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
              animation: `amexCurtainProgressSlide ${isLeaving ? '0.95s' : '1.1s'} cubic-bezier(0.4, 0, 0.2, 1) infinite`,
            }}
          />
        </div>
      </div>
    </div>
  );
}
