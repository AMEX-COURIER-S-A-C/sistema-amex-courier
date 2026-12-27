'use client';

import React from 'react';
import { CobrosMetrics, CobrosSubtab } from '../types';

interface CobrosKpiCardsProps {
  metrics: CobrosMetrics;
  setSubtab: (subtab: CobrosSubtab) => void;
  setMethodFilter: (filter: string) => void;
}

export const CobrosKpiCards: React.FC<CobrosKpiCardsProps> = ({
  metrics,
  setSubtab,
  setMethodFilter
}) => {
  return (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
        background: 'var(--amex-surface, #ffffff)',
        border: '1px solid var(--amex-border, #e2e6ed)',
        borderRadius: 8,
        overflow: 'hidden',
        marginBottom: 16,
      }}
    >
      <div style={{ padding: '14px 16px', borderRight: '1px solid var(--amex-border, #e2e6ed)' }}>
        <div style={{ fontSize: 10.5, fontWeight: 600, color: 'var(--amex-ink-muted, #64748b)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
          Total cobrado (Soles)
        </div>
        <div className="amex-mono" style={{ fontSize: 20, fontWeight: 700, color: 'var(--amex-ink, #0f172a)', marginTop: 4 }}>
          S/ {metrics.totalSoles.toFixed(2)}
        </div>
        <div style={{ fontSize: 11, color: 'var(--amex-ink-muted, #64748b)', marginTop: 2 }}>
          {metrics.countYape} Yape · {metrics.countPlin} Plin · {metrics.countBcp} BCP
        </div>
      </div>

      <div style={{ padding: '14px 16px', borderRight: '1px solid var(--amex-border, #e2e6ed)' }}>
        <div style={{ fontSize: 10.5, fontWeight: 600, color: 'var(--amex-ink-muted, #64748b)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
          Total cobrado (Dólares)
        </div>
        <div className="amex-mono" style={{ fontSize: 20, fontWeight: 700, color: 'var(--amex-ink, #0f172a)', marginTop: 4 }}>
          $ {metrics.totalDolares.toFixed(2)}
        </div>
        <div style={{ fontSize: 11, color: 'var(--amex-ink-muted, #64748b)', marginTop: 2 }}>
          Transferencias y pagos USD
        </div>
      </div>

      <button
        type="button"
        onClick={() => {
          setSubtab('validados');
          setMethodFilter('ALL');
        }}
        style={{
          padding: '14px 16px',
          borderRight: '1px solid var(--amex-border, #e2e6ed)',
          background: 'transparent',
          borderTop: 'none',
          borderBottom: 'none',
          borderLeft: 'none',
          textAlign: 'left',
          cursor: 'pointer',
        }}
      >
        <div style={{ fontSize: 10.5, fontWeight: 600, color: 'var(--amex-ink-muted, #64748b)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
          Vouchers validados
        </div>
        <div className="amex-mono" style={{ fontSize: 20, fontWeight: 700, color: 'var(--amex-ok, #15803d)', marginTop: 4 }}>
          {metrics.countValidados}
        </div>
        <div style={{ fontSize: 11, color: 'var(--amex-ink-muted, #64748b)', marginTop: 2 }}>Conciliados</div>
      </button>

      <button
        type="button"
        onClick={() => {
          setSubtab('pendientes');
          setMethodFilter('ALL');
        }}
        style={{
          padding: '14px 16px',
          background: 'transparent',
          border: 'none',
          textAlign: 'left',
          cursor: 'pointer',
        }}
      >
        <div style={{ fontSize: 10.5, fontWeight: 600, color: 'var(--amex-ink-muted, #64748b)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
          Por validar
        </div>
        <div className="amex-mono" style={{ fontSize: 20, fontWeight: 700, color: metrics.countPendientes > 0 ? 'var(--amex-amber, #b45309)' : 'var(--amex-ink, #0f172a)', marginTop: 4 }}>
          {metrics.countPendientes}
        </div>
        <div style={{ fontSize: 11, color: 'var(--amex-ink-muted, #64748b)', marginTop: 2 }}>Pendientes de cotejo</div>
      </button>
    </div>
  );
};
