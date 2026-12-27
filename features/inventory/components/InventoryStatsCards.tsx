'use client';

import React, { useMemo } from 'react';
import { Paquete } from '@/types';

export interface InventoryStatsCardsProps {
  paquetes: Paquete[];
  statusAmexFilter?: string;
  setStatusAmexFilter?: (status: string) => void;
  serverExistenciasActivas?: number;
  serverPesoTotalKg?: number;
}

export default function InventoryStatsCards({
  paquetes,
  serverExistenciasActivas,
  serverPesoTotalKg
}: InventoryStatsCardsProps) {
  const paquetesActivos = useMemo(
    () => paquetes.filter(p => p.estadoAmex !== 'entregado' && p.ubicacionActual !== 'Entregado'),
    [paquetes]
  );

  const totalExistenciasReales =
    serverExistenciasActivas !== undefined && serverExistenciasActivas > 0
      ? serverExistenciasActivas
      : paquetesActivos.length;

  const countEnAlmacen = useMemo(
    () =>
      paquetes.filter(
        p =>
          (p.estadoAmex === 'en_almacen' || p.estadoAmex === 'recibido' || p.estadoAmex === 'listo_recojo') &&
          p.ubicacionActual !== 'Entregado'
      ).length,
    [paquetes]
  );

  const countEnRuta = useMemo(
    () => paquetes.filter(p => p.estadoAmex === 'en_ruta').length,
    [paquetes]
  );

  const totalPesoRealKg =
    serverPesoTotalKg !== undefined && serverPesoTotalKg > 0
      ? serverPesoTotalKg
      : paquetesActivos.reduce((acc, p) => acc + (Number(p.pesoKg) || 0), 0);

  return (
    <div
      style={{
        display: 'inline-flex',
        alignItems: 'stretch',
        background: 'var(--amex-surface, #ffffff)',
        border: '1px solid var(--amex-border, #e2e6ed)',
        borderRadius: 8,
        overflow: 'hidden',
        flexShrink: 0,
      }}
    >
      <div
        style={{
          padding: '8px 14px',
          borderRight: '1px solid var(--amex-border, #e2e6ed)',
          display: 'flex',
          flexDirection: 'column',
          gap: 2,
          minWidth: 138,
        }}
        title={
          countEnRuta > 0
            ? `Existencias bajo custodia: ${countEnAlmacen || totalExistenciasReales - countEnRuta} en almacén + ${countEnRuta} en ruta`
            : 'Existencias físicas actuales en Almacén Lince'
        }
      >
        <span style={{ fontSize: 10, fontWeight: 600, color: 'var(--amex-ink-muted, #64748b)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
          Existencias activas
        </span>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 5 }}>
          <span className="amex-mono" style={{ fontSize: 18, fontWeight: 700, color: 'var(--amex-ink, #0f172a)', lineHeight: 1.15 }}>
            {totalExistenciasReales.toLocaleString('es-PE')}
          </span>
          <span style={{ fontSize: 11, color: 'var(--amex-ink-muted, #64748b)' }}>bultos</span>
        </div>
        {countEnRuta > 0 && (
          <span className="amex-mono" style={{ fontSize: 10, color: 'var(--amex-ink-muted, #64748b)' }}>
            {countEnAlmacen || totalExistenciasReales - countEnRuta} alm · {countEnRuta} ruta
          </span>
        )}
      </div>

      <div
        style={{
          padding: '8px 14px',
          display: 'flex',
          flexDirection: 'column',
          gap: 2,
          minWidth: 126,
        }}
        title="Peso físico actualmente bajo custodia en Almacén Lince"
      >
        <span style={{ fontSize: 10, fontWeight: 600, color: 'var(--amex-ink-muted, #64748b)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
          Custodia total
        </span>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 4 }}>
          <span className="amex-mono" style={{ fontSize: 18, fontWeight: 700, color: 'var(--amex-ink, #0f172a)', lineHeight: 1.15 }}>
            {totalPesoRealKg.toLocaleString('es-PE', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}
          </span>
          <span style={{ fontSize: 11, color: 'var(--amex-ink-muted, #64748b)' }}>kg</span>
        </div>
      </div>
    </div>
  );
}
