'use client';

import React, { forwardRef } from 'react';

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  helperText?: string;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(
  ({ label, error, helperText, leftIcon, rightIcon, className = '', id, ...props }, ref) => {
    const inputId = id || (label ? label.toLowerCase().replace(/\s+/g, '-') : undefined);

    return (
      <div className="w-full space-y-1">
        {label && (
          <label
            htmlFor={inputId}
            className="block text-[11px] font-semibold text-[var(--amex-ink-secondary,#475569)] uppercase tracking-[0.04em]"
          >
            {label}
          </label>
        )}

        <div className="relative flex items-center">
          {leftIcon && (
            <div className="absolute left-2.5 text-[var(--amex-ink-muted,#64748b)] pointer-events-none shrink-0">
              {leftIcon}
            </div>
          )}

          <input
            ref={ref}
            id={inputId}
            className={`amex-touch-field w-full h-8 bg-[var(--amex-surface,#ffffff)] border rounded-[6px] px-2.5 text-[12.5px] text-[var(--amex-ink,#0f172a)] placeholder-[var(--amex-ink-faint,#94a3b8)] focus:outline-hidden focus:ring-2 focus:ring-[var(--amex-brand,#1e40af)]/25 focus:border-[var(--amex-brand,#1e40af)] transition-colors disabled:opacity-50 disabled:bg-[var(--amex-surface-subtle,#f1f3f6)] ${
              leftIcon ? 'pl-8' : ''
            } ${rightIcon ? 'pr-8' : ''} ${
              error
                ? 'border-[var(--amex-danger,#b91c1c)] focus:border-[var(--amex-danger,#b91c1c)] focus:ring-[var(--amex-danger,#b91c1c)]/25'
                : 'border-[var(--amex-border-strong,#cbd2df)]'
            } ${className}`}
            {...props}
          />

          {rightIcon && (
            <div className="absolute right-2.5 text-[var(--amex-ink-muted,#64748b)] pointer-events-none shrink-0">
              {rightIcon}
            </div>
          )}
        </div>

        {error && <p className="text-xs text-[var(--amex-danger,#b91c1c)] font-medium">{error}</p>}
        {helperText && !error && (
          <p className="text-xs text-[var(--amex-ink-muted,#64748b)]">{helperText}</p>
        )}
      </div>
    );
  }
);

Input.displayName = 'Input';

export interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  error?: string;
  helperText?: string;
  options?: Array<{ label: string; value: string | number }>;
}

export const Select = forwardRef<HTMLSelectElement, SelectProps>(
  ({ label, error, helperText, options, children, className = '', id, ...props }, ref) => {
    const selectId = id || (label ? label.toLowerCase().replace(/\s+/g, '-') : undefined);

    return (
      <div className="w-full space-y-1">
        {label && (
          <label
            htmlFor={selectId}
            className="block text-[11px] font-semibold text-[var(--amex-ink-secondary,#475569)] uppercase tracking-[0.04em]"
          >
            {label}
          </label>
        )}

        <select
          ref={ref}
          id={selectId}
          className={`amex-touch-field w-full h-8 bg-[var(--amex-surface,#ffffff)] border rounded-[6px] px-2.5 text-[12.5px] text-[var(--amex-ink,#0f172a)] focus:outline-hidden focus:ring-2 focus:ring-[var(--amex-brand,#1e40af)]/25 focus:border-[var(--amex-brand,#1e40af)] transition-colors disabled:opacity-50 disabled:bg-[var(--amex-surface-subtle,#f1f3f6)] cursor-pointer ${
            error
              ? 'border-[var(--amex-danger,#b91c1c)] focus:border-[var(--amex-danger,#b91c1c)] focus:ring-[var(--amex-danger,#b91c1c)]/25'
              : 'border-[var(--amex-border-strong,#cbd2df)]'
          } ${className}`}
          {...props}
        >
          {options
            ? options.map(opt => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))
            : children}
        </select>

        {error && <p className="text-xs text-[var(--amex-danger,#b91c1c)] font-medium">{error}</p>}
        {helperText && !error && (
          <p className="text-xs text-[var(--amex-ink-muted,#64748b)]">{helperText}</p>
        )}
      </div>
    );
  }
);

Select.displayName = 'Select';
