'use client';

import React, { useState } from 'react';
import type { DailyActivityDataPoint } from '../types';

interface ActivityVelocityChartProps {
  data: DailyActivityDataPoint[];
}

export function ActivityVelocityChart({ data }: ActivityVelocityChartProps) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [activeSeries, setActiveSeries] = useState<'ALL' | 'INGRESOS' | 'ENTREGAS'>('ALL');

  if (!data || data.length === 0) {
    return null;
  }

  const width = 880;
  const height = 190;
  const padding = { top: 16, right: 24, bottom: 32, left: 36 };
  const chartWidth = width - padding.left - padding.right;
  const chartHeight = height - padding.top - padding.bottom;

  const totalIngresos = data.reduce((acc, d) => acc + d.ingresos, 0);
  const totalEntregas = data.reduce((acc, d) => acc + d.entregas, 0);
  const promedioDiario = Math.round((totalIngresos / data.length) * 10) / 10;

  const maxVal = Math.max(...data.map((d) => Math.max(d.ingresos, d.entregas)), 5);
  const yMax = Math.ceil(maxVal * 1.2);

  const getX = (idx: number) => {
    if (data.length <= 1) return padding.left + chartWidth / 2;
    return padding.left + (idx / (data.length - 1)) * chartWidth;
  };

  const getY = (val: number) => padding.top + chartHeight - (val / yMax) * chartHeight;

  const ingresoPoints = data.map((d, i) => `${getX(i)},${getY(d.ingresos)}`).join(' ');
  const entregaPoints = data.map((d, i) => `${getX(i)},${getY(d.entregas)}`).join(' ');
  const yGridLines = [0, Math.round(yMax / 2), yMax];
  const activePoint = hoveredIdx !== null ? data[hoveredIdx] : null;

  return (
    <section className="amex-panel" style={{ overflow: 'hidden' }} aria-label="Flujo diario de operación">
      <div className="ops-panel-head">
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
          <h2 className="ops-panel-title">Actividad diaria</h2>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, fontSize: 11.5, color: 'var(--amex-ink-muted, #64748b)' }}>
            <span>
              <span className="amex-dot" style={{ display: 'inline-block', background: '#1e40af', marginRight: 5 }} />
              Ingresos <strong className="amex-mono" style={{ color: 'var(--amex-ink, #0f172a)' }}>{totalIngresos}</strong>
            </span>
            <span>
              <span className="amex-dot" style={{ display: 'inline-block', background: '#15803d', marginRight: 5 }} />
              Entregas <strong className="amex-mono" style={{ color: 'var(--amex-ink, #0f172a)' }}>{totalEntregas}</strong>
            </span>
            <span>
              Prom. <strong className="amex-mono" style={{ color: 'var(--amex-ink, #0f172a)' }}>{promedioDiario}/día</strong>
            </span>
          </div>
        </div>

        <div className="amex-segmented" role="group" aria-label="Series del gráfico">
          {(
            [
              { key: 'ALL', label: 'Ambas' },
              { key: 'INGRESOS', label: 'Ingresos' },
              { key: 'ENTREGAS', label: 'Entregas' },
            ] as const
          ).map((s) => (
            <button
              key={s.key}
              type="button"
              onClick={() => setActiveSeries(s.key)}
              className={`amex-segmented-btn ${activeSeries === s.key ? 'is-active' : ''}`}
              style={{ height: 22, padding: '0 8px', fontSize: 11 }}
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>

      <div style={{ padding: '12px 14px 10px', position: 'relative' }}>
        {activePoint && (
          <div
            style={{
              position: 'absolute',
              top: 12,
              right: 16,
              background: 'var(--amex-surface, #ffffff)',
              border: '1px solid var(--amex-border-strong, #cbd2df)',
              borderRadius: 6,
              padding: '6px 10px',
              fontSize: 11.5,
              color: 'var(--amex-ink, #0f172a)',
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              zIndex: 2,
              pointerEvents: 'none',
            }}
          >
            <strong>{activePoint.label}</strong>
            <span className="amex-mono" style={{ color: 'var(--amex-brand, #1e40af)' }}>Ing: {activePoint.ingresos}</span>
            <span className="amex-mono" style={{ color: 'var(--amex-ok, #15803d)' }}>Ent: {activePoint.entregas}</span>
          </div>
        )}

        <svg
          viewBox={`0 0 ${width} ${height}`}
          style={{ width: '100%', height: 'auto', display: 'block', overflow: 'visible' }}
          onMouseLeave={() => setHoveredIdx(null)}
        >
          {yGridLines.map((val) => (
            <g key={val}>
              <line
                x1={padding.left}
                y1={getY(val)}
                x2={width - padding.right}
                y2={getY(val)}
                stroke="var(--amex-border-subtle, #edf0f5)"
                strokeWidth="1"
              />
              <text
                x={padding.left - 8}
                y={getY(val) + 3.5}
                textAnchor="end"
                fill="#94a3b8"
                fontSize="10"
                fontFamily="var(--amex-font-mono, monospace)"
              >
                {val}
              </text>
            </g>
          ))}

          {(activeSeries === 'ALL' || activeSeries === 'INGRESOS') && (
            <polyline
              fill="none"
              stroke="#1e40af"
              strokeWidth="1.75"
              strokeLinejoin="round"
              strokeLinecap="round"
              points={ingresoPoints}
            />
          )}

          {(activeSeries === 'ALL' || activeSeries === 'ENTREGAS') && (
            <polyline
              fill="none"
              stroke="#15803d"
              strokeWidth="1.75"
              strokeLinejoin="round"
              strokeLinecap="round"
              points={entregaPoints}
            />
          )}

          {data.map((d, i) => {
            const x = getX(i);
            const showLabel = data.length <= 14 || i % Math.ceil(data.length / 10) === 0 || i === data.length - 1;
            const isHovered = hoveredIdx === i;

            return (
              <g key={d.date}>
                {isHovered && (
                  <line
                    x1={x}
                    y1={padding.top}
                    x2={x}
                    y2={padding.top + chartHeight}
                    stroke="var(--amex-border-strong, #cbd2df)"
                    strokeDasharray="3 3"
                    strokeWidth="1"
                  />
                )}
                {(activeSeries === 'ALL' || activeSeries === 'INGRESOS') && (
                  <circle cx={x} cy={getY(d.ingresos)} r={isHovered ? 3.5 : 2} fill="var(--amex-brand, #1e40af)" />
                )}
                {(activeSeries === 'ALL' || activeSeries === 'ENTREGAS') && (
                  <circle cx={x} cy={getY(d.entregas)} r={isHovered ? 3.5 : 2} fill="var(--amex-ok, #15803d)" />
                )}
                {showLabel && (
                  <text
                    x={x}
                    y={height - 10}
                    textAnchor="middle"
                    fill="#64748b"
                    fontSize="10"
                    fontFamily="var(--amex-font-mono, monospace)"
                  >
                    {d.shortLabel}
                  </text>
                )}
                <rect
                  x={x - chartWidth / Math.max(data.length * 2, 2)}
                  y={padding.top}
                  width={chartWidth / Math.max(data.length, 1)}
                  height={chartHeight}
                  fill="transparent"
                  onMouseEnter={() => setHoveredIdx(i)}
                  style={{ cursor: 'crosshair' }}
                />
              </g>
            );
          })}
        </svg>
      </div>
    </section>
  );
}
