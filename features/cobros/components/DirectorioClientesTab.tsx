'use client';

import React, { useState, useCallback } from 'react';
import { RefreshCw, CheckCircle2, AlertCircle, Clock } from 'lucide-react';
import {
  DirectorioClientesView,
  formatSyncTimestampLima,
} from './DirectorioClientesView';
import type { Paquete, Cliente } from '@/types';
import '../styles/cobros-mobile.css';

interface DirectorioClientesTabProps {
  paquetes?: Paquete[];
  clientes?: Cliente[];
  initialClientName?: string;
  onNavigateToCobros?: (clienteNombre?: string) => void;
  onOpenNewClientModal?: () => void;
}

export default function DirectorioClientesTab({
  initialClientName,
}: DirectorioClientesTabProps) {
  const [totalConsignatarios, setTotalConsignatarios] = useState(0);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [syncTick, setSyncTick] = useState(0);
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncFeedback, setSyncFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const handleCatalogMetaChange = useCallback(
    (meta: { total: number; lastSyncedAt: string | null }) => {
      setTotalConsignatarios(meta.total);
      setLastSyncedAt(meta.lastSyncedAt);
    },
    []
  );

  const handleSyncTib = useCallback(async () => {
    if (isSyncing) return;
    setIsSyncing(true);
    setSyncFeedback(null);

    try {
      const res = await fetch('/api/directorio-tib/sync', {
        method: 'POST',
        cache: 'no-store',
      });
      const data = (await res.json()) as {
        ok?: boolean;
        syncedCount?: number;
        durationMs?: number;
        source?: string;
        lastSyncedAt?: string;
        error?: string;
      };

      if (!res.ok || !data.ok) {
        throw new Error(data.error || `Error HTTP ${res.status} durante la sincronización.`);
      }

      const secs = ((data.durationMs || 0) / 1000).toFixed(1);
      setSyncFeedback({
        type: 'success',
        message: `Catálogo sincronizado: ${(data.syncedCount || 0).toLocaleString('es-PE')} consignatarios actualizados en ${secs}s.`,
      });
      if (data.lastSyncedAt) {
        setLastSyncedAt(data.lastSyncedAt);
      }
      setSyncTick((t) => t + 1);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'No se pudo sincronizar el catálogo TIB.';
      setSyncFeedback({ type: 'error', message: msg });
    } finally {
      setIsSyncing(false);
    }
  }, [isSyncing]);

  const formattedSync = formatSyncTimestampLima(lastSyncedAt);

  return (
    <div className="directorio-clientes-shell amex-page-canvas">
      {/* Cabecera plana corporativa */}
      <header
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '10px 16px',
          paddingBottom: 12,
          borderBottom: '1px solid var(--amex-border, #e2e6ed)',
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
            <span>Directorio de Clientes</span>
            <span className="amex-status-tag amex-mono" style={{ fontSize: 10.5 }}>05</span>
          </h1>
          <span style={{ fontSize: 12, color: 'var(--amex-ink-muted, #64748b)' }}>
            Catálogo de consignatarios TIB sincronizado
          </span>
          {totalConsignatarios > 0 && (
            <span
              className="amex-status-tag amex-mono"
              style={{
                fontSize: 11,
                background: 'var(--amex-brand-subtle, #eff6ff)',
                borderColor: 'var(--amex-brand-border, #bfdbfe)',
                color: 'var(--amex-brand, #1e40af)',
                fontWeight: 700,
              }}
            >
              {totalConsignatarios.toLocaleString('es-PE')} consignatarios
            </span>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          {formattedSync && (
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                fontSize: 11.5,
                color: 'var(--amex-ink-secondary, #475569)',
                background: 'var(--amex-surface, #ffffff)',
                border: '1px solid var(--amex-border, #e2e6ed)',
                borderRadius: 6,
                padding: '4px 9px',
              }}
              title="Última sincronización del catálogo TIB (hora Lima)"
            >
              <Clock size={12} style={{ color: 'var(--amex-ink-muted, #64748b)' }} />
              <span>Sync: {formattedSync}</span>
            </span>
          )}

          <button
            type="button"
            onClick={() => void handleSyncTib()}
            disabled={isSyncing}
            className="amex-btn amex-btn--primary"
          >
            <RefreshCw size={14} strokeWidth={2} className={isSyncing ? 'animate-spin' : ''} />
            <span>{isSyncing ? 'Sincronizando TIB...' : 'Sincronizar TIB'}</span>
          </button>
        </div>
      </header>

      {/* Feedback de sincronización */}
      {syncFeedback && (
        <div
          role="status"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            padding: '9px 14px',
            borderRadius: 8,
            fontSize: 12.5,
            fontWeight: 600,
            background: syncFeedback.type === 'success' ? 'var(--amex-ok-bg, #f0fdf4)' : 'var(--amex-danger-bg, #fef2f2)',
            border: `1px solid ${syncFeedback.type === 'success' ? 'var(--amex-ok-border, #86efac)' : 'var(--amex-danger-border, #fecaca)'}`,
            color: syncFeedback.type === 'success' ? 'var(--amex-ok, #14532d)' : 'var(--amex-danger, #991b1b)',
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            {syncFeedback.type === 'success' ? (
              <CheckCircle2 size={15} />
            ) : (
              <AlertCircle size={15} />
            )}
            {syncFeedback.message}
          </span>
          <button
            type="button"
            onClick={() => setSyncFeedback(null)}
            style={{
              background: 'transparent',
              border: 'none',
              color: 'inherit',
              cursor: 'pointer',
              fontSize: 12,
              fontWeight: 700,
            }}
          >
            Cerrar
          </button>
        </div>
      )}

      <DirectorioClientesView
        initialClientName={initialClientName}
        onCatalogMetaChange={handleCatalogMetaChange}
        externalSyncTick={syncTick}
        isSyncingExternal={isSyncing}
        onRequestSync={() => void handleSyncTib()}
      />
    </div>
  );
}
