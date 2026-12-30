'use client';

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownAZ,
  Boxes,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ClipboardPaste,
  Filter,
  History,
  PenLine,
  Plus,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import Modal from '@/components/ui/Modal';
import {
  ActaEntregaData,
  ActaHistorialItem,
  ActaPaqueteItem,
  ActaTibCrossSummary,
  LogoStyle,
  MAX_ACTA_PAQUETES,
} from '../types';
import {
  calculateActaTotals,
  formatPesoKg,
  getResolvedActaItems,
} from '../utils/actaPackages';
import {
  formatActaFechaFromIso,
  parseActaFechaToIso,
} from '../hooks/useFormatoEntrega';
import { Cliente } from '@/types';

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
  onAddSinglePackage: () => void;
  onProcessPasteText: () => void;
  onCrossWithTib: () => void;
  onUpdatePackageDetail: (
    index: number,
    patch: Partial<Pick<ActaPaqueteItem, 'wr' | 'consignatario' | 'tracking' | 'tipo' | 'pesoKg'>>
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
  const [isReceptionOpen, setIsReceptionOpen] = useState(false);

  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [draftConsignatario, setDraftConsignatario] = useState('');
  const [draftTracking, setDraftTracking] = useState('');
  const [draftTipo, setDraftTipo] = useState('');
  const [draftPeso, setDraftPeso] = useState('');

  const items = useMemo(() => getResolvedActaItems(formData), [formData]);
  const totals = useMemo(() => calculateActaTotals(items), [items]);
  const safeEditingIndex =
    editingIndex !== null && editingIndex >= 0 && editingIndex < items.length
      ? editingIndex
      : null;

  const hasReceptionData = Boolean(
    formData.recibidoPorNombre?.trim() ||
      formData.recibidoPorDni?.trim() ||
      formData.recibidoPorFecha?.trim() ||
      formData.recibidoPorHora?.trim()
  );

  const openInlineEditor = (idx: number) => {
    const target = items[idx];
    if (!target) return;
    setEditingIndex(idx);
    setDraftConsignatario(target.consignatario || '');
    setDraftTracking(target.tracking || '');
    setDraftTipo(target.tipo || '');
    setDraftPeso(target.pesoKg !== null && target.pesoKg !== undefined ? String(target.pesoKg) : '');
  };

  const saveInlineEditor = (closeAfter: boolean = true) => {
    if (safeEditingIndex === null) return;
    const rawPeso = draftPeso.trim().replace(',', '.');
    const parsedPeso = rawPeso === '' ? null : parseFloat(rawPeso);
    const validPeso =
      parsedPeso !== null && Number.isFinite(parsedPeso) && parsedPeso >= 0
        ? Math.round(parsedPeso * 100) / 100
        : null;

    onUpdatePackageDetail(safeEditingIndex, {
      consignatario: draftConsignatario,
      tracking: draftTracking,
      tipo: draftTipo,
      pesoKg: validPeso,
    });
    if (closeAfter) setEditingIndex(null);
  };

  const duplicateCount = useMemo(() => {
    const seen = new Set<string>();
    let count = 0;
    items.forEach((item) => {
      const trimmed = item.wr.trim();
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
  const canCrossTib = !isCrossingTib && (validPkgsCount > 0 || rawPasteText.trim().length > 0);
  const notFoundItems = useMemo(
    () =>
      items
        .map((item, idx) => ({ item, idx }))
        .filter(({ item }) => item.matchStatus === 'not_found'),
    [items]
  );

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

      {/* Sección 2: Paquetes y cruce TIB */}
      <section className="fe-section">
        <div className="fe-section__head">
          <h2 className="fe-section__title">Paquetes</h2>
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
                  Sin coincidencia ({notFoundItems.length}) — clic para editar:
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                  {notFoundItems.map(({ item, idx }) => (
                    <button
                      key={`miss-${item.wr}-${idx}`}
                      type="button"
                      className="fe-missing-pill"
                      onClick={() => openInlineEditor(idx)}
                      title={`Editar manualmente ${item.wr}`}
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

        {/* Lista de chips */}
        <div className="fe-chips-box">
          {items.length === 0 ? (
            <div className="fe-chips-empty">
              Pega tus WRs arriba y pulsa <strong>Cruzar con TIB</strong>.
            </div>
          ) : (
            items.map((item, idx) => {
              const isSelected = safeEditingIndex === idx;
              const statusClass =
                item.matchStatus === 'matched'
                  ? 'is-matched'
                  : item.matchStatus === 'not_found'
                    ? 'is-not-found'
                    : item.matchStatus === 'manual'
                      ? 'is-manual'
                      : '';
              const tooltip = item.consignatario
                ? `${item.wr} · ${item.consignatario} · Trk: ${item.tracking || '—'} · ${item.tipo || '—'} · ${formatPesoKg(item.pesoKg)} kg (clic para editar)`
                : `${item.wr} · Clic para editar manualmente`;

              return (
                <span
                  key={`${item.wr}-${idx}`}
                  className={`fe-chip ${statusClass} ${isSelected ? 'is-editing' : ''}`}
                  title={tooltip}
                >
                  <button
                    type="button"
                    className="fe-chip__btn"
                    onClick={() => (isSelected ? setEditingIndex(null) : openInlineEditor(idx))}
                  >
                    <span>
                      {item.matchStatus === 'matched'
                        ? '✓'
                        : item.matchStatus === 'not_found'
                          ? '!'
                          : item.matchStatus === 'manual'
                            ? '✎'
                            : '·'}
                    </span>
                    <span>{item.wr}</span>
                  </button>
                  <button
                    type="button"
                    className="fe-chip__del"
                    aria-label={`Eliminar ${item.wr}`}
                    onClick={() => {
                      if (safeEditingIndex === idx) setEditingIndex(null);
                      else if (safeEditingIndex !== null && safeEditingIndex > idx) {
                        setEditingIndex(safeEditingIndex - 1);
                      }
                      onRemovePackage(idx);
                    }}
                  >
                    <X size={11} strokeWidth={2.2} />
                  </button>
                </span>
              );
            })
          )}
        </div>

        {items.length > 0 && (
          <div className="fe-chips-tools">
            <button
              type="button"
              className="amex-btn amex-btn--danger-ghost"
              style={{ height: 28, fontSize: 11.5 }}
              onClick={() => {
                setEditingIndex(null);
                onClearPackages();
              }}
            >
              <Trash2 size={12} strokeWidth={1.8} />
              <span>Vaciar</span>
            </button>

            {items.length > 1 && (
              <button
                type="button"
                className="amex-btn"
                style={{ height: 28, fontSize: 11.5 }}
                onClick={() => {
                  setEditingIndex(null);
                  onSortByConsignatario();
                }}
              >
                <ArrowDownAZ size={13} strokeWidth={1.8} />
                <span>Ordenar A-Z</span>
              </button>
            )}

            {duplicateCount > 0 && onDeduplicatePackages && (
              <button
                type="button"
                className="amex-btn"
                style={{ height: 28, fontSize: 11.5, borderColor: 'var(--amex-amber-border)', color: 'var(--amex-amber)' }}
                onClick={() => {
                  setEditingIndex(null);
                  onDeduplicatePackages();
                }}
              >
                <Filter size={12} strokeWidth={1.8} />
                <span>Quitar repetidos ({duplicateCount})</span>
              </button>
            )}
          </div>
        )}

        {/* Editor inline al hacer clic en un chip */}
        {safeEditingIndex !== null && items[safeEditingIndex] && (
          <div className="fe-inline-editor">
            <div className="fe-inline-editor__head">
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <PenLine size={13} strokeWidth={1.8} />
                <span>Fila #{safeEditingIndex + 1}:</span>
                <code className="amex-mono">{items[safeEditingIndex].wr}</code>
              </span>
              <div style={{ display: 'flex', gap: 4 }}>
                <button
                  type="button"
                  className="amex-btn amex-btn--icon"
                  style={{ width: 26, height: 26 }}
                  disabled={safeEditingIndex <= 0}
                  aria-label="Fila anterior"
                  onClick={() => {
                    saveInlineEditor(false);
                    openInlineEditor(safeEditingIndex - 1);
                  }}
                >
                  <ChevronLeft size={14} strokeWidth={1.8} />
                </button>
                <button
                  type="button"
                  className="amex-btn amex-btn--icon"
                  style={{ width: 26, height: 26 }}
                  disabled={safeEditingIndex >= items.length - 1}
                  aria-label="Fila siguiente"
                  onClick={() => {
                    saveInlineEditor(false);
                    openInlineEditor(safeEditingIndex + 1);
                  }}
                >
                  <ChevronRight size={14} strokeWidth={1.8} />
                </button>
                <button
                  type="button"
                  className="amex-btn amex-btn--ghost amex-btn--icon"
                  style={{ width: 26, height: 26 }}
                  aria-label="Cerrar editor"
                  onClick={() => setEditingIndex(null)}
                >
                  <X size={14} strokeWidth={1.9} />
                </button>
              </div>
            </div>

            <div className="fe-grid-2">
              <div className="fe-field" style={{ gridColumn: '1 / -1' }}>
                <label className="fe-label">Consignatario</label>
                <input
                  type="text"
                  className="fe-input"
                  value={draftConsignatario}
                  onChange={(e) => setDraftConsignatario(e.target.value)}
                  placeholder="Ej. AMEX GABRIELA MORE"
                />
              </div>

              <div className="fe-field" style={{ gridColumn: '1 / -1' }}>
                <label className="fe-label">Tracking</label>
                <input
                  type="text"
                  className="fe-input amex-mono"
                  value={draftTracking}
                  onChange={(e) => setDraftTracking(e.target.value)}
                  placeholder="Ej. 1Z3H287B0316992484"
                />
              </div>

              <div className="fe-field">
                <label className="fe-label">Tipo</label>
                <input
                  type="text"
                  className="fe-input"
                  style={{ textTransform: 'uppercase' }}
                  value={draftTipo}
                  onChange={(e) => setDraftTipo(e.target.value)}
                  placeholder="CAJA / SOBRE"
                />
              </div>

              <div className="fe-field">
                <label className="fe-label">Peso (kg)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  className="fe-input amex-mono"
                  value={draftPeso}
                  onChange={(e) => setDraftPeso(e.target.value)}
                  placeholder="0.00"
                />
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button
                type="button"
                className="amex-btn"
                onClick={() => setEditingIndex(null)}
              >
                Cancelar
              </button>
              <button
                type="button"
                className="amex-btn amex-btn--primary"
                onClick={() => saveInlineEditor(true)}
              >
                <Check size={14} strokeWidth={2} />
                <span>Guardar</span>
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Sección 3: Datos de recepción y logo (acordeón cerrado por defecto) */}
      <section className="fe-section">
        <button
          type="button"
          className="fe-accordion-btn"
          aria-expanded={isReceptionOpen}
          onClick={() => setIsReceptionOpen((prev) => !prev)}
        >
          <span className="fe-section__title">
            <span>Datos de recepción y logo</span>
            {hasReceptionData && (
              <span className="amex-status-tag amex-status-tag--ok">Con datos</span>
            )}
          </span>
          {isReceptionOpen ? (
            <ChevronUp size={16} strokeWidth={1.8} style={{ color: 'var(--amex-ink-muted)' }} />
          ) : (
            <ChevronDown size={16} strokeWidth={1.8} style={{ color: 'var(--amex-ink-muted)' }} />
          )}
        </button>

        {isReceptionOpen && (
          <div className="fe-accordion-body">
            <div className="fe-grid-2">
              <div className="fe-field">
                <label className="fe-label">Nombre</label>
                <input
                  type="text"
                  className="fe-input"
                  value={formData.recibidoPorNombre}
                  onChange={(e) => onUpdateField('recibidoPorNombre', e.target.value)}
                  placeholder="En blanco para mano"
                />
              </div>

              <div className="fe-field">
                <label className="fe-label">DNI / CE</label>
                <input
                  type="text"
                  className="fe-input amex-mono"
                  value={formData.recibidoPorDni || ''}
                  onChange={(e) => onUpdateField('recibidoPorDni', e.target.value)}
                  placeholder="En blanco para mano"
                />
              </div>

              <div className="fe-field">
                <label className="fe-label">Fecha recepción</label>
                <input
                  type="text"
                  className="fe-input"
                  value={formData.recibidoPorFecha}
                  onChange={(e) => onUpdateField('recibidoPorFecha', e.target.value)}
                  placeholder="Ej. 30/12/2026"
                />
              </div>

              <div className="fe-field">
                <label className="fe-label">Hora recepción</label>
                <input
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
          </div>
        )}
      </section>

      {/* Modal de Historial usando primitive Modal (sin backdrop-filter blur) */}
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
