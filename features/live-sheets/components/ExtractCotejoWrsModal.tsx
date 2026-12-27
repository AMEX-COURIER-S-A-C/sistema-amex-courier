'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  Layers,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Copy,
  Check,
  Download,
  FileSignature,
  Table2,
  X,
  Filter,
} from 'lucide-react';
import writeXlsxFile from 'write-excel-file/browser';
import type { SheetRow, SheetTemplateMode } from '../types';
import {
  extractCotejoWrs,
  filterExtractedWrsByCliente,
  formatExtractedWrsPlain,
  formatExtractedWrsWithClient,
  getClientOptionsForEntries,
  type CotejoExtractionCategory,
} from '../utils/extractCotejoWrs';
import { writeFormatoEntregaHandoff } from '@/features/formato-entrega/utils/actaHandoff';

interface ExtractCotejoWrsModalProps {
  isOpen: boolean;
  initialCategory?: CotejoExtractionCategory;
  docTitle: string;
  templateMode: SheetTemplateMode;
  sheetRows: SheetRow[];
  inheritedConsignees: Map<string, string>;
  onClose: () => void;
}

export default function ExtractCotejoWrsModal({
  isOpen,
  initialCategory = 'total',
  docTitle,
  templateMode,
  sheetRows,
  inheritedConsignees,
  onClose,
}: ExtractCotejoWrsModalProps) {
  const [category, setCategory] = useState<CotejoExtractionCategory>(initialCategory);
  const [clienteFilter, setClienteFilter] = useState<string>('ALL');
  const [copiedMode, setCopiedMode] = useState<'plain' | 'tsv' | 'sent' | null>(null);

  useEffect(() => {
    if (isOpen) {
      setCategory(initialCategory);
      setClienteFilter('ALL');
      setCopiedMode(null);
    }
  }, [isOpen, initialCategory]);

  // Resetear filtro de cliente al cambiar de pestaña
  useEffect(() => {
    setClienteFilter('ALL');
  }, [category]);

  const extracted = useMemo(
    () =>
      extractCotejoWrs({
        sheetRows,
        inheritedConsignees,
        templateMode,
      }),
    [sheetRows, inheritedConsignees, templateMode]
  );

  const activeEntries = useMemo(() => {
    if (category === 'total') return extracted.total;
    if (category === 'faltantes') return extracted.faltantes;
    if (category === 'no_encontrados') return extracted.noEncontrados;
    return extracted.correctos;
  }, [category, extracted]);

  const clientOptions = useMemo(
    () => getClientOptionsForEntries(activeEntries),
    [activeEntries]
  );

  const filteredEntries = useMemo(
    () => filterExtractedWrsByCliente(activeEntries, clienteFilter),
    [activeEntries, clienteFilter]
  );

  const plainText = useMemo(
    () => formatExtractedWrsPlain(filteredEntries),
    [filteredEntries]
  );

  if (!isOpen) return null;

  const triggerFeedback = (mode: 'plain' | 'tsv' | 'sent') => {
    setCopiedMode(mode);
    setTimeout(() => {
      setCopiedMode((prev) => (prev === mode ? null : prev));
    }, 2400);
  };

  const copyToClipboard = async (text: string, mode: 'plain' | 'tsv') => {
    if (!text) return;
    try {
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      triggerFeedback(mode);
    } catch (err) {
      console.warn('[ExtractCotejoWrsModal] No se pudo copiar al portapapeles:', err);
    }
  };

  const handleDownloadXlsx = () => {
    if (filteredEntries.length === 0) return;

    const categoryLabel =
      category === 'total'
        ? 'TOTAL'
        : category === 'correctos'
          ? 'CORRECTOS'
          : category === 'faltantes'
            ? 'FALTANTES'
            : 'NO_ENCONTRADOS';

    const safeTitle = (docTitle || 'Hoja_Cotejo').replace(/[^a-zA-Z0-9_-]/g, '_');
    const safeClient =
      clienteFilter !== 'ALL' ? `_${clienteFilter.replace(/[^a-zA-Z0-9_-]/g, '_')}` : '';
    const fileName = `${safeTitle}_${categoryLabel}${safeClient}_${new Date().toISOString().slice(0, 10)}.xlsx`;

    const exportData = filteredEntries.map((entry, idx) => ({
      '#': idx + 1,
      'CLIENTE': entry.cliente,
      'CODIGO WR': entry.wr,
      'CATEGORIA': entry.estado,
    }));

    const columns = [
      {
        header: { value: '#', fontWeight: 'bold' as const },
        cell: (row: (typeof exportData)[number]) => ({ value: row['#'] }),
        width: 8,
      },
      {
        header: { value: 'CLIENTE', fontWeight: 'bold' as const },
        cell: (row: (typeof exportData)[number]) => ({ value: row['CLIENTE'] }),
        width: 32,
      },
      {
        header: { value: 'CODIGO WR', fontWeight: 'bold' as const },
        cell: (row: (typeof exportData)[number]) => ({ value: row['CODIGO WR'] }),
        width: 20,
      },
      {
        header: { value: 'CATEGORIA', fontWeight: 'bold' as const },
        cell: (row: (typeof exportData)[number]) => ({ value: row['CATEGORIA'] }),
        width: 18,
      },
    ];

    void writeXlsxFile(exportData, {
      sheet: categoryLabel.slice(0, 31),
      columns,
    }).toFile(fileName);
  };

  const handleSendToFormatoEntrega = () => {
    if (filteredEntries.length === 0) return;
    const wrs = filteredEntries.map((e) => e.wr);
    writeFormatoEntregaHandoff({
      wrs,
      sourceTitle: docTitle || 'Hoja de Cotejo',
      autoCrossTib: true,
    });
    window.open('/formato-entrega?from=amex-excel', '_blank', 'noopener');
    triggerFeedback('sent');
  };

  const showFaltantesTab = templateMode === 'COTEJO';

  return (
    <div
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Extraer WRs de Hoja de Cotejo"
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(15, 23, 42, 0.55)',
        backdropFilter: 'blur(3px)',
        zIndex: 9999,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px',
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: '670px',
          maxHeight: '88vh',
          background: 'var(--amex-surface, #ffffff)',
          border: '1px solid var(--amex-border-strong, #cbd5e1)',
          borderRadius: '12px',
          boxShadow: '0 24px 60px -12px rgba(15, 23, 42, 0.35)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          color: 'var(--amex-ink, #0f172a)',
        }}
      >
        {/* Cabecera */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '14px 18px',
            background: 'var(--amex-canvas, #f8fafc)',
            borderBottom: '1px solid var(--amex-border, #e2e8f0)',
          }}
        >
          <div>
            <h3
              style={{
                margin: 0,
                fontSize: '1rem',
                fontWeight: 800,
                color: 'var(--amex-ink, #0f172a)',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
              }}
            >
              <CheckCircle2 size={18} color="#15803d" />
              <span>Extraer WRs — {docTitle || 'Hoja de Cotejo'}</span>
            </h3>
            <p style={{ margin: '2px 0 0', fontSize: '0.78rem', color: 'var(--amex-ink-secondary, #475569)' }}>
              Códigos normalizados a <code>WR000XXXXXX</code>, separados y sin duplicados.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar modal"
            style={{
              background: 'var(--amex-surface, #ffffff)',
              border: '1px solid var(--amex-border-strong, #cbd5e1)',
              borderRadius: '6px',
              width: '30px',
              height: '30px',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: 'var(--amex-ink-secondary, #475569)',
              cursor: 'pointer',
            }}
          >
            <X size={16} />
          </button>
        </div>

        {/* Pestañas de Categoría: Total primero */}
        <div
          style={{
            display: 'flex',
            gap: '6px',
            padding: '12px 18px 0',
            borderBottom: '1px solid var(--amex-border, #e2e8f0)',
            background: 'var(--amex-surface, #ffffff)',
            flexWrap: 'wrap',
          }}
        >
          <button
            type="button"
            onClick={() => setCategory('total')}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '8px 12px',
              border: 'none',
              borderBottom: category === 'total' ? '2.5px solid #1e40af' : '2.5px solid transparent',
              background: category === 'total' ? 'var(--amex-brand-subtle, #eff6ff)' : 'transparent',
              color: category === 'total' ? 'var(--amex-brand, #1e40af)' : 'var(--amex-ink-secondary, #475569)',
              fontWeight: 700,
              fontSize: '0.82rem',
              cursor: 'pointer',
              borderTopLeftRadius: '6px',
              borderTopRightRadius: '6px',
            }}
          >
            <Layers size={14} />
            <span>Total</span>
            <span
              style={{
                background: category === 'total' ? '#1e40af' : 'var(--amex-surface-hover, #e2e8f0)',
                color: category === 'total' ? '#ffffff' : 'var(--amex-ink-secondary, #334155)',
                borderRadius: '999px',
                padding: '1px 7px',
                fontSize: '0.72rem',
              }}
            >
              {extracted.total.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setCategory('correctos')}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '8px 12px',
              border: 'none',
              borderBottom: category === 'correctos' ? '2.5px solid #15803d' : '2.5px solid transparent',
              background: category === 'correctos' ? 'var(--amex-ok-bg, #f0fdf4)' : 'transparent',
              color: category === 'correctos' ? 'var(--amex-ok, #166534)' : 'var(--amex-ink-secondary, #475569)',
              fontWeight: 700,
              fontSize: '0.82rem',
              cursor: 'pointer',
              borderTopLeftRadius: '6px',
              borderTopRightRadius: '6px',
            }}
          >
            <CheckCircle2 size={14} />
            <span>Correctos</span>
            <span
              style={{
                background: category === 'correctos' ? '#15803d' : 'var(--amex-surface-hover, #e2e8f0)',
                color: category === 'correctos' ? '#ffffff' : 'var(--amex-ink-secondary, #334155)',
                borderRadius: '999px',
                padding: '1px 7px',
                fontSize: '0.72rem',
              }}
            >
              {extracted.correctos.length}
            </span>
          </button>

          {showFaltantesTab && (
            <button
              type="button"
              onClick={() => setCategory('faltantes')}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '8px 12px',
                border: 'none',
                borderBottom: category === 'faltantes' ? '2.5px solid #b45309' : '2.5px solid transparent',
                background: category === 'faltantes' ? 'var(--amex-amber-bg, #fffbeb)' : 'transparent',
                color: category === 'faltantes' ? 'var(--amex-amber, #92400e)' : 'var(--amex-ink-secondary, #475569)',
                fontWeight: 700,
                fontSize: '0.82rem',
                cursor: 'pointer',
                borderTopLeftRadius: '6px',
                borderTopRightRadius: '6px',
              }}
            >
              <AlertTriangle size={14} />
              <span>Faltantes</span>
              <span
                style={{
                  background: category === 'faltantes' ? '#d97706' : 'var(--amex-surface-hover, #e2e8f0)',
                  color: category === 'faltantes' ? '#ffffff' : 'var(--amex-ink-secondary, #334155)',
                  borderRadius: '999px',
                  padding: '1px 7px',
                  fontSize: '0.72rem',
                }}
              >
                {extracted.faltantes.length}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setCategory('no_encontrados')}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '8px 12px',
              border: 'none',
              borderBottom: category === 'no_encontrados' ? '2.5px solid #b91c1c' : '2.5px solid transparent',
              background: category === 'no_encontrados' ? 'var(--amex-danger-bg, #fef2f2)' : 'transparent',
              color: category === 'no_encontrados' ? 'var(--amex-danger, #991b1b)' : 'var(--amex-ink-secondary, #475569)',
              fontWeight: 700,
              fontSize: '0.82rem',
              cursor: 'pointer',
              borderTopLeftRadius: '6px',
              borderTopRightRadius: '6px',
            }}
          >
            <XCircle size={14} />
            <span>No Encontrados</span>
            <span
              style={{
                background: category === 'no_encontrados' ? '#dc2626' : 'var(--amex-surface-hover, #e2e8f0)',
                color: category === 'no_encontrados' ? '#ffffff' : 'var(--amex-ink-secondary, #334155)',
                borderRadius: '999px',
                padding: '1px 7px',
                fontSize: '0.72rem',
              }}
            >
              {extracted.noEncontrados.length}
            </span>
          </button>
        </div>

        {/* Cuerpo */}
        <div
          style={{
            padding: '14px 18px',
            display: 'flex',
            flexDirection: 'column',
            gap: '12px',
            overflowY: 'auto',
            flex: 1,
          }}
        >
          {/* Filtro por Cliente (Col A) + Resumen */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '10px',
              flexWrap: 'wrap',
            }}
          >
            {category !== 'no_encontrados' && clientOptions.length > 0 ? (
              <label
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  fontSize: '0.8rem',
                  fontWeight: 700,
                  color: 'var(--amex-ink-secondary, #334155)',
                  flex: 1,
                  minWidth: '220px',
                }}
              >
                <Filter size={14} color="#64748b" />
                <span>Cliente:</span>
                <select
                  value={clienteFilter}
                  onChange={(e) => setClienteFilter(e.target.value)}
                  style={{
                    flex: 1,
                    padding: '6px 10px',
                    borderRadius: '6px',
                    border: '1px solid var(--amex-border-strong, #cbd5e1)',
                    background: 'var(--amex-surface, #ffffff)',
                    color: 'var(--amex-ink, #0f172a)',
                    fontSize: '0.82rem',
                    fontWeight: 600,
                  }}
                >
                  <option value="ALL">
                    Todos los clientes ({activeEntries.length} WRs)
                  </option>
                  {clientOptions.map((c) => (
                    <option key={c.nombre} value={c.nombre}>
                      {c.nombre} ({c.count})
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <span style={{ fontSize: '0.8rem', color: 'var(--amex-ink-secondary, #475569)', fontWeight: 600 }}>
                Códigos escaneados que no figuran en el manifiesto
              </span>
            )}

            <span
              style={{
                background: 'var(--amex-brand-subtle, #eff6ff)',
                border: '1px solid var(--amex-brand-border, #bfdbfe)',
                color: 'var(--amex-brand, #1e40af)',
                fontWeight: 800,
                fontSize: '0.78rem',
                padding: '4px 10px',
                borderRadius: '999px',
              }}
            >
              {filteredEntries.length} {filteredEntries.length === 1 ? 'WR listo' : 'WRs listos'}
            </span>
          </div>

          {/* Lista de WRs listos para copiar */}
          {filteredEntries.length > 0 ? (
            <textarea
              readOnly
              value={plainText}
              onFocus={(e) => e.currentTarget.select()}
              rows={11}
              aria-label="Lista de códigos WR extraídos"
              style={{
                width: '100%',
                boxSizing: 'border-box',
                padding: '10px 12px',
                borderRadius: '8px',
                border: '1px solid var(--amex-border-strong, #cbd5e1)',
                background: 'var(--amex-canvas, #f8fafc)',
                color: 'var(--amex-ink, #0f172a)',
                fontFamily: "'Consolas', 'Courier New', monospace",
                fontSize: '0.86rem',
                fontWeight: 600,
                lineHeight: 1.5,
                resize: 'vertical',
              }}
            />
          ) : (
            <div
              style={{
                padding: '32px 16px',
                textAlign: 'center',
                borderRadius: '8px',
                border: '1px dashed var(--amex-border-strong, #cbd5e1)',
                background: 'var(--amex-canvas, #f8fafc)',
                color: 'var(--amex-ink-muted, #64748b)',
                fontSize: '0.85rem',
                fontWeight: 600,
              }}
            >
              No hay WRs en esta categoría con el filtro actual.
            </div>
          )}

          {/* Barra de acciones */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(145px, 1fr))',
              gap: '8px',
            }}
          >
            <button
              type="button"
              disabled={filteredEntries.length === 0}
              onClick={() => copyToClipboard(plainText, 'plain')}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '6px',
                padding: '9px 12px',
                borderRadius: '7px',
                border: '1px solid #15803d',
                background: copiedMode === 'plain' ? '#166534' : '#15803d',
                color: '#ffffff',
                fontWeight: 700,
                fontSize: '0.8rem',
                cursor: filteredEntries.length === 0 ? 'not-allowed' : 'pointer',
                opacity: filteredEntries.length === 0 ? 0.45 : 1,
              }}
            >
              {copiedMode === 'plain' ? <Check size={14} /> : <Copy size={14} />}
              <span>{copiedMode === 'plain' ? '¡Copiados!' : 'Copiar WRs'}</span>
            </button>

            <button
              type="button"
              disabled={filteredEntries.length === 0}
              onClick={() =>
                copyToClipboard(formatExtractedWrsWithClient(filteredEntries), 'tsv')
              }
              title="Copia en formato 2 columnas (Nombre + Tab + WR) para pegar directo en Excel"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '6px',
                padding: '9px 12px',
                borderRadius: '7px',
                border: '1px solid var(--amex-border-strong, #cbd5e1)',
                background: copiedMode === 'tsv' ? 'var(--amex-ok-bg, #ecfdf5)' : 'var(--amex-surface, #ffffff)',
                color: copiedMode === 'tsv' ? 'var(--amex-ok, #166534)' : 'var(--amex-ink, #0f172a)',
                fontWeight: 700,
                fontSize: '0.8rem',
                cursor: filteredEntries.length === 0 ? 'not-allowed' : 'pointer',
                opacity: filteredEntries.length === 0 ? 0.45 : 1,
              }}
            >
              {copiedMode === 'tsv' ? <Check size={14} /> : <Table2 size={14} />}
              <span>{copiedMode === 'tsv' ? '¡Copiado TSV!' : 'Copiar Nombre + WR'}</span>
            </button>

            <button
              type="button"
              disabled={filteredEntries.length === 0}
              onClick={handleDownloadXlsx}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '6px',
                padding: '9px 12px',
                borderRadius: '7px',
                border: '1px solid var(--amex-border-strong, #cbd5e1)',
                background: 'var(--amex-surface, #ffffff)',
                color: 'var(--amex-ink, #0f172a)',
                fontWeight: 700,
                fontSize: '0.8rem',
                cursor: filteredEntries.length === 0 ? 'not-allowed' : 'pointer',
                opacity: filteredEntries.length === 0 ? 0.45 : 1,
              }}
            >
              <Download size={14} />
              <span>Descargar XLSX</span>
            </button>
          </div>

          {/* Botón Destacado: Enviar a Formato de Entrega (nueva pestaña + cruce automático TIB VPS) */}
          <button
            type="button"
            disabled={filteredEntries.length === 0}
            onClick={handleSendToFormatoEntrega}
            title="Abre Módulo 10 Formato de Entrega en una nueva pestaña con estos WRs cargados y cruza automáticamente contra TIB (VPS RAM)"
            style={{
              width: '100%',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '8px',
              padding: '10px 14px',
              borderRadius: '8px',
              border: '1px solid #1e40af',
              background: copiedMode === 'sent' ? '#1e3a8a' : '#1e40af',
              color: '#ffffff',
              fontWeight: 700,
              fontSize: '0.84rem',
              cursor: filteredEntries.length === 0 ? 'not-allowed' : 'pointer',
              opacity: filteredEntries.length === 0 ? 0.45 : 1,
            }}
          >
            {copiedMode === 'sent' ? <Check size={15} /> : <FileSignature size={15} />}
            <span>
              {copiedMode === 'sent'
                ? 'Abierto en Formato de Entrega (cruzando con TIB...)'
                : `Enviar ${filteredEntries.length} WR${filteredEntries.length === 1 ? '' : 's'} a Formato de Entrega (nueva pestaña + cruce TIB)`}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
