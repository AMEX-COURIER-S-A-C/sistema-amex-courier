'use client';

import React, { useCallback, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardPaste,
  Copy,
  FileSpreadsheet,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { toast } from '@/lib/toast';
import { exportToExcel } from '@/lib/excelExport';
import { getLimaDateString } from '@/lib/utils/limaDate';
import {
  buildComparisonExcelRows,
  buildThreeColumnTsv,
  compareWrLists,
  DEFAULT_COMPARISON_OPTIONS,
  type ComparisonMode,
  type ComparisonResultFilter,
  type ParsedListResult,
} from '../utils/wrComparator';

const SAMPLE_COL1 = `WR000512739
WR000512740
WR000512741
WR000522598
WR000522599
WR000512739`;

const SAMPLE_COL2 = `512740
WR000512741 / WR000522598
WR000523555
523556
WR000523555`;

async function copyText(text: string): Promise<boolean> {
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

interface DiagnosticsBadgeProps {
  parsed: ParsedListResult;
  expanded: boolean;
  onToggle: () => void;
}

function ColumnDiagnostics({ parsed, expanded, onToggle }: DiagnosticsBadgeProps) {
  const hasDups = parsed.duplicates.length > 0;
  const hasIgnored = parsed.ignoredLines.length > 0;
  if (!hasDups && !hasIgnored) return null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <button
        type="button"
        onClick={onToggle}
        className="herramientas-diag-toggle"
      >
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <AlertTriangle size={13} />
          {hasDups && (
            <span>
              {parsed.duplicateOccurrences} duplicado(s) ({parsed.duplicates.length} código(s))
            </span>
          )}
          {hasDups && hasIgnored && <span>·</span>}
          {hasIgnored && <span>{parsed.ignoredLines.length} línea(s) sin WR</span>}
        </span>
        {expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
      </button>

      {expanded && (
        <div className="herramientas-diag-body">
          {hasDups && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
              <strong style={{ fontSize: 11.5 }}>Duplicados detectados:</strong>
              <div style={{ fontFamily: 'ui-monospace, SFMono-Regular, monospace', fontSize: 11.5 }}>
                {parsed.duplicates.map((d) => `${d.value} (×${d.count})`).join(', ')}
              </div>
            </div>
          )}
          {hasIgnored && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 3, marginTop: hasDups ? 6 : 0 }}>
              <strong style={{ fontSize: 11.5 }}>Ignorados (no cumplen formato WR):</strong>
              <div style={{ fontFamily: 'ui-monospace, SFMono-Regular, monospace', fontSize: 11.5 }}>
                {parsed.ignoredLines.slice(0, 12).join(', ')}
                {parsed.ignoredLines.length > 12 ? ` … (+${parsed.ignoredLines.length - 12})` : ''}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default function WrComparatorTool() {
  const [labelCol1, setLabelCol1] = useState('Lista 1 (Referencia)');
  const [labelCol2, setLabelCol2] = useState('Lista 2 (Comparación)');
  const [rawCol1, setRawCol1] = useState('');
  const [rawCol2, setRawCol2] = useState('');

  const [mode, setMode] = useState<ComparisonMode>(DEFAULT_COMPARISON_OPTIONS.mode);
  const [autocompleteShortWr, setAutocompleteShortWr] = useState(
    DEFAULT_COMPARISON_OPTIONS.autocompleteShortWr
  );
  const [ignoreCase, setIgnoreCase] = useState(DEFAULT_COMPARISON_OPTIONS.ignoreCase);
  const [resultFilter, setResultFilter] = useState<ComparisonResultFilter>('only-col2');

  const [showDiag1, setShowDiag1] = useState(false);
  const [showDiag2, setShowDiag2] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const result = useMemo(
    () => compareWrLists(rawCol1, rawCol2, { mode, autocompleteShortWr, ignoreCase }),
    [rawCol1, rawCol2, mode, autocompleteShortWr, ignoreCase]
  );

  const hasInput = rawCol1.trim().length > 0 || rawCol2.trim().length > 0;

  const activeResultItems = useMemo(() => {
    switch (resultFilter) {
      case 'only-col2':
        return result.onlyInCol2;
      case 'only-col1':
        return result.onlyInCol1;
      case 'in-both':
        return result.inBoth;
      case 'both-sides':
        return result.onlyInCol2;
    }
  }, [result, resultFilter]);

  const markCopied = useCallback((key: string) => {
    setCopiedKey(key);
    window.setTimeout(() => {
      setCopiedKey((prev) => (prev === key ? null : prev));
    }, 1800);
  }, []);

  const handlePasteInto = useCallback(async (target: 'col1' | 'col2') => {
    try {
      const text = await navigator.clipboard.readText();
      if (!text) {
        toast.info('El portapapeles está vacío.');
        return;
      }
      if (target === 'col1') setRawCol1(text);
      else setRawCol2(text);
      toast.success(`Lista pegada en ${target === 'col1' ? 'Columna 1' : 'Columna 2'}.`);
    } catch {
      toast.error('No se pudo leer el portapapeles. Usa Ctrl+V dentro del cuadro.');
    }
  }, []);

  const handleSwapColumns = useCallback(() => {
    setRawCol1(rawCol2);
    setRawCol2(rawCol1);
    setLabelCol1(labelCol2);
    setLabelCol2(labelCol1);
    toast.info('Se intercambiaron Columna 1 y Columna 2.');
  }, [rawCol1, rawCol2, labelCol1, labelCol2]);

  const handleLoadSample = useCallback(() => {
    setLabelCol1('Sistema');
    setLabelCol2('Físico CS');
    setRawCol1(SAMPLE_COL1);
    setRawCol2(SAMPLE_COL2);
    setResultFilter('only-col2');
    toast.success('Ejemplo cargado para probar el comparador.');
  }, []);

  const handleClearAll = useCallback(() => {
    setRawCol1('');
    setRawCol2('');
    setShowDiag1(false);
    setShowDiag2(false);
  }, []);

  const handleCopyList = useCallback(
    async (items: string[], key: string, emptyMsg: string) => {
      if (items.length === 0) {
        toast.info(emptyMsg);
        return;
      }
      const ok = await copyText(items.join('\n'));
      if (ok) {
        markCopied(key);
        toast.success(`Copiados ${items.length} código(s).`);
      } else {
        toast.error('No se pudo copiar al portapapeles.');
      }
    },
    [markCopied]
  );

  const handleCopyBothSides = useCallback(async () => {
    if (result.onlyInCol2.length === 0 && result.onlyInCol1.length === 0) {
      toast.info('No hay diferencias para copiar.');
      return;
    }
    const l1 = labelCol1.trim() || 'Lista 1';
    const l2 = labelCol2.trim() || 'Lista 2';
    const blocks: string[] = [];
    if (result.onlyInCol2.length > 0) {
      blocks.push(`=== EN ${l2.toUpperCase()} PERO NO EN ${l1.toUpperCase()} (${result.onlyInCol2.length}) ===`);
      blocks.push(result.onlyInCol2.join('\n'));
    }
    if (result.onlyInCol1.length > 0) {
      blocks.push(`=== EN ${l1.toUpperCase()} PERO NO EN ${l2.toUpperCase()} (${result.onlyInCol1.length}) ===`);
      blocks.push(result.onlyInCol1.join('\n'));
    }
    const ok = await copyText(blocks.join('\n'));
    if (ok) {
      markCopied('result');
      toast.success('Diferencias de ambos lados copiadas.');
    } else {
      toast.error('No se pudo copiar al portapapeles.');
    }
  }, [result, labelCol1, labelCol2, markCopied]);

  const handleCopyThreeColumns = useCallback(async () => {
    if (!hasInput) {
      toast.info('Pega datos en al menos una columna primero.');
      return;
    }
    const tsv = buildThreeColumnTsv(result, labelCol1, labelCol2, resultFilter);
    const ok = await copyText(tsv);
    if (ok) {
      markCopied('tsv');
      toast.success('Tabla copiada (lista para pegar en Excel).');
    } else {
      toast.error('No se pudo copiar la tabla.');
    }
  }, [hasInput, result, labelCol1, labelCol2, resultFilter, markCopied]);

  const handleExportExcel = useCallback(() => {
    const rows = buildComparisonExcelRows(result, labelCol1, labelCol2);
    if (rows.length === 0) {
      toast.info('No hay datos para exportar.');
      return;
    }
    const filename = `Comparacion_WRs_${getLimaDateString()}.xlsx`;
    exportToExcel(filename, 'Comparacion WRs', rows);
    toast.success(`Exportando ${filename}…`);
  }, [result, labelCol1, labelCol2]);

  const l1Short = labelCol1.trim() || 'Lista 1';
  const l2Short = labelCol2.trim() || 'Lista 2';

  const resultSubtitle =
    resultFilter === 'only-col2'
      ? `En "${l2Short}" pero NO en "${l1Short}"`
      : resultFilter === 'only-col1'
        ? `En "${l1Short}" pero NO en "${l2Short}"`
        : resultFilter === 'in-both'
          ? `Presentes en "${l1Short}" y "${l2Short}"`
          : `Diferencias en ambos lados`;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* Barra superior de opciones y utilidades */}
      <section className="herramientas-card" style={{ gap: 10 }}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 10,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <div className="amex-segmented" role="group" aria-label="Modo de lectura">
              <button
                type="button"
                className={`amex-segmented-btn ${mode === 'wr-smart' ? 'is-active' : ''}`}
                onClick={() => setMode('wr-smart')}
              >
                WRs inteligente
              </button>
              <button
                type="button"
                className={`amex-segmented-btn ${mode === 'exact' ? 'is-active' : ''}`}
                onClick={() => setMode('exact')}
              >
                Texto exacto
              </button>
            </div>

            {mode === 'wr-smart' ? (
              <label
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  fontSize: 12.5,
                  cursor: 'pointer',
                  userSelect: 'none',
                }}
              >
                <input
                  type="checkbox"
                  checked={autocompleteShortWr}
                  onChange={(e) => setAutocompleteShortWr(e.target.checked)}
                />
                <span>Autocompletar cortos (512739 → WR000512739)</span>
              </label>
            ) : (
              <label
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  fontSize: 12.5,
                  cursor: 'pointer',
                  userSelect: 'none',
                }}
              >
                <input
                  type="checkbox"
                  checked={ignoreCase}
                  onChange={(e) => setIgnoreCase(e.target.checked)}
                />
                <span>Ignorar mayúsculas/minúsculas</span>
              </label>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={handleSwapColumns}
              className="amex-btn amex-btn-secondary"
              style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12 }}
              title="Intercambiar contenido y títulos entre Columna 1 y Columna 2"
            >
              <ArrowLeftRight size={14} />
              <span>Intercambiar Col 1 ↔ Col 2</span>
            </button>
            <button
              type="button"
              onClick={handleLoadSample}
              className="amex-btn amex-btn-secondary"
              style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12 }}
            >
              <Sparkles size={14} />
              <span>Ejemplo</span>
            </button>
            <button
              type="button"
              onClick={handleClearAll}
              className="amex-btn amex-btn-secondary"
              style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12 }}
              disabled={!hasInput}
            >
              <Trash2 size={14} />
              <span>Limpiar todo</span>
            </button>
          </div>
        </div>

        {/* Resumen KPI clickable */}
        <div className="herramientas-kpi-row">
          <span className="herramientas-kpi">
            <span>{l1Short}:</span>
            <strong className="amex-mono">{result.col1.uniqueItems.length}</strong>
          </span>
          <span className="herramientas-kpi">
            <span>{l2Short}:</span>
            <strong className="amex-mono">{result.col2.uniqueItems.length}</strong>
          </span>
          <button
            type="button"
            onClick={() => setResultFilter('only-col2')}
            className={`herramientas-kpi herramientas-kpi--clickable ${
              resultFilter === 'only-col2' ? 'is-active' : ''
            }`}
          >
            <span>Solo en Col 2:</span>
            <strong className="amex-mono">{result.onlyInCol2.length}</strong>
          </button>
          <button
            type="button"
            onClick={() => setResultFilter('only-col1')}
            className={`herramientas-kpi herramientas-kpi--clickable ${
              resultFilter === 'only-col1' ? 'is-active' : ''
            }`}
          >
            <span>Solo en Col 1:</span>
            <strong className="amex-mono">{result.onlyInCol1.length}</strong>
          </button>
          <button
            type="button"
            onClick={() => setResultFilter('in-both')}
            className={`herramientas-kpi herramientas-kpi--clickable ${
              resultFilter === 'in-both' ? 'is-active is-match' : ''
            }`}
          >
            <span>Coinciden:</span>
            <strong className="amex-mono">{result.inBoth.length}</strong>
          </button>
        </div>
      </section>

      {/* Grid principal de 3 columnas */}
      <div className="herramientas-compare-grid">
        {/* COLUMNA 1: REFERENCIA */}
        <section className="herramientas-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flex: 1, minWidth: 0 }}>
              <span className="amex-status-tag amex-mono" style={{ fontSize: 10.5, flexShrink: 0 }}>
                1
              </span>
              <input
                type="text"
                value={labelCol1}
                onChange={(e) => setLabelCol1(e.target.value)}
                aria-label="Título de la Columna 1"
                placeholder="Lista 1 (Referencia)"
                className="herramientas-compare-title-input"
              />
            </div>
            <div style={{ display: 'flex', gap: 4, flexShrink: 0 }}>
              <button
                type="button"
                onClick={() => void handlePasteInto('col1')}
                className="amex-btn amex-btn-secondary"
                style={{ padding: '4px 8px', fontSize: 11.5, display: 'inline-flex', alignItems: 'center', gap: 4 }}
                title="Pegar desde el portapapeles"
              >
                <ClipboardPaste size={13} />
                <span>Pegar</span>
              </button>
              <button
                type="button"
                onClick={() => setRawCol1('')}
                className="amex-btn amex-btn-secondary"
                style={{ padding: '4px 8px', fontSize: 11.5 }}
                disabled={!rawCol1}
                title="Limpiar Columna 1"
              >
                <Trash2 size={13} />
              </button>
            </div>
          </div>

          <textarea
            className="herramientas-textarea"
            value={rawCol1}
            onChange={(e) => setRawCol1(e.target.value)}
            placeholder={
              mode === 'wr-smart'
                ? 'Pega aquí los WRs base o de referencia…\nEjemplo:\nWR000512739\nWR000512740'
                : 'Pega aquí los textos o trackings base (uno por línea)…'
            }
            spellCheck={false}
          />

          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              fontSize: 12,
              color: 'var(--amex-ink-muted, #64748b)',
              flexWrap: 'wrap',
              gap: 6,
            }}
          >
            <span>
              <strong className="amex-mono">{result.col1.uniqueItems.length}</strong> únicos ·{' '}
              <span className="amex-mono">{result.col1.rawCount}</span> detectados
            </span>
          </div>

          <ColumnDiagnostics
            parsed={result.col1}
            expanded={showDiag1}
            onToggle={() => setShowDiag1((v) => !v)}
          />
        </section>

        {/* COLUMNA 2: COMPARACIÓN */}
        <section className="herramientas-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flex: 1, minWidth: 0 }}>
              <span className="amex-status-tag amex-mono" style={{ fontSize: 10.5, flexShrink: 0 }}>
                2
              </span>
              <input
                type="text"
                value={labelCol2}
                onChange={(e) => setLabelCol2(e.target.value)}
                aria-label="Título de la Columna 2"
                placeholder="Lista 2 (Comparación)"
                className="herramientas-compare-title-input"
              />
            </div>
            <div style={{ display: 'flex', gap: 4, flexShrink: 0 }}>
              <button
                type="button"
                onClick={() => void handlePasteInto('col2')}
                className="amex-btn amex-btn-secondary"
                style={{ padding: '4px 8px', fontSize: 11.5, display: 'inline-flex', alignItems: 'center', gap: 4 }}
                title="Pegar desde el portapapeles"
              >
                <ClipboardPaste size={13} />
                <span>Pegar</span>
              </button>
              <button
                type="button"
                onClick={() => setRawCol2('')}
                className="amex-btn amex-btn-secondary"
                style={{ padding: '4px 8px', fontSize: 11.5 }}
                disabled={!rawCol2}
                title="Limpiar Columna 2"
              >
                <Trash2 size={13} />
              </button>
            </div>
          </div>

          <textarea
            className="herramientas-textarea"
            value={rawCol2}
            onChange={(e) => setRawCol2(e.target.value)}
            placeholder={
              mode === 'wr-smart'
                ? 'Pega aquí los WRs a comparar contra la Columna 1…\nEjemplo:\nWR000512740\nWR000523555'
                : 'Pega aquí los textos o trackings a comparar (uno por línea)…'
            }
            spellCheck={false}
          />

          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              fontSize: 12,
              color: 'var(--amex-ink-muted, #64748b)',
              flexWrap: 'wrap',
              gap: 6,
            }}
          >
            <span>
              <strong className="amex-mono">{result.col2.uniqueItems.length}</strong> únicos ·{' '}
              <span className="amex-mono">{result.col2.rawCount}</span> detectados
            </span>
          </div>

          <ColumnDiagnostics
            parsed={result.col2}
            expanded={showDiag2}
            onToggle={() => setShowDiag2((v) => !v)}
          />
        </section>

        {/* COLUMNA 3: RESULTADO */}
        <section className="herramientas-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
              <span className="amex-status-tag amex-mono" style={{ fontSize: 10.5, flexShrink: 0 }}>
                3
              </span>
              <strong style={{ fontSize: 13.5, color: 'var(--amex-ink, #0f172a)' }}>
                Resultado
              </strong>
            </div>
            <span className="amex-status-tag amex-mono" style={{ fontSize: 11 }}>
              {resultFilter === 'both-sides'
                ? `${result.onlyInCol2.length + result.onlyInCol1.length} dif.`
                : `${activeResultItems.length} ítem(s)`}
            </span>
          </div>

          <div className="amex-segmented" style={{ width: '100%', flexWrap: 'wrap' }} role="tablist" aria-label="Filtro del resultado">
            {(
              [
                { id: 'only-col2', label: `Solo Col 2 (${result.onlyInCol2.length})` },
                { id: 'only-col1', label: `Solo Col 1 (${result.onlyInCol1.length})` },
                { id: 'in-both', label: `Coinciden (${result.inBoth.length})` },
                { id: 'both-sides', label: 'Ambos lados' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                role="tab"
                aria-selected={resultFilter === opt.id}
                onClick={() => setResultFilter(opt.id)}
                className={`amex-segmented-btn ${resultFilter === opt.id ? 'is-active' : ''}`}
                style={{ fontSize: 11.5, padding: '5px 8px', flex: '1 1 auto', textAlign: 'center' }}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div style={{ fontSize: 11.5, color: 'var(--amex-ink-muted, #64748b)' }}>
            {resultSubtitle}
          </div>

          {resultFilter === 'both-sides' ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, flex: 1 }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12 }}>
                  <strong>
                    En {l2Short} pero NO en {l1Short} ({result.onlyInCol2.length})
                  </strong>
                  <button
                    type="button"
                    onClick={() =>
                      void handleCopyList(
                        result.onlyInCol2,
                        'only2-sub',
                        `Todos los de ${l2Short} ya están en ${l1Short}.`
                      )
                    }
                    className="amex-btn amex-btn-secondary"
                    style={{ padding: '2px 7px', fontSize: 11, display: 'inline-flex', alignItems: 'center', gap: 4 }}
                  >
                    {copiedKey === 'only2-sub' ? <Check size={12} /> : <Copy size={12} />}
                    <span>Copiar</span>
                  </button>
                </div>
                <textarea
                  className="herramientas-textarea herramientas-textarea--output herramientas-textarea--half"
                  readOnly
                  value={result.onlyInCol2.join('\n')}
                  placeholder="Sin diferencias en este lado."
                  spellCheck={false}
                />
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12 }}>
                  <strong>
                    En {l1Short} pero NO en {l2Short} ({result.onlyInCol1.length})
                  </strong>
                  <button
                    type="button"
                    onClick={() =>
                      void handleCopyList(
                        result.onlyInCol1,
                        'only1-sub',
                        `Todos los de ${l1Short} ya están en ${l2Short}.`
                      )
                    }
                    className="amex-btn amex-btn-secondary"
                    style={{ padding: '2px 7px', fontSize: 11, display: 'inline-flex', alignItems: 'center', gap: 4 }}
                  >
                    {copiedKey === 'only1-sub' ? <Check size={12} /> : <Copy size={12} />}
                    <span>Copiar</span>
                  </button>
                </div>
                <textarea
                  className="herramientas-textarea herramientas-textarea--output herramientas-textarea--half"
                  readOnly
                  value={result.onlyInCol1.join('\n')}
                  placeholder="Sin diferencias en este lado."
                  spellCheck={false}
                />
              </div>
            </div>
          ) : (
            <textarea
              className="herramientas-textarea herramientas-textarea--output"
              readOnly
              value={activeResultItems.join('\n')}
              placeholder={
                hasInput
                  ? 'Sin resultados para este filtro.'
                  : 'Aquí aparecerá el resultado automáticamente al pegar en las Columnas 1 y 2.'
              }
              spellCheck={false}
            />
          )}

          {hasInput &&
            result.onlyInCol2.length === 0 &&
            result.onlyInCol1.length === 0 &&
            result.col1.uniqueItems.length > 0 && (
              <div className="herramientas-compare-ok">
                <CheckCircle2 size={14} />
                <span>Ambas columnas coinciden 100% (sin diferencias).</span>
              </div>
            )}

          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() =>
                resultFilter === 'both-sides'
                  ? void handleCopyBothSides()
                  : void handleCopyList(
                      activeResultItems,
                      'result',
                      'No hay códigos en el resultado para copiar.'
                    )
              }
              className="amex-btn amex-btn-primary"
              style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, flex: '1 1 auto', justifyContent: 'center' }}
            >
              {copiedKey === 'result' ? <Check size={14} /> : <Copy size={14} />}
              <span>Copiar resultado</span>
            </button>
            <button
              type="button"
              onClick={() => void handleCopyThreeColumns()}
              className="amex-btn amex-btn-secondary"
              style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12 }}
              disabled={!hasInput}
            >
              {copiedKey === 'tsv' ? <Check size={14} /> : <Copy size={14} />}
              <span>Copiar 3 cols (Excel)</span>
            </button>
            <button
              type="button"
              onClick={handleExportExcel}
              className="amex-btn amex-btn-secondary"
              style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12 }}
              disabled={!hasInput}
            >
              <FileSpreadsheet size={14} />
              <span>.xlsx</span>
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
