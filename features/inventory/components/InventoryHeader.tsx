'use client';

import React, { useState } from 'react';
import { RefreshCw, Check, PackagePlus } from 'lucide-react';
import { Paquete } from '@/types';
import ExcelExportDropdown from './ExcelExportDropdown';
import TibOperationsDropdown from './TibOperationsDropdown';
import ClipboardCopyDropdown from './ClipboardCopyDropdown';
import InventoryStatsCards from './InventoryStatsCards';
import PhysicalInventoryPdfButton from './PhysicalInventoryPdfButton';
import { soundEffects } from '@/lib/audio/soundEffects';

export interface InventoryHeaderProps {
  paquetes: Paquete[];
  filteredPaquetes: Paquete[];
  selectedIds: string[];
  missingTibImagesCount?: number;
  onOpenSyncTibModal?: () => void;
  onOpenBulkWrModal?: () => void;
  onOpenSyncTibImagesModal?: () => void;
  onOpenDetectTibChangesModal?: () => void;
  onExportExcel: () => void;
  onRefreshData?: () => Promise<void> | void;
  onNewPackage: () => void;
  statusAmexFilter?: string;
  setStatusAmexFilter?: (status: string) => void;
  locationFilter?: string;
  shelfFilter?: string[];
  floorFilter?: string;
  serverExistenciasActivas?: number;
  serverPesoTotalKg?: number;
  children?: React.ReactNode;
}

export default function InventoryHeader({
  paquetes,
  filteredPaquetes,
  selectedIds,
  missingTibImagesCount = 0,
  onOpenSyncTibModal,
  onOpenBulkWrModal,
  onOpenSyncTibImagesModal,
  onOpenDetectTibChangesModal,
  onRefreshData,
  onNewPackage,
  statusAmexFilter,
  setStatusAmexFilter,
  locationFilter,
  shelfFilter,
  floorFilter,
  serverExistenciasActivas,
  serverPesoTotalKg,
  children
}: InventoryHeaderProps) {
  const [refreshState, setRefreshState] = useState<'idle' | 'loading' | 'success'>('idle');
  const [lastRefreshedAt, setLastRefreshedAt] = useState<string | null>(null);

  const handleRefresh = async () => {
    if (!onRefreshData || refreshState === 'loading') return;
    setRefreshState('loading');
    const startTime = Date.now();
    try {
      await onRefreshData();
      const elapsed = Date.now() - startTime;
      if (elapsed < 450) {
        await new Promise(resolve => setTimeout(resolve, 450 - elapsed));
      }
      setRefreshState('success');
      const now = new Date();
      setLastRefreshedAt(
        now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
      );
      soundEffects.playSuccess();
      setTimeout(() => {
        setRefreshState('idle');
      }, 1800);
    } catch (err) {
      console.error('Error al sincronizar datos de inventario:', err);
      soundEffects.playNotFound();
      setRefreshState('idle');
    }
  };

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 12,
        paddingBottom: 12,
        borderBottom: '1px solid var(--amex-border, #e2e6ed)',
      }}
    >
      {/* Fila superior: Título plano + Métricas compactas */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '10px 16px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
          <h1
            style={{
              fontSize: 16,
              fontWeight: 700,
              color: 'var(--amex-ink, #0f172a)',
              margin: 0,
              letterSpacing: '-0.015em',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 8,
            }}
          >
            <span>Inventario</span>
            <span className="amex-status-tag amex-mono" style={{ fontSize: 10.5 }}>03</span>
          </h1>
          <span style={{ fontSize: 12, color: 'var(--amex-ink-muted, #64748b)' }}>
            Existencias activas, ubicaciones WMS y entregas
          </span>
        </div>

        <InventoryStatsCards
          paquetes={paquetes}
          statusAmexFilter={statusAmexFilter}
          setStatusAmexFilter={setStatusAmexFilter}
          serverExistenciasActivas={serverExistenciasActivas}
          serverPesoTotalKg={serverPesoTotalKg}
        />
      </div>

      {/* Fila de acciones operativas uniformes */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <TibOperationsDropdown
            onOpenSyncTibModal={onOpenSyncTibModal}
            onOpenBulkWrModal={onOpenBulkWrModal}
            onOpenSyncTibImagesModal={onOpenSyncTibImagesModal}
            onOpenDetectTibChangesModal={onOpenDetectTibChangesModal}
            missingTibImagesCount={missingTibImagesCount}
          />

          <ExcelExportDropdown
            paquetes={paquetes}
            filteredPaquetes={filteredPaquetes}
            selectedIds={selectedIds}
            locationFilter={locationFilter}
            shelfFilter={shelfFilter}
            floorFilter={floorFilter}
          />

          <PhysicalInventoryPdfButton paquetes={paquetes} />

          <ClipboardCopyDropdown
            paquetes={paquetes}
            filteredPaquetes={filteredPaquetes}
            selectedIds={selectedIds}
          />
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          {onRefreshData && (
            <button
              type="button"
              onClick={handleRefresh}
              disabled={refreshState === 'loading'}
              className={`amex-btn ${
                refreshState === 'success' ? '' : ''
              }`}
              style={
                refreshState === 'success'
                  ? { background: 'var(--amex-ok-bg, #f0fdf4)', borderColor: 'var(--amex-ok-border, #bbf7d0)', color: 'var(--amex-ok, #15803d)' }
                  : undefined
              }
              title={
                lastRefreshedAt
                  ? `Última sincronización: ${lastRefreshedAt}`
                  : 'Sincronizar inventario con Supabase'
              }
            >
              {refreshState === 'loading' ? (
                <RefreshCw size={13} strokeWidth={1.75} className="animate-spin" />
              ) : refreshState === 'success' ? (
                <Check size={13} strokeWidth={2} />
              ) : (
                <RefreshCw size={13} strokeWidth={1.75} />
              )}
              <span>
                {refreshState === 'loading'
                  ? 'Sincronizando...'
                  : refreshState === 'success'
                  ? 'Actualizado'
                  : 'Actualizar'}
              </span>
              {lastRefreshedAt && refreshState === 'idle' && (
                <span className="amex-mono" style={{ fontSize: 10.5, color: 'var(--amex-ink-muted, #64748b)' }}>
                  {lastRefreshedAt.slice(0, 5)}
                </span>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={onNewPackage}
            className="amex-btn amex-btn--primary"
          >
            <PackagePlus size={14} strokeWidth={1.9} />
            <span>Ingresar Paquete</span>
          </button>
        </div>
      </div>

      {children && <div>{children}</div>}
    </div>
  );
}
