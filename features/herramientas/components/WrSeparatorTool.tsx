'use client';

import React, { useMemo, useState, useCallback } from 'react';
import {
  Copy,
  Check,
  Trash2,
  ClipboardPaste,
  FileSpreadsheet,
  FileText,
  Sparkles,
  SlidersHorizontal,
  Table2,
  List,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Layers,
  Info,
} from 'lucide-react';
import { toast } from '@/lib/toast';
import { exportToExcel } from '@/lib/excelExport';
import { getLimaDateString } from '@/lib/utils/limaDate';
import {
  DEFAULT_DELIMITERS,
  type DelimiterOptions,
  type DetectionMode,
  detectMultiColumnPaste,
  processSingleColumnInput,
  processTableInput,
  tableResultToTsv,
  toCsvBlobContent,
} from '../utils/wrSeparator';

type InputMode = 'single' | 'table';
type SingleOutputView = 'list' | 'detail';

const SAMPLE_SINGLE_WHATSAPP = `----------------
WR000519854
WR000519855
WR000519858 / WR000519856
WR000519860
"WR000513344-
WR000513342-
WR000513340-
WR000513337"
wr 000519867 / wr000519868
WR000519854
WR000519870, WR000519872`;

const SAMPLE_MULTI_COLUMN = `N°\twr\tTracking
4\t"WR000513346-
WR000513369"\tBUX001
4\tWR000511726\t1Z999AA101
6\tWR000509966\t1Z999AA102
0\t"WR000513344-
WR000513342-
WR000513340-
WR000513337"\tBUX002
2\t\tSIN-WR-DEMO
0\tWR000511726\t1Z999AA103`;

const DELIMITER_META: Array<{ key: keyof DelimiterOptions; label: string }> = [
  { key: 'comma', label: 'Coma (,)' },
  { key: 'slash', label: 'Slash (/)' },
  { key: 'hyphen', label: 'Guion (-)' },
  { key: 'semicolon', label: 'Punto y coma (;)' },
  { key: 'space', label: 'Espacio' },
  { key: 'newline', label: 'Salto de línea' },
  { key: 'pipe', label: 'Barra (|)' },
  { key: 'tab', label: 'Tab' },
];

async function copyTextToClipboard(text: string): Promise<boolean> {
  if (!text) return false;
  try {
    if (navigator?.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback abajo
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.left = '-9999px';
    document.body.appendChild(area);
    area.focus();
    area.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

function downloadBlob(content: string, filename: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function makeUniqueHeaders(headers: string[]): string[] {
  const used = new Map<string, number>();
  return headers.map((h, i) => {
    const base = h.trim() || `Columna ${i + 1}`;
    const count = used.get(base) || 0;
    used.set(base, count + 1);
    return count === 0 ? base : `${base} (${count + 1})`;
  });
}

export default function WrSeparatorTool() {
  const [rawInput, setRawInput] = useState('');
  const [inputMode, setInputMode] = useState<InputMode>('single');
  const [detectionMode, setDetectionMode] = useState<DetectionMode>('wr-smart');
  const [delimiters, setDelimiters] = useState<DelimiterOptions>(DEFAULT_DELIMITERS);
  const [deduplicate, setDeduplicate] = useState(true);
  const [uppercase, setUppercase] = useState(true);

  // Opciones exclusivas de modo tabla multi-columna
  const [hasHeader, setHasHeader] = useState(true);
  const [manualWrCol, setManualWrCol] = useState<number | null>(null);
  const [omitEmptyRows, setOmitEmptyRows] = useState(false);
  const [includeHeaderOnExport, setIncludeHeaderOnExport] = useState(true);

  // Estado de vista / feedback
  const [singleOutputView, setSingleOutputView] = useState<SingleOutputView>('list');
  const [showDuplicates, setShowDuplicates] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const multiColHint = useMemo(() => detectMultiColumnPaste(rawInput), [rawInput]);

  const singleResult = useMemo(() => {
    if (inputMode !== 'single') return null;
    return processSingleColumnInput(rawInput, {
      mode: detectionMode,
      delimiters,
      deduplicate,
      uppercase,
    });
  }, [inputMode, rawInput, detectionMode, delimiters, deduplicate, uppercase]);

  const tableResult = useMemo(() => {
    if (inputMode !== 'table') return null;
    return processTableInput(rawInput, {
      mode: detectionMode,
      delimiters,
      deduplicate,
      uppercase,
      hasHeader,
      targetColumnIndex: manualWrCol,
      omitEmptyRows,
    });
  }, [inputMode, rawInput, detectionMode, delimiters, deduplicate, uppercase, hasHeader, manualWrCol, omitEmptyRows]);

  const activeItems = useMemo(
    () => (inputMode === 'single' ? singleResult?.items ?? [] : tableResult?.flatWrItems ?? []),
    [inputMode, singleResult, tableResult]
  );

  const activeDuplicates = useMemo(
    () => (inputMode === 'single' ? singleResult?.duplicates ?? [] : tableResult?.duplicates ?? []),
    [inputMode, singleResult, tableResult]
  );

  const duplicateValueSet = useMemo(
    () => new Set(activeDuplicates.map((d) => d.value)),
    [activeDuplicates]
  );

  const singleOutputText = useMemo(() => activeItems.join('\n'), [activeItems]);

  const triggerCopyFeedback = useCallback((key: string, label: string) => {
    setCopiedKey(key);
    toast.success(label);
    window.setTimeout(() => {
      setCopiedKey((prev) => (prev === key ? null : prev));
    }, 1800);
  }, []);

  const handleCopyPrimary = useCallback(async () => {
    if (inputMode === 'table' && tableResult) {
      if (tableResult.rows.length === 0) {
        toast.warning('No hay filas para copiar.');
        return;
      }
      const tsv = tableResultToTsv(tableResult, includeHeaderOnExport);
      const ok = await copyTextToClipboard(tsv);
      if (ok) {
        triggerCopyFeedback('primary', `Tabla copiada (${tableResult.rows.length} filas) — lista para pegar en Excel`);
      } else {
        toast.error('No se pudo acceder al portapapeles.');
      }
      return;
    }

    if (activeItems.length === 0) {
      toast.warning('No hay códigos para copiar.');
      return;
    }
    const ok = await copyTextToClipboard(activeItems.join('\n'));
    if (ok) {
      triggerCopyFeedback('primary', `${activeItems.length} código(s) copiados en filas para Excel`);
    } else {
      toast.error('No se pudo acceder al portapapeles.');
    }
  }, [inputMode, tableResult, includeHeaderOnExport, activeItems, triggerCopyFeedback]);

  const handleCopyJoined = useCallback(
    async (sep: string, key: string, label: string) => {
      if (activeItems.length === 0) {
        toast.warning('No hay códigos para copiar.');
        return;
      }
      const ok = await copyTextToClipboard(activeItems.join(sep));
      if (ok) {
        triggerCopyFeedback(key, `${activeItems.length} código(s) copiados (${label})`);
      } else {
        toast.error('No se pudo acceder al portapapeles.');
      }
    },
    [activeItems, triggerCopyFeedback]
  );

  const handleCopyWrOnlyFromTable = useCallback(async () => {
    if (activeItems.length === 0) {
      toast.warning('No hay WRs para copiar.');
      return;
    }
    const ok = await copyTextToClipboard(activeItems.join('\n'));
    if (ok) {
      triggerCopyFeedback('wr-only', `${activeItems.length} WR(s) copiados en una sola columna`);
    }
  }, [activeItems, triggerCopyFeedback]);

  const handleCopyDuplicates = useCallback(async () => {
    if (activeDuplicates.length === 0) return;
    const text = activeDuplicates.map((d) => `${d.value}\t${d.count}`).join('\n');
    const ok = await copyTextToClipboard(text);
    if (ok) {
      triggerCopyFeedback('dups', `${activeDuplicates.length} duplicado(s) copiados`);
    }
  }, [activeDuplicates, triggerCopyFeedback]);

  const handlePasteFromClipboard = useCallback(async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (!text) {
        toast.info('El portapapeles está vacío.');
        return;
      }
      setRawInput(text);
      setManualWrCol(null);
      toast.success('Texto pegado desde el portapapeles.');
    } catch {
      toast.warning('Tu navegador bloqueó la lectura directa. Usa Ctrl+V dentro del recuadro.');
    }
  }, []);

  const handleLoadSample = useCallback(() => {
    setManualWrCol(null);
    if (inputMode === 'table') {
      setRawInput(SAMPLE_MULTI_COLUMN);
    } else {
      setRawInput(SAMPLE_SINGLE_WHATSAPP);
    }
  }, [inputMode]);

  const handleClear = useCallback(() => {
    setRawInput('');
    setManualWrCol(null);
    setShowDuplicates(false);
  }, []);

  const handleExportExcel = useCallback(() => {
    const dateStr = getLimaDateString();
    if (inputMode === 'table' && tableResult) {
      if (tableResult.rows.length === 0) {
        toast.warning('No hay filas para exportar.');
        return;
      }
      const uniqueHeaders = makeUniqueHeaders(tableResult.headers);
      const data = tableResult.rows.map((row) => {
        const obj: Record<string, string> = {};
        uniqueHeaders.forEach((h, idx) => {
          obj[h] = row.cells[idx] ?? '';
        });
        return obj;
      });
      exportToExcel(`WRs_Expandidos_${dateStr}`, 'WRs Separados', data);
      toast.success('Archivo Excel (.xlsx) generado.');
      return;
    }

    if (activeItems.length === 0) {
      toast.warning('No hay códigos para exportar.');
      return;
    }
    const colTitle = detectionMode === 'wr-smart' ? 'WR' : 'Código';
    const data = activeItems.map((val) => ({ [colTitle]: val }));
    exportToExcel(`WRs_Separados_${dateStr}`, 'WRs Separados', data);
    toast.success('Archivo Excel (.xlsx) generado.');
  }, [inputMode, tableResult, activeItems, detectionMode]);

  const handleExportCsv = useCallback(() => {
    const dateStr = getLimaDateString();
    if (inputMode === 'table' && tableResult) {
      if (tableResult.rows.length === 0) {
        toast.warning('No hay filas para exportar.');
        return;
      }
      const csv = toCsvBlobContent(
        includeHeaderOnExport ? tableResult.headers : [],
        tableResult.rows.map((r) => r.cells)
      );
      downloadBlob(csv, `WRs_Expandidos_${dateStr}.csv`, 'text/csv;charset=utf-8;');
      toast.success('Archivo CSV descargado.');
      return;
    }

    if (activeItems.length === 0) {
      toast.warning('No hay códigos para exportar.');
      return;
    }
    const colTitle = detectionMode === 'wr-smart' ? 'WR' : 'Código';
    const csv = toCsvBlobContent([colTitle], activeItems.map((v) => [v]));
    downloadBlob(csv, `WRs_Separados_${dateStr}.csv`, 'text/csv;charset=utf-8;');
    toast.success('Archivo CSV descargado.');
  }, [inputMode, tableResult, includeHeaderOnExport, activeItems, detectionMode]);

  const toggleDelimiter = (key: keyof DelimiterOptions) => {
    setDelimiters((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const hasOutput =
    inputMode === 'table'
      ? Boolean(tableResult && tableResult.rows.length > 0)
      : activeItems.length > 0;

  const stats = inputMode === 'single' ? singleResult?.stats : tableResult?.stats;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
      {/* BARRA DE CONFIGURACIÓN */}
      <div className="herramientas-card" style={{ gap: '14px' }}>
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
          }}
        >
          {/* Selector de modo de entrada */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <span style={{ fontSize: '12px', fontWeight: 800, color: 'var(--amex-ink-secondary, #475569)', textTransform: 'uppercase', letterSpacing: '0.4px' }}>
              Entrada:
            </span>
            <div
              style={{
                display: 'inline-flex',
                background: 'var(--amex-surface-subtle, #f1f5f9)',
                borderRadius: '10px',
                padding: '3px',
                border: '1px solid var(--amex-border, #e2e8f0)',
              }}
            >
              <button
                type="button"
                onClick={() => {
                  setInputMode('single');
                  setManualWrCol(null);
                }}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '6px 12px',
                  borderRadius: '7px',
                  border: 'none',
                  cursor: 'pointer',
                  fontSize: '12.5px',
                  fontWeight: 700,
                  background: inputMode === 'single' ? '#0f172a' : 'transparent',
                  color: inputMode === 'single' ? '#ffffff' : 'var(--amex-ink-secondary, #475569)',
                  transition: 'all 0.15s ease',
                }}
              >
                <List size={14} /> Columna única / WhatsApp
              </button>
              <button
                type="button"
                onClick={() => {
                  setInputMode('table');
                  setManualWrCol(null);
                }}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '6px 12px',
                  borderRadius: '7px',
                  border: 'none',
                  cursor: 'pointer',
                  fontSize: '12.5px',
                  fontWeight: 700,
                  background: inputMode === 'table' ? '#0f172a' : 'transparent',
                  color: inputMode === 'table' ? '#ffffff' : 'var(--amex-ink-secondary, #475569)',
                  transition: 'all 0.15s ease',
                }}
              >
                <Table2 size={14} /> Tabla Excel (multi-columna)
              </button>
            </div>
          </div>

          {/* Selector de modo de detección */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <span style={{ fontSize: '12px', fontWeight: 800, color: 'var(--amex-ink-secondary, #475569)', textTransform: 'uppercase', letterSpacing: '0.4px' }}>
              Detección:
            </span>
            <div
              style={{
                display: 'inline-flex',
                background: 'var(--amex-surface-subtle, #f1f5f9)',
                borderRadius: '10px',
                padding: '3px',
                border: '1px solid var(--amex-border, #e2e8f0)',
              }}
            >
              <button
                type="button"
                onClick={() => setDetectionMode('wr-smart')}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '6px 12px',
                  borderRadius: '7px',
                  border: 'none',
                  cursor: 'pointer',
                  fontSize: '12.5px',
                  fontWeight: 700,
                  background: detectionMode === 'wr-smart' ? '#0284c7' : 'transparent',
                  color: detectionMode === 'wr-smart' ? '#ffffff' : 'var(--amex-ink-secondary, #475569)',
                  transition: 'all 0.15s ease',
                }}
              >
                <Sparkles size={14} /> WRs inteligente
              </button>
              <button
                type="button"
                onClick={() => setDetectionMode('free-delimiter')}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '6px 12px',
                  borderRadius: '7px',
                  border: 'none',
                  cursor: 'pointer',
                  fontSize: '12.5px',
                  fontWeight: 700,
                  background: detectionMode === 'free-delimiter' ? '#0284c7' : 'transparent',
                  color: detectionMode === 'free-delimiter' ? '#ffffff' : 'var(--amex-ink-secondary, #475569)',
                  transition: 'all 0.15s ease',
                }}
              >
                <SlidersHorizontal size={14} /> Separador libre
              </button>
            </div>
          </div>
        </div>

        {/* Opciones de delimitadores (solo modo libre) */}
        {detectionMode === 'free-delimiter' && (
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              gap: '8px',
              padding: '10px 12px',
              borderRadius: '10px',
              background: 'var(--amex-canvas, #f8fafc)',
              border: '1px dashed var(--amex-border-strong, #cbd5e1)',
            }}
          >
            <span style={{ fontSize: '12px', fontWeight: 700, color: 'var(--amex-ink-secondary, #334155)', marginRight: '4px' }}>
              Separar por:
            </span>
            {DELIMITER_META.filter((d) => !(inputMode === 'table' && d.key === 'tab')).map((d) => {
              const active = delimiters[d.key];
              return (
                <button
                  key={d.key}
                  type="button"
                  onClick={() => toggleDelimiter(d.key)}
                  style={{
                    padding: '4px 10px',
                    borderRadius: '999px',
                    border: active ? '1px solid #0284c7' : '1px solid var(--amex-border-strong, #cbd5e1)',
                    background: active ? 'var(--amex-info-bg, #e0f2fe)' : 'var(--amex-surface, #ffffff)',
                    color: active ? 'var(--amex-info, #0369a1)' : 'var(--amex-ink-muted, #64748b)',
                    fontSize: '12px',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  {d.label}
                </button>
              );
            })}
            <label
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                fontSize: '12px',
                fontWeight: 700,
                color: 'var(--amex-ink-secondary, #334155)',
                marginLeft: 'auto',
                cursor: 'pointer',
              }}
            >
              <input
                type="checkbox"
                checked={uppercase}
                onChange={(e) => setUppercase(e.target.checked)}
              />
              Convertir a MAYÚSCULAS
            </label>
          </div>
        )}

        {/* Opciones generales y de tabla */}
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: '16px',
            borderTop: '1px solid var(--amex-border-subtle, #f1f5f9)',
            paddingTop: '10px',
          }}
        >
          <label
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '7px',
              fontSize: '12.5px',
              fontWeight: 700,
              color: 'var(--amex-ink, #1e293b)',
              cursor: 'pointer',
            }}
          >
            <input
              type="checkbox"
              checked={deduplicate}
              onChange={(e) => setDeduplicate(e.target.checked)}
            />
            Eliminar duplicados
          </label>

          {inputMode === 'table' && (
            <>
              <label
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '7px',
                  fontSize: '12.5px',
                  fontWeight: 700,
                  color: 'var(--amex-ink, #1e293b)',
                  cursor: 'pointer',
                }}
              >
                <input
                  type="checkbox"
                  checked={hasHeader}
                  onChange={(e) => {
                    setHasHeader(e.target.checked);
                    setManualWrCol(null);
                  }}
                />
                Primera fila es encabezado
              </label>

              <label
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '7px',
                  fontSize: '12.5px',
                  fontWeight: 700,
                  color: 'var(--amex-ink, #1e293b)',
                  cursor: 'pointer',
                }}
              >
                <input
                  type="checkbox"
                  checked={omitEmptyRows}
                  onChange={(e) => setOmitEmptyRows(e.target.checked)}
                />
                Omitir filas sin WR
              </label>

              {tableResult && tableResult.columnCount > 0 && (
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', marginLeft: 'auto' }}>
                  <span style={{ fontSize: '12px', fontWeight: 700, color: 'var(--amex-ink-secondary, #475569)' }}>
                    Columna a separar:
                  </span>
                  <select
                    value={tableResult.activeWrCol}
                    onChange={(e) => setManualWrCol(Number(e.target.value))}
                    style={{
                      padding: '5px 10px',
                      borderRadius: '8px',
                      border: '1px solid var(--amex-border-strong, #cbd5e1)',
                      fontSize: '12.5px',
                      fontWeight: 700,
                      color: 'var(--amex-ink, #0f172a)',
                      background: 'var(--amex-surface, #ffffff)',
                      cursor: 'pointer',
                    }}
                  >
                    {tableResult.headers.map((h, i) => (
                      <option key={`${h}-${i}`} value={i}>
                        Col {i + 1}: {h}
                        {i === tableResult.detectedWrCol ? ' (detectada)' : ''}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </>
          )}
        </div>

        {/* Sugerencia inteligente al detectar TSV en modo columna única */}
        {inputMode === 'single' && multiColHint.isMultiColumn && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '10px',
              padding: '10px 14px',
              borderRadius: '10px',
              background: 'var(--amex-brand-subtle, #eff6ff)',
              border: '1px solid var(--amex-brand-border, #93c5fd)',
              color: 'var(--amex-brand, #1e3a8a)',
              fontSize: '12.5px',
            }}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', fontWeight: 600 }}>
              <Info size={16} />
              Detectamos <strong>{multiColHint.columnCount} columnas</strong> copiadas de Excel ({multiColHint.rowCount} filas). ¿Quieres expandir repitiendo las columnas vecinas?
            </span>
            <button
              type="button"
              onClick={() => {
                setInputMode('table');
                setManualWrCol(null);
              }}
              style={{
                padding: '6px 12px',
                borderRadius: '8px',
                border: 'none',
                background: '#1d4ed8',
                color: '#ffffff',
                fontSize: '12px',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              Cambiar a Tabla Excel
            </button>
          </div>
        )}
      </div>

      {/* CONTADORES / KPIs */}
      {stats && (
        <div className="herramientas-kpi-row">
          <span className="herramientas-kpi">
            <Layers size={14} color="#64748b" />
            {inputMode === 'single'
              ? `${(stats as NonNullable<typeof singleResult>['stats']).sourceEntries} celda(s)/línea(s)`
              : `${(stats as NonNullable<typeof tableResult>['stats']).sourceRows} fila(s) origen`}
          </span>
          <span className="herramientas-kpi" style={{ borderColor: 'var(--amex-info-border, #bae6fd)', background: 'var(--amex-info-bg, #f0f9ff)', color: 'var(--amex-info, #0369a1)' }}>
            {stats.extractedCount} extraído(s)
          </span>
          <span className="herramientas-kpi" style={{ borderColor: 'var(--amex-ok-border, #bbf7d0)', background: 'var(--amex-ok-bg, #f0fdf4)', color: 'var(--amex-ok, #15803d)' }}>
            {stats.uniqueCount} único(s)
          </span>
          <span className="herramientas-kpi">
            {inputMode === 'single'
              ? `${(stats as NonNullable<typeof singleResult>['stats']).entriesWithMultiple} con múltiples`
              : `${(stats as NonNullable<typeof tableResult>['stats']).multiWrSourceRows} con múltiples`}
          </span>
          {inputMode === 'table' && (
            <span className="herramientas-kpi" style={{ borderColor: 'var(--amex-brand-border, #c7d2fe)', background: 'var(--amex-brand-subtle, #eef2ff)', color: 'var(--amex-brand, #4338ca)' }}>
              → {(stats as NonNullable<typeof tableResult>['stats']).expandedRows} fila(s) finales
            </span>
          )}
          {inputMode === 'single' && (stats as NonNullable<typeof singleResult>['stats']).ignoredEntries > 0 && (
            <span className="herramientas-kpi" style={{ borderColor: 'var(--amex-amber-border, #fde68a)', background: 'var(--amex-amber-bg, #fffbeb)', color: 'var(--amex-amber, #b45309)' }}>
              {(stats as NonNullable<typeof singleResult>['stats']).ignoredEntries} ignorada(s)
            </span>
          )}
          {inputMode === 'table' && (stats as NonNullable<typeof tableResult>['stats']).emptyWrRows > 0 && (
            <span className="herramientas-kpi" style={{ borderColor: 'var(--amex-amber-border, #fde68a)', background: 'var(--amex-amber-bg, #fffbeb)', color: 'var(--amex-amber, #b45309)' }}>
              {(stats as NonNullable<typeof tableResult>['stats']).emptyWrRows} sin WR
            </span>
          )}
          {activeDuplicates.length > 0 && (
            <button
              type="button"
              onClick={() => setShowDuplicates((prev) => !prev)}
              className="herramientas-kpi"
              style={{
                borderColor: 'var(--amex-danger-border, #fecdd3)',
                background: 'var(--amex-danger-bg, #fff1f2)',
                color: 'var(--amex-danger, #be123c)',
                cursor: 'pointer',
              }}
            >
              <AlertTriangle size={14} />
              {activeDuplicates.length} duplicado(s) ({stats.duplicateOccurrences} repet.)
              {showDuplicates ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            </button>
          )}
        </div>
      )}

      {/* PANEL DESPLEGABLE DE DUPLICADOS */}
      {showDuplicates && activeDuplicates.length > 0 && (
        <div
          className="herramientas-card"
          style={{ background: 'var(--amex-danger-bg, #fff1f2)', borderColor: 'var(--amex-danger-border, #fecdd3)', padding: '12px 16px' }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
            <strong style={{ fontSize: '12.5px', color: 'var(--amex-danger, #9f1239)' }}>
              Códigos repetidos detectados ({activeDuplicates.length}):
            </strong>
            <button
              type="button"
              onClick={handleCopyDuplicates}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '4px 10px',
                borderRadius: '7px',
                border: '1px solid var(--amex-danger-border, #fda4af)',
                background: 'var(--amex-surface, #ffffff)',
                color: 'var(--amex-danger, #9f1239)',
                fontSize: '12px',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              {copiedKey === 'dups' ? <Check size={13} /> : <Copy size={13} />} Copiar duplicados
            </button>
          </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
            {activeDuplicates.map((d) => (
              <span
                key={d.value}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '3px 9px',
                  borderRadius: '999px',
                  background: 'var(--amex-surface, #ffffff)',
                  border: '1px solid var(--amex-danger-border, #fda4af)',
                  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
                  fontSize: '12px',
                  fontWeight: 700,
                  color: '#881337',
                }}
              >
                {d.value}
                <span
                  style={{
                    background: '#be123c',
                    color: '#ffffff',
                    borderRadius: '999px',
                    padding: '0 6px',
                    fontSize: '10.5px',
                  }}
                >
                  ×{d.count}
                </span>
                {d.sourcePositions.length > 0 && (
                  <span style={{ fontFamily: 'inherit', fontSize: '11px', fontWeight: 600, color: 'var(--amex-danger, #9f1239)' }}>
                    ({inputMode === 'table' ? 'fila' : 'celda'} {d.sourcePositions.join(', ')})
                  </span>
                )}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* ÁREA PRINCIPAL DIVIDIDA */}
      <div className="herramientas-split">
        {/* COLUMNA IZQUIERDA: ENTRADA */}
        <section className="herramientas-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
            <div>
              <h3 style={{ margin: 0, fontSize: '14px', fontWeight: 800, color: 'var(--amex-ink, #0f172a)' }}>
                1. Pega tu columna de Excel o texto de WhatsApp
              </h3>
              <p style={{ margin: '2px 0 0', fontSize: '12px', color: 'var(--amex-ink-muted, #64748b)' }}>
                {inputMode === 'single'
                  ? 'Soporta celdas multilínea con comillas, comas, "/", "-" y mensajes con texto extra.'
                  : 'Copia varias columnas directo desde Excel (Ctrl+C) y pégalas aquí (Ctrl+V).'}
              </p>
            </div>
            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={handlePasteFromClipboard}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  padding: '6px 10px',
                  borderRadius: '8px',
                  border: '1px solid var(--amex-border-strong, #cbd5e1)',
                  background: 'var(--amex-surface, #ffffff)',
                  color: 'var(--amex-ink, #0f172a)',
                  fontSize: '12px',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                <ClipboardPaste size={14} /> Pegar
              </button>
              <button
                type="button"
                onClick={handleLoadSample}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  padding: '6px 10px',
                  borderRadius: '8px',
                  border: '1px solid var(--amex-info-border, #bae6fd)',
                  background: 'var(--amex-info-bg, #f0f9ff)',
                  color: 'var(--amex-info, #0369a1)',
                  fontSize: '12px',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                <Sparkles size={14} /> Ejemplo
              </button>
              <button
                type="button"
                onClick={handleClear}
                disabled={!rawInput}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  padding: '6px 10px',
                  borderRadius: '8px',
                  border: '1px solid var(--amex-danger-border, #fecdd3)',
                  background: rawInput ? 'var(--amex-danger-bg, #fff1f2)' : 'var(--amex-canvas, #f8fafc)',
                  color: rawInput ? '#be123c' : 'var(--amex-ink-faint, #94a3b8)',
                  fontSize: '12px',
                  fontWeight: 700,
                  cursor: rawInput ? 'pointer' : 'not-allowed',
                }}
              >
                <Trash2 size={14} /> Limpiar
              </button>
            </div>
          </div>

          {activeDuplicates.length > 0 && (
            <div
              role="alert"
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
                padding: '10px 12px',
                borderRadius: '10px',
                background: 'var(--amex-danger-bg, #fff1f2)',
                border: '1.5px solid var(--amex-danger-border, #fda4af)',
                color: '#881337',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '7px', fontSize: '12.5px', fontWeight: 800 }}>
                  <AlertTriangle size={15} color="#be123c" />
                  Se detectó {activeDuplicates.length} código(s) repetido(s) ({stats?.duplicateOccurrences ?? 0} repetición/es)
                </span>
                <button
                  type="button"
                  onClick={handleCopyDuplicates}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '5px',
                    padding: '3px 9px',
                    borderRadius: '7px',
                    border: '1px solid var(--amex-danger-border, #fda4af)',
                    background: 'var(--amex-surface, #ffffff)',
                    color: 'var(--amex-danger, #9f1239)',
                    fontSize: '11.5px',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  {copiedKey === 'dups' ? <Check size={12} /> : <Copy size={12} />} Copiar lista
                </button>
              </div>
              <div style={{ fontSize: '11.5px', fontWeight: 600, color: 'var(--amex-danger, #9f1239)' }}>
                {deduplicate
                  ? 'Se quitaron automáticamente del punto 2 (solo se conservó la primera aparición).'
                  : 'Se mantienen en el punto 2 porque desactivaste «Eliminar duplicados».'}
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px', maxHeight: '92px', overflowY: 'auto' }}>
                {activeDuplicates.map((d) => (
                  <span
                    key={`inline-${d.value}`}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px',
                      padding: '2px 8px',
                      borderRadius: '999px',
                      background: 'var(--amex-surface, #ffffff)',
                      border: '1px solid var(--amex-danger-border, #fda4af)',
                      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
                      fontSize: '11.5px',
                      fontWeight: 700,
                      color: '#881337',
                    }}
                  >
                    {d.value}
                    <span style={{ background: '#be123c', color: '#fff', borderRadius: '999px', padding: '0 5px', fontSize: '10px' }}>
                      ×{d.count}
                    </span>
                    {d.sourcePositions.length > 0 && (
                      <span style={{ fontFamily: 'sans-serif', fontSize: '10.5px', fontWeight: 600, color: 'var(--amex-danger, #9f1239)' }}>
                        {inputMode === 'table' ? 'fila' : 'línea'} {d.sourcePositions.join(', ')}
                      </span>
                    )}
                  </span>
                ))}
              </div>
            </div>
          )}

          <textarea
            className="herramientas-textarea"
            value={rawInput}
            onChange={(e) => {
              setRawInput(e.target.value);
              setManualWrCol(null);
            }}
            placeholder={
              inputMode === 'single'
                ? 'Ejemplo:\nWR000513346-\nWR000513369\nWR000519858 / WR000519856\nWR000519860, WR000519861'
                : 'Pega aquí tus columnas copiadas de Excel (Ctrl+C → Ctrl+V)...'
            }
            spellCheck={false}
          />
        </section>

        {/* COLUMNA DERECHA: SALIDA */}
        <section className="herramientas-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
            <div>
              <h3 style={{ margin: 0, fontSize: '14px', fontWeight: 800, color: 'var(--amex-ink, #0f172a)' }}>
                2. Resultado listo para pegar en Excel
              </h3>
              <p style={{ margin: '2px 0 0', fontSize: '12px', color: 'var(--amex-ink-muted, #64748b)' }}>
                {inputMode === 'single'
                  ? 'Cada WR aparece en una fila independiente, manteniendo el orden original.'
                  : 'Cada fila se expande repitiendo los datos de las columnas vecinas.'}
              </p>
            </div>

            {inputMode === 'single' && (
              <div
                style={{
                  display: 'inline-flex',
                  background: 'var(--amex-surface-subtle, #f1f5f9)',
                  borderRadius: '8px',
                  padding: '2px',
                  border: '1px solid var(--amex-border, #e2e8f0)',
                }}
              >
                <button
                  type="button"
                  onClick={() => setSingleOutputView('list')}
                  style={{
                    padding: '4px 9px',
                    borderRadius: '6px',
                    border: 'none',
                    cursor: 'pointer',
                    fontSize: '11.5px',
                    fontWeight: 700,
                    background: singleOutputView === 'list' ? 'var(--amex-surface, #ffffff)' : 'transparent',
                    color: singleOutputView === 'list' ? 'var(--amex-ink, #0f172a)' : 'var(--amex-ink-muted, #64748b)',
                    boxShadow: singleOutputView === 'list' ? '0 1px 2px rgba(0,0,0,0.06)' : 'none',
                  }}
                >
                  Lista limpia
                </button>
                <button
                  type="button"
                  onClick={() => setSingleOutputView('detail')}
                  style={{
                    padding: '4px 9px',
                    borderRadius: '6px',
                    border: 'none',
                    cursor: 'pointer',
                    fontSize: '11.5px',
                    fontWeight: 700,
                    background: singleOutputView === 'detail' ? 'var(--amex-surface, #ffffff)' : 'transparent',
                    color: singleOutputView === 'detail' ? 'var(--amex-ink, #0f172a)' : 'var(--amex-ink-muted, #64748b)',
                    boxShadow: singleOutputView === 'detail' ? '0 1px 2px rgba(0,0,0,0.06)' : 'none',
                  }}
                >
                  Detalle por celda
                </button>
              </div>
            )}

            {inputMode === 'table' && (
              <label
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  fontSize: '12px',
                  fontWeight: 700,
                  color: 'var(--amex-ink-secondary, #334155)',
                  cursor: 'pointer',
                }}
              >
                <input
                  type="checkbox"
                  checked={includeHeaderOnExport}
                  onChange={(e) => setIncludeHeaderOnExport(e.target.checked)}
                />
                Incluir encabezado
              </label>
            )}
          </div>

          {/* Botones de acción de salida */}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '7px', alignItems: 'center' }}>
            <button
              type="button"
              onClick={handleCopyPrimary}
              disabled={!hasOutput}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '8px 14px',
                borderRadius: '9px',
                border: 'none',
                background: hasOutput
                  ? copiedKey === 'primary'
                    ? '#16a34a'
                    : '#0284c7'
                  : '#cbd5e1',
                color: '#ffffff',
                fontSize: '12.5px',
                fontWeight: 800,
                cursor: hasOutput ? 'pointer' : 'not-allowed',
                transition: 'background-color 0.15s ease',
              }}
            >
              {copiedKey === 'primary' ? <Check size={15} /> : <Copy size={15} />}
              {copiedKey === 'primary'
                ? '¡Copiado!'
                : inputMode === 'table'
                  ? `Copiar tabla (${tableResult?.rows.length ?? 0} filas)`
                  : `Copiar para Excel (${activeItems.length} filas)`}
            </button>

            {inputMode === 'table' && (
              <button
                type="button"
                onClick={handleCopyWrOnlyFromTable}
                disabled={activeItems.length === 0}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  padding: '7px 11px',
                  borderRadius: '8px',
                  border: '1px solid var(--amex-border-strong, #cbd5e1)',
                  background: 'var(--amex-surface, #ffffff)',
                  color: activeItems.length > 0 ? 'var(--amex-ink, #0f172a)' : 'var(--amex-ink-faint, #94a3b8)',
                  fontSize: '12px',
                  fontWeight: 700,
                  cursor: activeItems.length > 0 ? 'pointer' : 'not-allowed',
                }}
              >
                {copiedKey === 'wr-only' ? <Check size={13} color="#16a34a" /> : <Copy size={13} />}
                Solo columna WR
              </button>
            )}

            <button
              type="button"
              onClick={() => handleCopyJoined(', ', 'comma', 'separado por coma')}
              disabled={activeItems.length === 0}
              style={{
                padding: '7px 10px',
                borderRadius: '8px',
                border: '1px solid var(--amex-border-strong, #cbd5e1)',
                background: copiedKey === 'comma' ? 'var(--amex-ok-bg, #dcfce7)' : 'var(--amex-canvas, #f8fafc)',
                color: activeItems.length > 0 ? 'var(--amex-ink-secondary, #334155)' : 'var(--amex-ink-faint, #94a3b8)',
                fontSize: '11.5px',
                fontWeight: 700,
                cursor: activeItems.length > 0 ? 'pointer' : 'not-allowed',
              }}
            >
              {copiedKey === 'comma' ? '✓ Copiado' : '1 línea (, )'}
            </button>

            <button
              type="button"
              onClick={() => handleCopyJoined(' / ', 'slash', 'separado por slash')}
              disabled={activeItems.length === 0}
              style={{
                padding: '7px 10px',
                borderRadius: '8px',
                border: '1px solid var(--amex-border-strong, #cbd5e1)',
                background: copiedKey === 'slash' ? 'var(--amex-ok-bg, #dcfce7)' : 'var(--amex-canvas, #f8fafc)',
                color: activeItems.length > 0 ? 'var(--amex-ink-secondary, #334155)' : 'var(--amex-ink-faint, #94a3b8)',
                fontSize: '11.5px',
                fontWeight: 700,
                cursor: activeItems.length > 0 ? 'pointer' : 'not-allowed',
              }}
            >
              {copiedKey === 'slash' ? '✓ Copiado' : '1 línea ( / )'}
            </button>

            <button
              type="button"
              onClick={() => handleCopyJoined('-', 'hyphen', 'separado por guion')}
              disabled={activeItems.length === 0}
              style={{
                padding: '7px 10px',
                borderRadius: '8px',
                border: '1px solid var(--amex-border-strong, #cbd5e1)',
                background: copiedKey === 'hyphen' ? 'var(--amex-ok-bg, #dcfce7)' : 'var(--amex-canvas, #f8fafc)',
                color: activeItems.length > 0 ? 'var(--amex-ink-secondary, #334155)' : 'var(--amex-ink-faint, #94a3b8)',
                fontSize: '11.5px',
                fontWeight: 700,
                cursor: activeItems.length > 0 ? 'pointer' : 'not-allowed',
              }}
            >
              {copiedKey === 'hyphen' ? '✓ Copiado' : '1 línea (-)'}
            </button>

            <div style={{ display: 'inline-flex', gap: '6px', marginLeft: 'auto' }}>
              <button
                type="button"
                onClick={handleExportExcel}
                disabled={!hasOutput}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  padding: '7px 11px',
                  borderRadius: '8px',
                  border: '1px solid var(--amex-ok-border, #86efac)',
                  background: hasOutput ? 'var(--amex-ok-bg, #f0fdf4)' : 'var(--amex-canvas, #f8fafc)',
                  color: hasOutput ? 'var(--amex-ok, #15803d)' : 'var(--amex-ink-faint, #94a3b8)',
                  fontSize: '12px',
                  fontWeight: 700,
                  cursor: hasOutput ? 'pointer' : 'not-allowed',
                }}
              >
                <FileSpreadsheet size={14} /> .xlsx
              </button>
              <button
                type="button"
                onClick={handleExportCsv}
                disabled={!hasOutput}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  padding: '7px 11px',
                  borderRadius: '8px',
                  border: '1px solid var(--amex-border-strong, #cbd5e1)',
                  background: hasOutput ? 'var(--amex-surface, #ffffff)' : 'var(--amex-canvas, #f8fafc)',
                  color: hasOutput ? 'var(--amex-ink-secondary, #334155)' : 'var(--amex-ink-faint, #94a3b8)',
                  fontSize: '12px',
                  fontWeight: 700,
                  cursor: hasOutput ? 'pointer' : 'not-allowed',
                }}
              >
                <FileText size={14} /> .csv
              </button>
            </div>
          </div>

          {/* Vista de salida */}
          {inputMode === 'single' ? (
            singleOutputView === 'list' ? (
              <textarea
                readOnly
                className="herramientas-textarea herramientas-textarea--output"
                value={singleOutputText}
                placeholder="Aquí aparecerán los WRs separados, uno por fila..."
                spellCheck={false}
              />
            ) : (
              <div className="herramientas-table-wrap">
                <table className="herramientas-table">
                  <thead>
                    <tr>
                      <th style={{ width: '50px' }}>#</th>
                      <th>Entrada original</th>
                      <th>Códigos extraídos</th>
                    </tr>
                  </thead>
                  <tbody>
                    {!singleResult || singleResult.details.length === 0 ? (
                      <tr>
                        <td colSpan={3} style={{ textAlign: 'center', color: 'var(--amex-ink-faint, #94a3b8)', padding: '28px' }}>
                          Pega una columna o texto a la izquierda para ver el desglose por celda.
                        </td>
                      </tr>
                    ) : (
                      singleResult.details.map((d) => (
                        <tr key={d.sourceIndex} className={d.ignored ? 'is-empty-wr' : ''}>
                          <td style={{ color: 'var(--amex-ink-muted, #64748b)', fontWeight: 700 }}>{d.sourceIndex}</td>
                          <td title={d.sourcePreview}>{d.sourcePreview}</td>
                          <td style={{ whiteSpace: 'normal' }}>
                            {d.ignored ? (
                              <span
                                style={{
                                  display: 'inline-block',
                                  padding: '2px 7px',
                                  borderRadius: '999px',
                                  fontSize: '11px',
                                  fontWeight: 700,
                                  background: 'var(--amex-amber-bg, #fef3c7)',
                                  color: 'var(--amex-amber, #92400e)',
                                }}
                              >
                                Ignorada
                              </span>
                            ) : (
                              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                                {d.extracted.map((code, idx) => {
                                  const isDup = duplicateValueSet.has(code);
                                  return (
                                    <span
                                      key={`${d.sourceIndex}-${code}-${idx}`}
                                      title={isDup ? 'Código repetido en la entrada' : undefined}
                                      style={{
                                        padding: '2px 7px',
                                        borderRadius: '6px',
                                        background: isDup ? 'var(--amex-danger-bg, #ffe4e6)' : 'var(--amex-info-bg, #e0f2fe)',
                                        color: isDup ? '#9f1239' : 'var(--amex-info, #0369a1)',
                                        border: isDup ? '1px solid var(--amex-danger-border, #fda4af)' : 'none',
                                        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
                                        fontSize: '11.5px',
                                        fontWeight: 700,
                                      }}
                                    >
                                      {code}
                                      {isDup ? ' (repet.)' : ''}
                                    </span>
                                  );
                                })}
                              </div>
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            )
          ) : (
            <div className="herramientas-table-wrap">
              <table className="herramientas-table">
                <thead>
                  <tr>
                    <th style={{ width: '48px' }}>#</th>
                    {(tableResult?.headers ?? ['Columna 1']).map((h, i) => (
                      <th
                        key={`${h}-${i}`}
                        className={tableResult && i === tableResult.activeWrCol ? 'is-wr-col' : ''}
                      >
                        {h}
                        {tableResult && i === tableResult.activeWrCol ? ' ★' : ''}
                      </th>
                    ))}
                    <th style={{ width: '100px' }}>Estado</th>
                  </tr>
                </thead>
                <tbody>
                  {!tableResult || tableResult.rows.length === 0 ? (
                    <tr>
                      <td
                        colSpan={(tableResult?.headers.length ?? 1) + 2}
                        style={{ textAlign: 'center', color: 'var(--amex-ink-faint, #94a3b8)', padding: '32px' }}
                      >
                        Pega varias columnas desde Excel a la izquierda para expandir las filas.
                      </td>
                    </tr>
                  ) : (
                    tableResult.rows.map((row, idx) => (
                      <tr
                        key={`${row.sourceRowNumber}-${idx}`}
                        className={
                          row.isEmptyWr
                            ? 'is-empty-wr'
                            : row.isDuplicate && !deduplicate
                              ? 'is-duplicate-wr'
                              : ''
                        }
                      >
                        <td style={{ color: 'var(--amex-ink-muted, #64748b)', fontWeight: 700 }}>{idx + 1}</td>
                        {row.cells.map((cell, cIdx) => (
                          <td
                            key={cIdx}
                            className={cIdx === tableResult.activeWrCol ? 'is-wr-col' : ''}
                            title={cell}
                          >
                            {cell || <span style={{ color: '#cbd5e1' }}>—</span>}
                          </td>
                        ))}
                        <td>
                          {row.isEmptyWr ? (
                            <span
                              style={{
                                display: 'inline-block',
                                padding: '2px 7px',
                                borderRadius: '999px',
                                fontSize: '10.5px',
                                fontWeight: 800,
                                background: 'var(--amex-amber-bg, #fef3c7)',
                                color: 'var(--amex-amber, #92400e)',
                              }}
                            >
                              Sin WR
                            </span>
                          ) : row.isDuplicate && !deduplicate ? (
                            <span
                              style={{
                                display: 'inline-block',
                                padding: '2px 7px',
                                borderRadius: '999px',
                                fontSize: '10.5px',
                                fontWeight: 800,
                                background: 'var(--amex-danger-bg, #ffe4e6)',
                                color: 'var(--amex-danger, #9f1239)',
                              }}
                            >
                              Duplicado
                            </span>
                          ) : (
                            <span
                              style={{
                                display: 'inline-block',
                                padding: '2px 7px',
                                borderRadius: '999px',
                                fontSize: '10.5px',
                                fontWeight: 800,
                                background: 'var(--amex-ok-bg, #dcfce7)',
                                color: 'var(--amex-ok, #166534)',
                              }}
                            >
                              OK
                            </span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
