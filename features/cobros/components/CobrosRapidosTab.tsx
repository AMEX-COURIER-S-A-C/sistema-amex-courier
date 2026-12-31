'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ClipboardCopy,
  Download,
  Eraser,
  FileSpreadsheet,
  Image as ImageIcon,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Users,
  Zap,
} from 'lucide-react';
import type { FilaResultadoCobro } from '@/app/api/cobros/cruzar-planilla/route';
import type { FuenteTibOpcion } from '@/app/api/cobros/ultimo-enviado/route';
import type { PortalCuentasApiResponse } from '@/app/api/cobros/portal-cuentas/route';
import { createPortalCuentaIndex, type PortalCuentaRule } from '../services/portal-matching';
import {
  applyClientTarifas,
  applyTarifaPerKg,
  calculateQuickCobroTotals,
  copyQuickCobroForExcel,
  copyQuickCobroImageToClipboard,
  downloadQuickCobroPng,
  exportQuickCobroXlsx,
  parseQuickCobroWrs,
  renderQuickCobroCanvas,
  sortAndGroupQuickCobroRows,
  type QuickCobroRow,
} from '../utils/cobrosRapidosUtils';
import { toast } from '@/lib/toast';
import { confirmDialog } from '@/lib/dialog';

const DRAFT_STORAGE_KEY = 'amex_cobros_rapidos_draft_v1';

interface CobrosRapidosDraft {
  rawInput: string;
  rows: QuickCobroRow[];
  tarifaGlobal: string;
  groupByPortal: boolean;
  tituloImagen: string;
}

export interface CobrosRapidosTabProps {
  getTarifaCliente?: (clienteNombre: string) => { tarifa: number; personalizada: boolean };
}

function readDraft(): CobrosRapidosDraft | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(DRAFT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CobrosRapidosDraft>;
    return {
      rawInput: typeof parsed.rawInput === 'string' ? parsed.rawInput : '',
      rows: Array.isArray(parsed.rows) ? parsed.rows : [],
      tarifaGlobal: typeof parsed.tarifaGlobal === 'string' ? parsed.tarifaGlobal : '',
      groupByPortal: parsed.groupByPortal !== false,
      tituloImagen: typeof parsed.tituloImagen === 'string' ? parsed.tituloImagen : '',
    };
  } catch {
    return null;
  }
}

export default function CobrosRapidosTab({ getTarifaCliente }: CobrosRapidosTabProps) {
  const [rawInput, setRawInput] = useState('');
  const [rows, setRows] = useState<QuickCobroRow[]>([]);
  const [tarifaGlobal, setTarifaGlobal] = useState('');
  const [groupByPortal, setGroupByPortal] = useState(true);
  const [tituloImagen, setTituloImagen] = useState('');
  const [draftHydrated, setDraftHydrated] = useState(false);

  const [fuentes, setFuentes] = useState<FuenteTibOpcion[]>([]);
  const [selectedEnviadoKey, setSelectedEnviadoKey] = useState('vps-activo');
  const [vpsOnline, setVpsOnline] = useState<boolean | null>(null);
  const [portalRules, setPortalRules] = useState<PortalCuentaRule[]>([]);
  const [lastSourceUsed, setLastSourceUsed] = useState<'vps' | 'r2' | null>(null);
  const [lastDurationMs, setLastDurationMs] = useState<number | null>(null);

  const [isCrossing, setIsCrossing] = useState(false);
  const [isExportingXlsx, setIsExportingXlsx] = useState(false);
  const [isCopyingImage, setIsCopyingImage] = useState(false);
  const [isCopyingExcel, setIsCopyingExcel] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Hidratar borrador guardado
  useEffect(() => {
    const draft = readDraft();
    if (draft) {
      setRawInput(draft.rawInput);
      setRows(draft.rows);
      setTarifaGlobal(draft.tarifaGlobal);
      setGroupByPortal(draft.groupByPortal);
      setTituloImagen(draft.tituloImagen);
    }
    setDraftHydrated(true);
  }, []);

  // Auto-guardar borrador en localStorage
  useEffect(() => {
    if (!draftHydrated || typeof window === 'undefined') return;
    try {
      const payload: CobrosRapidosDraft = {
        rawInput,
        rows,
        tarifaGlobal,
        groupByPortal,
        tituloImagen,
      };
      window.localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // ignorar cuota llena
    }
  }, [draftHydrated, rawInput, rows, tarifaGlobal, groupByPortal, tituloImagen]);

  // Cargar fuentes TIB (VPS RAM + R2) y cuentas Portal
  const loadSources = useCallback(async () => {
    try {
      const [fuentesRes, portalRes] = await Promise.all([
        fetch('/api/cobros/ultimo-enviado', { cache: 'no-store' }),
        fetch('/api/cobros/portal-cuentas', { cache: 'no-store' }),
      ]);

      if (fuentesRes.ok) {
        const fData = (await fuentesRes.json()) as {
          vpsOnline?: boolean;
          fuentes?: FuenteTibOpcion[];
          ultimo?: FuenteTibOpcion | null;
        };
        const isOnline = Boolean(fData.vpsOnline);
        setVpsOnline(isOnline);
        const list = Array.isArray(fData.fuentes) ? fData.fuentes : [];
        setFuentes(list);
        if (!isOnline && fData.ultimo?.enviado_key) {
          setSelectedEnviadoKey(fData.ultimo.enviado_key);
        }
      }

      if (portalRes.ok) {
        const pData = (await portalRes.json()) as PortalCuentasApiResponse;
        if (Array.isArray(pData.cuentas)) {
          setPortalRules(pData.cuentas);
        }
      }
    } catch {
      setVpsOnline(false);
    }
  }, []);

  useEffect(() => {
    void loadSources();
  }, [loadSources]);

  const portalIndex = useMemo(() => createPortalCuentaIndex(portalRules), [portalRules]);
  const parsedInput = useMemo(() => parseQuickCobroWrs(rawInput), [rawInput]);

  // Filas ordenadas y agrupadas por cliente/Portal (1 fila por WR)
  const visibleRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (r) =>
        (r.wr || '').toLowerCase().includes(q) ||
        (r.consignatario || '').toLowerCase().includes(q) ||
        (r.tracking || '').toLowerCase().includes(q)
    );
  }, [rows, searchQuery]);

  const totals = useMemo(() => calculateQuickCobroTotals(visibleRows), [visibleRows]);

  // Vista previa en vivo de la imagen exacta de WhatsApp (con debounce suave de 150ms)
  const [previewDataUrl, setPreviewDataUrl] = useState<string>('');
  useEffect(() => {
    if (visibleRows.length === 0) {
      const clearTimer = setTimeout(() => setPreviewDataUrl(''), 0);
      return () => clearTimeout(clearTimer);
    }

    const timer = setTimeout(() => {
      const canvas = renderQuickCobroCanvas(visibleRows, {
        title: tituloImagen.trim() || undefined,
      });
      if (canvas) {
        setPreviewDataUrl(canvas.toDataURL('image/png'));
      }
    }, 150);

    return () => clearTimeout(timer);
  }, [visibleRows, tituloImagen]);

  const handleToggleGroupByPortal = () => {
    const next = !groupByPortal;
    setGroupByPortal(next);
    setRows((prev) => sortAndGroupQuickCobroRows(prev, next));
  };

  const handleCruzarConTib = async () => {
    if (parsedInput.wrs.length === 0) {
      setErrorMsg('Pega al menos un código WR (ej. WR000453115 o 453115) para cruzar con TIB.');
      return;
    }

    setErrorMsg(null);
    setIsCrossing(true);

    try {
      const res = await fetch('/api/cobros/cruzar-planilla', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          wrs: parsedInput.wrs,
          fuente: 'sent',
          enviado_key: selectedEnviadoKey || 'vps-activo',
        }),
      });

      const data = (await res.json()) as {
        error?: string;
        vps_procesado?: boolean;
        duracion_ms?: number;
        filas?: FilaResultadoCobro[];
      };

      if (!res.ok || !Array.isArray(data.filas)) {
        throw new Error(data.error || 'No se pudo cruzar los WRs contra TIB.');
      }

      const usedVps = Boolean(data.vps_procesado);
      setLastSourceUsed(usedVps ? 'vps' : 'r2');
      setLastDurationMs(typeof data.duracion_ms === 'number' ? data.duracion_ms : null);

      // Conservar precios manuales previos si el mismo WR ya estaba editado
      const prevByWr = new Map<string, QuickCobroRow>();
      for (const r of rows) {
        if (r.wr) prevByWr.set(r.wr.trim().toUpperCase(), r);
      }

      const built: QuickCobroRow[] = data.filas.map((f, idx) => {
        const wrCode = (f.wrs?.[0] || f.wr || '').trim().toUpperCase();
        const prev = prevByWr.get(wrCode);
        const rawTibClient = String(f.consignatarioTib || f.cliente || '').trim();
        const portalMatch = rawTibClient ? portalIndex.resolve(rawTibClient) : null;
        const cuentaPortal = portalMatch?.nombreCuenta;
        const pesoNum = typeof f.pesoTotal === 'number' && Number.isFinite(f.pesoTotal) ? f.pesoTotal : null;
        const efectivo = groupByPortal && cuentaPortal ? cuentaPortal : rawTibClient;

        return {
          id: `${wrCode || 'row'}-${idx}-${Date.now()}`,
          wr: wrCode,
          consignatario: efectivo || prev?.consignatario || '',
          consignatarioTib: rawTibClient || prev?.consignatarioTib || '',
          cuentaPortal,
          peso: pesoNum ?? prev?.peso ?? null,
          precio: prev?.precio ?? null,
          tarifaAplicada: prev?.tarifaAplicada,
          tracking: f.tracking || prev?.tracking || '',
          tipo: f.tipo || prev?.tipo || '',
          encontrado: Boolean(f.encontrado),
        };
      });

      const sorted = sortAndGroupQuickCobroRows(built, groupByPortal);
      const parsedRate = Number(tarifaGlobal);
      const finalRows =
        parsedRate > 0 && Number.isFinite(parsedRate)
          ? applyTarifaPerKg(sorted, parsedRate, { onlyMissing: true })
          : sorted;

      setRows(finalRows);

      const t = calculateQuickCobroTotals(finalRows);
      if (t.noEncontrados > 0) {
        toast.warning(
          `Cruce completado (${usedVps ? 'VPS RAM' : 'Respaldo R2'})`,
          `${t.encontrados} encontrados y ${t.noEncontrados} sin coincidencia (puedes editarlos manualmente).`
        );
      } else {
        toast.success(
          `Cruce completado (${usedVps ? 'VPS RAM' : 'Respaldo R2'})`,
          `${t.encontrados} WRs cargados (${t.pesoTotal.toFixed(2)} kg).`
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Error cruzando WRs contra TIB.';
      setErrorMsg(msg);
      toast.error('Error al cruzar', msg);
    } finally {
      setIsCrossing(false);
    }
  };

  const handleUpdateCell = (
    id: string,
    field: 'consignatario' | 'peso' | 'precio' | 'wr' | 'tracking',
    rawValue: string
  ) => {
    setRows((prev) =>
      prev.map((r) => {
        if (r.id !== id) return r;
        if (field === 'peso') {
          const clean = rawValue.replace(',', '.').trim();
          const num = clean === '' ? null : Number(clean);
          return { ...r, peso: num !== null && Number.isFinite(num) ? num : null };
        }
        if (field === 'precio') {
          const clean = rawValue.replace(',', '.').trim();
          const num = clean === '' ? null : Number(clean);
          return { ...r, precio: num !== null && Number.isFinite(num) ? num : null };
        }
        if (field === 'consignatario') {
          return { ...r, consignatario: rawValue, consignatarioTib: r.consignatarioTib || rawValue };
        }
        if (field === 'wr') {
          return { ...r, wr: rawValue.toUpperCase() };
        }
        return { ...r, tracking: rawValue.toUpperCase() };
      })
    );
  };

  const handleAddManualRow = () => {
    const newRow: QuickCobroRow = {
      id: `manual-${Date.now()}`,
      wr: '',
      consignatario: '',
      consignatarioTib: '',
      peso: null,
      precio: null,
      tracking: '',
      tipo: 'CAJA',
      encontrado: false,
    };
    setRows((prev) => [...prev, newRow]);
  };

  const handleDeleteRow = (id: string) => {
    setRows((prev) => prev.filter((r) => r.id !== id));
  };

  const handleApplyGlobalTarifa = () => {
    const rate = Number(tarifaGlobal.replace(',', '.'));
    if (!Number.isFinite(rate) || rate <= 0) {
      setErrorMsg('Ingresa una tarifa $/kg válida mayor a 0 (ej. 6.50).');
      return;
    }
    setErrorMsg(null);
    setRows((prev) => applyTarifaPerKg(prev, rate, { onlyMissing: false }));
    toast.success('Tarifa aplicada', `Se calculó PRECIO $ usando $ ${rate.toFixed(2)} / kg.`);
  };

  const handleApplyClientTarifas = () => {
    if (!getTarifaCliente) return;
    setErrorMsg(null);
    setRows((prev) => applyClientTarifas(prev, getTarifaCliente));
    toast.success('Tarifas de clientes aplicadas', 'Se calcularon los precios según la tarifa de cada cliente.');
  };

  const handleCopyExcel = async () => {
    if (visibleRows.length === 0) return;
    setIsCopyingExcel(true);
    try {
      await copyQuickCobroForExcel(visibleRows);
      toast.success('Copiado para Excel', 'Pega en Excel o Google Sheets con Ctrl+V (5 columnas + TOTAL).');
    } catch (err) {
      toast.error('No se pudo copiar', err instanceof Error ? err.message : 'Error de portapapeles.');
    } finally {
      setIsCopyingExcel(false);
    }
  };

  const handleCopyImage = async () => {
    if (visibleRows.length === 0) return;
    setIsCopyingImage(true);
    try {
      await copyQuickCobroImageToClipboard(visibleRows, {
        title: tituloImagen.trim() || undefined,
      });
      toast.success('Imagen copiada (Ultra-HD)', 'Pégala directo en WhatsApp con Ctrl+V.');
    } catch (err) {
      toast.error('No se pudo copiar la imagen', err instanceof Error ? err.message : 'Usa Descargar PNG.');
    } finally {
      setIsCopyingImage(false);
    }
  };

  const handleDownloadPng = () => {
    if (visibleRows.length === 0) return;
    downloadQuickCobroPng(visibleRows, {
      title: tituloImagen.trim() || undefined,
    });
    toast.success('PNG descargado', 'Imagen Ultra-HD lista para enviar por WhatsApp.');
  };

  const handleDownloadXlsx = async () => {
    if (visibleRows.length === 0) return;
    setIsExportingXlsx(true);
    try {
      await exportQuickCobroXlsx(visibleRows);
      toast.success('Excel descargado', 'Archivo .xlsx generado con fórmulas SUM reales.');
    } catch (err) {
      toast.error('Error exportando Excel', err instanceof Error ? err.message : 'Intenta nuevamente.');
    } finally {
      setIsExportingXlsx(false);
    }
  };

  const handleClearAll = async () => {
    if (rows.length > 0) {
      const ok = await confirmDialog({
        title: 'Limpiar Cobro Rápido',
        message: 'Se borrará el borrador actual (WRs pegados y precios editados). ¿Continuar?',
        confirmText: 'Sí, limpiar',
        variant: 'warning',
      });
      if (!ok) return;
    }
    setRawInput('');
    setRows([]);
    setSearchQuery('');
    setErrorMsg(null);
    setLastSourceUsed(null);
    setLastDurationMs(null);
  };

  return (
    <div className="cobros-rapidos-layout">
      {/* Columna izquierda: entrada de WRs, tarifas y tabla editable */}
      <div className="cobros-rapidos-editor">
      {/* Panel 1: Entrada de WRs y cruce en vivo con VPS RAM -> R2 */}
      <section
        style={{
          background: 'var(--amex-surface)',
          border: '1px solid var(--amex-border)',
          borderRadius: 12,
          padding: 16,
          display: 'flex',
          flexDirection: 'column',
          gap: 12,
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 10,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <Zap size={16} style={{ color: 'var(--amex-brand)' }} />
            <h2 style={{ margin: 0, fontSize: 14, fontWeight: 800, color: 'var(--amex-ink)' }}>
              1. Pega los códigos WR para armar el cobro
            </h2>
            <span
              className="amex-status-tag"
              style={{
                fontSize: 10.5,
                background: vpsOnline ? 'var(--amex-ok-bg)' : 'var(--amex-amber-bg)',
                color: vpsOnline ? 'var(--amex-ok)' : 'var(--amex-amber)',
                borderColor: vpsOnline ? 'var(--amex-ok-border)' : 'var(--amex-amber-border)',
              }}
            >
              {vpsOnline === null
                ? 'Verificando TIB...'
                : vpsOnline
                ? 'VPS RAM en vivo (+ respaldo R2)'
                : 'Respaldo R2 activo'}
            </span>
            {lastSourceUsed && (
              <span className="amex-status-tag amex-mono" style={{ fontSize: 10 }}>
                Último cruce: {lastSourceUsed === 'vps' ? 'VPS RAM' : 'R2'}
                {lastDurationMs !== null ? ` · ${lastDurationMs} ms` : ''}
              </span>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button
              type="button"
              className="amex-btn"
              onClick={() => void loadSources()}
              title="Actualizar estado de fuentes TIB"
            >
              <RefreshCw size={13} />
              <span>Fuentes</span>
            </button>
            <button type="button" className="amex-btn" onClick={() => void handleClearAll()}>
              <Eraser size={13} />
              <span>Limpiar</span>
            </button>
          </div>
        </div>

        <textarea
          value={rawInput}
          onChange={(e) => {
            setErrorMsg(null);
            setRawInput(e.target.value);
          }}
          placeholder={'Pega WRs uno por línea, separados por comas o directo desde Excel:\nWR000526902\n525090\n469622, 465623'}
          rows={4}
          className="form-control amex-mono"
          style={{ resize: 'vertical', fontSize: 12.5, lineHeight: 1.5 }}
        />

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 10,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', fontSize: 12, color: 'var(--amex-ink-muted)' }}>
            <span>
              <strong style={{ color: 'var(--amex-ink)' }}>{parsedInput.wrs.length}</strong> WR(s) únicos detectados
            </span>
            {parsedInput.normalizedCount > 0 && (
              <span>· {parsedInput.normalizedCount} autocompletados a WR000...</span>
            )}
            {parsedInput.duplicatesRemoved > 0 && (
              <span>· {parsedInput.duplicatesRemoved} repetidos omitidos</span>
            )}
            {!vpsOnline && fuentes.length > 0 && (
              <select
                value={selectedEnviadoKey}
                onChange={(e) => setSelectedEnviadoKey(e.target.value)}
                className="form-control"
                style={{ width: 'auto', minHeight: 32, padding: '4px 8px', fontSize: 12 }}
              >
                {fuentes.map((f) => (
                  <option key={f.id || f.enviado_key} value={f.enviado_key}>
                    R2: {f.fecha || f.nombre}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" className="amex-btn" onClick={handleAddManualRow}>
              <Plus size={14} />
              <span>Fila manual</span>
            </button>
            <button
              type="button"
              onClick={() => void handleCruzarConTib()}
              disabled={isCrossing || parsedInput.wrs.length === 0}
              className="btn btn-primary"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                fontWeight: 800,
                fontSize: 12.5,
                padding: '8px 16px',
                borderRadius: 8,
              }}
            >
              {isCrossing ? (
                <>
                  <Loader2 size={14} className="animate-spin" /> Cruzando con TIB...
                </>
              ) : (
                <>
                  <Zap size={14} /> Cruzar con TIB ({parsedInput.wrs.length})
                </>
              )}
            </button>
          </div>
        </div>

        {errorMsg && (
          <div
            role="alert"
            style={{
              background: 'var(--amex-danger-bg)',
              border: '1px solid var(--amex-danger-border)',
              color: 'var(--amex-danger)',
              borderRadius: 8,
              padding: '9px 12px',
              fontSize: 12,
              fontWeight: 700,
              display: 'flex',
              alignItems: 'center',
              gap: 8,
            }}
          >
            <AlertCircle size={15} />
            <span>{errorMsg}</span>
          </div>
        )}
      </section>

      {/* Panel 2: Tarifas, agrupación y acciones de salida (Excel / WhatsApp) */}
      <section
        style={{
          background: 'var(--amex-surface)',
          border: '1px solid var(--amex-border)',
          borderRadius: 12,
          padding: 14,
          display: 'flex',
          flexDirection: 'column',
          gap: 12,
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 10,
          }}
        >
          {/* Controles de tarifa y agrupación */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <input
                type="text"
                inputMode="decimal"
                value={tarifaGlobal}
                onChange={(e) => setTarifaGlobal(e.target.value)}
                placeholder="$/kg ej. 6.50"
                className="form-control amex-mono"
                style={{ width: 132, minHeight: 34, padding: '5px 10px', fontSize: 12.5 }}
              />
              <button
                type="button"
                className="amex-btn"
                onClick={handleApplyGlobalTarifa}
                disabled={rows.length === 0}
              >
                Aplicar $/kg
              </button>
            </div>

            {getTarifaCliente && (
              <button
                type="button"
                className="amex-btn"
                onClick={handleApplyClientTarifas}
                disabled={rows.length === 0}
                title="Aplicar tarifa configurada por cada cliente en Cobros"
              >
                Tarifas clientes
              </button>
            )}

            <button
              type="button"
              onClick={handleToggleGroupByPortal}
              className="amex-btn"
              style={{
                background: groupByPortal ? 'var(--amex-brand-subtle)' : 'var(--amex-surface)',
                borderColor: groupByPortal ? 'var(--amex-brand-border)' : 'var(--amex-border-strong)',
                color: groupByPortal ? 'var(--amex-brand)' : 'var(--amex-ink-secondary)',
                fontWeight: groupByPortal ? 800 : 600,
              }}
            >
              <Users size={13} />
              <span>Agrupar por Portal: {groupByPortal ? 'Sí' : 'No'}</span>
            </button>

            <input
              type="text"
              value={tituloImagen}
              onChange={(e) => setTituloImagen(e.target.value)}
              placeholder="Subtítulo imagen (opcional)"
              className="form-control"
              style={{ width: 200, minHeight: 34, padding: '5px 10px', fontSize: 12 }}
            />
          </div>

          {/* Botones de salida: Excel + Imagen WhatsApp */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => void handleCopyExcel()}
              disabled={visibleRows.length === 0 || isCopyingExcel}
              className="amex-btn"
              style={{
                background: 'var(--amex-ok-bg)',
                borderColor: 'var(--amex-ok-border)',
                color: 'var(--amex-ok)',
                fontWeight: 800,
              }}
            >
              {isCopyingExcel ? <Loader2 size={13} className="animate-spin" /> : <ClipboardCopy size={13} />}
              <span>Copiar para Excel</span>
            </button>

            <button
              type="button"
              onClick={() => void handleCopyImage()}
              disabled={visibleRows.length === 0 || isCopyingImage}
              className="btn btn-primary"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                fontWeight: 800,
                fontSize: 12.5,
                padding: '7px 14px',
                borderRadius: 8,
              }}
            >
              {isCopyingImage ? <Loader2 size={13} className="animate-spin" /> : <ImageIcon size={13} />}
              <span>Copiar Imagen WhatsApp</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadPng}
              disabled={visibleRows.length === 0}
              className="amex-btn"
              title="Descargar imagen PNG Ultra-HD"
            >
              <Download size={13} />
              <span>PNG</span>
            </button>

            <button
              type="button"
              onClick={() => void handleDownloadXlsx()}
              disabled={visibleRows.length === 0 || isExportingXlsx}
              className="amex-btn"
              title="Descargar Excel .xlsx con fórmulas SUM"
            >
              {isExportingXlsx ? <Loader2 size={13} className="animate-spin" /> : <FileSpreadsheet size={13} />}
              <span>.xlsx</span>
            </button>
          </div>
        </div>

        {/* Buscador y resumen */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 10,
          }}
        >
          <div style={{ position: 'relative', flex: '1 1 240px', maxWidth: 360 }}>
            <Search
              size={14}
              style={{
                position: 'absolute',
                left: 10,
                top: '50%',
                transform: 'translateY(-50%)',
                color: 'var(--amex-ink-faint)',
              }}
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filtrar por cliente, WR o tracking..."
              className="form-control"
              style={{ paddingLeft: 32, minHeight: 34, fontSize: 12.5 }}
            />
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', fontSize: 12 }}>
            <span style={{ color: 'var(--amex-ink-muted)' }}>
              Bultos: <strong className="amex-mono" style={{ color: 'var(--amex-ink)' }}>{totals.count}</strong>
            </span>
            <span style={{ color: 'var(--amex-ink-muted)' }}>
              Peso: <strong className="amex-mono" style={{ color: 'var(--amex-ink)' }}>{totals.pesoTotal.toFixed(2)} kg</strong>
            </span>
            <span style={{ color: 'var(--amex-ink-muted)' }}>
              Total: <strong className="amex-mono" style={{ color: 'var(--amex-ok)' }}>$ {totals.precioTotal.toFixed(2)}</strong>
            </span>
            {totals.noEncontrados > 0 ? (
              <span
                className="amex-status-tag"
                style={{
                  fontSize: 10.5,
                  background: 'var(--amex-amber-bg)',
                  color: 'var(--amex-amber)',
                  borderColor: 'var(--amex-amber-border)',
                }}
              >
                {totals.noEncontrados} sin match TIB
              </span>
            ) : totals.count > 0 ? (
              <span
                className="amex-status-tag"
                style={{
                  fontSize: 10.5,
                  background: 'var(--amex-ok-bg)',
                  color: 'var(--amex-ok)',
                  borderColor: 'var(--amex-ok-border)',
                }}
              >
                <CheckCircle2 size={11} /> 100% cruzado
              </span>
            ) : null}
          </div>
        </div>
      </section>

      {/* Panel 3: Tabla editable de 5 columnas exactas (+ TOTAL) */}
      <section
        style={{
          background: 'var(--amex-surface)',
          border: '1px solid var(--amex-border)',
          borderRadius: 12,
          overflow: 'hidden',
        }}
      >
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', minWidth: 780, borderCollapse: 'collapse', fontSize: 12.5 }}>
            <thead>
              <tr
                style={{
                  background: 'var(--amex-canvas)',
                  borderBottom: '1.5px solid var(--amex-border)',
                  color: 'var(--amex-ink-secondary)',
                  fontWeight: 800,
                }}
              >
                <th style={{ padding: '10px 12px', textAlign: 'left', minWidth: 220 }}>CONSIGNATARIO</th>
                <th style={{ padding: '10px 10px', textAlign: 'right', width: 110 }}>PESO</th>
                <th style={{ padding: '10px 10px', textAlign: 'right', width: 125 }}>PRECIO $</th>
                <th style={{ padding: '10px 10px', textAlign: 'center', width: 150 }}>wr</th>
                <th style={{ padding: '10px 10px', textAlign: 'center', minWidth: 180 }}>TRACKING</th>
                <th style={{ padding: '10px 8px', width: 46 }}></th>
              </tr>
            </thead>
            <tbody>
              {visibleRows.length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    style={{
                      textAlign: 'center',
                      padding: '44px 16px',
                      color: 'var(--amex-ink-muted)',
                    }}
                  >
                    <Zap size={28} style={{ opacity: 0.4, margin: '0 auto 8px auto', display: 'block' }} />
                    <div style={{ fontWeight: 700, color: 'var(--amex-ink-secondary)' }}>
                      Aún no hay paquetes en la plantilla
                    </div>
                    <div style={{ fontSize: 12, marginTop: 4 }}>
                      Pega tus códigos WR arriba y haz clic en <strong>Cruzar con TIB</strong> para llenar las 5 columnas automáticamente.
                    </div>
                  </td>
                </tr>
              ) : (
                visibleRows.map((row) => (
                  <tr
                    key={row.id}
                    style={{
                      borderBottom: '1px solid var(--amex-border-subtle)',
                      background: !row.encontrado ? 'var(--amex-danger-bg)' : undefined,
                    }}
                  >
                    <td style={{ padding: '6px 10px' }}>
                      <input
                        type="text"
                        value={row.consignatario}
                        onChange={(e) => handleUpdateCell(row.id, 'consignatario', e.target.value)}
                        placeholder={row.encontrado ? '' : 'No encontrado — escribir'}
                        className="form-control"
                        style={{ minHeight: 32, padding: '4px 8px', fontSize: 12.5, fontWeight: 700 }}
                      />
                    </td>
                    <td style={{ padding: '6px 8px' }}>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={row.peso === null ? '' : String(row.peso)}
                        onChange={(e) => handleUpdateCell(row.id, 'peso', e.target.value)}
                        placeholder="0.00"
                        className="form-control amex-mono"
                        style={{ minHeight: 32, padding: '4px 8px', fontSize: 12.5, textAlign: 'right' }}
                      />
                    </td>
                    <td style={{ padding: '6px 8px' }}>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={row.precio === null ? '' : String(row.precio)}
                        onChange={(e) => handleUpdateCell(row.id, 'precio', e.target.value)}
                        placeholder="0.00"
                        className="form-control amex-mono"
                        style={{
                          minHeight: 32,
                          padding: '4px 8px',
                          fontSize: 12.5,
                          textAlign: 'right',
                          fontWeight: 800,
                          color: 'var(--amex-ok)',
                        }}
                      />
                    </td>
                    <td style={{ padding: '6px 8px' }}>
                      <input
                        type="text"
                        value={row.wr}
                        onChange={(e) => handleUpdateCell(row.id, 'wr', e.target.value)}
                        placeholder="WR000..."
                        className="form-control amex-mono"
                        style={{ minHeight: 32, padding: '4px 8px', fontSize: 12, textAlign: 'center', fontWeight: 700 }}
                      />
                    </td>
                    <td style={{ padding: '6px 8px' }}>
                      <input
                        type="text"
                        value={row.tracking}
                        onChange={(e) => handleUpdateCell(row.id, 'tracking', e.target.value)}
                        placeholder="TRACKING"
                        className="form-control amex-mono"
                        style={{ minHeight: 32, padding: '4px 8px', fontSize: 12, textAlign: 'center' }}
                      />
                    </td>
                    <td style={{ padding: '6px 8px', textAlign: 'center' }}>
                      <button
                        type="button"
                        onClick={() => handleDeleteRow(row.id)}
                        title="Quitar fila"
                        aria-label="Quitar fila"
                        style={{
                          background: 'transparent',
                          border: 'none',
                          color: 'var(--amex-ink-muted)',
                          cursor: 'pointer',
                          padding: 6,
                          borderRadius: 6,
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        <Trash2 size={14} />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
            {visibleRows.length > 0 && (
              <tfoot>
                <tr
                  style={{
                    background: 'var(--amex-brand-subtle)',
                    borderTop: '2px solid var(--amex-brand-border)',
                    color: 'var(--amex-brand)',
                    fontWeight: 900,
                  }}
                >
                  <td style={{ padding: '10px 12px' }}>
                    TOTAL ({totals.count} {totals.count === 1 ? 'bulto' : 'bultos'})
                  </td>
                  <td className="amex-mono" style={{ padding: '10px 16px', textAlign: 'right' }}>
                    {totals.pesoTotal.toFixed(2)}
                  </td>
                  <td className="amex-mono" style={{ padding: '10px 16px', textAlign: 'right' }}>
                    $ {totals.precioTotal.toFixed(2)}
                  </td>
                  <td colSpan={3}></td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </section>
      </div>

      {/* Columna derecha fija (sticky): vista previa en vivo de la imagen exacta para WhatsApp */}
      <aside className="cobros-rapidos-preview">
        <section
          style={{
            background: 'var(--amex-surface)',
            border: '1px solid var(--amex-border)',
            borderRadius: 12,
            padding: 14,
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: 8,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <ImageIcon size={16} style={{ color: 'var(--amex-brand)' }} />
              <h2 style={{ margin: 0, fontSize: 13.5, fontWeight: 800, color: 'var(--amex-ink)' }}>
                Vista Previa WhatsApp
              </h2>
              <span className="amex-status-tag amex-mono" style={{ fontSize: 10 }}>
                3x HD
              </span>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <button
                type="button"
                onClick={() => void handleCopyImage()}
                disabled={visibleRows.length === 0 || isCopyingImage}
                className="btn btn-primary"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                  fontWeight: 800,
                  fontSize: 12,
                  padding: '6px 11px',
                  borderRadius: 7,
                }}
              >
                {isCopyingImage ? <Loader2 size={12} className="animate-spin" /> : <ImageIcon size={12} />}
                <span>Copiar</span>
              </button>
              <button
                type="button"
                onClick={handleDownloadPng}
                disabled={visibleRows.length === 0}
                className="amex-btn"
                title="Descargar imagen PNG Ultra-HD"
                style={{ padding: '6px 10px', fontSize: 12 }}
              >
                <Download size={12} />
                <span>PNG</span>
              </button>
            </div>
          </div>

          <div
            style={{
              background: 'var(--amex-canvas)',
              border: '1px solid var(--amex-border)',
              borderRadius: 10,
              padding: 10,
              minHeight: 220,
              maxHeight: 'calc(100vh - 190px)',
              overflowY: 'auto',
              display: 'flex',
              alignItems: visibleRows.length === 0 ? 'center' : 'flex-start',
              justifyContent: 'center',
            }}
          >
            {visibleRows.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '28px 16px', color: 'var(--amex-ink-muted)' }}>
                <ImageIcon size={32} style={{ opacity: 0.35, margin: '0 auto 8px auto', display: 'block' }} />
                <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--amex-ink-secondary)' }}>
                  Vista previa lista
                </div>
                <div style={{ fontSize: 11.5, marginTop: 4, lineHeight: 1.45 }}>
                  Cruza tus WRs a la izquierda y aquí verás en tiempo real la imagen exacta que se enviará por WhatsApp.
                </div>
              </div>
            ) : previewDataUrl ? (
              <img
                src={previewDataUrl}
                alt="Vista previa de imagen de cobro rápido para WhatsApp"
                style={{
                  width: '100%',
                  height: 'auto',
                  display: 'block',
                  borderRadius: 6,
                  boxShadow: '0 4px 16px rgba(15, 23, 42, 0.12)',
                }}
              />
            ) : (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: 24, fontSize: 12, color: 'var(--amex-ink-muted)' }}>
                <Loader2 size={15} className="animate-spin" />
                <span>Generando vista previa...</span>
              </div>
            )}
          </div>
        </section>
      </aside>
    </div>
  );
}
