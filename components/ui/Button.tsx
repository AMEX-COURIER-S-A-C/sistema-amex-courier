'use client';

import React from 'react';
import { Loader2 } from 'lucide-react';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'outline' | 'danger' | 'success' | 'ghost';
  size?: 'xs' | 'sm' | 'md' | 'lg';
  isLoading?: boolean;
  iconOnly?: boolean;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
}

const VARIANT_MAP: Record<NonNullable<ButtonProps['variant']>, string> = {
  primary:
    'bg-[var(--amex-brand,#1e40af)] hover:bg-[var(--amex-brand-hover,#1e3a8a)] active:opacity-90 text-white border border-[var(--amex-brand,#1e40af)] focus:ring-[var(--amex-brand,#1e40af)]/25',
  secondary:
    'bg-[var(--amex-surface-subtle,#f1f3f6)] hover:bg-[var(--amex-surface-hover,#e5e9f0)] active:opacity-90 text-[var(--amex-ink,#0f172a)] border border-[var(--amex-border,#e2e6ed)] focus:ring-[var(--amex-brand,#1e40af)]/20',
  outline:
    'bg-[var(--amex-surface,#ffffff)] hover:bg-[var(--amex-surface-subtle,#f6f7f9)] active:opacity-90 text-[var(--amex-ink,#0f172a)] border border-[var(--amex-border-strong,#cbd2df)] focus:ring-[var(--amex-brand,#1e40af)]/20',
  danger:
    'bg-[var(--amex-danger,#b91c1c)] hover:opacity-90 active:opacity-80 text-white border border-[var(--amex-danger,#b91c1c)] focus:ring-[var(--amex-danger,#b91c1c)]/25',
  success:
    'bg-[var(--amex-ok,#15803d)] hover:opacity-90 active:opacity-80 text-white border border-[var(--amex-ok,#15803d)] focus:ring-[var(--amex-ok,#15803d)]/25',
  ghost:
    'bg-transparent hover:bg-[var(--amex-surface-subtle,#f1f3f6)] text-[var(--amex-ink-secondary,#475569)] hover:text-[var(--amex-ink,#0f172a)] border border-transparent focus:ring-[var(--amex-brand,#1e40af)]/20'
};

const SIZE_MAP: Record<NonNullable<ButtonProps['size']>, string> = {
  xs: 'h-7 px-2 text-xs gap-1 rounded-[5px] font-medium',
  sm: 'h-8 px-3 text-[12.5px] gap-1.5 rounded-[6px] font-semibold',
  md: 'h-9 px-3.5 text-[13px] gap-2 rounded-[6px] font-semibold',
  lg: 'h-10 px-4 text-sm gap-2 rounded-[6px] font-semibold'
};

export default function Button({
  children,
  variant = 'primary',
  size = 'md',
  isLoading = false,
  iconOnly = false,
  leftIcon,
  rightIcon,
  className = '',
  disabled,
  ...props
}: ButtonProps) {
  const isDisabled = disabled || isLoading;
  const touchClass = iconOnly ? 'amex-touch-btn amex-touch-icon-btn' : 'amex-touch-btn';

  return (
    <button
      className={`${touchClass} inline-flex items-center justify-center whitespace-nowrap transition-colors duration-150 select-none cursor-pointer focus:outline-hidden focus:ring-2 disabled:opacity-50 disabled:cursor-not-allowed disabled:pointer-events-none ${VARIANT_MAP[variant]} ${SIZE_MAP[size]} ${className}`}
      disabled={isDisabled}
      {...props}
    >
      {isLoading ? (
        <Loader2 className="w-3.5 h-3.5 animate-spin text-current" />
      ) : (
        leftIcon && <span className="shrink-0">{leftIcon}</span>
      )}
      {children && <span>{children}</span>}
      {!isLoading && rightIcon && <span className="shrink-0">{rightIcon}</span>}
    </button>
  );
}
