'use client';

import React from 'react';
import { ArrowRight } from 'lucide-react';
import type {
  ShelfCapacityStat,
  DeliveryChannelStat,
  PackageTypeStat,
} from '../types';

interface AnalyticsChartsSectionProps {
  shelfStats: ShelfCapacityStat[];
  deliveryChannels: DeliveryChannelStat[];
  packageTypes: PackageTypeStat[];
  totalLinceCount: number;
  totalLinceWeightKg: number;
  totalDeliveredCount: number;
  unslottedCount?: number;
  onNavigateTab: (tabId: string) => void;
}

export function AnalyticsChartsSection({
  shelfStats,
  deliveryChannels,
  packageTypes,
  totalLinceCount,
  totalLinceWeightKg,
  totalDeliveredCount,
  unslottedCount = 0,
  onNavigateTab,
}: AnalyticsChartsSectionProps) {
  return (
    <section className="ops-analytics-row" aria-label="Analítica operativa secundaria">
      {/* 1. Ocupación real WMS · Lince (bultos, kg y % de carga real sin topes ficticios) */}
      <div className="amex-panel" style={{ overflow: 'hidden' }}>
        <div className="ops-panel-head">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <h2 className="ops-panel-title">Ocupación WMS · Lince</h2>
            <span className="amex-mono" style={{ fontSize: 11.5, color: 'var(--amex-ink-secondary, #475569)' }}>
              {totalLinceCount.toLocaleString('es-PE')} bultos ·{' '}
              {totalLinceWeightKg.toLocaleString('es-PE', {
                minimumFractionDigits: 1,
                maximumFractionDigits: 1,
              })}{' '}
              kg
            </span>
          </div>
          <button
            type="button"
            className="amex-btn amex-btn--ghost"
            style={{ height: 24, padding: '0 8px', fontSize: 11.5 }}
            onClick={() => onNavigateTab('mm-lince')}
          >
            <span>Ver almacén</span>
            <ArrowRight size={12} strokeWidth={1.75} />
          </button>
        </div>

        <div style={{ padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: 10 }}>
          {unslottedCount > 0 && (
            <button
              type="button"
              onClick={() => onNavigateTab('mm-lince')}
              style={{
                width: '100%',
                textAlign: 'left',
                padding: '7px 10px',
                borderRadius: 6,
                background: 'var(--amex-danger-bg, #fef2f2)',
                border: '1px solid var(--amex-danger-border, #fecaca)',
                color: 'var(--amex-danger, #b91c1c)',
                fontSize: 12,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              {unslottedCount} bultos sin anaquel asignado
            </button>
          )}

          {shelfStats.length === 0 ? (
            <span style={{ fontSize: 12, color: 'var(--amex-ink-muted, #64748b)' }}>
              Sin bultos en custodia actualmente.
            </span>
          ) : (
            shelfStats.map((shelf) => {
              const isEmpty = shelf.count === 0;
              return (
                <div
                  key={shelf.code}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 4,
                    opacity: isEmpty ? 0.55 : 1,
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'baseline',
                      gap: 8,
                      fontSize: 12,
                    }}
                  >
                    <span style={{ fontWeight: 600, color: 'var(--amex-ink, #0f172a)', minWidth: 0 }}>
                      <span className="amex-mono" style={{ marginRight: 6 }}>
                        {shelf.code}
                      </span>
                      <span style={{ fontWeight: 400, color: 'var(--amex-ink-muted, #64748b)' }}>{shelf.name}</span>
                    </span>
                    <span
                      className="amex-mono"
                      style={{ fontSize: 11.5, color: 'var(--amex-ink-secondary, #475569)', whiteSpace: 'nowrap' }}
                    >
                      <strong style={{ color: 'var(--amex-ink, #0f172a)' }}>
                        {shelf.count.toLocaleString('es-PE')}
                      </strong>{' '}
                      bultos · {shelf.weightKg.toLocaleString('es-PE', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} kg · {shelf.percentage}%
                    </span>
                  </div>
                  <div
                    style={{
                      width: '100%',
                      height: 4,
                      borderRadius: 999,
                      background: 'var(--amex-surface-subtle, #f1f3f6)',
                      overflow: 'hidden',
                    }}
                  >
                    <div
                      style={{
                        width: `${shelf.count > 0 ? Math.max(2, Math.min(100, shelf.percentage)) : 0}%`,
                        height: '100%',
                        background: shelf.color || '#1e40af',
                      }}
                    />
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* 2. Entregas reales por canal y tipos de empaque (sin bancos obsoletos) */}
      <div className="amex-panel" style={{ overflow: 'hidden' }}>
        <div className="ops-panel-head">
          <h2 className="ops-panel-title">Entregas por Canal y Empaques</h2>
          <span className="amex-mono" style={{ fontSize: 12, fontWeight: 600, color: 'var(--amex-ink, #0f172a)' }}>
            {totalDeliveredCount.toLocaleString('es-PE')} entregados
          </span>
        </div>

        <div style={{ padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div
            style={{
              fontSize: 10.5,
              fontWeight: 600,
              textTransform: 'uppercase',
              letterSpacing: '0.04em',
              color: 'var(--amex-ink-muted, #64748b)',
            }}
          >
            Canales de entrega reales
          </div>

          {deliveryChannels.map((ch) => {
            const isEmpty = ch.count === 0;
            return (
              <div
                key={ch.channel}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 4,
                  opacity: isEmpty ? 0.55 : 1,
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'baseline',
                    gap: 8,
                    fontSize: 12,
                  }}
                >
                  <span style={{ color: 'var(--amex-ink, #0f172a)', fontWeight: 500 }}>{ch.label}</span>
                  <span
                    className="amex-mono"
                    style={{ fontSize: 11.5, color: 'var(--amex-ink-secondary, #475569)', whiteSpace: 'nowrap' }}
                  >
                    <strong style={{ color: 'var(--amex-ink, #0f172a)' }}>
                      {ch.count.toLocaleString('es-PE')}
                    </strong>{' '}
                    · {ch.weightKg.toLocaleString('es-PE', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} kg · {ch.percentage}%
                  </span>
                </div>
                <div
                  style={{
                    width: '100%',
                    height: 4,
                    borderRadius: 999,
                    background: 'var(--amex-surface-subtle, #f1f3f6)',
                    overflow: 'hidden',
                  }}
                >
                  <div
                    style={{
                      width: `${ch.count > 0 ? Math.max(2, Math.min(100, ch.percentage)) : 0}%`,
                      height: '100%',
                      background: ch.color || '#1e40af',
                    }}
                  />
                </div>
              </div>
            );
          })}

          {packageTypes.length > 0 && (
            <div style={{ borderTop: '1px solid var(--amex-border-subtle, #edf0f5)', paddingTop: 10, marginTop: 4 }}>
              <div
                style={{
                  fontSize: 10.5,
                  fontWeight: 600,
                  textTransform: 'uppercase',
                  letterSpacing: '0.04em',
                  color: 'var(--amex-ink-muted, #64748b)',
                  marginBottom: 8,
                }}
              >
                Tipos de empaque
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {packageTypes.map((pt) => (
                  <div
                    key={pt.type}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      fontSize: 12,
                      padding: '5px 8px',
                      borderRadius: 6,
                      background: 'var(--amex-canvas, #f8fafc)',
                      border: '1px solid var(--amex-border-subtle, #edf0f5)',
                    }}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: 'var(--amex-ink, #0f172a)', fontWeight: 500 }}>
                      <span
                        className="amex-dot"
                        style={{ background: pt.color }}
                        aria-hidden="true"
                      />
                      <span>{pt.label}</span>
                    </span>
                    <span className="amex-mono" style={{ fontSize: 11.5, color: 'var(--amex-ink-secondary, #475569)' }}>
                      <strong style={{ color: 'var(--amex-ink, #0f172a)' }}>
                        {pt.count.toLocaleString('es-PE')}
                      </strong>{' '}
                      bultos · {pt.totalWeightKg.toLocaleString('es-PE', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} kg ({pt.percentage}%)
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
