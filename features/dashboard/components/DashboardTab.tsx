'use client';

import React, { useState } from 'react';
import { useDashboardMetrics } from '../hooks/useDashboardMetrics';
import { DashboardHeader } from './DashboardHeader';
import { ExecutiveKpiGrid } from './ExecutiveKpiGrid';
import { LogisticsPipelineSection } from './LogisticsPipelineSection';
import { ActivityVelocityChart } from './ActivityVelocityChart';
import { DailyTasksSection } from './DailyTasksSection';
import { AnalyticsChartsSection } from './AnalyticsChartsSection';
import { LivePackagesStream } from './LivePackagesStream';
import type { DashboardTabProps } from '../types';
import '../styles/dashboard-precision.css';
import '../styles/dashboard-mobile.css';

export default function DashboardTab({
  paquetes = [],
  clientes = [],
  onNavigateTab,
  onNewPackage,
  onPrintLabel,
  onViewPdf,
  onRefreshData,
}: DashboardTabProps) {
  const [isRefreshing, setIsRefreshing] = useState(false);

  const {
    timeFilter,
    setTimeFilter,
    packageFilter,
    setPackageFilter,
    searchQuery,
    setSearchQuery,
    referenceNowMs,
    kpis,
    dailyTasks,
    shelfStats,
    deliveryChannels,
    packageTypes,
    pipelineStages,
    dailyActivity,
    filteredPaquetes,
  } = useDashboardMetrics({
    paquetes,
    clientes,
  });

  const handleRefresh = async () => {
    if (!onRefreshData) return;
    try {
      setIsRefreshing(true);
      await onRefreshData();
    } finally {
      window.setTimeout(() => setIsRefreshing(false), 350);
    }
  };

  return (
    <div className="ops-canvas">
      {/* 1. Cabecera plana */}
      <DashboardHeader
        timeFilter={timeFilter}
        onChangeTimeFilter={setTimeFilter}
        isRefreshing={isRefreshing}
        onRefresh={handleRefresh}
        onNewPackage={onNewPackage}
        onNavigateTab={onNavigateTab}
      />

      {/* 2. Banda de 4 KPIs reales con tipografía tabular */}
      <ExecutiveKpiGrid
        kpis={kpis}
        timeFilter={timeFilter}
        onNavigateTab={onNavigateTab}
      />

      {/* 3. Tira continua de estado operativo real */}
      <LogisticsPipelineSection
        stages={pipelineStages}
        activeFilter={packageFilter}
        onSelectFilter={setPackageFilter}
        onNavigateTab={onNavigateTab}
      />

      {/* 4. Vista operativa principal 2 columnas (Prioridades + Tabla en vivo) */}
      <div className="ops-main-grid">
        <DailyTasksSection
          tasks={dailyTasks}
          activeFilter={packageFilter}
          onSelectFilter={setPackageFilter}
          onNavigateTab={onNavigateTab}
        />

        <LivePackagesStream
          paquetes={filteredPaquetes}
          referenceNowMs={referenceNowMs}
          allPaquetesCount={kpis.totalPaquetes}
          linceCount={kpis.paquetesEnLince}
          rezagadosCount={kpis.paquetesRezagadosCount}
          entregadosCount={kpis.paquetesEntregados}
          packageFilter={packageFilter}
          onChangeFilter={setPackageFilter}
          searchQuery={searchQuery}
          onChangeSearch={setSearchQuery}
          onPrintLabel={onPrintLabel}
          onViewPdf={onViewPdf}
          onNavigateTab={onNavigateTab}
        />
      </div>

      {/* 5. Bloque analítico secundario: Actividad diaria + WMS y Entregas/Empaques */}
      <ActivityVelocityChart data={dailyActivity} />

      <AnalyticsChartsSection
        shelfStats={shelfStats}
        deliveryChannels={deliveryChannels}
        packageTypes={packageTypes}
        totalLinceCount={kpis.paquetesEnLince}
        totalLinceWeightKg={kpis.totalPesoKgLince}
        totalDeliveredCount={kpis.paquetesEntregados}
        unslottedCount={kpis.paquetesSinUbicar}
        onNavigateTab={onNavigateTab}
      />
    </div>
  );
}
