'use client';

import AppIcon from '@/components/ui/AppIcon';
import React, { useState, useMemo, useRef, useEffect } from 'react';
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
import { Cliente } from '@/types';

interface ActaControlPanelProps {
  formData: ActaEntregaData;
  clientes: Cliente[];
  rawPasteText: string;
  singlePackageInput: string;
  isExporting: boolean;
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
  onResetForm: () => void;
  onPrint: () => void;
  onExportPdf: () => void;
  onExportDocx: () => void;
  onOpenHistorial: (open: boolean) => void;
  onRestoreHistorial: (item: ActaHistorialItem) => void;
  onDeleteHistorialItem: (id: string, e: React.MouseEvent) => void;
}

export default function ActaControlPanel({
  formData,
  clientes,
  rawPasteText,
  singlePackageInput,
  isExporting,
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
  onResetForm,
  onPrint,
  onExportPdf,
  onExportDocx,
  onOpenHistorial,
  onRestoreHistorial,
  onDeleteHistorialItem,
}: ActaControlPanelProps) {
  const [clientSearch, setClientSearch] = useState('');
  const [showClientSuggestions, setShowClientSuggestions] = useState(false);

  // Estado del editor inline de un paquete seleccionado
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [draftConsignatario, setDraftConsignatario] = useState('');
  const [draftTracking, setDraftTracking] = useState('');
  const [draftTipo, setDraftTipo] = useState('');
  const [draftPeso, setDraftPeso] = useState('');

  const panelRef = useRef<HTMLDivElement | null>(null);
  const bodyRef = useRef<HTMLDivElement | null>(null);

  const items = useMemo(() => getResolvedActaItems(formData), [formData]);
  const totals = useMemo(() => calculateActaTotals(items), [items]);

  // Cerrar editor inline si el índice ya no existe
  useEffect(() => {
    if (editingIndex !== null && (editingIndex < 0 || editingIndex >= items.length)) {
      setEditingIndex(null);
    }
  }, [editingIndex, items.length]);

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
    if (editingIndex === null) return;
    const rawPeso = draftPeso.trim().replace(',', '.');
    const parsedPeso = rawPeso === '' ? null : parseFloat(rawPeso);
    const validPeso =
      parsedPeso !== null && Number.isFinite(parsedPeso) && parsedPeso >= 0
        ? Math.round(parsedPeso * 100) / 100
        : null;

    onUpdatePackageDetail(editingIndex, {
      consignatario: draftConsignatario,
      tracking: draftTracking,
      tipo: draftTipo,
      pesoKg: validPeso,
    });
    if (closeAfter) {
      setEditingIndex(null);
    }
  };

  // Detección y activación inteligente del scroll con touchpad y mouse en la zona del editor
  useEffect(() => {
    const panel = panelRef.current;
    const body = bodyRef.current;
    if (!panel || !body) return;

    const handleWheel = (e: WheelEvent) => {
      e.stopPropagation();

      const target = e.target as HTMLElement | null;

      if (!body.contains(target)) {
        let delta = e.deltaY;
        if (e.deltaMode === 1) delta *= 33;
        else if (e.deltaMode === 2) delta *= body.clientHeight;

        const canScrollUp = delta < 0 && body.scrollTop > 0;
        const canScrollDown = delta > 0 && body.scrollTop + body.clientHeight < body.scrollHeight - 1;

        if (canScrollUp || canScrollDown) {
          e.preventDefault();
          body.scrollTop += delta;
        } else {
          e.preventDefault();
        }
        return;
      }
    };

    panel.addEventListener('wheel', handleWheel, { passive: false });

    return () => {
      panel.removeEventListener('wheel', handleWheel);
    };
  }, []);

  // Conteo de paquetes duplicados si existen en la lista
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

  // Filtrado multi-término sobre el catálogo completo de consignatarios TIB (3,559+)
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
    <div
      ref={panelRef}
      className="acta-control-panel no-print"
      aria-label="Panel de Edición de Formato de Entrega"
    >
      {/* Barra de Acciones Principales */}
      <div className="acta-panel-header">
        <div>
          <h2 className="acta-panel-title">
            <AppIcon className="fa-solid fa-file-signature text-sky-400" /> Formato de Entrega
          </h2>
          <p className="acta-panel-subtitle">
            Acta oficial en columnas con cruce rápido TIB (VPS RAM)
          </p>
        </div>

        <div className="acta-panel-actions">
          <button
            type="button"
            className="acta-btn-action is-print"
            onClick={onPrint}
            title="Imprimir documento directamente en A4 multipágina"
          >
            <AppIcon className="fa-solid fa-print" /> Imprimir A4
          </button>

          <button
            type="button"
            className="acta-btn-action is-pdf"
            onClick={onExportPdf}
            disabled={isExporting}
            title="Descargar archivo PDF vectorial multipágina"
          >
            <AppIcon className="fa-solid fa-file-pdf" /> PDF
          </button>

          <button
            type="button"
            className="acta-btn-action is-docx"
            onClick={onExportDocx}
            disabled={isExporting}
            title="Descargar en formato Word (.docx) editable"
          >
            <AppIcon className="fa-solid fa-file-word" /> Word (.docx)
          </button>

          <button
            type="button"
            className="acta-btn-action is-history"
            onClick={() => onOpenHistorial(true)}
            title="Ver actas generadas recientemente"
          >
            <AppIcon className="fa-solid fa-clock-rotate-left" />
            {historial.length > 0 && <span className="acta-badge-counter">{historial.length}</span>}
          </button>

          <button
            type="button"
            className="acta-btn-action is-secondary"
            onClick={onResetForm}
            title="Limpiar formulario"
          >
            <AppIcon className="fa-solid fa-rotate-right" />
          </button>
        </div>
      </div>

      <div ref={bodyRef} className="acta-panel-body">
        {/* BLOQUE 1: DATOS DEL ENCABEZADO */}
        <div className="acta-card-section">
          <h3 className="acta-card-title">
            <AppIcon className="fa-solid fa-heading" /> 1. Datos Principales
          </h3>

          <div className="acta-form-grid">
            <div className="acta-field-group">
              <label className="acta-label">Fecha del Documento</label>
              <input
                type="text"
                className="acta-input"
                value={formData.fecha}
                onChange={(e) => onUpdateField('fecha', e.target.value)}
                placeholder="Ej. Sep 16, 2026"
              />
            </div>

            <div className="acta-field-group">
              <label className="acta-label">Remitente</label>
              <input
                type="text"
                className="acta-input"
                value={formData.remitente}
                onChange={(e) => onUpdateField('remitente', e.target.value)}
                placeholder="AMEX COURIER"
              />
            </div>
          </div>

          {/* Destinatario con Autocompletado */}
          <div className="acta-field-group mt-3" style={{ position: 'relative' }}>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: '4px',
              }}
            >
              <label className="acta-label">Destinatario (Cliente)</label>
              <button
                type="button"
                className="acta-link-btn"
                onClick={onLoadWarehousePackages}
                title="Carga los códigos WR que este cliente tiene actualmente en almacén"
              >
                <AppIcon className="fa-solid fa-boxes-packing" /> Cargar paquetes del almacén
              </button>
            </div>

            <div style={{ position: 'relative' }}>
              <input
                type="text"
                className="acta-input font-bold"
                value={formData.destinatario}
                onChange={(e) => {
                  onUpdateField('destinatario', e.target.value);
                  setClientSearch(e.target.value);
                  setShowClientSuggestions(true);
                }}
                onFocus={() => setShowClientSuggestions(true)}
                placeholder="Escribe el nombre del cliente o busca..."
              />

              {formData.destinatario && (
                <button
                  type="button"
                  style={{
                    position: 'absolute',
                    right: '10px',
                    top: '50%',
                    transform: 'translateY(-50%)',
                    background: 'none',
                    border: 'none',
                    color: 'var(--amex-ink-faint, #94a3b8)',
                    cursor: 'pointer',
                  }}
                  onClick={() => onUpdateField('destinatario', '')}
                >
                  ✕
                </button>
              )}
            </div>

            {/* Sugerencias de clientes desplegables */}
            {showClientSuggestions && filteredClientes.length > 0 && (
              <div className="acta-autocomplete-menu">
                <div className="acta-autocomplete-header">
                  <span>Clientes coincidentes ({filteredClientes.length})</span>
                  <button type="button" onClick={() => setShowClientSuggestions(false)}>
                    ✕
                  </button>
                </div>
                {filteredClientes.map((c) => (
                  <div
                    key={c.id}
                    className="acta-autocomplete-item"
                    onClick={() => {
                      onSelectCliente(c);
                      setShowClientSuggestions(false);
                    }}
                  >
                    <div className="font-bold text-slate-900">
                      {c.nombre} {c.apellido || ''}
                    </div>
                    <div className="text-xs text-slate-500">
                      {c.documentoIdentidad ? `ID TIB: ${c.documentoIdentidad}` : 'Consignatario TIB'}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* BLOQUE 2: PAQUETES + CRUCE TIB EN RAM DEL VPS */}
        <div className="acta-card-section">
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: '10px',
              gap: '8px',
              flexWrap: 'wrap',
            }}
          >
            <h3 className="acta-card-title" style={{ margin: 0 }}>
              <AppIcon className="fa-solid fa-boxes-stacked" /> 2. Paquetes y Cruce TIB
            </h3>
            <span
              className={`acta-counter-pill ${validPkgsCount >= MAX_ACTA_PAQUETES ? 'is-max' : ''}`}
              style={
                validPkgsCount >= MAX_ACTA_PAQUETES
                  ? { background: 'var(--amex-danger-bg, #fef2f2)', color: 'var(--amex-danger, #dc2626)', borderColor: 'var(--amex-danger-border, #fca5a5)' }
                  : {}
              }
            >
              {validPkgsCount} / {MAX_ACTA_PAQUETES}{' '}
              {validPkgsCount === 1 ? 'paquete' : 'paquetes'}
              {totals.conPesoCount > 0 && ` · ${totals.totalPesoKg.toFixed(2)} kg`}
              {duplicateCount > 0 && (
                <span
                  style={{ marginLeft: '6px', color: 'var(--amex-amber, #b45309)', fontWeight: 700 }}
                  title="Existen códigos repetidos en la lista"
                >
                  ({duplicateCount} {duplicateCount === 1 ? 'repetido' : 'repetidos'})
                </span>
              )}
            </span>
          </div>

          {/* Pegado Masivo Rápido */}
          <div className="acta-field-group">
            <label className="acta-label" style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>Pegado rápido multilínea (Códigos WR)</span>
              <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--amex-ink-muted, #64748b)' }}>
                Hasta {MAX_ACTA_PAQUETES} paquetes
              </span>
            </label>
            <div style={{ display: 'flex', gap: '8px', alignItems: 'flex-start' }}>
              <textarea
                className="acta-textarea"
                rows={4}
                value={rawPasteText}
                onChange={(e) => onSetRawPasteText(e.target.value)}
                placeholder="Pega aquí tus WRs (ej. WR000492027 o 492027, uno por renglón o desde Excel)..."
              />
              <button
                type="button"
                className="acta-btn-secondary"
                onClick={onProcessPasteText}
                style={{ height: '94px', minWidth: '95px' }}
                disabled={!rawPasteText.trim() || validPkgsCount >= MAX_ACTA_PAQUETES}
                title={
                  validPkgsCount >= MAX_ACTA_PAQUETES
                    ? `Límite de ${MAX_ACTA_PAQUETES} paquetes alcanzado`
                    : 'Agregar lista pegada'
                }
              >
                <AppIcon className="fa-solid fa-paste" /> Agregar
              </button>
            </div>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                fontSize: '0.74rem',
                color: 'var(--amex-ink-muted, #64748b)',
                marginTop: '4px',
              }}
            >
              <span>Normaliza automáticamente códigos cortos (492027 → WR000492027).</span>
              <span>
                {validPkgsCount}/{MAX_ACTA_PAQUETES}
              </span>
            </div>
          </div>

          {/* Botón Principal de Cruce con TIB (RAM del VPS, igual que Cobros 4.2) */}
          <div className="acta-tib-cross-bar mt-3">
            <button
              type="button"
              className="acta-btn-tib-cross"
              onClick={onCrossWithTib}
              disabled={!canCrossTib}
              title="Cruza los WRs contra TIB en la RAM del VPS (mismo motor que Cobros 4.2 Armar Planilla) para llenar Consignatario, Tracking, Tipo y Peso"
            >
              <AppIcon
                className={
                  isCrossingTib
                    ? 'fa-solid fa-spinner fa-spin'
                    : 'fa-solid fa-bolt'
                }
              />
              <span>
                {isCrossingTib
                  ? 'Cruzando con TIB en VPS...'
                  : 'Cruzar con TIB (VPS RAM)'}
              </span>
            </button>

            {/* Resumen del último cruce o estado actual */}
            {lastCrossSummary && (
              <div
                className={`acta-tib-summary-banner ${
                  lastCrossSummary.notFoundWrs.length > 0 ? 'has-missing' : 'is-complete'
                }`}
              >
                <div className="acta-tib-summary-top">
                  <span>
                    <AppIcon
                      className={
                        lastCrossSummary.notFoundWrs.length > 0
                          ? 'fa-solid fa-triangle-exclamation'
                          : 'fa-solid fa-circle-check'
                      }
                    />{' '}
                    <strong>
                      {lastCrossSummary.matched}/{lastCrossSummary.total}
                    </strong>{' '}
                    WRs encontrados
                    {lastCrossSummary.vpsProcesado ? ' · VPS RAM' : ''}
                    {typeof lastCrossSummary.duracionMs === 'number'
                      ? ` (${lastCrossSummary.duracionMs} ms)`
                      : ''}
                  </span>
                </div>

                {notFoundItems.length > 0 && (
                  <div className="acta-tib-missing-box">
                    <div className="acta-tib-missing-title">
                      Sin coincidencia en TIB ({notFoundItems.length}) — haz clic para editar:
                    </div>
                    <div className="acta-tib-missing-list">
                      {notFoundItems.map(({ item, idx }) => (
                        <button
                          key={`miss-${item.wr}-${idx}`}
                          type="button"
                          className="acta-tib-missing-pill"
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
          </div>

          {/* Ingreso individual */}
          <div className="acta-field-group mt-3">
            <label className="acta-label">O ingresa un código manualmente:</label>
            <div style={{ display: 'flex', gap: '8px' }}>
              <input
                type="text"
                className="acta-input uppercase"
                value={singlePackageInput}
                onChange={(e) => onSetSinglePackageInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    onAddSinglePackage();
                  }
                }}
                disabled={validPkgsCount >= MAX_ACTA_PAQUETES}
                placeholder={
                  validPkgsCount >= MAX_ACTA_PAQUETES
                    ? `Límite de ${MAX_ACTA_PAQUETES} paquetes alcanzado`
                    : 'Ej. WR000492027 o 492027'
                }
              />
              <button
                type="button"
                className="acta-btn-secondary"
                onClick={onAddSinglePackage}
                disabled={!singlePackageInput.trim() || validPkgsCount >= MAX_ACTA_PAQUETES}
              >
                <AppIcon className="fa-solid fa-plus" /> Añadir
              </button>
            </div>
          </div>

          {/* Lista de Códigos agregados con chips con estado de cruce y clic para edición inline */}
          <div className="acta-chips-container mt-3">
            {items.length === 0 ? (
              <div className="acta-chips-empty">
                Pega tus WRs arriba y presiona <strong>Cruzar con TIB (VPS RAM)</strong>.
              </div>
            ) : (
              items.map((item, idx) => {
                const isSelected = editingIndex === idx;
                const statusClass =
                  item.matchStatus === 'matched'
                    ? 'is-matched'
                    : item.matchStatus === 'not_found'
                      ? 'is-not-found'
                      : item.matchStatus === 'manual'
                        ? 'is-manual'
                        : 'is-pending';
                const tooltip = item.consignatario
                  ? `${item.wr} · ${item.consignatario} · Trk: ${item.tracking || '—'} · ${item.tipo || '—'} · ${formatPesoKg(item.pesoKg)} kg (Clic para editar)`
                  : `${item.wr} · Sin datos TIB aún (Clic para editar manualmente)`;

                return (
                  <span
                    key={`${item.wr}-${idx}`}
                    className={`acta-pkg-chip ${statusClass} ${isSelected ? 'is-editing' : ''}`}
                    title={tooltip}
                  >
                    <button
                      type="button"
                      className="acta-chip-edit-trigger"
                      onClick={() => (isSelected ? setEditingIndex(null) : openInlineEditor(idx))}
                    >
                      <span className="acta-chip-status-dot" aria-hidden="true">
                        {item.matchStatus === 'matched'
                          ? '✓'
                          : item.matchStatus === 'not_found'
                            ? '!'
                            : item.matchStatus === 'manual'
                              ? '✎'
                              : '·'}
                      </span>
                      <code>{item.wr}</code>
                    </button>
                    <button
                      type="button"
                      className="acta-chip-del"
                      onClick={() => {
                        if (editingIndex === idx) setEditingIndex(null);
                        else if (editingIndex !== null && editingIndex > idx) {
                          setEditingIndex(editingIndex - 1);
                        }
                        onRemovePackage(idx);
                      }}
                      title="Eliminar este paquete"
                    >
                      ✕
                    </button>
                  </span>
                );
              })
            )}

            {items.length > 0 && (
              <div
                style={{
                  display: 'flex',
                  gap: '8px',
                  width: '100%',
                  marginTop: '8px',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                }}
              >
                <button
                  type="button"
                  className="acta-btn-clear-chips"
                  onClick={() => {
                    setEditingIndex(null);
                    onClearPackages();
                  }}
                  title="Limpiar todos los paquetes"
                >
                  Vaciar lista
                </button>

                {items.length > 1 && (
                  <button
                    type="button"
                    className="acta-btn-chip-tool"
                    onClick={() => {
                      setEditingIndex(null);
                      onSortByConsignatario();
                    }}
                    title="Ordenar las filas de la tabla alfabéticamente por Consignatario (A-Z)"
                  >
                    <AppIcon className="fa-solid fa-arrow-down-a-z" /> Ordenar por Consignatario
                  </button>
                )}

                {duplicateCount > 0 && onDeduplicatePackages && (
                  <button
                    type="button"
                    className="acta-btn-chip-tool is-warn"
                    onClick={() => {
                      setEditingIndex(null);
                      onDeduplicatePackages();
                    }}
                    title="Eliminar códigos repetidos y conservar solo códigos únicos"
                  >
                    <AppIcon className="fa-solid fa-filter" /> Quitar repetidos ({duplicateCount})
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Editor inline rápido al hacer clic en cualquier chip */}
          {editingIndex !== null && items[editingIndex] && (
            <div className="acta-inline-editor mt-3">
              <div className="acta-inline-editor-header">
                <span>
                  <AppIcon className="fa-solid fa-pen" /> Editando fila #{editingIndex + 1}:{' '}
                  <code>{items[editingIndex].wr}</code>
                </span>
                <div style={{ display: 'flex', gap: '4px' }}>
                  <button
                    type="button"
                    className="acta-inline-nav-btn"
                    disabled={editingIndex <= 0}
                    onClick={() => {
                      saveInlineEditor(false);
                      openInlineEditor(editingIndex - 1);
                    }}
                    title="Guardar y pasar al anterior"
                  >
                    ◀
                  </button>
                  <button
                    type="button"
                    className="acta-inline-nav-btn"
                    disabled={editingIndex >= items.length - 1}
                    onClick={() => {
                      saveInlineEditor(false);
                      openInlineEditor(editingIndex + 1);
                    }}
                    title="Guardar y pasar al siguiente"
                  >
                    ▶
                  </button>
                  <button
                    type="button"
                    className="acta-inline-nav-btn"
                    onClick={() => setEditingIndex(null)}
                    title="Cerrar editor"
                  >
                    ✕
                  </button>
                </div>
              </div>

              <div className="acta-inline-editor-grid">
                <div className="acta-field-group" style={{ gridColumn: '1 / -1' }}>
                  <label className="acta-label">Consignatario</label>
                  <input
                    type="text"
                    className="acta-input"
                    value={draftConsignatario}
                    onChange={(e) => setDraftConsignatario(e.target.value)}
                    placeholder="Ej. AMEX GABRIELA MORE"
                  />
                </div>

                <div className="acta-field-group" style={{ gridColumn: '1 / -1' }}>
                  <label className="acta-label">Tracking</label>
                  <input
                    type="text"
                    className="acta-input"
                    value={draftTracking}
                    onChange={(e) => setDraftTracking(e.target.value)}
                    placeholder="Ej. 1Z3H287B0316992484"
                  />
                </div>

                <div className="acta-field-group">
                  <label className="acta-label">Tipo de Empaque</label>
                  <input
                    type="text"
                    className="acta-input uppercase"
                    value={draftTipo}
                    onChange={(e) => setDraftTipo(e.target.value)}
                    placeholder="CAJA / SOBRE / BOLSA"
                  />
                </div>

                <div className="acta-field-group">
                  <label className="acta-label">Peso (kg)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    className="acta-input"
                    value={draftPeso}
                    onChange={(e) => setDraftPeso(e.target.value)}
                    placeholder="Ej. 2.82"
                  />
                </div>
              </div>

              <div className="acta-inline-editor-actions">
                <button
                  type="button"
                  className="acta-btn-secondary"
                  onClick={() => setEditingIndex(null)}
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  className="acta-btn-inline-save"
                  onClick={() => saveInlineEditor(true)}
                >
                  <AppIcon className="fa-solid fa-check" /> Guardar fila
                </button>
              </div>
            </div>
          )}
        </div>

        {/* BLOQUE 3: DATOS DE RECEPCIÓN (OPCIONALES) */}
        <div className="acta-card-section">
          <h3 className="acta-card-title">
            <AppIcon className="fa-solid fa-signature" /> 3. Datos de Recepción (Llenado en pantalla o dejar en blanco para mano)
          </h3>

          <div className="acta-form-grid">
            <div className="acta-field-group">
              <label className="acta-label">Nombre de quien recibe</label>
              <input
                type="text"
                className="acta-input"
                value={formData.recibidoPorNombre}
                onChange={(e) => onUpdateField('recibidoPorNombre', e.target.value)}
                placeholder="Nombre completo (o dejar vacío)"
              />
            </div>

            <div className="acta-field-group">
              <label className="acta-label">DNI, CE</label>
              <input
                type="text"
                className="acta-input"
                value={formData.recibidoPorDni || ''}
                onChange={(e) => onUpdateField('recibidoPorDni', e.target.value)}
                placeholder="DNI o Carné de Extranjería (o dejar vacío)"
              />
            </div>

            <div className="acta-field-group">
              <label className="acta-label">Fecha de recepción</label>
              <input
                type="text"
                className="acta-input"
                value={formData.recibidoPorFecha}
                onChange={(e) => onUpdateField('recibidoPorFecha', e.target.value)}
                placeholder="Ej. 16/09/2026"
              />
            </div>

            <div className="acta-field-group">
              <label className="acta-label">Hora de recepción</label>
              <input
                type="text"
                className="acta-input"
                value={formData.recibidoPorHora}
                onChange={(e) => onUpdateField('recibidoPorHora', e.target.value)}
                placeholder="Ej. 10:30 AM"
              />
            </div>

            <div className="acta-field-group">
              <label className="acta-label">Estilo de Logo en Hoja</label>
              <select
                className="acta-select"
                value={formData.logoStyle || 'clean'}
                onChange={(e) => onUpdateField('logoStyle', e.target.value as LogoStyle)}
              >
                <option value="clean">Limpio (Fondo transparente - Ideal impresión)</option>
                <option value="badge">Insignia AMEX (Recortada)</option>
                <option value="original">Original Completo</option>
              </select>
            </div>
          </div>
        </div>
      </div>

      {/* Modal Historial de Actas */}
      {isHistorialOpen && (
        <div className="acta-modal-backdrop" onClick={() => onOpenHistorial(false)}>
          <div className="acta-modal-content" onClick={(e) => e.stopPropagation()}>
            <div className="acta-modal-header">
              <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700, color: 'var(--amex-ink, #0f172a)' }}>
                <AppIcon
                  className="fa-solid fa-clock-rotate-left"
                  style={{ color: 'var(--amex-brand, #1e40af)', marginRight: '6px' }}
                />{' '}
                Historial de Actas Guardadas
              </h3>
              <button
                type="button"
                onClick={() => onOpenHistorial(false)}
                style={{
                  background: 'var(--amex-surface, #ffffff)',
                  border: '1px solid var(--amex-border-strong, #cbd2df)',
                  borderRadius: '6px',
                  padding: '4px 10px',
                  color: 'var(--amex-ink-secondary, #334155)',
                  fontSize: '0.95rem',
                  cursor: 'pointer',
                }}
              >
                ✕
              </button>
            </div>

            <div className="acta-modal-body">
              {historial.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '30px', color: 'var(--amex-ink-secondary, #475569)' }}>
                  No hay actas guardadas en el historial reciente.
                </div>
              ) : (
                <div className="acta-historial-list">
                  {historial.map((item) => (
                    <div
                      key={item.id}
                      className="acta-historial-row"
                      onClick={() => onRestoreHistorial(item)}
                    >
                      <div>
                        <div style={{ fontWeight: 700, color: 'var(--amex-ink, #0f172a)', fontSize: '0.95rem' }}>
                          {item.destinatario || 'Sin destinatario'}
                        </div>
                        <div style={{ fontSize: '0.8rem', color: 'var(--amex-ink-secondary, #475569)' }}>
                          Fecha: {item.fecha} • {item.paquetes?.length || 0} paquetes
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                        <span className="acta-btn-xs-load">Cargar</span>
                        <button
                          type="button"
                          className="acta-btn-xs-del"
                          onClick={(e) => onDeleteHistorialItem(item.id, e)}
                          title="Eliminar registro"
                        >
                          ✕
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
