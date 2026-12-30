'use client';

import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownAZ,
  CheckCircle2,
  ClipboardPaste,
  Boxes,
  Filter,
  History,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import Modal from '@/components/ui/Modal';
import {
  ActaEntregaData,
  ActaHistorialItem,
  ActaPaqueteItem,
  ActaTibCrossSummary,
  DEFAULT_ACTA_DATA,
  LogoStyle,
  MAX_ACTA_PAQUETES,
} from '../types';
import {
  calculateActaTotals,
  getResolvedActaItems,
  resolveActaCargoText,
} from '../utils/actaPackages';
import {
  formatActaFechaFromIso,
  parseActaFechaToIso,
} from '../hooks/useFormatoEntrega';
import { Cliente } from '@/types';

interface PesoCellInputProps {
  value: number | null;
  onCommit: (pesoKg: number | null) => void;
  ariaLabel: string;
}

function PesoCellInput({ value, onCommit, ariaLabel }: PesoCellInputProps) {
  const [isFocused, setIsFocused] = useState(false);
  const [draft, setDraft] = useState('');

  const externalValue = value !== null && value !== undefined ? String(value) : '';

  const parseDraft = (raw: string): number | null => {
    const cleaned = raw.trim().replace(',', '.');
    if (!cleaned) return null;
    const parsed = parseFloat(cleaned);
    if (!Number.isFinite(parsed) || parsed < 0) return null;
    return Math.round(parsed * 100) / 100;
  };

  return (
    <input
      type="text"
      inputMode="decimal"
      aria-label={ariaLabel}
      className="fe-item-input fe-item-input--num"
      value={isFocused ? draft : externalValue}
      placeholder="0.00"
      onFocus={() => {
        setDraft(externalValue);
        setIsFocused(true);
      }}
      onChange={(e) => {
        const raw = e.target.value;
        setDraft(raw);
        if (raw.trim() === '') {
          onCommit(null);
          return;
        }
        const parsed = parseDraft(raw);
        if (parsed !== null) {
          onCommit(parsed);
        }
      }}
      onBlur={() => {
        setIsFocused(false);
        onCommit(parseDraft(draft));
      }}
    />
  );
}

interface ActaControlPanelProps {
  formData: ActaEntregaData;
  clientes: Cliente[];
  rawPasteText: string;
  singlePackageInput: string;
  isCrossingTib: boolean;
  lastCrossSummary: ActaTibCrossSummary | null;
  historial: ActaHistorialItem[];
  isHistorialOpen: boolean;
  onSetRawPasteText: (val: string) => void;
  onSetSinglePackageInput: (val: string) => void;
  onUpdateField: <K extends keyof ActaEntregaData>(field: K, val: ActaEntregaData[K]) => void;
  onSelectCliente: (cliente: Cliente) => void;
  onLoadWarehousePackages: () => void;
  onAddEmptyPackage: () => boolean | void;
  onAddSinglePackage: () => void;
  onProcessPasteText: () => void;
  onCrossWithTib: () => void;
  onUpdatePackageDetail: (
    index: number,
    patch: Partial<Pick<ActaPaqueteItem, 'wr' | 'consignatario' | 'tracking' | 'tipo' | 'pesoKg'>>,
    options?: { normalizeWr?: boolean }
  ) => void;
  onSortByConsignatario: () => void;
  onRemovePackage: (index: number) => void;
  onClearPackages: () => void;
  onDeduplicatePackages?: () => void;
  onOpenHistorial: (open: boolean) => void;
  onRestoreHistorial: (item: ActaHistorialItem) => void;
  onDeleteHistorialItem: (id: string, e: React.MouseEvent) => void;
}

export default function ActaControlPanel({
  formData,
  clientes,
  rawPasteText,
  singlePackageInput,
  isCrossingTib,
  lastCrossSummary,
  historial,
  isHistorialOpen,
  onSetRawPasteText,
  onSetSinglePackageInput,
  onUpdateField,
  onSelectCliente,
  onLoadWarehousePackages,
  onAddEmptyPackage,
  onAddSinglePackage,
  onProcessPasteText,
  onCrossWithTib,
  onUpdatePackageDetail,
  onSortByConsignatario,
  onRemovePackage,
  onClearPackages,
  onDeduplicatePackages,
  onOpenHistorial,
  onRestoreHistorial,
  onDeleteHistorialItem,
}: ActaControlPanelProps) {
  const [clientSearch, setClientSearch] = useState('');
  const [showClientSuggestions, setShowClientSuggestions] = useState(false);

  const wrInputRefs = useRef<Array<HTMLInputElement | null>>([]);
  const consignatarioInputRefs = useRef<Array<HTMLInputElement | null>>([]);

  const items = useMemo(() => getResolvedActaItems(formData), [formData]);
  const totals = useMemo(() => calculateActaTotals(items), [items]);
  const cargoValue = resolveActaCargoText(formData.cargoTexto);

  const hasReceptionData = Boolean(
    formData.recibidoPorNombre?.trim() ||
      formData.recibidoPorDni?.trim() ||
      formData.recibidoPorFecha?.trim() ||
      formData.recibidoPorHora?.trim()
  );

  const duplicateCount = useMemo(() => {
    const seen = new Set<string>();
    let count = 0;
    items.forEach((item) => {
      const trimmed = item.wr.trim();
      if (!trimmed) return;
      if (seen.has(trimmed)) count++;
      else seen.add(trimmed);
    });
    return count;
  }, [items]);

  const filteredClientes = useMemo(() => {
    const terms = clientSearch.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (terms.length === 0) return [];
    const results: Cliente[] = [];
    for (const c of clientes) {
      const searchable = `${c.nombre} ${c.apellido || ''} ${c.documentoIdentidad || ''}`.toLowerCase();
      if (terms.every((t) => searchable.includes(t))) {
        results.push(c);
        if (results.length >= 10) break;
      }
    }
    return results;
  }, [clientes, clientSearch]);

  const validPkgsCount = items.length;
  const canCrossTib =
    !isCrossingTib &&
    (items.some((i) => i.wr.trim().length > 0) || rawPasteText.trim().length > 0);
  const notFoundItems = useMemo(
    () =>
      items
        .map((item, idx) => ({ item, idx }))
        .filter(({ item }) => item.matchStatus === 'not_found'),
    [items]
  );

  const focusRowField = (index: number, target: 'wr' | 'consignatario') => {
    window.requestAnimationFrame(() => {
      const el =
        target === 'wr'
          ? wrInputRefs.current[index]
          : consignatarioInputRefs.current[index];
      if (el) {
        el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        el.focus();
      }
    });
  };

  const handleAddRowAndFocus = () => {
    const nextIdx = items.length;
    onAddEmptyPackage();
    focusRowField(nextIdx, 'wr');
  };

  const handleClearReception = () => {
    onUpdateField('recibidoPorNombre', '');
    onUpdateField('recibidoPorDni', '');
    onUpdateField('recibidoPorFecha', '');
    onUpdateField('recibidoPorHora', '');
  };

  return (
    <aside className="fe-editor no-print" aria-label="Panel de edición de formato de entrega">
      {/* Sección 1: Datos principales */}
      <section className="fe-section">
        <div className="fe-section__head">
          <h2 className="fe-section__title">Datos principales</h2>
        </div>

        <div className="fe-grid-2">
          <div className="fe-field">
            <label className="fe-label" htmlFor="fe-fecha">Fecha</label>
            <input
              id="fe-fecha"
              type="date"
              className="fe-input amex-mono"
              value={parseActaFechaToIso(formData.fecha)}
              onChange={(e) => {
                if (!e.target.value) return;
                onUpdateField('fecha', formatActaFechaFromIso(e.target.value));
              }}
            />
          </div>

          <div className="fe-field">
            <label className="fe-label" htmlFor="fe-remitente">Remitente</label>
            <input
              id="fe-remitente"
              type="text"
              className="fe-input"
              value={formData.remitente}
              onChange={(e) => onUpdateField('remitente', e.target.value)}
              placeholder="AMEX COURIER"
            />
          </div>
        </div>

        <div className="fe-hint" style={{ marginTop: -4 }}>
          En acta: <strong style={{ color: 'var(--amex-ink-secondary)' }}>{formData.fecha}</strong>
        </div>

        <div className="fe-field" style={{ position: 'relative' }}>
          <div className="fe-field-head">
            <label className="fe-label" htmlFor="fe-destinatario">Destinatario</label>
            <button
              type="button"
              className="fe-link-btn"
              onClick={onLoadWarehousePackages}
              title="Cargar códigos WR que este cliente tiene actualmente en almacén"
            >
              <Boxes size={13} strokeWidth={1.8} />
              <span>Cargar del almacén</span>
            </button>
          </div>

          <div style={{ position: 'relative' }}>
            <input
              id="fe-destinatario"
              type="text"
              className="fe-input"
              style={{ fontWeight: 600, paddingRight: formData.destinatario ? 32 : 10 }}
              value={formData.destinatario}
              onChange={(e) => {
                onUpdateField('destinatario', e.target.value);
                setClientSearch(e.target.value);
                setShowClientSuggestions(true);
              }}
              onFocus={() => setShowClientSuggestions(true)}
              placeholder="Buscar o escribir cliente..."
            />

            {formData.destinatario && (
              <button
                type="button"
                aria-label="Limpiar destinatario"
                onClick={() => {
                  onUpdateField('destinatario', '');
                  setClientSearch('');
                }}
                style={{
                  position: 'absolute',
                  right: 8,
                  top: '50%',
                  transform: 'translateY(-50%)',
                  background: 'none',
                  border: 'none',
                  color: 'var(--amex-ink-muted)',
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                }}
              >
                <X size={14} strokeWidth={2} />
              </button>
            )}
          </div>

          {showClientSuggestions && filteredClientes.length > 0 && (
            <div className="fe-autocomplete">
              <div className="fe-autocomplete__head">
                <span>Clientes ({filteredClientes.length})</span>
                <button
                  type="button"
                  onClick={() => setShowClientSuggestions(false)}
                  aria-label="Cerrar sugerencias"
                  style={{ background: 'none', border: 'none', color: 'var(--amex-ink-muted)', cursor: 'pointer', display: 'inline-flex' }}
                >
                  <X size={13} strokeWidth={2} />
                </button>
              </div>
              {filteredClientes.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className="fe-autocomplete__item"
                  onClick={() => {
                    onSelectCliente(c);
                    setShowClientSuggestions(false);
                  }}
                >
                  <span className="fe-autocomplete__name">
                    {c.nombre} {c.apellido || ''}
                  </span>
                  <span className="fe-autocomplete__meta">
                    {c.documentoIdentidad ? `ID: ${c.documentoIdentidad}` : 'Consignatario TIB'}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Sección 2: Paquetes (pegado masivo, cruce TIB y tabla editable estilo Facturas) */}
      <section className="fe-section">
        <div className="fe-section__head">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <h2 className="fe-section__title">Paquetes ({validPkgsCount})</h2>
            <span
              className={`amex-status-tag amex-mono ${
                validPkgsCount >= MAX_ACTA_PAQUETES
                  ? 'amex-status-tag--danger'
                  : duplicateCount > 0
                    ? 'amex-status-tag--amber'
                    : ''
              }`}
            >
              {validPkgsCount}/{MAX_ACTA_PAQUETES}
              {totals.conPesoCount > 0 && ` · ${totals.totalPesoKg.toFixed(2)} kg`}
              {duplicateCount > 0 && ` · ${duplicateCount} dup`}
            </span>
          </div>

          <button
            type="button"
            className="amex-btn amex-btn--primary"
            style={{ height: 28, fontSize: 11.5 }}
            onClick={handleAddRowAndFocus}
            disabled={validPkgsCount >= MAX_ACTA_PAQUETES}
            title="Agregar una nueva fila editable"
          >
            <Plus size={13} strokeWidth={2} />
            <span>Agregar</span>
          </button>
        </div>

        {/* Pegado rápido multilínea */}
        <div className="fe-field">
          <label className="fe-label" htmlFor="fe-paste-wrs">
            Pegar códigos WR (uno por línea o desde Excel)
          </label>
          <textarea
            id="fe-paste-wrs"
            className="fe-textarea"
            rows={3}
            value={rawPasteText}
            onChange={(e) => onSetRawPasteText(e.target.value)}
            placeholder="WR000492027 o 492027..."
          />
          <div className="fe-paste-footer">
            <span className="fe-hint">Autocompleta códigos cortos (492027 → WR000492027)</span>
            <button
              type="button"
              className="amex-btn"
              onClick={onProcessPasteText}
              disabled={!rawPasteText.trim() || validPkgsCount >= MAX_ACTA_PAQUETES}
            >
              <ClipboardPaste size={13} strokeWidth={1.8} />
              <span>Agregar</span>
            </button>
          </div>
        </div>

        {/* Botón de cruce TIB */}
        <button
          type="button"
          className="amex-btn amex-btn--primary"
          style={{ width: '100%', height: 36 }}
          onClick={onCrossWithTib}
          disabled={!canCrossTib}
        >
          <RefreshCw size={14} strokeWidth={1.9} className={isCrossingTib ? 'animate-spin' : ''} />
          <span>{isCrossingTib ? 'Cruzando con TIB…' : 'Cruzar con TIB'}</span>
        </button>

        {lastCrossSummary && (
          <div
            className={`fe-summary-banner ${
              lastCrossSummary.notFoundWrs.length > 0 ? 'has-missing' : 'is-complete'
            }`}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600 }}>
              {lastCrossSummary.notFoundWrs.length > 0 ? (
                <AlertTriangle size={14} strokeWidth={1.9} style={{ flexShrink: 0 }} />
              ) : (
                <CheckCircle2 size={14} strokeWidth={1.9} style={{ flexShrink: 0 }} />
              )}
              <span>
                {lastCrossSummary.matched}/{lastCrossSummary.total} WRs encontrados
              </span>
            </div>

            {notFoundItems.length > 0 && (
              <div style={{ marginTop: 8, paddingTop: 8, borderTop: '1px solid var(--amex-amber-border)' }}>
                <div style={{ fontSize: 11, fontWeight: 600, marginBottom: 6 }}>
                  Sin coincidencia ({notFoundItems.length}) — clic para ir a la fila:
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                  {notFoundItems.map(({ item, idx }) => (
                    <button
                      key={`miss-${item.wr}-${idx}`}
                      type="button"
                      className="fe-missing-pill"
                      onClick={() => focusRowField(idx, 'consignatario')}
                      title={`Ir a la fila #${idx + 1} (${item.wr})`}
                    >
                      {item.wr}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Ingreso manual unitario */}
        <div className="fe-field">
          <label className="fe-label" htmlFor="fe-single-wr">Agregar un código individual</label>
          <div style={{ display: 'flex', gap: 8 }}>
            <input
              id="fe-single-wr"
              type="text"
              className="fe-input amex-mono"
              style={{ textTransform: 'uppercase' }}
              value={singlePackageInput}
              onChange={(e) => onSetSinglePackageInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  onAddSinglePackage();
                }
              }}
              disabled={validPkgsCount >= MAX_ACTA_PAQUETES}
              placeholder="Ej. WR000492027"
            />
            <button
              type="button"
              className="amex-btn"
              onClick={onAddSinglePackage}
              disabled={!singlePackageInput.trim() || validPkgsCount >= MAX_ACTA_PAQUETES}
            >
              <Plus size={14} strokeWidth={1.9} />
              <span>Añadir</span>
            </button>
          </div>
        </div>

        {/* Tabla editable de 1 línea por paquete (estilo Facturas, con scroll horizontal) */}
        <div className="fe-items-box">
          <div className="fe-items-scroll">
            <div className="fe-items-head">
              <div style={{ textAlign: 'center' }}>#</div>
              <div>Código WR</div>
              <div>Tracking</div>
              <div>Consignatario</div>
              <div style={{ textAlign: 'center' }}>Tipo</div>
              <div style={{ textAlign: 'right' }}>Peso kg</div>
              <div />
            </div>

            <div className="fe-items-list">
              {items.map((item, idx) => {
                const statusClass =
                  item.matchStatus === 'matched'
                    ? 'is-matched'
                    : item.matchStatus === 'not_found'
                      ? 'is-not-found'
                      : item.matchStatus === 'manual'
                        ? 'is-manual'
                        : '';
                const statusTitle =
                  item.matchStatus === 'matched'
                    ? 'Cruzado con TIB'
                    : item.matchStatus === 'not_found'
                      ? 'Sin coincidencia en TIB'
                      : item.matchStatus === 'manual'
                        ? 'Editado manualmente'
                        : 'Pendiente de cruce TIB';

                return (
                  <div key={`pkg-row-${idx}`} className={`fe-item-row ${statusClass}`}>
                    <div className="fe-item-idx" title={statusTitle}>
                      <span className={`fe-item-dot ${statusClass}`} aria-hidden="true" />
                      <span>{idx + 1}</span>
                    </div>

                    <input
                      ref={(el) => {
                        wrInputRefs.current[idx] = el;
                      }}
                      type="text"
                      aria-label={`Código WR fila ${idx + 1}`}
                      value={item.wr}
                      onChange={(e) =>
                        onUpdatePackageDetail(idx, { wr: e.target.value.toUpperCase() })
                      }
                      onBlur={(e) =>
                        onUpdatePackageDetail(
                          idx,
                          { wr: e.target.value },
                          { normalizeWr: true }
                        )
                      }
                      placeholder="WR000..."
                      className="fe-item-input fe-item-input--mono fe-item-input--wr"
                    />

                    <input
                      type="text"
                      aria-label={`Tracking fila ${idx + 1}`}
                      value={item.tracking}
                      onChange={(e) =>
                        onUpdatePackageDetail(idx, { tracking: e.target.value })
                      }
                      placeholder="Tracking"
                      className="fe-item-input fe-item-input--mono"
                    />

                    <input
                      ref={(el) => {
                        consignatarioInputRefs.current[idx] = el;
                      }}
                      type="text"
                      aria-label={`Consignatario fila ${idx + 1}`}
                      value={item.consignatario}
                      onChange={(e) =>
                        onUpdatePackageDetail(idx, {
                          consignatario: e.target.value.toUpperCase(),
                        })
                      }
                      placeholder="CONSIGNATARIO"
                      className="fe-item-input"
                      style={{ textTransform: 'uppercase' }}
                    />

                    <input
                      type="text"
                      list="fe-tipo-suggestions"
                      aria-label={`Tipo fila ${idx + 1}`}
                      value={item.tipo}
                      onChange={(e) =>
                        onUpdatePackageDetail(idx, {
                          tipo: e.target.value.toUpperCase(),
                        })
                      }
                      placeholder="CAJA"
                      className="fe-item-input fe-item-input--center"
                      style={{ textTransform: 'uppercase' }}
                    />

                    <PesoCellInput
                      value={item.pesoKg}
                      ariaLabel={`Peso kg fila ${idx + 1}`}
                      onCommit={(pesoKg) => onUpdatePackageDetail(idx, { pesoKg })}
                    />

                    <button
                      type="button"
                      className="amex-btn amex-btn--ghost amex-btn--icon"
                      style={{ width: 26, height: 26 }}
                      onClick={() => onRemovePackage(idx)}
                      aria-label={`Eliminar fila ${idx + 1}`}
                      title="Eliminar paquete"
                    >
                      <Trash2 size={13} strokeWidth={1.8} />
                    </button>
                  </div>
                );
              })}

              {items.length === 0 && (
                <div className="fe-items-empty">
                  No hay paquetes. Pega códigos WR arriba o pulsa <strong>Agregar</strong>.
                </div>
              )}
            </div>
          </div>

          <datalist id="fe-tipo-suggestions">
            <option value="CAJA" />
            <option value="SOBRE" />
            <option value="BOLSA" />
            <option value="PAQUETE" />
          </datalist>

          <div className="fe-items-foot">
            <div className="fe-items-foot__actions">
              <button
                type="button"
                className="amex-btn amex-btn--danger-ghost"
                style={{ height: 26, fontSize: 11 }}
                onClick={onClearPackages}
                disabled={items.length === 0}
              >
                <Trash2 size={11} strokeWidth={1.8} />
                <span>Vaciar</span>
              </button>

              {items.length > 1 && (
                <button
                  type="button"
                  className="amex-btn"
                  style={{ height: 26, fontSize: 11 }}
                  onClick={onSortByConsignatario}
                >
                  <ArrowDownAZ size={12} strokeWidth={1.8} />
                  <span>Ordenar A-Z</span>
                </button>
              )}

              {duplicateCount > 0 && onDeduplicatePackages && (
                <button
                  type="button"
                  className="amex-btn"
                  style={{
                    height: 26,
                    fontSize: 11,
                    borderColor: 'var(--amex-amber-border)',
                    color: 'var(--amex-amber)',
                  }}
                  onClick={onDeduplicatePackages}
                >
                  <Filter size={11} strokeWidth={1.8} />
                  <span>Quitar rep. ({duplicateCount})</span>
                </button>
              )}
            </div>

            <span className="fe-items-foot__summary">
              Total: <strong>{totals.totalPaquetes} paq</strong>
              {totals.conPesoCount > 0 && (
                <>
                  {' · '}
                  <strong>{totals.totalPesoKg.toFixed(2)} kg</strong>
                </>
              )}
            </span>
          </div>
        </div>
      </section>

      {/* Sección 3: Cláusula de Cargo */}
      <section className="fe-section">
        <div className="fe-section__head">
          <h2 className="fe-section__title">Cláusula de Cargo</h2>
          {cargoValue !== DEFAULT_ACTA_DATA.cargoTexto && (
            <button
              type="button"
              className="fe-link-btn"
              onClick={() => onUpdateField('cargoTexto', DEFAULT_ACTA_DATA.cargoTexto)}
              title="Restaurar texto estándar de conformidad"
            >
              <RotateCcw size={12} strokeWidth={1.8} />
              <span>Restaurar</span>
            </button>
          )}
        </div>

        <div className="fe-field">
          <label className="fe-label" htmlFor="fe-cargo-texto">
            Texto de conformidad en hoja
          </label>
          <textarea
            id="fe-cargo-texto"
            className="fe-textarea"
            style={{ minHeight: 58, fontFamily: 'inherit', fontSize: 12.5 }}
            rows={2}
            value={cargoValue}
            onChange={(e) => onUpdateField('cargoTexto', e.target.value)}
            placeholder="Certifico que he recibido el(los) paquete(s) indicado(s)..."
          />
        </div>
      </section>

      {/* Sección 4: Recibido por y estilo de logo (visible por defecto) */}
      <section className="fe-section">
        <div className="fe-section__head">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <h2 className="fe-section__title">Recibido por y logo</h2>
            {hasReceptionData && (
              <span className="amex-status-tag amex-status-tag--ok">Con datos</span>
            )}
          </div>
          {hasReceptionData && (
            <button
              type="button"
              className="amex-btn amex-btn--danger-ghost"
              style={{ height: 26, fontSize: 11.5 }}
              onClick={handleClearReception}
              title="Dejar en blanco para llenado a mano"
            >
              <Trash2 size={12} strokeWidth={1.8} />
              <span>Limpiar</span>
            </button>
          )}
        </div>

        <div className="fe-grid-2">
          <div className="fe-field">
            <label className="fe-label" htmlFor="fe-rec-nombre">Nombre</label>
            <input
              id="fe-rec-nombre"
              type="text"
              className="fe-input"
              value={formData.recibidoPorNombre}
              onChange={(e) => onUpdateField('recibidoPorNombre', e.target.value)}
              placeholder="En blanco para mano"
            />
          </div>

          <div className="fe-field">
            <label className="fe-label" htmlFor="fe-rec-dni">DNI / CE</label>
            <input
              id="fe-rec-dni"
              type="text"
              className="fe-input amex-mono"
              value={formData.recibidoPorDni || ''}
              onChange={(e) => onUpdateField('recibidoPorDni', e.target.value)}
              placeholder="En blanco para mano"
            />
          </div>

          <div className="fe-field">
            <label className="fe-label" htmlFor="fe-rec-fecha">Fecha recepción</label>
            <input
              id="fe-rec-fecha"
              type="text"
              className="fe-input"
              value={formData.recibidoPorFecha}
              onChange={(e) => onUpdateField('recibidoPorFecha', e.target.value)}
              placeholder="Ej. 30/12/2026"
            />
          </div>

          <div className="fe-field">
            <label className="fe-label" htmlFor="fe-rec-hora">Hora recepción</label>
            <input
              id="fe-rec-hora"
              type="text"
              className="fe-input"
              value={formData.recibidoPorHora}
              onChange={(e) => onUpdateField('recibidoPorHora', e.target.value)}
              placeholder="Ej. 10:30 AM"
            />
          </div>
        </div>

        <div className="fe-field">
          <label className="fe-label" htmlFor="fe-logo-style">Estilo de logo</label>
          <select
            id="fe-logo-style"
            className="fe-select"
            value={formData.logoStyle || 'clean'}
            onChange={(e) => onUpdateField('logoStyle', e.target.value as LogoStyle)}
          >
            <option value="clean">Limpio (transparente — ideal impresión)</option>
            <option value="badge">Insignia AMEX</option>
            <option value="original">Original completo</option>
          </select>
        </div>
      </section>

      {/* Modal de Historial usando primitive Modal */}
      <Modal
        isOpen={isHistorialOpen}
        onClose={() => onOpenHistorial(false)}
        title="Historial de Actas"
        subtitle={`${historial.length} ${historial.length === 1 ? 'acta guardada' : 'actas guardadas'}`}
        icon={<History size={18} strokeWidth={1.8} />}
        maxWidth="md"
        tone="light"
      >
        {historial.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '28px 16px', color: 'var(--amex-ink-muted)', fontSize: 13 }}>
            No hay actas guardadas en el historial reciente.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {historial.map((item) => (
              <div
                key={item.id}
                className="fe-historial-row"
                onClick={() => onRestoreHistorial(item)}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 600, color: 'var(--amex-ink)', fontSize: 13 }}>
                    {item.destinatario || 'Sin destinatario'}
                  </div>
                  <div style={{ fontSize: 11.5, color: 'var(--amex-ink-muted)' }}>
                    {item.fecha} · {item.paquetes?.length || 0} paquetes
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexShrink: 0 }}>
                  <span className="amex-btn" style={{ height: 28, fontSize: 11.5 }}>
                    Cargar
                  </span>
                  <button
                    type="button"
                    className="amex-btn amex-btn--danger-ghost amex-btn--icon"
                    style={{ width: 28, height: 28 }}
                    onClick={(e) => onDeleteHistorialItem(item.id, e)}
                    aria-label="Eliminar acta"
                    title="Eliminar registro"
                  >
                    <Trash2 size={13} strokeWidth={1.8} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Modal>
    </aside>
  );
}
