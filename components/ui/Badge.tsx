import React from 'react';

export interface BadgeProps {
  children: React.ReactNode;
  variant?: 'slate' | 'blue' | 'green' | 'amber' | 'red' | 'purple';
  status?: string;
  size?: 'sm' | 'md';
  dot?: boolean;
  className?: string;
}

const VARIANT_MAP: Record<NonNullable<BadgeProps['variant']>, string> = {
  slate: 'bg-[var(--amex-neutral-bg,#f1f5f9)] text-[var(--amex-ink-secondary,#475569)] border-[var(--amex-neutral-border,#e2e8f0)]',
  blue: 'bg-[var(--amex-info-bg,#eff6ff)] text-[var(--amex-info,#1d4ed8)] border-[var(--amex-info-border,#bfdbfe)]',
  green: 'bg-[var(--amex-ok-bg,#f0fdf4)] text-[var(--amex-ok,#15803d)] border-[var(--amex-ok-border,#bbf7d0)]',
  amber: 'bg-[var(--amex-amber-bg,#fffbeb)] text-[var(--amex-amber,#b45309)] border-[var(--amex-amber-border,#fde68a)]',
  red: 'bg-[var(--amex-danger-bg,#fef2f2)] text-[var(--amex-danger,#b91c1c)] border-[var(--amex-danger-border,#fecaca)]',
  purple: 'bg-[var(--amex-purple-bg,#f5f3ff)] text-[var(--amex-purple,#6d28d9)] border-[var(--amex-purple-border,#ddd6fe)]'
};

const DOT_MAP: Record<NonNullable<BadgeProps['variant']>, string> = {
  slate: 'bg-[var(--amex-ink-muted,#64748b)]',
  blue: 'bg-[var(--amex-info,#1d4ed8)]',
  green: 'bg-[var(--amex-ok,#15803d)]',
  amber: 'bg-[var(--amex-amber,#b45309)]',
  red: 'bg-[var(--amex-danger,#b91c1c)]',
  purple: 'bg-[var(--amex-purple,#6d28d9)]'
};

function getVariantFromStatus(status?: string): NonNullable<BadgeProps['variant']> {
  if (!status) return 'slate';
  const s = status.toUpperCase().trim();

  if (s === 'ENALMACEN' || s === 'EN ALMACEN' || s === 'ENTREGADO' || s === 'ENTREGADODOMICILIO' || s === 'RECOGIDOALMACEN' || s === 'ENCONTRADO' || s === 'ESCANEADO' || s === 'RECIBIDO') {
    return 'green';
  }
  if (s === 'ENVIADO' || s === 'ENRUTACARROAMEX' || s === 'EN RUTA' || s === 'EN_TRANSITO' || s === 'TRANSITO') {
    return 'blue';
  }
  if (s === 'LISTOPARARECOJO' || s === 'PENDIENTE') {
    return 'amber';
  }
  if (s === 'NO_LISTADO' || s === 'NO ENCONTRADO' || s === 'EXTRAVIADO' || s === 'ANULADO') {
    return 'red';
  }
  return 'slate';
}

export default function Badge({
  children,
  variant,
  status,
  size = 'sm',
  dot = false,
  className = ''
}: BadgeProps) {
  const resolvedVariant = variant || (status ? getVariantFromStatus(status) : 'slate');
  const sizeClasses = size === 'sm' ? 'px-1.5 py-0.5 text-[11px] font-semibold gap-1.5' : 'px-2 py-0.5 text-xs font-semibold gap-1.5';

  return (
    <span
      className={`inline-flex items-center rounded-[4px] border leading-tight shrink-0 ${VARIANT_MAP[resolvedVariant]} ${sizeClasses} ${className}`}
    >
      {dot && <span className={`w-1.5 h-1.5 rounded-full ${DOT_MAP[resolvedVariant]}`} />}
      {children}
    </span>
  );
}
