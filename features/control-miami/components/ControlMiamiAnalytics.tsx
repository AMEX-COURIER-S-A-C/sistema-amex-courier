'use client';

import React, { useState } from 'react';
import {
  BarChart3,
  Clock,
  Layers,
  MapPin,
  Package,
  Scale,
  Users,
  Camera,
  FileText,
  ArrowUpRight,
} from 'lucide-react';
import type { MiamiAnalyticsSummary } from '../utils/miamiAnalytics';

interface ControlMiamiAnalyticsProps {
  summary: MiamiAnalyticsSummary;
  startDate: string;
  endDate: string;
  onFilterConsignatario: (name: string) => void;
  onFilterEmpaque: (name: string) => void;
  onFilterRack: (name: string) => void;
}

const CHART_COLORS = [
  'var(--amex-brand)',
  'var(--amex-ok)',
  'var(--amex-purple)',
  'var(--amex-amber)',
  'var(--amex-info)',
  'var(--amex-danger)',
];

function DonutChart({
  items,
  total,
}: {
  items: Array<{ name: string; count: number; pctCount: number }>;
  total: number;
}) {
  const radius = 44;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 18, flexWrap: 'wrap' }}>
      <svg width="116" height="116" viewBox="0 0 116 116" aria-label="Distribución por tipo de empaque">
        <circle
          cx="58"
          cy="58"
          r={radius}
          fill="none"
          stroke="var(--amex-surface-subtle)"
          strokeWidth="16"
        />
        {items.slice(0, 6).map((item, idx) => {
          const slice = total > 0 ? (item.count / total) * circumference : 0;
          const dashArray = `${slice} ${circumference - slice}`;
          const el = (
            <circle
              key={item.name}
              cx="58"
              cy="58"
              r={radius}
              fill="none"
              stroke={CHART_COLORS[idx % CHART_COLORS.length]}
              strokeWidth="16"
              strokeDasharray={dashArray}
              strokeDashoffset={-offset}
              transform="rotate(-90 58 58)"
            />
          );
          offset += slice;
          return el;
        })}
        <text
          x="58"
          y="55"
          textAnchor="middle"
          fill="var(--amex-ink)"
          fontSize="16"
          fontWeight="700"
          className="amex-mono"
        >
          {total}
        </text>
        <text
          x="58"
          y="70"
          textAnchor="middle"
          fill="var(--amex-ink-muted)"
          fontSize="9.5"
          fontWeight="600"
        >
          BULTOS
        </text>
      </svg>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, flex: 1, minWidth: 140 }}>
        {items.slice(0, 6).map((item, idx) => (
          <div key={item.name} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, fontSize: 12 }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
              <span
                style={{
                  width: 9,
                  height: 9,
                  borderRadius: 3,
                  background: CHART_COLORS[idx % CHART_COLORS.length],
                  flexShrink: 0,
                }}
              />
              <span style={{ fontWeight: 600, color: 'var(--amex-ink)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {item.name}
              </span>
            </span>
            <span className="amex-mono" style={{ color: 'var(--amex-ink-muted)', fontSize: 11.5 }}>
              {item.count} ({item.pctCount}%)
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function ControlMiamiAnalytics({
  summary,
  startDate,
  endDate,
  onFilterConsignatario,
  onFilterEmpaque,
  onFilterRack,
}: ControlMiamiAnalyticsProps) {
  const [trendMetric, setTrendMetric] = useState<'count' | 'pesoKg'>('count');

  const maxDayVal = Math.max(
    1,
    ...summary.porDia.map((d) => (trendMetric === 'count' ? d.count : d.pesoKg))
  );
  const maxConsigneeCount = Math.max(1, ...summary.porConsignatario.map((c) => c.count));
  const maxWeightBucketCount = Math.max(1, ...summary.porRangoPeso.map((b) => b.count));
  const maxRackCount = Math.max(1, ...summary.porRack.map((r) => r.count));
  const maxHourCount = Math.max(1, ...summary.porHora.map((h) => h.count));

  if (summary.totalPaquetes === 0) {
    return (
      <div className="cm-panel" style={{ padding: '48px 20px', textAlign: 'center' }}>
        <BarChart3 size={28} style={{ color: 'var(--amex-ink-faint)', margin: '0 auto 10px' }} />
        <div style={{ fontWeight: 700, fontSize: 14, color: 'var(--amex-ink)' }}>
          Sin datos analíticos para el rango seleccionado
        </div>
        <div style={{ fontSize: 12.5, color: 'var(--amex-ink-muted)', marginTop: 4 }}>
          Amplía el periodo (ej. Últimos 7 o 30 días) o limpia los filtros activos para ver las estadísticas.
        </div>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {/* KPIs ejecutivos de analítica */}
      <div className="cm-kpi-grid">
        <div className="cm-kpi">
          <div className="cm-kpi-head">
            <span className="cm-kpi-label">Bultos analizados</span>
            <Package size={14} style={{ color: 'var(--amex-brand)' }} />
          </div>
          <div className="cm-kpi-value amex-mono">{summary.totalPaquetes}</div>
          <div className="cm-kpi-meta amex-mono">
            {summary.diasConActividad} día(s) · {startDate === endDate ? startDate : `${startDate} → ${endDate}`}
          </div>
        </div>

        <div className="cm-kpi">
          <div className="cm-kpi-head">
            <span className="cm-kpi-label">Peso acumulado</span>
            <Scale size={14} style={{ color: 'var(--amex-ok)' }} />
          </div>
          <div className="cm-kpi-value amex-mono">{summary.totalPesoKg.toFixed(2)} kg</div>
          <div className="cm-kpi-meta amex-mono">
            Prom: {summary.pesoPromedioKg} kg · Máx: {summary.pesoMaxKg} kg
          </div>
        </div>

        <div className="cm-kpi">
          <div className="cm-kpi-head">
            <span className="cm-kpi-label">Consignatarios únicos</span>
            <Users size={14} style={{ color: 'var(--amex-purple)' }} />
          </div>
          <div className="cm-kpi-value amex-mono">{summary.consignatariosUnicos}</div>
          <div className="cm-kpi-meta">
            Top: {summary.porConsignatario[0]?.name || '—'}
          </div>
        </div>

        <div className="cm-kpi">
          <div className="cm-kpi-head">
            <span className="cm-kpi-label">Cobertura foto / ticket</span>
            <Camera size={14} style={{ color: 'var(--amex-info)' }} />
          </div>
          <div className="cm-kpi-value amex-mono">{summary.pctConFoto}%</div>
          <div className="cm-kpi-meta amex-mono">
            {summary.conFotoCount} fotos · {summary.conTicketCount} tickets ({summary.pctConTicket}%)
          </div>
        </div>
      </div>

      {/* Grid de gráficos */}
      <div className="cm-analytics-grid">
        {/* Tendencia diaria */}
        <section className="cm-panel cm-span-2">
          <div className="cm-panel-head">
            <div>
              <h3 className="cm-panel-title">
                <BarChart3 size={14} style={{ color: 'var(--amex-brand)' }} />
                <span>Tendencia diaria de recepción</span>
              </h3>
              <span className="cm-panel-sub">
                Evolución por fecha (hora Lima) dentro del periodo consultado
              </span>
            </div>
            <div className="amex-segmented">
              <button
                type="button"
                className={`amex-segmented-btn ${trendMetric === 'count' ? 'is-active' : ''}`}
                onClick={() => setTrendMetric('count')}
              >
                Paquetes
              </button>
              <button
                type="button"
                className={`amex-segmented-btn ${trendMetric === 'pesoKg' ? 'is-active' : ''}`}
                onClick={() => setTrendMetric('pesoKg')}
              >
                Peso (kg)
              </button>
            </div>
          </div>

          <div className="cm-col-chart">
            {summary.porDia.map((d) => {
              const val = trendMetric === 'count' ? d.count : d.pesoKg;
              const pct = Math.max(4, Math.round((val / maxDayVal) * 100));
              const shortDate = d.date.length >= 10 ? `${d.date.slice(8, 10)}/${d.date.slice(5, 7)}` : d.date;
              return (
                <div
                  key={d.date}
                  className="cm-col-item"
                  title={`${d.date}: ${d.count} paquetes · ${d.pesoKg} kg`}
                >
                  <span className="cm-col-value">
                    {trendMetric === 'count' ? d.count : d.pesoKg.toFixed(0)}
                  </span>
                  <div className="cm-col-bar-wrap">
                    <div
                      className={`cm-col-bar ${trendMetric === 'pesoKg' ? 'cm-col-bar--ok' : ''}`}
                      style={{ height: `${pct}%` }}
                    />
                  </div>
                  <span className="cm-col-label">{shortDate}</span>
                </div>
              );
            })}
          </div>
        </section>

        {/* Top 10 Consignatarios */}
        <section className="cm-panel">
          <div className="cm-panel-head">
            <h3 className="cm-panel-title">
              <Users size={14} style={{ color: 'var(--amex-purple)' }} />
              <span>Top consignatarios</span>
            </h3>
            <span className="cm-panel-sub">Clic para filtrar en 20.1</span>
          </div>
          <div className="cm-bar-list">
            {summary.porConsignatario.slice(0, 10).map((cli) => (
              <button
                key={cli.name}
                type="button"
                className="cm-bar-row cm-bar-row--clickable"
                onClick={() => onFilterConsignatario(cli.name)}
                title={`Filtrar tabla por ${cli.name}`}
              >
                <div className="cm-bar-meta">
                  <span className="cm-bar-name" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    <span>{cli.name}</span>
                    <ArrowUpRight size={11} style={{ color: 'var(--amex-ink-faint)' }} />
                  </span>
                  <span className="cm-bar-val">
                    {cli.count} ({cli.pctCount}%) · {cli.pesoKg} kg
                  </span>
                </div>
                <div className="cm-bar-track">
                  <div
                    className="cm-bar-fill"
                    style={{
                      width: `${Math.max(3, (cli.count / maxConsigneeCount) * 100)}%`,
                      background: 'var(--amex-purple)',
                    }}
                  />
                </div>
              </button>
            ))}
          </div>
        </section>

        {/* Distribución por tipo de empaque */}
        <section className="cm-panel">
          <div className="cm-panel-head">
            <h3 className="cm-panel-title">
              <Layers size={14} style={{ color: 'var(--amex-brand)' }} />
              <span>Tipos de empaque</span>
            </h3>
            <span className="cm-panel-sub">{summary.porEmpaque.length} tipo(s)</span>
          </div>
          <DonutChart items={summary.porEmpaque} total={summary.totalPaquetes} />
          <div style={{ marginTop: 12, display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {summary.porEmpaque.slice(0, 6).map((emp) => (
              <button
                key={emp.name}
                type="button"
                onClick={() => onFilterEmpaque(emp.name)}
                className="amex-btn"
                style={{ height: 26, fontSize: 11, padding: '0 8px' }}
              >
                <span>{emp.name}</span>
                <span className="amex-mono" style={{ color: 'var(--amex-ink-muted)' }}>{emp.pesoKg} kg</span>
              </button>
            ))}
          </div>
        </section>

        {/* Rangos de peso */}
        <section className="cm-panel">
          <div className="cm-panel-head">
            <h3 className="cm-panel-title">
              <Scale size={14} style={{ color: 'var(--amex-ok)' }} />
              <span>Distribución por peso (kg)</span>
            </h3>
            <span className="cm-panel-sub">Prom. {summary.pesoPromedioKg} kg/bulto</span>
          </div>
          <div className="cm-bar-list">
            {summary.porRangoPeso.map((b) => (
              <div key={b.name} className="cm-bar-row">
                <div className="cm-bar-meta">
                  <span className="cm-bar-name amex-mono">{b.name}</span>
                  <span className="cm-bar-val">
                    {b.count} ({b.pctCount}%) · {b.pesoKg} kg
                  </span>
                </div>
                <div className="cm-bar-track">
                  <div
                    className="cm-bar-fill"
                    style={{
                      width: `${b.count > 0 ? Math.max(3, (b.count / maxWeightBucketCount) * 100) : 0}%`,
                      background: 'var(--amex-ok)',
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Top Racks Miami + Estados TIB */}
        <section className="cm-panel" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div>
            <div className="cm-panel-head" style={{ marginBottom: 8 }}>
              <h3 className="cm-panel-title">
                <MapPin size={14} style={{ color: 'var(--amex-amber)' }} />
                <span>Top racks en Miami</span>
              </h3>
              <span className="cm-panel-sub">Clic para filtrar</span>
            </div>
            <div className="cm-bar-list">
              {summary.porRack.slice(0, 6).map((rk) => (
                <button
                  key={rk.name}
                  type="button"
                  className="cm-bar-row cm-bar-row--clickable"
                  onClick={() => onFilterRack(rk.name)}
                >
                  <div className="cm-bar-meta">
                    <span className="cm-bar-name amex-mono">{rk.name}</span>
                    <span className="cm-bar-val">
                      {rk.count} ({rk.pctCount}%) · {rk.pesoKg} kg
                    </span>
                  </div>
                  <div className="cm-bar-track">
                    <div
                      className="cm-bar-fill"
                      style={{
                        width: `${Math.max(3, (rk.count / maxRackCount) * 100)}%`,
                        background: 'var(--amex-amber)',
                      }}
                    />
                  </div>
                </button>
              ))}
            </div>
          </div>

          <div style={{ borderTop: '1px solid var(--amex-border-subtle)', paddingTop: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
              <span className="cm-panel-title" style={{ fontSize: 11.5 }}>
                <FileText size={13} style={{ color: 'var(--amex-info)' }} />
                <span>Estados TIB</span>
              </span>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {summary.porEstado.map((st) => (
                <span key={st.name} className="amex-status-tag amex-mono">
                  <span>{st.name}</span>
                  <strong>{st.count}</strong>
                  <span style={{ opacity: 0.7 }}>({st.pctCount}%)</span>
                </span>
              ))}
            </div>
          </div>
        </section>

        {/* Horas pico */}
        <section className="cm-panel cm-span-2">
          <div className="cm-panel-head">
            <div>
              <h3 className="cm-panel-title">
                <Clock size={14} style={{ color: 'var(--amex-amber)' }} />
                <span>Horas pico de recepción (Miami)</span>
              </h3>
              <span className="cm-panel-sub">
                Primera recepción: {summary.primeraHora || '—'} · Última recepción: {summary.ultimaHora || '—'}
              </span>
            </div>
          </div>
          <div className="cm-col-chart" style={{ height: 128 }}>
            {summary.porHora.map((h) => {
              const pct = h.count > 0 ? Math.max(5, Math.round((h.count / maxHourCount) * 100)) : 0;
              return (
                <div
                  key={h.hour}
                  className="cm-col-item"
                  style={{ minWidth: 20 }}
                  title={`${h.label}: ${h.count} paquetes · ${h.pesoKg} kg`}
                >
                  <span className="cm-col-value">{h.count > 0 ? h.count : ''}</span>
                  <div className="cm-col-bar-wrap">
                    <div
                      className="cm-col-bar cm-col-bar--amber"
                      style={{ height: `${pct}%`, opacity: h.count > 0 ? 1 : 0.15 }}
                    />
                  </div>
                  <span className="cm-col-label">{String(h.hour).padStart(2, '0')}</span>
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
}
