'use client';

import React, { useRef } from 'react';
import { getLoginThemeTokens } from '@/lib/themes/seasonalConfig';
import { WinterSnowBackdrop } from '@/components/themes/WinterSnowBackdrop';
import { AuthTransitionCurtain } from '@/components/themes/AuthTransitionCurtain';
import { useLoginAuth } from '@/features/auth/hooks/useLoginAuth';
import { LoginCard } from '@/features/auth/components/LoginCard';
import { useTheme } from '@/components/providers/ThemeProvider';
import '@/features/auth/styles/login.css';

export default function LoginPage() {
  const { isDark } = useTheme();
  const theme = getLoginThemeTokens(undefined, isDark ? 'dark' : 'light');
  const cardRef = useRef<HTMLDivElement | null>(null);
  const auth = useLoginAuth();

  return (
    <div
      className={`amex-login-viewport ${theme.isChristmas ? '' : 'is-corporate'}`}
      style={{ background: theme.pageBackground }}
    >
      {auth.isTransitioningIn && (
        // Cortina superpuesta: el <form> permanece montado para que Safari iOS y Chrome Android
        // detecten el envío y ofrezcan guardar/autorrellenar la contraseña.
        <div style={{ position: 'fixed', inset: 0, zIndex: 99999 }}>
          <AuthTransitionCurtain variant="entering" theme={theme} />
        </div>
      )}
      {theme.isChristmas && (
        <WinterSnowBackdrop
          cardRef={cardRef}
          showToggle
          enableSantaFlight
          mode="login"
        />
      )}

      <LoginCard
        cardRef={cardRef}
        theme={theme}
        email={auth.email}
        onEmailChange={auth.setEmail}
        rememberEmail={auth.rememberEmail}
        onRememberEmailChange={auth.setRememberEmail}
        shouldFocusPassword={auth.shouldFocusPassword}
        password={auth.password}
        onPasswordChange={auth.setPassword}
        newPassword={auth.newPassword}
        onNewPasswordChange={auth.setNewPassword}
        confirmPassword={auth.confirmPassword}
        onConfirmPasswordChange={auth.setConfirmPassword}
        isLoading={auth.isLoading}
        errorMessage={auth.errorMessage}
        errorShakeNonce={auth.errorShakeNonce}
        successMessage={auth.successMessage}
        recoverySent={auth.recoverySent}
        cooldownSeconds={auth.cooldownSeconds}
        isRecoveryMode={auth.isRecoveryMode}
        onSubmitLogin={auth.handleLogin}
        onSubmitPasswordUpdate={auth.handlePasswordUpdate}
        onRequestRecovery={auth.handlePasswordRecovery}
      />
    </div>
  );
}
