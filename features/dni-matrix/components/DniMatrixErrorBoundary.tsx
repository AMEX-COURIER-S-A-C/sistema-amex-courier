'use client';

import React from 'react';
import * as Sentry from '@sentry/nextjs';
import { AlertTriangle, Download, RefreshCw, RotateCcw } from 'lucide-react';
import { saveAs } from 'file-saver';
import { dniDb, type DniSlotData } from '@/lib/dni-matrix/db';
import { getLimaDateString } from '@/lib/dni-matrix/export-utils';
import {
  normalizePrintSizeSetting,
  serializeLocalBackup,
} from '@/lib/dni-matrix/validators';

interface DniMatrixErrorBoundaryProps {
  children: React.ReactNode;
  userEmail?: string;
}

interface DniMatrixErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
  componentStack: string | null;
  retryKey: number;
  backupStatus: 'idle' | 'exporting' | 'done' | 'empty' | 'error';
  backupMessage: string | null;
}

/**
 * Límite de error dedicado para el Módulo 7 (Procesador de DNI / Matriz DNI).
 * Evita que una excepción de render o de memoria tumbe todo el ERP hacia `global-error.tsx`,
 * reporta el detalle real a Sentry y permite rescatar el respaldo local de IndexedDB.
 */
export class DniMatrixErrorBoundary extends React.Component<
  DniMatrixErrorBoundaryProps,
  DniMatrixErrorBoundaryState
> {
  constructor(props: DniMatrixErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      error: null,
      componentStack: null,
      retryKey: 0,
      backupStatus: 'idle',
      backupMessage: null,
    };
  }

  static getDerivedStateFromError(error: Error): Partial<DniMatrixErrorBoundaryState> {
    return {
      hasError: true,
      error,
    };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo): void {
    const componentStack = errorInfo?.componentStack || null;
    this.setState({ componentStack });

    console.error('[DNI Matrix ErrorBoundary] Error aislado en Módulo 7:', error, componentStack);

    try {
      Sentry.captureException(error, {
        tags: {
          module: 'dni-matrix',
          moduleNumber: '7',
        },
        extra: {
          componentStack,
          userEmail: this.props.userEmail || undefined,
        },
      });
    } catch {
      // Nunca dejar que Sentry falle dentro del ErrorBoundary
    }
  }

  handleRetryModule = (): void => {
    this.setState((prev) => ({
      hasError: false,
      error: null,
      componentStack: null,
      retryKey: prev.retryKey + 1,
      backupStatus: 'idle',
      backupMessage: null,
    }));
  };

  handleEmergencyBackup = async (): Promise<void> => {
    if (this.state.backupStatus === 'exporting') return;
    this.setState({ backupStatus: 'exporting', backupMessage: null });

    try {
      const [slots, savedTotal, savedPrintSize] = await Promise.all([
        dniDb.loadAllSlots(),
        dniDb.getSetting<number>('totalSlots', 100),
        dniDb.getSetting<string | null>('dniPrintSize', null),
      ]);

      const slotsMap: Record<number, DniSlotData> = {};
      for (const slot of slots) {
        if (slot && typeof slot.id === 'number') {
          slotsMap[slot.id] = slot;
        }
      }

      if (Object.keys(slotsMap).length === 0) {
        this.setState({
          backupStatus: 'empty',
          backupMessage: 'No se encontraron expedientes guardados en IndexedDB para respaldar.',
        });
        return;
      }

      const json = serializeLocalBackup({
        slots: slotsMap,
        totalSlots: savedTotal || 100,
        printSize: normalizePrintSizeSetting(savedPrintSize),
      });
      const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
      const filename = `Respaldo_Emergencia_Matriz_DNI_${getLimaDateString()}.json`;
      saveAs(blob, filename);

      this.setState({
        backupStatus: 'done',
        backupMessage: `Respaldo descargado: ${filename} (${Object.keys(slotsMap).length} cupos).`,
      });
    } catch (err) {
      const detail = err instanceof Error ? err.message : 'Error al leer IndexedDB.';
      this.setState({
        backupStatus: 'error',
        backupMessage: `No se pudo generar el respaldo de emergencia: ${detail}`,
      });
    }
  };

  render(): React.ReactNode {
    if (!this.state.hasError) {
      return <React.Fragment key={this.state.retryKey}>{this.props.children}</React.Fragment>;
    }

    const errorName = this.state.error?.name || 'Error';
    const errorMessage =
      this.state.error?.message || 'Error inesperado de renderizado en el Módulo 7.';
    const stackPreview = (this.state.error?.stack || this.state.componentStack || '').trim();

    return (
      <div
        role="alert"
        style={{
          minHeight: '62vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '24px',
        }}
      >
        <div
          style={{
            maxWidth: '580px',
            width: '100%',
            background: '#0f172a',
            border: '1px solid rgba(248, 113, 113, 0.35)',
            borderRadius: '16px',
            padding: '24px',
            boxShadow: '0 20px 50px rgba(0, 0, 0, 0.45)',
            color: '#f8fafc',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '12px' }}>
            <div
              style={{
                width: '44px',
                height: '44px',
                borderRadius: '12px',
                background: 'rgba(239, 68, 68, 0.16)',
                border: '1px solid rgba(248, 113, 113, 0.35)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#f87171',
                flexShrink: 0,
              }}
            >
              <AlertTriangle size={22} />
            </div>
            <div>
              <h2 style={{ margin: 0, fontSize: '1.08rem', fontWeight: 800, color: '#ffffff' }}>
                El Procesador de DNI (Módulo 7) encontró un error
              </h2>
              <p style={{ margin: '3px 0 0 0', fontSize: '0.8rem', color: '#94a3b8' }}>
                El error quedó aislado en este módulo: el resto del ERP sigue activo y tu lote en
                esta PC (IndexedDB) permanece guardado.
              </p>
            </div>
          </div>

          <div
            style={{
              background: 'rgba(2, 6, 23, 0.85)',
              border: '1px solid rgba(148, 163, 184, 0.22)',
              borderRadius: '10px',
              padding: '12px 14px',
              marginTop: '14px',
              fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
              fontSize: '0.78rem',
              color: '#fca5a5',
              wordBreak: 'break-word',
            }}
          >
            <strong style={{ color: '#f87171' }}>{errorName}:</strong> {errorMessage}
          </div>

          {stackPreview && (
            <details style={{ marginTop: '10px', fontSize: '0.74rem', color: '#94a3b8' }}>
              <summary style={{ cursor: 'pointer', userSelect: 'none' }}>
                Ver detalle técnico para soporte
              </summary>
              <pre
                style={{
                  marginTop: '8px',
                  maxHeight: '160px',
                  overflow: 'auto',
                  background: '#020617',
                  border: '1px solid rgba(148, 163, 184, 0.18)',
                  borderRadius: '8px',
                  padding: '10px',
                  fontSize: '0.7rem',
                  color: '#cbd5e1',
                  whiteSpace: 'pre-wrap',
                }}
              >
                {stackPreview}
              </pre>
            </details>
          )}

          {this.state.backupMessage && (
            <div
              style={{
                marginTop: '12px',
                padding: '9px 12px',
                borderRadius: '8px',
                fontSize: '0.78rem',
                background:
                  this.state.backupStatus === 'done'
                    ? 'rgba(16, 185, 129, 0.14)'
                    : 'rgba(245, 158, 11, 0.14)',
                border:
                  this.state.backupStatus === 'done'
                    ? '1px solid rgba(52, 211, 153, 0.35)'
                    : '1px solid rgba(251, 191, 36, 0.35)',
                color: this.state.backupStatus === 'done' ? '#6ee7b7' : '#fcd34d',
              }}
            >
              {this.state.backupMessage}
            </div>
          )}

          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              gap: '10px',
              marginTop: '18px',
            }}
          >
            <button
              type="button"
              onClick={this.handleRetryModule}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '7px',
                padding: '9px 15px',
                borderRadius: '9px',
                border: 'none',
                background: 'linear-gradient(135deg, #2563eb, #1d4ed8)',
                color: '#ffffff',
                fontWeight: 700,
                fontSize: '0.82rem',
                cursor: 'pointer',
              }}
            >
              <RotateCcw size={14} />
              <span>Reintentar Módulo 7</span>
            </button>

            <button
              type="button"
              onClick={this.handleEmergencyBackup}
              disabled={this.state.backupStatus === 'exporting'}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '7px',
                padding: '9px 14px',
                borderRadius: '9px',
                border: '1px solid rgba(56, 189, 248, 0.35)',
                background: 'rgba(56, 189, 248, 0.12)',
                color: '#7dd3fc',
                fontWeight: 600,
                fontSize: '0.82rem',
                cursor: 'pointer',
              }}
            >
              <Download size={14} />
              <span>
                {this.state.backupStatus === 'exporting'
                  ? 'Exportando respaldo...'
                  : 'Respaldar lote (.json)'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => window.location.reload()}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '7px',
                padding: '9px 14px',
                borderRadius: '9px',
                border: '1px solid rgba(148, 163, 184, 0.3)',
                background: 'rgba(148, 163, 184, 0.1)',
                color: '#e2e8f0',
                fontWeight: 600,
                fontSize: '0.82rem',
                cursor: 'pointer',
              }}
            >
              <RefreshCw size={14} />
              <span>Recargar página</span>
            </button>
          </div>
        </div>
      </div>
    );
  }
}

export default DniMatrixErrorBoundary;
