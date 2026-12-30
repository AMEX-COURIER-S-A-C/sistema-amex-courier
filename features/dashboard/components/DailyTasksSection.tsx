'use client';

import React from 'react';
import { ArrowRight, CheckCircle2, ChevronRight } from 'lucide-react';
import type { DailyTaskItem, PackageStatusFilter } from '../types';

interface DailyTasksSectionProps {
  tasks: DailyTaskItem[];
  activeFilter?: PackageStatusFilter;
  onSelectFilter?: (filter: PackageStatusFilter) => void;
  onNavigateTab: (tabId: string, params?: unknown) => void;
}

export function DailyTasksSection({
  tasks,
  activeFilter,
  onSelectFilter,
  onNavigateTab,
}: DailyTasksSectionProps) {
  const getDotColor = (urgency: DailyTaskItem['urgency']) => {
    switch (urgency) {
      case 'critical':
        return 'var(--amex-danger)';
      case 'warning':
        return 'var(--amex-amber)';
      case 'info':
        return 'var(--amex-brand)';
      default:
        return 'var(--amex-ok)';
    }
  };

  return (
    <section className="amex-panel" style={{ overflow: 'hidden' }} aria-label="Prioridades operativas">
      <div className="ops-panel-head">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <h2 className="ops-panel-title">Prioridades del turno</h2>
          <span
            className={`amex-status-tag ${
              tasks.length > 0 ? 'amex-status-tag--amber' : 'amex-status-tag--ok'
            }`}
          >
            {tasks.length} {tasks.length === 1 ? 'alerta' : 'alertas'}
          </span>
        </div>

        <button
          type="button"
          className="amex-btn amex-btn--ghost"
          style={{ height: 24, padding: '0 8px', fontSize: 11.5 }}
          onClick={() => onNavigateTab('mm-lince')}
        >
          <span>Inventario</span>
          <ArrowRight size={12} strokeWidth={1.75} />
        </button>
      </div>

      {tasks.length === 0 ? (
        <div
            style={{
              padding: '20px 16px',
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              fontSize: 12.5,
              color: 'var(--amex-ink-secondary)',
            }}
          >
            <CheckCircle2 size={16} strokeWidth={1.75} style={{ color: 'var(--amex-ok)', flexShrink: 0 }} />
          <span>Sin excepciones abiertas. Almacén Lince al día.</span>
        </div>
      ) : (
        <div className="ops-task-list">
          {tasks.map((task) => {
            const isSelected = Boolean(
              task.statusFilterKey && activeFilter === task.statusFilterKey
            );

            return (
              <button
                key={task.id}
                type="button"
                className="ops-task-item"
                style={
                  isSelected
                    ? { background: 'var(--amex-brand-subtle)', boxShadow: 'inset 3px 0 0 var(--amex-brand)' }
                    : undefined
                }
                onClick={() => {
                  if (task.statusFilterKey && onSelectFilter) {
                    onSelectFilter(isSelected ? 'ALL' : task.statusFilterKey);
                  } else {
                    onNavigateTab(task.targetTab, task.targetParams);
                  }
                }}
              >
                <div className="ops-task-item__body">
                  <div className="ops-task-item__title">
                    <span
                      className="amex-dot"
                      style={{ background: getDotColor(task.urgency) }}
                      aria-hidden="true"
                    />
                    <span>{task.title}</span>
                  </div>
                  <div className="ops-task-item__desc">{task.description}</div>
                  {task.amountText && (
                    <div
                      className="amex-mono"
                      style={{ fontSize: 11, color: 'var(--amex-ink-secondary)', marginTop: 4 }}
                    >
                      {task.amountText}
                    </div>
                  )}
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                  <span className="ops-task-item__count">
                    {task.count.toLocaleString('es-PE')}
                  </span>
                  <ChevronRight size={14} strokeWidth={1.75} style={{ color: 'var(--amex-ink-faint)' }} />
                </div>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
