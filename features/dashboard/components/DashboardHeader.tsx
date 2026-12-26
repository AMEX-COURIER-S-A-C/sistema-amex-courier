'use client';

import React from 'react';
import { Plus, RefreshCw } from 'lucide-react';
import { TimeFilter } from '../types';

interface DashboardHeaderProps {
  timeFilter: TimeFilter;
  onChangeTimeFilter: (filter: TimeFilter) => void;
  isRefreshing: boolean;
  onRefresh: () => void;
  onNewPackage?: () => void;
  onNavigateTab?: (tabId: string) => void;
}

const TIME_TABS: ReadonlyArray<{ key: TimeFilter; label: string }> = [
  { key: 'TODAY', label: 'Hoy' },
  { key: 'WEEK', label: '7D' },
  { key: 'MONTH', label: 'Mes' },
  { key: 'ALL', label: 'Todo' },
];

export function DashboardHeader({
  timeFilter,
  onChangeTimeFilter,
  isRefreshing,
  onRefresh,
  onNewPackage,
}: DashboardHeaderProps) {
  return (
    <header className="ops-header">
      <div className="ops-header__left">
        <h1 className="ops-header__title">Panel Operativo</h1>
        <span className="ops-header__meta">
          <span>Sede Lince</span>
          <span aria-hidden="true">·</span>
          <span>Custodia WMS, entregas y catálogo TIB</span>
        </span>
      </div>

      <div className="ops-header__controls">
        <div className="amex-segmented" role="group" aria-label="Período de métricas">
          {TIME_TABS.map((tab) => {
            const isActive = timeFilter === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => onChangeTimeFilter(tab.key)}
                className={`amex-segmented-btn ${isActive ? 'is-active' : ''}`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={onRefresh}
          className="amex-btn amex-btn--icon"
          title="Actualizar métricas"
          aria-label="Actualizar métricas"
          disabled={isRefreshing}
        >
          <RefreshCw size={14} strokeWidth={1.75} className={isRefreshing ? 'animate-spin' : ''} />
        </button>

        {onNewPackage && (
          <button
            type="button"
            onClick={onNewPackage}
            className="amex-btn amex-btn--primary"
          >
            <Plus size={14} strokeWidth={2} />
            <span>Nuevo WR</span>
          </button>
        )}
      </div>
    </header>
  );
}
