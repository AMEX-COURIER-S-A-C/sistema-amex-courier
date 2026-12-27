'use client';

import AppIcon from '@/components/ui/AppIcon';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  PortalBridgeService,
  type PortalBridgeRotuloItem,
} from '../services/portalBridge.service';
import { getAgencyClass } from '../types';

interface RotulosPortalBridgeModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeSlotId: number;
  onImportItems: (
    items: PortalBridgeRotuloItem[],
    mode: 'active_slot' | 'free_slots'
  ) => Promise<void> | void;
}

export const RotulosPortalBridgeModal: React.FC<RotulosPortalBridgeModalProps> = ({
  isOpen,
  onClose,
  activeSlotId,
  onImportItems,
}) => {
  const [items, setItems] = useState<PortalBridgeRotuloItem[]>([]);
  const [sourceMode, setSourceMode] = useState<'bridge' | 'direct'>('bridge');
  const [isLoading, setIsLoading] = useState(true);
  const [isImporting, setIsImporting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [onlyUnimported, setOnlyUnimported] = useState(true);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const loadPending = useCallback(async () => {
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const data = await PortalBridgeService.fetchPendingFromPortal({
        onlyUnimported,
        limit: 100,
      });
      setItems(data.items);
      setSourceMode(data.source);
      setSelectedIds(new Set());
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'No se pudieron cargar los avisos del Portal.');
    } finally {
      setIsLoading(false);
    }
  }, [onlyUnimported]);

  useEffect(() => {
    if (isOpen) {
      loadPending();
    }
  }, [isOpen, loadPending]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isImporting) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isImporting, onClose]);

  const filteredItems = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return items;
    return items.filter((item) => {
      const s = item.slotData;
      return (
        item.codigoSolicitud.toLowerCase().includes(q) ||
        item.clienteNombre.toLowerCase().includes(q) ||
        (item.referenciaCliente || '').toLowerCase().includes(q) ||
        s.nombre.toLowerCase().includes(q) ||
        s.dni.toLowerCase().includes(q) ||
        s.celular.toLowerCase().includes(q) ||
        s.agencia.toLowerCase().includes(q) ||
        (s.agenciaOtra || '').toLowerCase().includes(q) ||
        (s.modalidad || '').toLowerCase().includes(q) ||
        s.destino.toLowerCase().includes(q) ||
        (s.siglas || '').toLowerCase().includes(q)
      );
    });
  }, [items, searchTerm]);

  const allFilteredSelected =
    filteredItems.length > 0 && filteredItems.every((i) => selectedIds.has(i.solicitudId));

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAllFiltered = () => {
    if (allFilteredSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filteredItems.map((i) => i.solicitudId)));
    }
  };

  const handleImportSelected = async () => {
    if (isImporting) return;
    const picked = filteredItems.filter((i) => selectedIds.has(i.solicitudId));
    if (picked.length === 0) return;
    setIsImporting(true);
    try {
      await onImportItems(picked, 'free_slots');
    } finally {
      setIsImporting(false);
    }
  };

  const handleImportSingle = async (
    item: PortalBridgeRotuloItem,
    mode: 'active_slot' | 'free_slots'
  ) => {
    if (isImporting) return;
    setIsImporting(true);
    try {
      await onImportItems([item], mode);
    } finally {
      setIsImporting(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      className="rotulo-history-modal-overlay"
      onClick={() => {
        if (!isImporting) onClose();
      }}
    >
      <div
        className="rotulo-history-modal-container"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="rotulo-portal-bridge-title"
      >
        {/* Header */}
        <div className="rotulo-history-modal-header">
          <div className="rotulo-history-title-box">
            <div
              className="rotulo-history-icon-circle"
              style={{ background: 'linear-gradient(135deg, #f97316 0%, #ea580c 100%)' }}
            >
              <AppIcon className="fa-solid fa-cloud-arrow-down" />
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <h2 id="rotulo-portal-bridge-title" className="rotulo-history-title">
                  Avisos del Portal (En Preparación)
                </h2>
                <span className="rotulo-history-count-badge">
                  {filteredItems.length} {filteredItems.length === 1 ? 'aviso' : 'avisos'}
                </span>
              </div>
              <p className="rotulo-history-subtitle">
                Jala avisos ya validados por Cobranza / Atención al Cliente directo a tus hojas A4 sin digitar manualmente.
              </p>
            </div>
          </div>

          <button
            type="button"
            className="rotulo-history-close-btn"
            onClick={onClose}
            disabled={isImporting}
            title="Cerrar modal (Esc)"
          >
            <AppIcon className="fa-solid fa-xmark" />
          </button>
        </div>

        {/* Barra de Filtros y Acciones masivas */}
        <div className="rotulo-history-filters-bar">
          <div className="rotulo-history-search-box">
            <AppIcon className="fa-solid fa-magnifying-glass search-icon" />
            <input
              type="text"
              className="rotulo-history-search-input"
              placeholder="Buscar por código ROT-, cliente, destinatario, DNI, siglas o destino..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              autoFocus
            />
            {searchTerm && (
              <button
                type="button"
                className="search-clear-btn"
                onClick={() => setSearchTerm('')}
                title="Limpiar búsqueda"
              >
                <AppIcon className="fa-solid fa-circle-xmark" />
              </button>
            )}
          </div>

          <div className="rotulo-history-filter-group">
            <label
              className="filter-checkbox-label"
              title="Mostrar solo avisos que aún no se han importado al Módulo 8"
            >
              <input
                type="checkbox"
                checked={onlyUnimported}
                onChange={(e) => setOnlyUnimported(e.target.checked)}
              />
              <span>Solo por importar (nuevos)</span>
            </label>

            {filteredItems.length > 0 && (
              <button
                type="button"
                className="btn-filter-refresh"
                style={{ width: 'auto', padding: '0 12px', gap: '6px' }}
                onClick={toggleSelectAllFiltered}
                title="Seleccionar o deseleccionar todos los visibles"
              >
                <AppIcon className={`fa-regular ${allFilteredSelected ? 'fa-square-check' : 'fa-square'}`} />
                <span style={{ fontSize: '0.78rem', fontWeight: 700 }}>
                  {allFilteredSelected ? 'Deseleccionar todos' : 'Seleccionar todos'}
                </span>
              </button>
            )}

            <button
              type="button"
              className="btn-filter-refresh"
              onClick={loadPending}
              disabled={isLoading || isImporting}
              title="Actualizar avisos desde el Portal"
            >
              <AppIcon className={`fa-solid fa-arrows-rotate ${isLoading ? 'fa-spin' : ''}`} />
            </button>
          </div>
        </div>

        {/* Contenido */}
        <div className="rotulo-history-body">
          {isLoading ? (
            <div className="rotulo-history-loading">
              <div className="history-spinner"></div>
              <p>Consultando avisos En Preparación del Portal de Clientes...</p>
            </div>
          ) : errorMsg ? (
            <div className="rotulo-history-empty">
              <div className="empty-icon-circle" style={{ color: 'var(--amex-danger, #b91c1c)', background: 'var(--amex-danger-bg, #fef2f2)', border: '1px solid var(--amex-danger-border, #fecaca)' }}>
                <AppIcon className="fa-solid fa-triangle-exclamation" />
              </div>
              <h3 className="empty-title">No se pudo conectar con el Portal</h3>
              <p className="empty-desc">{errorMsg}</p>
            </div>
          ) : filteredItems.length === 0 ? (
            <div className="rotulo-history-empty">
              <div className="empty-icon-circle">
                <AppIcon className="fa-solid fa-inbox" />
              </div>
              <h3 className="empty-title">
                {onlyUnimported
                  ? 'No hay avisos nuevos pendientes de importar'
                  : 'No hay avisos En Preparación en este momento'}
              </h3>
              <p className="empty-desc">
                {onlyUnimported
                  ? 'Cuando Atención al Cliente / Cobranza pase un aviso a "En Preparación" en el Portal, aparecerá automáticamente aquí. También puedes desmarcar "Solo por importar" para re-jalar uno ya importado.'
                  : 'Pide a Atención al Cliente validar los avisos Pendientes del cliente en el Portal.'}
              </p>
            </div>
          ) : (
            <div className="history-cards-grid" style={{ padding: '4px 0' }}>
              {filteredItems.map((item) => {
                const s = item.slotData;
                const agencyClass = getAgencyClass(s.agencia);
                const checked = selectedIds.has(item.solicitudId);
                const timeStr = item.preparadoEn
                  ? new Date(item.preparadoEn).toLocaleString('es-PE', {
                      month: 'short',
                      day: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    })
                  : '';

                return (
                  <div
                    key={item.solicitudId}
                    className="history-card"
                    style={
                      checked
                        ? {
                            borderColor: '#f97316',
                            boxShadow: '0 0 0 1px rgba(249, 115, 22, 0.45)',
                          }
                        : undefined
                    }
                  >
                    <div className="card-top-row">
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleSelect(item.solicitudId)}
                          aria-label={`Seleccionar ${item.codigoSolicitud}`}
                          style={{ width: '16px', height: '16px', accentColor: '#f97316', cursor: 'pointer' }}
                        />
                        <span className={`history-agency-badge ${agencyClass}`}>
                          {s.agencia === 'OTRA' && s.agenciaOtra ? s.agenciaOtra : s.agencia}
                        </span>
                        {(s.modalidad === 'AEREO' || s.modalidad === 'TERRESTRE') && (
                          <span
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px',
                              fontSize: '0.68rem',
                              fontWeight: 800,
                              letterSpacing: '0.4px',
                              padding: '2px 7px',
                              borderRadius: '6px',
                              color: s.modalidad === 'AEREO' ? 'var(--amex-brand, #1e40af)' : 'var(--amex-ok, #14532d)',
                              background: s.modalidad === 'AEREO' ? 'var(--amex-brand-subtle, #dbeafe)' : 'var(--amex-ok-bg, #dcfce7)',
                              border: s.modalidad === 'AEREO'
                                ? '1px solid #93c5fd'
                                : '1px solid #86efac',
                            }}
                          >
                            <AppIcon className={`fa-solid ${s.modalidad === 'AEREO' ? 'fa-plane' : 'fa-truck'}`} />
                            {s.modalidad === 'AEREO' ? 'AÉREO' : 'TERRESTRE'}
                          </span>
                        )}
                        <span
                          style={{
                            fontSize: '0.7rem',
                            fontWeight: 800,
                            fontFamily: 'monospace',
                            color: 'var(--amex-ink-secondary, #334155)',
                            background: 'var(--amex-surface-subtle, #f1f5f9)',
                            border: '1px solid var(--amex-border-strong, #cbd2df)',
                            padding: '2px 7px',
                            borderRadius: '6px',
                          }}
                        >
                          {item.codigoSolicitud}
                        </span>
                      </div>

                      <div className="card-meta-right">
                        {item.importadoErpEn ? (
                          <span
                            className="card-action-badge"
                            style={{ color: 'var(--amex-brand, #1e40af)' }}
                            title={`Importado por ${item.importadoErpPor || 'AMEX'}`}
                          >
                            <AppIcon className="fa-solid fa-check-double" /> Ya jalado
                          </span>
                        ) : (
                          <span className="card-action-badge" style={{ color: '#c2410c' }}>
                            <AppIcon className="fa-solid fa-bolt" /> Nuevo
                          </span>
                        )}
                        {timeStr && <span className="card-time">{timeStr}</span>}
                      </div>
                    </div>

                    <div className="card-main-content">
                      <div style={{ fontSize: '0.73rem', color: 'var(--amex-ink-secondary, #475569)', fontWeight: 700, marginBottom: '2px' }}>
                        <AppIcon className="fa-solid fa-building-user" /> Cliente: {item.clienteNombre}
                      </div>

                      <h4 className="card-destinatario-name" title={s.nombre}>
                        {s.nombre}
                      </h4>

                      <div className="card-sub-info">
                        {s.dni && (
                          <span className="sub-info-pill">
                            <AppIcon className="fa-regular fa-id-card" /> {s.dni}
                          </span>
                        )}
                        {s.celular && (
                          <span className="sub-info-pill">
                            <AppIcon className="fa-solid fa-phone" /> {s.celular}
                          </span>
                        )}
                        {s.destino && (
                          <span className="sub-info-pill destino-pill">
                            <AppIcon className="fa-solid fa-location-dot" /> {s.destino}
                          </span>
                        )}
                      </div>

                      <div className="card-bulto-row">
                        <span className="bulto-text">
                          <AppIcon className="fa-solid fa-boxes-packing" /> Total est.: {s.totalCajas}{' '}
                          {Number(s.totalCajas) === 1 ? 'caja/bulto' : 'cajas/bultos'}
                        </span>
                        {s.siglas && <span className="siglas-badge">[{s.siglas}]</span>}
                      </div>

                      {item.referenciaCliente && (
                        <div style={{ fontSize: '0.72rem', color: 'var(--amex-ink-secondary, #475569)', marginTop: '4px' }}>
                          <AppIcon className="fa-regular fa-note-sticky" /> Ref: {item.referenciaCliente}
                        </div>
                      )}
                    </div>

                    <div className="card-footer-row" style={{ gap: '8px', flexWrap: 'wrap' }}>
                      <span className="operator-signature" title="Validado en Portal por">
                        <AppIcon className="fa-solid fa-user-check" />{' '}
                        {item.preparadoPorNombre || 'Atención al Cliente'}
                      </span>

                      <div style={{ display: 'flex', gap: '6px', marginLeft: 'auto' }}>
                        <button
                          type="button"
                          className="btn-card-load-editor"
                          disabled={isImporting}
                          onClick={() => handleImportSingle(item, 'active_slot')}
                          title={`Reemplazar Espacio activo #${activeSlotId}`}
                          style={{ background: 'var(--amex-surface, #ffffff)', borderColor: 'var(--amex-border-strong, #cbd2df)', color: 'var(--amex-ink, #0f172a)' }}
                        >
                          <span>Espacio #{activeSlotId}</span>
                        </button>
                        <button
                          type="button"
                          className="btn-card-load-editor"
                          disabled={isImporting}
                          onClick={() => handleImportSingle(item, 'free_slots')}
                          title="Colocar en el siguiente espacio libre y marcar como importado"
                          style={{ background: '#ea580c', borderColor: '#f97316', color: '#fff' }}
                        >
                          <AppIcon className="fa-solid fa-plus" />
                          <span>Espacio libre</span>
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="rotulo-history-modal-footer">
          <div className="footer-legend">
            <span>
              <AppIcon className="fa-solid fa-link" style={{ color: '#fb923c' }} />{' '}
              Puente Portal AMEX ({sourceMode === 'bridge' ? 'API Bridge' : 'Conexión Directa'})
            </span>
          </div>

          <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
            {selectedIds.size > 0 && (
              <button
                type="button"
                className="btn-card-load-editor"
                disabled={isImporting}
                onClick={handleImportSelected}
                style={{
                  background: 'linear-gradient(135deg, #f97316 0%, #ea580c 100%)',
                  borderColor: '#fb923c',
                  color: '#ffffff',
                  padding: '8px 16px',
                  fontSize: '0.82rem',
                }}
              >
                <AppIcon className={`fa-solid ${isImporting ? 'fa-circle-notch fa-spin' : 'fa-file-import'}`} />
                <span>
                  {isImporting
                    ? 'Importando...'
                    : `Importar ${selectedIds.size} ${selectedIds.size === 1 ? 'aviso' : 'avisos'} a espacios libres`}
                </span>
              </button>
            )}
            <button type="button" className="btn-history-close" onClick={onClose} disabled={isImporting}>
              Cerrar
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
