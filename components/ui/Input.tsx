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
            className="block text-[11px] font-semibold text-[#475569] uppercase tracking-[0.04em]"
          >
            {label}
          </label>
        )}

        <div className="relative flex items-center">
          {leftIcon && (
            <div className="absolute left-2.5 text-[#64748b] pointer-events-none shrink-0">
              {leftIcon}
            </div>
          )}

          <input
            ref={ref}
            id={inputId}
            className={`amex-touch-field w-full h-8 bg-white border rounded-[6px] px-2.5 text-[12.5px] text-[#0f172a] placeholder-[#94a3b8] focus:outline-hidden focus:ring-2 focus:ring-[#1e40af]/18 focus:border-[#1e40af] transition-colors disabled:opacity-50 disabled:bg-[#f1f3f6] ${
              leftIcon ? 'pl-8' : ''
            } ${rightIcon ? 'pr-8' : ''} ${
              error
                ? 'border-[#b91c1c] focus:border-[#b91c1c] focus:ring-[#b91c1c]/18'
                : 'border-[#cbd2df]'
            } ${className}`}
            {...props}
          />

          {rightIcon && (
            <div className="absolute right-2.5 text-[#64748b] pointer-events-none shrink-0">
              {rightIcon}
            </div>
          )}
        </div>

        {error && <p className="text-xs text-[#b91c1c] font-medium">{error}</p>}
        {helperText && !error && (
          <p className="text-xs text-[#64748b]">{helperText}</p>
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
            className="block text-[11px] font-semibold text-[#475569] uppercase tracking-[0.04em]"
          >
            {label}
          </label>
        )}

        <select
          ref={ref}
          id={selectId}
          className={`amex-touch-field w-full h-8 bg-white border rounded-[6px] px-2.5 text-[12.5px] text-[#0f172a] focus:outline-hidden focus:ring-2 focus:ring-[#1e40af]/18 focus:border-[#1e40af] transition-colors disabled:opacity-50 disabled:bg-[#f1f3f6] cursor-pointer ${
            error
              ? 'border-[#b91c1c] focus:border-[#b91c1c] focus:ring-[#b91c1c]/18'
              : 'border-[#cbd2df]'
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

        {error && <p className="text-xs text-[#b91c1c] font-medium">{error}</p>}
        {helperText && !error && (
          <p className="text-xs text-[#64748b]">{helperText}</p>
        )}
      </div>
    );
  }
);

Select.displayName = 'Select';
