'use client';

import React, { useMemo } from 'react';
import { ArrowRight, FileText, Inbox, Printer, Search } from 'lucide-react';
import { Paquete } from '@/types';
import { PackageStatusFilter } from '../types';
import {
  getDaysInWarehouse,
  isPaqueteEntregado,
  isPaqueteRezagado,
  isPaqueteSinUbicar,
} from '../hooks/useDashboardMetrics';

interface LivePackagesStreamProps {
  paquetes: Paquete[];
  referenceNowMs: number;
  allPaquetesCount: number;
  linceCount: number;
  rezagadosCount: number;
  entregadosCount: number;
  packageFilter: PackageStatusFilter;
  onChangeFilter: (filter: PackageStatusFilter) => void;
  searchQuery: string;
  onChangeSearch: (query: string) => void;
  onPrintLabel: (pkg: Paquete) => void;
  onViewPdf: (url: string) => void;
  onNavigateTab: (tabId: string) => void;
}

export function LivePackagesStream({
  paquetes,
  referenceNowMs,
  allPaquetesCount,
  linceCount,
  rezagadosCount,
  entregadosCount,
  packageFilter,
  onChangeFilter,
  searchQuery,
  onChangeSearch,
  onPrintLabel,
  onViewPdf,
  onNavigateTab,
}: LivePackagesStreamProps) {
  const prioritizedPaquetes = useMemo(() => {
    return [...paquetes]
      .sort((a, b) => {
        const aNoSlot = isPaqueteSinUbicar(a);
        const bNoSlot = isPaqueteSinUbicar(b);
        if (aNoSlot && !bNoSlot) return -1;
        if (!aNoSlot && bNoSlot) return 1;

        const aRez = isPaqueteRezagado(a, referenceNowMs);
        const bRez = isPaqueteRezagado(b, referenceNowMs);
        if (aRez && !bRez) return -1;
        if (!aRez && bRez) return 1;

        if (aRez && bRez) {
          return (a.creadoEn || '').localeCompare(b.creadoEn || '');
        }

        return (b.creadoEn || '').localeCompare(a.creadoEn || '');
      })
      .slice(0, 10);
  }, [paquetes, referenceNowMs]);

  const getStatusBadge = (pkg: Paquete) => {
    if (isPaqueteEntregado(pkg)) {
      const channel = pkg.tipoEntrega ? ` · ${pkg.tipoEntrega}` : '';
      return (
        <span className="amex-status-tag amex-status-tag--ok">
          Entregado{channel}
        </span>
      );
    }
    if (isPaqueteSinUbicar(pkg)) {
      return <span className="amex-status-tag amex-status-tag--danger">Sin anaquel</span>;
    }
    if (isPaqueteRezagado(pkg, referenceNowMs)) {
      const days = getDaysInWarehouse(pkg, referenceNowMs);
      return <span className="amex-status-tag amex-status-tag--amber">Rezagado · {days}d</span>;
    }
    return <span className="amex-status-tag">En Lince</span>;
  };

  return (
    <section className="amex-panel" style={{ overflow: 'hidden' }} aria-label="Paquetes prioritarios">
      <div className="ops-panel-head">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <h2 className="ops-panel-title">Paquetes prioritarios</h2>
          <div className="amex-segmented" role="group" aria-label="Filtrar paquetes por estado">
            {(
              [
                { key: 'ALL', label: `Todos (${allPaquetesCount.toLocaleString('es-PE')})` },
                { key: 'LINCE', label: `Lince (${linceCount.toLocaleString('es-PE')})` },
                { key: 'REZAGADOS', label: `Rezagados (${rezagadosCount.toLocaleString('es-PE')})` },
                { key: 'ENTREGADO', label: `Entregados (${entregadosCount.toLocaleString('es-PE')})` },
              ] as const
            ).map((f) => (
              <button
                key={f.key}
                type="button"
                onClick={() => onChangeFilter(f.key)}
                className={`amex-segmented-btn ${packageFilter === f.key ? 'is-active' : ''}`}
                style={{ height: 22, padding: '0 8px', fontSize: 11 }}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        <div className="ops-stream-controls">
          <div style={{ position: 'relative' }}>
            <Search
              size={13}
              strokeWidth={1.75}
              style={{
                position: 'absolute',
                left: 9,
                top: '50%',
                transform: 'translateY(-50%)',
                color: 'var(--amex-ink-faint, #94a3b8)',
                pointerEvents: 'none',
              }}
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => onChangeSearch(e.target.value)}
              placeholder="Buscar WR o cliente..."
              className="ops-search-input"
            />
          </div>

          <button
            type="button"
            className="amex-btn amex-btn--ghost"
            style={{ height: 28, padding: '0 8px', fontSize: 12 }}
            onClick={() => onNavigateTab('mm-lince')}
          >
            <span>Inventario</span>
            <ArrowRight size={12} strokeWidth={1.75} />
          </button>
        </div>
      </div>

      <div className="overflow-x-auto">
        {prioritizedPaquetes.length === 0 ? (
          <div
            style={{
              padding: '28px 16px',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 6,
              color: 'var(--amex-ink-muted, #64748b)',
              fontSize: 12.5,
            }}
          >
            <Inbox size={20} strokeWidth={1.5} style={{ color: 'var(--amex-ink-faint, #94a3b8)' }} />
            <span>No hay bultos que coincidan con el filtro seleccionado.</span>
          </div>
        ) : (
          <table className="ops-table">
            <thead>
              <tr>
                <th>WR#</th>
                <th>Consignatario</th>
                <th>Ubicación</th>
                <th style={{ textAlign: 'right' }}>Peso</th>
                <th>Estado</th>
                <th style={{ textAlign: 'right' }}>Acciones</th>
              </tr>
            </thead>
            <tbody>
              {prioritizedPaquetes.map((pkg) => (
                <tr key={pkg.id}>
                  <td>
                    <span className="amex-mono" style={{ fontWeight: 600, color: 'var(--amex-ink, #0f172a)' }}>
                      {pkg.numeroReciboBodega || '—'}
                    </span>
                  </td>
                  <td
                    style={{
                      maxWidth: 220,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {pkg.nombreConsignatario || 'Sin asignar'}
                  </td>
                  <td>
                    <span className="amex-mono" style={{ fontSize: 11.5, color: 'var(--amex-ink-secondary, #475569)' }}>
                      {pkg.posicionEstante || pkg.anaquel || '—'}
                    </span>
                  </td>
                  <td style={{ textAlign: 'right' }}>
                    <span className="amex-mono" style={{ fontSize: 11.5, color: 'var(--amex-ink-secondary, #475569)' }}>
                      {Number(pkg.pesoKg || 0).toFixed(1)} kg
                    </span>
                  </td>
                  <td>{getStatusBadge(pkg)}</td>
                  <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                    <div style={{ display: 'inline-flex', gap: 4 }}>
                      <button
                        type="button"
                        className="amex-btn amex-btn--ghost amex-btn--icon"
                        style={{ width: 26, height: 26 }}
                        onClick={() => onPrintLabel(pkg)}
                        title="Imprimir etiqueta térmica"
                        aria-label={`Imprimir etiqueta ${pkg.numeroReciboBodega}`}
                      >
                        <Printer size={13} strokeWidth={1.75} />
                      </button>
                      {(pkg.tibTicketPdfUrl || pkg.facturaPdfUrl) && (
                        <button
                          type="button"
                          className="amex-btn amex-btn--ghost amex-btn--icon"
                          style={{ width: 26, height: 26 }}
                          onClick={() => onViewPdf(pkg.tibTicketPdfUrl || pkg.facturaPdfUrl || '')}
                          title="Ver documento PDF"
                          aria-label={`Ver PDF ${pkg.numeroReciboBodega}`}
                        >
                          <FileText size={13} strokeWidth={1.75} />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
}
