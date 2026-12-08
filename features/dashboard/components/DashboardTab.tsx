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
import '../styles/dashboard-mobile.css';

export default function DashboardTab({
  paquetes = [],
  clientes = [],
  entregas = [],
  cobros = [],
  onNavigateTab,
  onNewPackage,
  onPrintLabel,
  onViewPdf,
  onRefreshData
}: DashboardTabProps) {
  const [isRefreshing, setIsRefreshing] = useState(false);

  const {
    timeFilter,
    setTimeFilter,
    packageFilter,
    setPackageFilter,
    searchQuery,
    setSearchQuery,
    kpis,
    dailyTasks,
    shelfStats,
    paymentStats,
    deliveryChannels,
    packageTypes,
    pipelineStages,
    dailyActivity,
    filteredPaquetes
  } = useDashboardMetrics({
    paquetes,
    clientes,
    entregas,
    cobros
  });

  const handleRefresh = async () => {
    if (!onRefreshData) return;
    try {
      setIsRefreshing(true);
      await onRefreshData();
    } finally {
      setTimeout(() => setIsRefreshing(false), 500);
    }
  };

  return (
    <div
      className="cmd-container"
      style={{
        display: 'flex',
        flexDirection: 'column',
        width: '100%',
        minHeight: '100%',
        background: '#f8fafc',
        padding: '24px 32px 60px',
        gap: '24px',
        boxSizing: 'border-box'
      }}
    >
      {/* 1. CABECERA OPERATIVA: ESTADO DEL SISTEMA & ACCIONES PRINCIPALES */}
      <DashboardHeader
        timeFilter={timeFilter}
        onChangeTimeFilter={setTimeFilter}
        isRefreshing={isRefreshing}
        onRefresh={handleRefresh}
        onNewPackage={onNewPackage}
        onNavigateTab={onNavigateTab}
      />

      {/* 2. GRID DE KPIS OPERATIVOS (CON MÉTRICA REINA EN RATIO 2.5X) */}
      <ExecutiveKpiGrid
        kpis={kpis}
        onNavigateTab={onNavigateTab}
      />

      {/* 3. PIPELINE DE FLUJO LOGÍSTICO INTEGRAL (MIAMI -> VUELO -> LINCE -> REPARTO -> ENTREGADO) */}
      <LogisticsPipelineSection
        stages={pipelineStages}
        activeFilter={packageFilter}
        onSelectFilter={setPackageFilter}
        onNavigateTab={onNavigateTab}
      />

      {/* 4. GRÁFICO INTERACTIVO DE VELOCIDAD & TENDENCIA DIARIA */}
      <ActivityVelocityChart
        data={dailyActivity}
      />

      {/* 5. TAREAS OPERATIVAS DIARIAS & PRIORIDADES */}
      <DailyTasksSection
        tasks={dailyTasks}
        onNavigateTab={onNavigateTab}
      />

      {/* 6. SECCIÓN ANALÍTICA: CAPACIDAD WMS, CANALES & RECAUDACIÓN (CON DONUT CHART) */}
      <AnalyticsChartsSection
        shelfStats={shelfStats}
        paymentStats={paymentStats}
        deliveryChannels={deliveryChannels}
        packageTypes={packageTypes}
        unslottedCount={kpis.paquetesSinUbicar}
        onNavigateTab={onNavigateTab}
      />

      {/* 7. FLUJO OPERATIVO EN VIVO: CONSOLA DE RASTREO WRs */}
      <LivePackagesStream
        paquetes={filteredPaquetes}
        allPaquetesCount={paquetes.length}
        linceCount={kpis.paquetesEnLince}
        rutaCount={kpis.paquetesEnRuta}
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
  );
}
