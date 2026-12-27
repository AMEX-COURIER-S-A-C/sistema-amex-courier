'use client';

import React, { useState, useEffect, useRef } from 'react';
import {
  Search,
  RefreshCw,
  Users,
  X,
  CheckCircle2,
  AlertCircle,
  Clock,
} from 'lucide-react';
import type { DirectorioTibApiResponse, DirectorioTibRow } from '@/app/api/directorio-tib/route';

export interface DirectorioClientesViewProps {
  initialClientName?: string;
  onCatalogMetaChange?: (meta: { total: number; lastSyncedAt: string | null }) => void;
  externalSyncTick?: number;
  isSyncingExternal?: boolean;
  onRequestSync?: () => void;
}

const DEFAULT_PAGE_SIZE = 15;

function getPageWindow(currentPage: number, totalPages: number, maxVisible = 5): number[] {
  if (totalPages <= maxVisible) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }
  const half = Math.floor(maxVisible / 2);
  let start = Math.max(1, currentPage - half);
  const end = Math.min(totalPages, start + maxVisible - 1);
  if (end - start + 1 < maxVisible) {
    start = Math.max(1, end - maxVisible + 1);
  }
  return Array.from({ length: end - start + 1 }, (_, i) => start + i);
}

interface PaginationStripProps {
  page: number;
  totalPages: number;
  total: number;
  isLoading: boolean;
  onPageChange: (nextPage: number) => void;
}

const PaginationStrip: React.FC<PaginationStripProps> = ({
  page,
  totalPages,
  total,
  isLoading,
  onPageChange,
}) => {
  if (total === 0) return null;
  const pages = getPageWindow(page, totalPages, 5);
  const showFirstJump = pages[0] > 1;
  const showLastJump = pages[pages.length - 1] < totalPages;

  const baseBtnStyle: React.CSSProperties = {
    height: 30,
    minWidth: 32,
    padding: '0 10px',
    borderRadius: 6,
    border: '1px solid var(--amex-border-strong, #cbd2df)',
    background: 'var(--amex-surface, #ffffff)',
    color: 'var(--amex-ink-secondary, #334155)',
    fontSize: 12,
    fontWeight: 600,
    cursor: isLoading ? 'wait' : 'pointer',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    transition: 'background 0.12s ease, border-color 0.12s ease',
  };

  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: '10px 16px',
        padding: '10px 16px',
        background: 'var(--amex-surface-header, #fafbfc)',
        borderBottom: '1px solid var(--amex-border, #e2e6ed)',
      }}
    >
      <span style={{ fontSize: 12, color: 'var(--amex-ink-secondary, #475569)' }}>
        Página <strong style={{ color: 'var(--amex-ink, #0f172a)' }}>{page.toLocaleString('es-PE')}</strong> de{' '}
        <strong style={{ color: 'var(--amex-ink, #0f172a)' }}>{totalPages.toLocaleString('es-PE')}</strong>{' '}
        <span style={{ color: 'var(--amex-ink-muted, #64748b)' }}>
          ({total.toLocaleString('es-PE')} consignatarios)
        </span>
      </span>

      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
        <button
          type="button"
          disabled={page <= 1 || isLoading}
          onClick={() => onPageChange(page - 1)}
          style={{
            ...baseBtnStyle,
            opacity: page <= 1 ? 0.45 : 1,
            cursor: page <= 1 ? 'not-allowed' : 'pointer',
          }}
        >
          Anterior
        </button>

        {showFirstJump && (
          <button
            type="button"
            disabled={isLoading}
            onClick={() => onPageChange(1)}
            style={baseBtnStyle}
            title="Ir a la primera página"
          >
            « 1
          </button>
        )}

        {pages.map((p) => {
          const isActive = p === page;
          return (
            <button
              key={p}
              type="button"
              disabled={isLoading}
              onClick={() => onPageChange(p)}
              className="amex-mono"
              style={{
                ...baseBtnStyle,
                minWidth: 32,
                padding: '0 8px',
                background: isActive ? '#1e40af' : 'var(--amex-surface, #ffffff)',
                borderColor: isActive ? '#1e40af' : 'var(--amex-border-strong, #cbd2df)',
                color: isActive ? '#ffffff' : 'var(--amex-ink-secondary, #334155)',
                fontWeight: isActive ? 700 : 600,
              }}
            >
              {p}
            </button>
          );
        })}

        <button
          type="button"
          disabled={page >= totalPages || isLoading}
          onClick={() => onPageChange(page + 1)}
          style={{
            ...baseBtnStyle,
            opacity: page >= totalPages ? 0.45 : 1,
            cursor: page >= totalPages ? 'not-allowed' : 'pointer',
          }}
        >
          Siguiente
        </button>

        {showLastJump && (
          <button
            type="button"
            disabled={isLoading}
            onClick={() => onPageChange(totalPages)}
            className="amex-mono"
            style={baseBtnStyle}
            title={`Ir a la última página (${totalPages})`}
          >
            {totalPages} »
          </button>
        )}
      </div>
    </div>
  );
};

export const DirectorioClientesView: React.FC<DirectorioClientesViewProps> = ({
  initialClientName,
  onCatalogMetaChange,
  externalSyncTick = 0,
  isSyncingExternal = false,
  onRequestSync,
}) => {
  const [searchInput, setSearchInput] = useState(initialClientName || '');
  const [debouncedQuery, setDebouncedQuery] = useState(initialClientName || '');
  const [page, setPage] = useState(1);
  const [retryTick, setRetryTick] = useState(0);
  const [prevInitialName, setPrevInitialName] = useState(initialClientName);

  const [rows, setRows] = useState<DirectorioTibRow[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const onMetaChangeRef = useRef(onCatalogMetaChange);
  useEffect(() => {
    onMetaChangeRef.current = onCatalogMetaChange;
  }, [onCatalogMetaChange]);

  // Sincronización derivada sin setState dentro de useEffect
  if (initialClientName !== prevInitialName) {
    setPrevInitialName(initialClientName);
    if (initialClientName) {
      setSearchInput(initialClientName);
      setDebouncedQuery(initialClientName);
      setPage(1);
    }
  }

  // Debounce del buscador (250 ms) para evitar llamadas innecesarias por tecla
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery((prev) => {
        if (prev !== searchInput.trim()) {
          setPage(1);
        }
        return searchInput.trim();
      });
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    const load = async () => {
      setIsLoading(true);
      setErrorMsg(null);

      try {
        const params = new URLSearchParams({
          page: String(page),
          pageSize: String(DEFAULT_PAGE_SIZE),
        });
        if (debouncedQuery) {
          params.set('q', debouncedQuery);
        }

        const res = await fetch(`/api/directorio-tib?${params.toString()}`, {
          method: 'GET',
          cache: 'no-store',
          signal: controller.signal,
        });

        const json = (await res.json()) as DirectorioTibApiResponse & { error?: string };
        if (!res.ok || !json.ok) {
          throw new Error(json.error || `Error HTTP ${res.status} al cargar el catálogo TIB`);
        }

        if (!active) return;
        setRows(json.consignatarios || []);
        setTotal(json.total || 0);
        setTotalPages(json.totalPages || 1);
        if (json.page !== page) {
          setPage(json.page);
        }
        onMetaChangeRef.current?.({
          total: json.total || 0,
          lastSyncedAt: json.lastSyncedAt || null,
        });
      } catch (err: unknown) {
        if (!active || (err instanceof DOMException && err.name === 'AbortError')) return;
        const msg = err instanceof Error ? err.message : 'No se pudo cargar el catálogo de consignatarios.';
        setErrorMsg(msg);
      } finally {
        if (active) {
          setIsLoading(false);
        }
      }
    };

    void load();
    return () => {
      active = false;
      controller.abort();
    };
  }, [page, debouncedQuery, externalSyncTick, retryTick]);

  const startIdx = total === 0 ? 0 : (page - 1) * DEFAULT_PAGE_SIZE + 1;
  const endIdx = Math.min(total, page * DEFAULT_PAGE_SIZE);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* Barra de búsqueda en servidor */}
      <div
        className="amex-card"
        style={{
          padding: '10px 14px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
          flexWrap: 'wrap',
        }}
      >
        <div style={{ position: 'relative', flex: '1 1 320px', maxWidth: 520 }}>
          <Search
            size={15}
            style={{
              position: 'absolute',
              left: 11,
              top: '50%',
              transform: 'translateY(-50%)',
              color: 'var(--amex-ink-muted, #64748b)',
              pointerEvents: 'none',
            }}
          />
          <input
            type="text"
            placeholder={
              total > 0
                ? `Buscar en ${total.toLocaleString('es-PE')} consignatarios TIB por nombre o ID...`
                : 'Buscar consignatario TIB por nombre o ID (#31147)...'
            }
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            aria-label="Buscar consignatarios TIB"
            style={{
              width: '100%',
              height: 36,
              padding: searchInput ? '0 34px 0 34px' : '0 12px 0 34px',
              borderRadius: 6,
              border: '1px solid var(--amex-border-strong, #cbd2df)',
              fontSize: 13,
              color: 'var(--amex-ink, #0f172a)',
              background: 'var(--amex-surface, #ffffff)',
              outline: 'none',
            }}
          />
          {searchInput && (
            <button
              type="button"
              onClick={() => {
                setSearchInput('');
                setDebouncedQuery('');
                setPage(1);
              }}
              title="Limpiar búsqueda"
              aria-label="Limpiar búsqueda"
              style={{
                position: 'absolute',
                right: 8,
                top: '50%',
                transform: 'translateY(-50%)',
                background: 'transparent',
                border: 'none',
                color: 'var(--amex-ink-muted, #64748b)',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                padding: 4,
              }}
            >
              <X size={14} />
            </button>
          )}
        </div>

        <span style={{ fontSize: 12.5, color: 'var(--amex-ink-secondary, #475569)', fontWeight: 500 }}>
          {total > 0 ? (
            <>
              Mostrando{' '}
              <strong className="amex-mono" style={{ color: 'var(--amex-ink, #0f172a)' }}>
                {startIdx.toLocaleString('es-PE')}–{endIdx.toLocaleString('es-PE')}
              </strong>{' '}
              de{' '}
              <strong className="amex-mono" style={{ color: 'var(--amex-ink, #0f172a)' }}>
                {total.toLocaleString('es-PE')}
              </strong>{' '}
              consignatarios
            </>
          ) : (
            'Sin registros cargados'
          )}
        </span>
      </div>

      {/* Error de red / consulta */}
      {errorMsg && (
        <div
          role="alert"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            padding: '10px 14px',
            borderRadius: 8,
            background: 'var(--amex-danger-bg, #fef2f2)',
            border: '1px solid var(--amex-danger-border, #fecaca)',
            color: 'var(--amex-danger, #991b1b)',
            fontSize: 12.5,
            fontWeight: 600,
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <AlertCircle size={15} />
            {errorMsg}
          </span>
          <button
            type="button"
            className="amex-btn"
            onClick={() => setRetryTick((t) => t + 1)}
            style={{ height: 28, fontSize: 12 }}
          >
            Reintentar
          </button>
        </div>
      )}

      {/* Tabla Catálogo 6 Columnas Exactas */}
      <div
        className="amex-card"
        style={{
          overflow: 'hidden',
          padding: 0,
        }}
      >
        <PaginationStrip
          page={page}
          totalPages={totalPages}
          total={total}
          isLoading={isLoading}
          onPageChange={setPage}
        />

        <div style={{ overflowX: 'auto' }}>
          <table
            style={{
              width: '100%',
              borderCollapse: 'collapse',
              minWidth: 740,
            }}
          >
            <thead>
              <tr
                style={{
                  background: 'var(--amex-canvas, #f8fafc)',
                  borderBottom: '1px solid var(--amex-border, #e2e6ed)',
                }}
              >
                <th
                  style={{
                    padding: '10px 16px',
                    textAlign: 'left',
                    fontSize: 11,
                    fontWeight: 700,
                    color: 'var(--amex-ink-secondary, #475569)',
                    textTransform: 'uppercase',
                    letterSpacing: '0.04em',
                  }}
                >
                  Consignatario (Nombre en TIB)
                </th>
                <th
                  style={{
                    padding: '10px 14px',
                    textAlign: 'left',
                    fontSize: 11,
                    fontWeight: 700,
                    color: 'var(--amex-ink-secondary, #475569)',
                    textTransform: 'uppercase',
                    letterSpacing: '0.04em',
                    width: 115,
                  }}
                >
                  ID TIB
                </th>
                <th
                  style={{
                    padding: '10px 14px',
                    textAlign: 'center',
                    fontSize: 11,
                    fontWeight: 700,
                    color: 'var(--amex-ink-secondary, #475569)',
                    textTransform: 'uppercase',
                    letterSpacing: '0.04em',
                    width: 130,
                  }}
                >
                  Total Paquetes
                </th>
                <th
                  style={{
                    padding: '10px 14px',
                    textAlign: 'center',
                    fontSize: 11,
                    fontWeight: 700,
                    color: 'var(--amex-ink-secondary, #475569)',
                    textTransform: 'uppercase',
                    letterSpacing: '0.04em',
                    width: 115,
                  }}
                >
                  En Bodega
                </th>
                <th
                  style={{
                    padding: '10px 14px',
                    textAlign: 'center',
                    fontSize: 11,
                    fontWeight: 700,
                    color: 'var(--amex-ink-secondary, #475569)',
                    textTransform: 'uppercase',
                    letterSpacing: '0.04em',
                    width: 115,
                  }}
                >
                  En Tránsito
                </th>
                <th
                  style={{
                    padding: '10px 16px',
                    textAlign: 'center',
                    fontSize: 11,
                    fontWeight: 700,
                    color: 'var(--amex-ink-secondary, #475569)',
                    textTransform: 'uppercase',
                    letterSpacing: '0.04em',
                    width: 115,
                  }}
                >
                  Entregados
                </th>
              </tr>
            </thead>
            <tbody>
              {isLoading && rows.length === 0 ? (
                Array.from({ length: 8 }).map((_, idx) => (
                  <tr key={`sk-${idx}`} style={{ borderBottom: '1px solid var(--amex-border-subtle, #f1f5f9)' }}>
                    <td colSpan={6} style={{ padding: '12px 16px' }}>
                      <div
                        style={{
                          height: 16,
                          width: `${55 + (idx % 3) * 14}%`,
                          borderRadius: 4,
                          background: 'var(--amex-surface-subtle, #f1f5f9)',
                        }}
                      />
                    </td>
                  </tr>
                ))
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={6} style={{ padding: '48px 20px', textAlign: 'center' }}>
                    <div
                      style={{
                        display: 'inline-flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        gap: 10,
                        maxWidth: 420,
                      }}
                    >
                      <Users size={34} style={{ color: 'var(--amex-ink-faint, #94a3b8)' }} />
                      <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--amex-ink, #0f172a)' }}>
                        {debouncedQuery
                          ? `Sin coincidencias para "${debouncedQuery}"`
                          : 'El catálogo local de consignatarios TIB está vacío'}
                      </div>
                      <p style={{ margin: 0, fontSize: 12.5, color: 'var(--amex-ink-muted, #64748b)', lineHeight: 1.45 }}>
                        {debouncedQuery
                          ? 'Prueba con otro nombre, apellido o ID numérico de TIB.'
                          : 'Ejecuta la primera sincronización para importar todos los consignatarios históricos de TIB (3,588+) a la base de datos del ERP.'}
                      </p>
                      {!debouncedQuery && onRequestSync && (
                        <button
                          type="button"
                          onClick={onRequestSync}
                          disabled={isSyncingExternal}
                          className="amex-btn amex-btn--primary"
                          style={{ marginTop: 4 }}
                        >
                          <RefreshCw
                            size={14}
                            className={isSyncingExternal ? 'animate-spin' : ''}
                          />
                          <span>
                            {isSyncingExternal
                              ? 'Sincronizando catálogo TIB...'
                              : 'Sincronizar catálogo TIB ahora'}
                          </span>
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ) : (
                rows.map((row) => (
                  <tr
                    key={row.id}
                    style={{
                      borderBottom: '1px solid var(--amex-border-subtle, #f1f5f9)',
                      opacity: isLoading ? 0.65 : 1,
                      transition: 'background 0.12s ease',
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.background = 'var(--amex-surface-hover, #f8fafc)';
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.background = 'transparent';
                    }}
                  >
                    <td
                      style={{
                        padding: '11px 16px',
                        fontSize: 13,
                        fontWeight: 600,
                        color: 'var(--amex-ink, #0f172a)',
                      }}
                    >
                      {row.nombre}
                    </td>

                    <td
                      className="amex-mono"
                      style={{
                        padding: '11px 14px',
                        fontSize: 12,
                        fontWeight: 600,
                        color: row.iclient ? 'var(--amex-ink-secondary, #475569)' : 'var(--amex-ink-faint, #94a3b8)',
                      }}
                    >
                      {row.iclient ? `#${row.iclient}` : '—'}
                    </td>

                    <td style={{ padding: '11px 14px', textAlign: 'center' }}>
                      <span
                        className="amex-mono"
                        style={{
                          display: 'inline-block',
                          minWidth: 46,
                          padding: '2px 10px',
                          borderRadius: 999,
                          fontSize: 12,
                          fontWeight: 700,
                          background: 'var(--amex-brand-subtle, #eff6ff)',
                          border: '1px solid var(--amex-brand-border, #bfdbfe)',
                          color: 'var(--amex-brand, #1e40af)',
                        }}
                      >
                        {row.total_paquetes.toLocaleString('es-PE')}
                      </span>
                    </td>

                    <td
                      className="amex-mono"
                      style={{
                        padding: '11px 14px',
                        textAlign: 'center',
                        fontSize: 12.5,
                        fontWeight: row.recibidos > 0 ? 700 : 500,
                        color: row.recibidos > 0 ? 'var(--amex-amber, #b45309)' : 'var(--amex-ink-faint, #94a3b8)',
                      }}
                    >
                      {row.recibidos.toLocaleString('es-PE')}
                    </td>

                    <td
                      className="amex-mono"
                      style={{
                        padding: '11px 14px',
                        textAlign: 'center',
                        fontSize: 12.5,
                        fontWeight: row.enviados > 0 ? 700 : 500,
                        color: row.enviados > 0 ? 'var(--amex-brand, #1e40af)' : 'var(--amex-ink-faint, #94a3b8)',
                      }}
                    >
                      {row.enviados.toLocaleString('es-PE')}
                    </td>

                    <td
                      className="amex-mono"
                      style={{
                        padding: '11px 16px',
                        textAlign: 'center',
                        fontSize: 12.5,
                        fontWeight: row.entregados > 0 ? 700 : 500,
                        color: row.entregados > 0 ? 'var(--amex-ok, #15803d)' : 'var(--amex-ink-faint, #94a3b8)',
                      }}
                    >
                      {row.entregados.toLocaleString('es-PE')}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {total > DEFAULT_PAGE_SIZE && (
          <div style={{ borderTop: '1px solid var(--amex-border, #e2e6ed)' }}>
            <PaginationStrip
              page={page}
              totalPages={totalPages}
              total={total}
              isLoading={isLoading}
              onPageChange={setPage}
            />
          </div>
        )}
      </div>
    </div>
  );
};

// Alias retrocompatible para cualquier importación existente
export const Clientes360View = DirectorioClientesView;

export function formatSyncTimestampLima(iso: string | null): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat('es-PE', {
    timeZone: 'America/Lima',
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}

export { CheckCircle2, Clock };
