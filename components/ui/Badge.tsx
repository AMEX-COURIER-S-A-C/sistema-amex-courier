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
  slate: 'bg-[#f1f5f9] text-[#475569] border-[#e2e8f0]',
  blue: 'bg-[#eff6ff] text-[#1d4ed8] border-[#bfdbfe]',
  green: 'bg-[#f0fdf4] text-[#15803d] border-[#bbf7d0]',
  amber: 'bg-[#fffbeb] text-[#b45309] border-[#fde68a]',
  red: 'bg-[#fef2f2] text-[#b91c1c] border-[#fecaca]',
  purple: 'bg-[#f5f3ff] text-[#6d28d9] border-[#ddd6fe]'
};

const DOT_MAP: Record<NonNullable<BadgeProps['variant']>, string> = {
  slate: 'bg-[#64748b]',
  blue: 'bg-[#1d4ed8]',
  green: 'bg-[#15803d]',
  amber: 'bg-[#b45309]',
  red: 'bg-[#b91c1c]',
  purple: 'bg-[#6d28d9]'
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
