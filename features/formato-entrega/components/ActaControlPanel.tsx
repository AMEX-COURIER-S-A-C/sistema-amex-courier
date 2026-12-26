'use client';

import AppIcon from '@/components/ui/AppIcon';
import React, { useState, useMemo, useRef, useEffect } from 'react';
import { ActaEntregaData, ActaHistorialItem, LogoStyle } from '../types';
import { Cliente, Paquete } from '@/types';

interface ActaControlPanelProps {
  formData: ActaEntregaData;
  clientes: Cliente[];
  rawPasteText: string;
  singlePackageInput: string;
  isExporting: boolean;
  historial: ActaHistorialItem[];
  isHistorialOpen: boolean;
  onSetRawPasteText: (val: string) => void;
  onSetSinglePackageInput: (val: string) => void;
  onUpdateField: <K extends keyof ActaEntregaData>(field: K, val: ActaEntregaData[K]) => void;
  onSelectCliente: (cliente: Cliente) => void;
  onLoadWarehousePackages: () => void;
  onAddSinglePackage: () => void;
  onProcessPasteText: () => void;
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
  historial,
  isHistorialOpen,
  onSetRawPasteText,
  onSetSinglePackageInput,
  onUpdateField,
  onSelectCliente,
  onLoadWarehousePackages,
  onAddSinglePackage,
  onProcessPasteText,
  onRemovePackage,
  onClearPackages,
  onDeduplicatePackages,
  onResetForm,
  onPrint,
  onExportPdf,
  onExportDocx,
  onOpenHistorial,
  onRestoreHistorial,
  onDeleteHistorialItem
}: ActaControlPanelProps) {
  const [clientSearch, setClientSearch] = useState('');
  const [showClientSuggestions, setShowClientSuggestions] = useState(false);

  const panelRef = useRef<HTMLDivElement | null>(null);
  const bodyRef = useRef<HTMLDivElement | null>(null);

  // Detección y activación inteligente del scroll con touchpad y mouse en la zona del editor
  useEffect(() => {
    const panel = panelRef.current;
    const body = bodyRef.current;
    if (!panel || !body) return;

    const handleWheel = (e: WheelEvent) => {
      // 1. Aislar estrictamente el evento para que jamás alcance a la ventana principal
      e.stopPropagation();

      const target = e.target as HTMLElement | null;

      // 2. Si el cursor está en la cabecera u otra zona fija fuera del cuerpo deslizable:
      // delegar el scroll directamente a body.scrollTop de forma inmediata
      if (!body.contains(target)) {
        let delta = e.deltaY;
        if (e.deltaMode === 1) delta *= 33; // Líneas de rueda de ratón tradicional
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

      // 3. Cuando el cursor está dentro del cuerpo (inputs, títulos, campos, etc.):
      // NO ejecutamos e.preventDefault(). Dejamos que el motor nativo del navegador (GPU / Compositor)
      // procese los microgestos del touchpad y ratón a 120 FPS con inercia física real sin trabas.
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
    formData.paquetes.forEach(code => {
      const trimmed = code.trim();
      if (seen.has(trimmed)) count++;
      else seen.add(trimmed);
    });
    return count;
  }, [formData.paquetes]);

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

  const validPkgsCount = (formData.paquetes || []).length;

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
          <p className="acta-panel-subtitle">Genera e imprime el acta de recepción oficial con logo AMEX</p>
        </div>

        <div className="acta-panel-actions">
          <button
            type="button"
            className="acta-btn-action is-print"
            onClick={onPrint}
            title="Imprimir documento directamente en A4"
          >
            <AppIcon className="fa-solid fa-print" /> Imprimir A4
          </button>

          <button
            type="button"
            className="acta-btn-action is-pdf"
            onClick={onExportPdf}
            disabled={isExporting}
            title="Descargar archivo PDF vectorial"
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

      <div
        ref={bodyRef}
        className="acta-panel-body"
      >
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
                onChange={e => onUpdateField('fecha', e.target.value)}
                placeholder="Ej. Sep 16, 2026"
              />
            </div>

            <div className="acta-field-group">
              <label className="acta-label">Remitente</label>
              <input
                type="text"
                className="acta-input"
                value={formData.remitente}
                onChange={e => onUpdateField('remitente', e.target.value)}
                placeholder="AMEX COURRIER"
              />
            </div>
          </div>

          {/* Destinatario con Autocompletado */}
          <div className="acta-field-group mt-3" style={{ position: 'relative' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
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
                onChange={e => {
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
                    color: '#94a3b8',
                    cursor: 'pointer'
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
                  <button type="button" onClick={() => setShowClientSuggestions(false)}>✕</button>
                </div>
                {filteredClientes.map(c => (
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

        {/* BLOQUE 2: PAQUETES (CÓDIGOS DE RECIBO WR) */}
        <div className="acta-card-section">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
            <h3 className="acta-card-title" style={{ margin: 0 }}>
              <AppIcon className="fa-solid fa-boxes-stacked" /> 2. Códigos de Paquetes
            </h3>
            <span className={`acta-counter-pill ${validPkgsCount >= 100 ? 'is-max' : ''}`} style={validPkgsCount >= 100 ? { background: '#fef2f2', color: '#dc2626', borderColor: '#fca5a5' } : {}}>
              {validPkgsCount} / 100 {validPkgsCount === 1 ? 'paquete' : 'paquetes'}
              {duplicateCount > 0 && (
                <span style={{ marginLeft: '6px', color: '#b45309', fontWeight: 700 }} title="Existen códigos repetidos en la lista (común en envíos con varios bultos bajo la misma guía)">
                  ({duplicateCount} {duplicateCount === 1 ? 'repetido' : 'repetidos'})
                </span>
              )}
            </span>
          </div>

          {/* Pegado Masivo Rápido */}
          <div className="acta-field-group">
            <label className="acta-label" style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>Pegado rápido multilínea (Códigos WR o Trackings)</span>
              <span style={{ fontSize: '0.75rem', fontWeight: 600, color: '#64748b' }}>Hasta 100 paquetes</span>
            </label>
            <div style={{ display: 'flex', gap: '8px', alignItems: 'flex-start' }}>
              <textarea
                className="acta-textarea"
                rows={4}
                value={rawPasteText}
                onChange={e => onSetRawPasteText(e.target.value)}
                placeholder="Pega aquí múltiples códigos WR (hasta 100 paquetes, uno por renglón o separados por comas/espacios)..."
              />
              <button
                type="button"
                className="acta-btn-secondary"
                onClick={onProcessPasteText}
                style={{ height: '94px', minWidth: '95px' }}
                disabled={!rawPasteText.trim() || validPkgsCount >= 100}
                title={validPkgsCount >= 100 ? 'Límite de 100 paquetes alcanzado' : 'Procesar lista pegada'}
              >
                <AppIcon className="fa-solid fa-paste" /> Agregar
              </button>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem', color: '#64748b', marginTop: '4px' }}>
              <span>Puedes copiar directamente columnas completas desde Excel o Google Sheets.</span>
              <span>Capacidad: {validPkgsCount}/100</span>
            </div>
          </div>

          {/* Ingreso individual */}
          <div className="acta-field-group mt-3">
            <label className="acta-label">O ingresa un código manualmente:</label>
            <div style={{ display: 'flex', gap: '8px' }}>
              <input
                type="text"
                className="acta-input uppercase"
                value={singlePackageInput}
                onChange={e => onSetSinglePackageInput(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    onAddSinglePackage();
                  }
                }}
                disabled={validPkgsCount >= 100}
                placeholder={validPkgsCount >= 100 ? 'Límite de 100 paquetes alcanzado' : 'Ej. WR000459980'}
              />
              <button
                type="button"
                className="acta-btn-secondary"
                onClick={onAddSinglePackage}
                disabled={!singlePackageInput.trim() || validPkgsCount >= 100}
              >
                <AppIcon className="fa-solid fa-plus" /> Añadir
              </button>
            </div>
          </div>

          {/* Lista de Códigos agregados con chips */}
          <div className="acta-chips-container mt-3">
            {formData.paquetes.map((code, idx) => (
              <span key={`${code}-${idx}`} className="acta-pkg-chip">
                <code>{code}</code>
                <button
                  type="button"
                  className="acta-chip-del"
                  onClick={() => onRemovePackage(idx)}
                  title="Eliminar este paquete"
                >
                  ✕
                </button>
              </span>
            ))}

            {formData.paquetes.length > 0 && (
              <div style={{ display: 'flex', gap: '8px', width: '100%', marginTop: '8px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="acta-btn-clear-chips"
                  onClick={onClearPackages}
                  title="Limpiar todos los paquetes"
                >
                  Vaciar lista
                </button>
                {duplicateCount > 0 && onDeduplicatePackages && (
                  <button
                    type="button"
                    className="acta-btn-clear-chips"
                    style={{ borderColor: '#f59e0b', color: '#b45309', background: '#fffbeb' }}
                    onClick={onDeduplicatePackages}
                    title="Eliminar códigos repetidos y conservar solo códigos únicos"
                  >
                    <AppIcon className="fa-solid fa-filter" /> Quitar repetidos ({duplicateCount})
                  </button>
                )}
              </div>
            )}
          </div>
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
                onChange={e => onUpdateField('recibidoPorNombre', e.target.value)}
                placeholder="Nombre completo (o dejar vacío)"
              />
            </div>

            <div className="acta-field-group">
              <label className="acta-label">DNI, CE</label>
              <input
                type="text"
                className="acta-input"
                value={formData.recibidoPorDni || ''}
                onChange={e => onUpdateField('recibidoPorDni', e.target.value)}
                placeholder="DNI o Carné de Extranjería (o dejar vacío)"
              />
            </div>

            <div className="acta-field-group">
              <label className="acta-label">Fecha de recepción</label>
              <input
                type="text"
                className="acta-input"
                value={formData.recibidoPorFecha}
                onChange={e => onUpdateField('recibidoPorFecha', e.target.value)}
                placeholder="Ej. 16/09/2026"
              />
            </div>

            <div className="acta-field-group">
              <label className="acta-label">Hora de recepción</label>
              <input
                type="text"
                className="acta-input"
                value={formData.recibidoPorHora}
                onChange={e => onUpdateField('recibidoPorHora', e.target.value)}
                placeholder="Ej. 10:30 AM"
              />
            </div>

            <div className="acta-field-group">
              <label className="acta-label">Estilo de Logo en Hoja</label>
              <select
                className="acta-select"
                value={formData.logoStyle || 'clean'}
                onChange={e => onUpdateField('logoStyle', e.target.value as LogoStyle)}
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
          <div
            className="acta-modal-content"
            onClick={e => e.stopPropagation()}
          >
            <div className="acta-modal-header">
              <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700, color: '#0f172a' }}>
                <AppIcon className="fa-solid fa-clock-rotate-left" style={{ color: '#1e40af', marginRight: '6px' }} /> Historial de Actas Guardadas
              </h3>
              <button
                type="button"
                onClick={() => onOpenHistorial(false)}
                style={{ background: '#ffffff', border: '1px solid #cbd2df', borderRadius: '6px', padding: '4px 10px', color: '#334155', fontSize: '0.95rem', cursor: 'pointer' }}
              >
                ✕
              </button>
            </div>

            <div
              className="acta-modal-body"
            >
              {historial.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '30px', color: '#475569' }}>
                  No hay actas guardadas en el historial reciente.
                </div>
              ) : (
                <div className="acta-historial-list">
                  {historial.map(item => (
                    <div
                      key={item.id}
                      className="acta-historial-row"
                      onClick={() => onRestoreHistorial(item)}
                    >
                      <div>
                        <div style={{ fontWeight: 700, color: '#0f172a', fontSize: '0.95rem' }}>
                          {item.destinatario || 'Sin destinatario'}
                        </div>
                        <div style={{ fontSize: '0.8rem', color: '#475569' }}>
                          Fecha: {item.fecha} • {item.paquetes?.length || 0} paquetes
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                        <span className="acta-btn-xs-load">Cargar</span>
                        <button
                          type="button"
                          className="acta-btn-xs-del"
                          onClick={e => onDeleteHistorialItem(item.id, e)}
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
