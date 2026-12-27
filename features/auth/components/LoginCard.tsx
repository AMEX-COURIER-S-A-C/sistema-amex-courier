'use client';

import AppIcon from '@/components/ui/AppIcon';
import { SistemaAmexLogo } from '@/components/ui/SistemaAmexLogo';
import React, { useEffect, useRef, useState } from 'react';
import type { LoginThemeTokens } from '@/lib/themes/seasonalConfig';
import { evaluatePasswordStrength } from '@/features/auth/hooks/useLoginAuth';
import { useTheme } from '@/components/providers/ThemeProvider';

export interface LoginCardProps {
  cardRef: React.RefObject<HTMLDivElement | null>;
  theme: LoginThemeTokens;
  email: string;
  onEmailChange: (value: string) => void;
  rememberEmail: boolean;
  onRememberEmailChange: (checked: boolean) => void;
  shouldFocusPassword: boolean;
  password: string;
  onPasswordChange: (value: string) => void;
  newPassword: string;
  onNewPasswordChange: (value: string) => void;
  confirmPassword: string;
  onConfirmPasswordChange: (value: string) => void;
  isLoading: boolean;
  errorMessage: string | null;
  errorShakeNonce: number;
  successMessage: string | null;
  recoverySent: boolean;
  cooldownSeconds: number;
  isRecoveryMode: boolean;
  onSubmitLogin: (e: React.FormEvent) => void;
  onSubmitPasswordUpdate: (e: React.FormEvent) => void;
  onRequestRecovery: () => void;
}

export function LoginCard({
  cardRef,
  theme,
  email,
  onEmailChange,
  rememberEmail,
  onRememberEmailChange,
  shouldFocusPassword,
  password,
  onPasswordChange,
  newPassword,
  onNewPasswordChange,
  confirmPassword,
  onConfirmPasswordChange,
  isLoading,
  errorMessage,
  errorShakeNonce,
  successMessage,
  recoverySent,
  cooldownSeconds,
  isRecoveryMode,
  onSubmitLogin,
  onSubmitPasswordUpdate,
  onRequestRecovery,
}: LoginCardProps) {
  const { isDark } = useTheme();
  const [showPassword, setShowPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [isCapsLockOn, setIsCapsLockOn] = useState(false);
  const [isShaking, setIsShaking] = useState(false);

  const emailInputRef = useRef<HTMLInputElement | null>(null);
  const passwordInputRef = useRef<HTMLInputElement | null>(null);
  const didInitialFocusRef = useRef(false);
  const rimRafRef = useRef<number>(0);

  // Foco automático inteligente solo en equipos con puntero fino (evita abrir teclado en móvil al cargar)
  useEffect(() => {
    if (didInitialFocusRef.current) return;
    if (typeof window === 'undefined' || !window.matchMedia?.('(pointer: fine)').matches) return;
    const timer = setTimeout(() => {
      if (didInitialFocusRef.current) return;
      didInitialFocusRef.current = true;
      if (isRecoveryMode || shouldFocusPassword) {
        passwordInputRef.current?.focus();
      } else {
        emailInputRef.current?.focus();
      }
    }, 90);
    return () => clearTimeout(timer);
  }, [isRecoveryMode, shouldFocusPassword]);

  // Micro-sacudida elástica ante error de credenciales
  useEffect(() => {
    if (errorShakeNonce <= 0) return;
    const startTimer = setTimeout(() => setIsShaking(true), 0);
    const stopTimer = setTimeout(() => setIsShaking(false), 420);
    return () => {
      clearTimeout(startTimer);
      clearTimeout(stopTimer);
    };
  }, [errorShakeNonce]);

  // Limpiar rAF del borde reactivo al desmontar
  useEffect(() => {
    return () => {
      if (rimRafRef.current) cancelAnimationFrame(rimRafRef.current);
    };
  }, []);

  const handleCardPointerMove = (e: React.PointerEvent<HTMLElement>) => {
    if (e.pointerType === 'touch') return;
    const el = cardRef.current;
    if (!el) return;
    const clientX = e.clientX;
    const clientY = e.clientY;
    if (rimRafRef.current) return;
    rimRafRef.current = requestAnimationFrame(() => {
      rimRafRef.current = 0;
      const rect = el.getBoundingClientRect();
      el.style.setProperty('--rim-x', `${(clientX - rect.left).toFixed(1)}px`);
      el.style.setProperty('--rim-y', `${(clientY - rect.top).toFixed(1)}px`);
      el.style.setProperty('--rim-opacity', '1');
    });
  };

  const handleCardPointerLeave = () => {
    const el = cardRef.current;
    if (!el) return;
    el.style.setProperty('--rim-opacity', '0');
  };

  const handleCapsLockCheck = (
    e: React.KeyboardEvent<HTMLInputElement> | React.MouseEvent<HTMLInputElement>
  ) => {
    if (typeof e.getModifierState === 'function') {
      setIsCapsLockOn(e.getModifierState('CapsLock'));
    }
  };

  const passwordStrength = isRecoveryMode ? evaluatePasswordStrength(newPassword) : null;
  const passwordsMismatch =
    isRecoveryMode && confirmPassword.length > 0 && newPassword !== confirmPassword;

  const isPrimaryVisible = isRecoveryMode ? showNewPassword : showPassword;

  return (
    <main
      ref={cardRef}
      className={`amex-login-card ${isShaking ? 'is-shaking' : ''}`}
      onPointerMove={handleCardPointerMove}
      onPointerLeave={handleCardPointerLeave}
      style={
        {
          '--login-card-bg': theme.cardBackground,
          '--login-card-border': theme.cardBorder,
          '--login-card-shadow': theme.cardShadow,
          '--login-card-top-highlight': theme.cardTopHighlight,
          '--login-input-bg': theme.inputBackground,
          '--login-input-border': theme.inputBorder,
          '--login-input-focus-border': theme.inputFocusBorder,
          '--login-input-focus-shadow': theme.inputFocusShadow,
          '--login-accent-link': theme.accentLinkColor,
          '--login-accent-link-hover': theme.accentLinkHoverColor,
          '--login-btn-bg': theme.submitBtnBackground,
          '--login-btn-border': theme.submitBtnBorder,
          '--login-btn-shadow': theme.submitBtnShadow,
          '--login-btn-hover-shadow': theme.submitBtnHoverShadow,
          '--login-btn-color': theme.submitBtnTextColor,
        } as React.CSSProperties
      }
    >
      <div className="amex-login-card-rim" aria-hidden="true" />

      {/* Encabezado de Marca */}
      <header className="amex-login-brand">
        <div
          className="amex-login-season-pill"
          style={{
            background: theme.badgeBackground,
            border: theme.badgeBorder,
            color: theme.badgeColor,
          }}
        >
          <i className={theme.badgeIcon} aria-hidden="true" />
          <span>{theme.badgeText}</span>
        </div>

        <div
          className={`amex-login-logo-frame${theme.isChristmas ? ' is-dark-frame' : ' is-light-frame'}`}
          style={{
            background: theme.logoBoxBackground,
            border: theme.logoBoxBorder,
          }}
        >
          <SistemaAmexLogo
            variant="full"
            tone={theme.isChristmas || isDark ? 'on-dark' : 'on-light'}
            className="amex-login-logo-svg"
            style={{ filter: theme.logoDropShadow }}
          />
        </div>
      </header>

      {/* Título del Portal */}
      <div className="amex-login-heading">
        <div className="amex-login-eyebrow" style={{ color: theme.portalLabelColor }}>
          <i className={theme.portalIcon} aria-hidden="true" />
          <span>
            {isRecoveryMode ? 'Restablecimiento de Credenciales' : 'Portal de Operaciones'}
          </span>
        </div>
        <h1 className="amex-login-title">
          {isRecoveryMode ? 'Actualizar Contraseña' : 'Iniciar Sesión'}
        </h1>
        <p className="amex-login-subtitle">
          {isRecoveryMode
            ? 'Ingresa y confirma tu nueva clave corporativa de acceso.'
            : 'Ingresa tus credenciales autorizadas de AMEX Courier.'}
        </p>
      </div>

      {/* Alertas de Estado */}
      {errorMessage && (
        <div className="amex-login-alert amex-login-alert--error" role="alert">
          <AppIcon className="fa-solid fa-circle-exclamation" aria-hidden="true" />
          <span>{errorMessage}</span>
        </div>
      )}

      {successMessage && (
        <div className="amex-login-alert amex-login-alert--success" role="status">
          <AppIcon className="fa-solid fa-circle-check" aria-hidden="true" />
          <span>{successMessage}</span>
        </div>
      )}

      {recoverySent && (
        <div className="amex-login-alert amex-login-alert--info" role="status">
          <div className="amex-login-alert-title">
            <AppIcon className="fa-solid fa-circle-check" aria-hidden="true" />
            <span>Enlace enviado a tu correo</span>
          </div>
          <p className="amex-login-alert-body">
            Hemos enviado un enlace seguro a <strong>{email}</strong>. Revisa tu bandeja de
            entrada o spam. El enlace caduca en 60 minutos.
          </p>
        </div>
      )}

      {/* Formulario Principal */}
      <form
        onSubmit={isRecoveryMode ? onSubmitPasswordUpdate : onSubmitLogin}
        className="amex-login-form"
        method="post"
        action="/login"
        name="amex-login-form"
      >
        {isRecoveryMode && email.trim() && (
          <input
            type="email"
            name="username"
            autoComplete="username"
            value={email}
            readOnly
            tabIndex={-1}
            aria-hidden="true"
            style={{ position: 'absolute', opacity: 0, width: 1, height: 1, pointerEvents: 'none' }}
          />
        )}
        {!isRecoveryMode && (
          <div className="amex-field-group">
            <label htmlFor="amex-login-email" className="amex-field-label">
              Correo Corporativo
            </label>
            <div className="amex-input-wrap">
              <AppIcon className="fa-solid fa-envelope amex-input-icon" aria-hidden="true" />
              <input
                ref={emailInputRef}
                id="amex-login-email"
                name="username"
                type="email"
                required
                autoComplete="username"
                inputMode="email"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                value={email}
                onChange={(e) => onEmailChange(e.target.value)}
                placeholder="sistemaamexcourier@gmail.com"
                className="amex-input-field"
              />
            </div>
          </div>
        )}

        <div className="amex-field-group">
          <div className="amex-field-label-row">
            <label htmlFor="amex-login-password" className="amex-field-label">
              {isRecoveryMode ? 'Nueva contraseña (mínimo 8 caracteres)' : 'Contraseña'}
            </label>
            {!isRecoveryMode && (
              <button
                type="button"
                onClick={onRequestRecovery}
                disabled={isLoading || cooldownSeconds > 0}
                className="amex-forgot-btn"
              >
                {cooldownSeconds > 0
                  ? `Reenviar en ${cooldownSeconds}s`
                  : '¿Olvidaste tu contraseña?'}
              </button>
            )}
          </div>

          <div className="amex-input-wrap">
            <AppIcon className="fa-solid fa-lock amex-input-icon" aria-hidden="true" />
            <input
              ref={passwordInputRef}
              id="amex-login-password"
              name={isRecoveryMode ? 'new-password' : 'password'}
              type={isPrimaryVisible ? 'text' : 'password'}
              required
              autoComplete={isRecoveryMode ? 'new-password' : 'current-password'}
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              value={isRecoveryMode ? newPassword : password}
              onChange={(e) =>
                isRecoveryMode
                  ? onNewPasswordChange(e.target.value)
                  : onPasswordChange(e.target.value)
              }
              onKeyDown={handleCapsLockCheck}
              onKeyUp={handleCapsLockCheck}
              onClick={handleCapsLockCheck}
              onBlur={() => setIsCapsLockOn(false)}
              placeholder="••••••••"
              className="amex-input-field amex-input-field--with-toggle"
            />
            <button
              type="button"
              onClick={() =>
                isRecoveryMode
                  ? setShowNewPassword((prev) => !prev)
                  : setShowPassword((prev) => !prev)
              }
              className={`amex-eye-btn ${isPrimaryVisible ? 'is-visible' : ''}`}
              aria-label={isPrimaryVisible ? 'Ocultar contraseña' : 'Ver contraseña'}
              title={isPrimaryVisible ? 'Ocultar contraseña' : 'Ver contraseña'}
            >
              <AppIcon
                className={isPrimaryVisible ? 'fa-solid fa-eye-slash' : 'fa-solid fa-eye'}
                aria-hidden="true" />
            </button>
          </div>

          {/* Indicador visual de fortaleza solo en modo recuperación */}
          {isRecoveryMode && passwordStrength && newPassword.length > 0 && (
            <div className="amex-strength-meter" aria-live="polite">
              <div className="amex-strength-bars" aria-hidden="true">
                {[1, 2, 3, 4].map((step) => (
                  <span
                    key={step}
                    className="amex-strength-bar"
                    style={{
                      background:
                        step <= passwordStrength.score
                          ? passwordStrength.color
                          : 'rgba(148, 163, 184, 0.2)',
                    }}
                  />
                ))}
              </div>
              <span className="amex-strength-label" style={{ color: passwordStrength.color }}>
                {passwordStrength.label}
              </span>
            </div>
          )}

          {isCapsLockOn && (
            <div role="status" className="amex-capslock-badge">
              <AppIcon className="fa-solid fa-triangle-exclamation" aria-hidden="true" />
              <span>Bloq Mayús (Caps Lock) está activado</span>
            </div>
          )}
        </div>

        {!isRecoveryMode && (
          <label className="amex-remember-row">
            <input
              type="checkbox"
              checked={Boolean(rememberEmail)}
              onChange={(e) => onRememberEmailChange(e.target.checked)}
              className="amex-checkbox"
            />
            <span className="amex-checkbox-box" aria-hidden="true">
              <AppIcon className="fa-solid fa-check" />
            </span>
            <span className="amex-remember-text">Recordar correo en este equipo</span>
          </label>
        )}

        {isRecoveryMode && (
          <div className="amex-field-group">
            <label htmlFor="amex-login-confirm-password" className="amex-field-label">
              Confirmar nueva contraseña
            </label>
            <div className="amex-input-wrap">
              <AppIcon className="fa-solid fa-lock amex-input-icon" aria-hidden="true" />
              <input
                id="amex-login-confirm-password"
                name="confirm-password"
                type={showConfirmPassword ? 'text' : 'password'}
                required
                autoComplete="new-password"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                value={confirmPassword}
                onChange={(e) => onConfirmPasswordChange(e.target.value)}
                onKeyDown={handleCapsLockCheck}
                onKeyUp={handleCapsLockCheck}
                onClick={handleCapsLockCheck}
                onBlur={() => setIsCapsLockOn(false)}
                placeholder="••••••••"
                className="amex-input-field amex-input-field--with-toggle"
              />
              <button
                type="button"
                onClick={() => setShowConfirmPassword((prev) => !prev)}
                className={`amex-eye-btn ${showConfirmPassword ? 'is-visible' : ''}`}
                aria-label={showConfirmPassword ? 'Ocultar contraseña' : 'Ver contraseña'}
                title={showConfirmPassword ? 'Ocultar contraseña' : 'Ver contraseña'}
              >
                <AppIcon
                  className={showConfirmPassword ? 'fa-solid fa-eye-slash' : 'fa-solid fa-eye'}
                  aria-hidden="true" />
              </button>
            </div>
            {passwordsMismatch && (
              <p className="amex-field-hint-error">Las contraseñas aún no coinciden.</p>
            )}
          </div>
        )}

        <button type="submit" disabled={isLoading} className="amex-submit-btn">
          {isLoading ? (
            <>
              <AppIcon className="fa-solid fa-circle-notch fa-spin" aria-hidden="true" />
              <span>{isRecoveryMode ? 'Guardando...' : 'Validando credenciales...'}</span>
            </>
          ) : (
            <>
              <AppIcon
                className={
                  isRecoveryMode ? 'fa-solid fa-key' : 'fa-solid fa-arrow-right-to-bracket'
                }
                aria-hidden="true" />
              <span>{isRecoveryMode ? 'Guardar nueva contraseña' : 'Ingresar al Sistema'}</span>
            </>
          )}
        </button>
      </form>

      {/* Pie Legal Institucional */}
      <footer className="amex-login-footer">
        <span>AMEX Courier S.A.C.</span>
        <span className="amex-login-footer-dot" aria-hidden="true">
          ·
        </span>
        <span>RUC 20607649082</span>
      </footer>
    </main>
  );
}
