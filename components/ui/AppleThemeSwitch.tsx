'use client';

import React from 'react';
import { Moon, Sun } from 'lucide-react';
import { useTheme } from '@/components/providers/ThemeProvider';

export interface AppleThemeSwitchProps {
  className?: string;
}

/**
 * Switch tipo píldora iOS (Claro ↔ Oscuro) con física spring
 * y transición rotacional fluida entre Sol y Luna.
 */
export function AppleThemeSwitch({ className = '' }: AppleThemeSwitchProps) {
  const { isDark, toggleTheme } = useTheme();
  const label = isDark
    ? 'Cambiar a modo claro (Ctrl+Shift+L)'
    : 'Cambiar a modo oscuro (Ctrl+Shift+L)';

  return (
    <button
      type="button"
      role="switch"
      aria-checked={isDark}
      aria-label={label}
      title={label}
      onClick={toggleTheme}
      className={`amex-theme-switch${isDark ? ' is-dark' : ''}${className ? ` ${className}` : ''}`}
      data-testid="apple-theme-switch"
    >
      <span className="amex-theme-switch__track" aria-hidden="true">
        <span className="amex-theme-switch__bg-icon amex-theme-switch__bg-icon--sun">
          <Sun size={11} strokeWidth={2.2} />
        </span>
        <span className="amex-theme-switch__bg-icon amex-theme-switch__bg-icon--moon">
          <Moon size={11} strokeWidth={2.2} />
        </span>
        <span className="amex-theme-switch__thumb">
          <span className="amex-theme-switch__glyph amex-theme-switch__glyph--sun">
            <Sun size={12} strokeWidth={2.35} />
          </span>
          <span className="amex-theme-switch__glyph amex-theme-switch__glyph--moon">
            <Moon size={12} strokeWidth={2.35} />
          </span>
        </span>
      </span>
    </button>
  );
}

export default React.memo(AppleThemeSwitch);
