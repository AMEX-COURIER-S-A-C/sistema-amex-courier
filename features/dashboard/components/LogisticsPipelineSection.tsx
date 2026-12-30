'use client';

import React from 'react';
import type { PipelineStageStat, PackageStatusFilter } from '../types';

interface LogisticsPipelineSectionProps {
  stages: PipelineStageStat[];
  activeFilter?: PackageStatusFilter;
  onSelectFilter?: (filter: PackageStatusFilter) => void;
  onNavigateTab: (tabId: string) => void;
}

export function LogisticsPipelineSection({
  stages,
  activeFilter,
  onSelectFilter,
  onNavigateTab,
}: LogisticsPipelineSectionProps) {
  return (
    <section className="ops-pipeline-strip" aria-label="Estado operativo de carga">
      <div className="ops-pipeline-strip__head">
        <span className="ops-pipeline-strip__title">
          Estado operativo de carga · Almacén Lince y entregas
        </span>
        {activeFilter && activeFilter !== 'ALL' && onSelectFilter && (
          <button
            type="button"
            onClick={() => onSelectFilter('ALL')}
            className="amex-btn amex-btn--ghost"
            style={{ height: 22, padding: '0 8px', fontSize: 11.5 }}
          >
            Mostrar todo
          </button>
        )}
      </div>

      <div className="ops-pipeline-row">
        {stages.map((stage, idx) => {
          const isSelected = Boolean(
            stage.statusFilterKey && activeFilter === stage.statusFilterKey
          );
          const barColor = isSelected ? 'var(--amex-brand)' : stage.color || 'var(--amex-ink-muted)';

          return (
            <button
              key={stage.id}
              type="button"
              className={`ops-stage-btn ${isSelected ? 'is-active' : ''}`}
              onClick={() => {
                if (stage.statusFilterKey && onSelectFilter) {
                  onSelectFilter(isSelected ? 'ALL' : stage.statusFilterKey);
                } else if (stage.targetTab) {
                  onNavigateTab(stage.targetTab);
                }
              }}
              title={stage.sublabel}
            >
              <div className="ops-stage-btn__top">
                <span className="ops-stage-btn__label">{stage.label}</span>
                <span className="ops-stage-btn__step">
                  {String(idx + 1).padStart(2, '0')}
                </span>
              </div>

              <div className="ops-stage-btn__metrics">
                <span className="ops-stage-btn__count">
                  {stage.count.toLocaleString('es-PE')}
                </span>
                <span className="ops-stage-btn__pct">
                  {stage.percentage}%
                  {stage.pctReferenceLabel ? ` ${stage.pctReferenceLabel}` : ''}
                </span>
              </div>

              <div className="ops-stage-btn__bar">
                <div
                  className="ops-stage-btn__bar-fill"
                  style={{
                    width: `${stage.count > 0 ? Math.max(4, Math.min(100, stage.percentage)) : 0}%`,
                    background: barColor,
                  }}
                />
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}
