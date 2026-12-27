'use client';

import React from 'react';
import { ArrowUpRight } from 'lucide-react';
import type { ExecutiveKpis, TimeFilter } from '../types';

interface ExecutiveKpiGridProps {
  kpis: ExecutiveKpis;
  timeFilter: TimeFilter;
  onNavigateTab: (tabId: string) => void;
}

const PERIOD_LABELS: Record<TimeFilter, string> = {
  ALL: 'histórico',
  TODAY: 'hoy',
  WEEK: '7 días',
  MONTH: 'este mes',
};

export function ExecutiveKpiGrid({ kpis, timeFilter, onNavigateTab }: ExecutiveKpiGridProps) {
  const periodLabel = PERIOD_LABELS[timeFilter];

  return (
    <section className="ops-kpi-strip" aria-label="Indicadores clave de operación">
      {/* 1. En Almacén Lince (custodia física real) */}
      <button
        type="button"
        className="ops-kpi-cell"
        onClick={() => onNavigateTab('mm-lince')}
      >
        <div className="ops-kpi-cell__label">
          <span>En Almacén Lince</span>
          <ArrowUpRight size={13} strokeWidth={1.75} />
        </div>
        <div className="ops-kpi-cell__value-row">
          <span className="ops-kpi-cell__value">
            {kpis.paquetesEnLince.toLocaleString('es-PE')}
          </span>
          <span className="ops-kpi-cell__unit">bultos</span>
          <span className="ops-kpi-cell__unit amex-mono">
            · {kpis.totalPesoKgLince.toLocaleString('es-PE', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} kg
          </span>
        </div>
        <div className="ops-kpi-cell__foot">
          <span>
            Prom. <strong>{kpis.pesoPromedioKg} kg/bulto</strong>
          </span>
          <span
            className={`amex-status-tag ${
              kpis.paquetesSinUbicar > 0 ? 'amex-status-tag--danger' : 'amex-status-tag--ok'
            }`}
          >
            {kpis.paquetesSinUbicar > 0
              ? `${kpis.paquetesSinUbicar} sin anaquel`
              : 'Slotting 100%'}
          </span>
        </div>
      </button>

      {/* 2. Entregados */}
      <button
        type="button"
        className="ops-kpi-cell"
        onClick={() => onNavigateTab('mm-lince')}
      >
        <div className="ops-kpi-cell__label">
          <span>Entregados ({periodLabel})</span>
          <ArrowUpRight size={13} strokeWidth={1.75} />
        </div>
        <div className="ops-kpi-cell__value-row">
          <span className="ops-kpi-cell__value">
            {kpis.paquetesEntregados.toLocaleString('es-PE')}
          </span>
          <span className="ops-kpi-cell__unit">bultos</span>
        </div>
        <div className="ops-kpi-cell__foot">
          <span>
            Sobre <strong>{kpis.totalPaquetes.toLocaleString('es-PE')}</strong> en {periodLabel}
          </span>
          <span className="amex-status-tag amex-status-tag--ok">
            {kpis.tasaEntregaPorcentaje}% cumplimiento
          </span>
        </div>
      </button>

      {/* 3. Rezagados (> 7 días en Lince) */}
      <button
        type="button"
        className="ops-kpi-cell"
        onClick={() => onNavigateTab('mm-lince')}
      >
        <div className="ops-kpi-cell__label">
          <span>Rezagados (&gt; 7 días)</span>
          <ArrowUpRight size={13} strokeWidth={1.75} />
        </div>
        <div className="ops-kpi-cell__value-row">
          <span
            className="ops-kpi-cell__value"
            style={{ color: kpis.paquetesRezagadosCount > 0 ? 'var(--amex-amber, #b45309)' : undefined }}
          >
            {kpis.paquetesRezagadosCount.toLocaleString('es-PE')}
          </span>
          <span className="ops-kpi-cell__unit">bultos en Lince</span>
        </div>
        <div className="ops-kpi-cell__foot">
          <span>
            Peso: <strong>{kpis.pesoRezagadosKg.toLocaleString('es-PE', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} kg</strong>
          </span>
          <span
            className={`amex-status-tag ${
              kpis.paquetesRezagadosCount > 0 ? 'amex-status-tag--amber' : 'amex-status-tag--ok'
            }`}
          >
            {kpis.paquetesRezagadosCount > 0 ? 'Requiere seguimiento' : 'Al día'}
          </span>
        </div>
      </button>

      {/* 4. Consignatarios TIB */}
      <button
        type="button"
        className="ops-kpi-cell"
        onClick={() => onNavigateTab('directorio-clientes')}
      >
        <div className="ops-kpi-cell__label">
          <span>Consignatarios TIB</span>
          <ArrowUpRight size={13} strokeWidth={1.75} />
        </div>
        <div className="ops-kpi-cell__value-row">
          <span className="ops-kpi-cell__value">
            {kpis.totalClientes.toLocaleString('es-PE')}
          </span>
          <span className="ops-kpi-cell__unit">registrados</span>
        </div>
        <div className="ops-kpi-cell__foot">
          <span>
            <strong>{kpis.clientesConPaquetesActivos.toLocaleString('es-PE')}</strong> con carga en Lince
          </span>
          <span className="amex-status-tag amex-status-tag--info">
            Directorio TIB
          </span>
        </div>
      </button>
    </section>
  );
}
