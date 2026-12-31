'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ClipboardCopy,
  Columns3,
  Combine,
  Copy,
  Download,
  Eraser,
  Eye,
  EyeOff,
  FileSpreadsheet,
  Image as ImageIcon,
  Layers,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Split,
  Trash2,
  Users,
  Zap,
} from 'lucide-react';
import type { FilaResultadoCobro } from '@/app/api/cobros/cruzar-planilla/route';
import type { FuenteTibOpcion } from '@/app/api/cobros/ultimo-enviado/route';
import type { PortalCuentasApiResponse } from '@/app/api/cobros/portal-cuentas/route';
import { createPortalCuentaIndex, type PortalCuentaRule } from '../services/portal-matching';
import {
  DEFAULT_QUICK_COBRO_COLUMNS,
  applyClientTarifas,
  applyTarifaPerKg,
  autoGroupSmallQuickCobroRows,
  calculateQuickCobroTotals,
  copyQuickCobroForExcel,
  copyQuickCobroImageToClipboard,
  countAutoGroupEligibleRows,
  createCustomQuickCobroColumn,
  downloadQuickCobroPng,
  duplicateQuickCobroRow,
  exportQuickCobroXlsx,
  getVisibleQuickCobroColumns,
  groupQuickCobroRowsByClientPreservingOrder,
  loadQuickCobroBrandLogo,
  mergeQuickCobroRows,
  moveQuickCobroRow,
  normalizeQuickCobroColumns,
  parseEditableDecimalInput,
  parseQuickCobroWrs,
  renderQuickCobroCanvas,
  sortAndGroupQuickCobroRows,
  unmergeAllQuickCobroRows,
  unmergeQuickCobroRow,
  updateQuickCobroRowField,
  type QuickCobroColumnConfig,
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
  columns: QuickCobroColumnConfig[];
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
      columns: normalizeQuickCobroColumns(parsed.columns),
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
  const [columns, setColumns] = useState<QuickCobroColumnConfig[]>(() =>
    DEFAULT_QUICK_COBRO_COLUMNS.map((c) => ({ ...c }))
  );
  const [numericDrafts, setNumericDrafts] = useState<Record<string, string>>({});
  const [showOptionsPanel, setShowOptionsPanel] = useState(false);
  const [newColumnName, setNewColumnName] = useState('');
  const [editingHeaderKey, setEditingHeaderKey] = useState<string | null>(null);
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
  const [selectedRowIds, setSelectedRowIds] = useState<string[]>([]);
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
      setColumns(normalizeQuickCobroColumns(draft.columns));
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
        columns,
      };
      window.localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // ignorar cuota llena
    }
  }, [draftHydrated, rawInput, rows, tarifaGlobal, groupByPortal, tituloImagen, columns]);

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
  const visibleColumns = useMemo(() => getVisibleQuickCobroColumns(columns), [columns]);

  // Filas filtradas (incluye búsqueda en columnas personalizadas)
  const visibleRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (r) =>
        (r.wr || '').toLowerCase().includes(q) ||
        (r.consignatario || '').toLowerCase().includes(q) ||
        (r.tracking || '').toLowerCase().includes(q) ||
        Object.values(r.customValues || {}).some((val) => (val || '').toLowerCase().includes(q))
    );
  }, [rows, searchQuery]);

  const totals = useMemo(() => calculateQuickCobroTotals(visibleRows), [visibleRows]);

  // En la Vista Previa WhatsApp y exportaciones agrupamos automáticamente filas del mismo consignatario
  // por orden de aparición (sin saltar filas en la tabla editable mientras el usuario escribe)
  const groupedOutputRows = useMemo(
    () => groupQuickCobroRowsByClientPreservingOrder(visibleRows),
    [visibleRows]
  );

  // Vista previa en vivo de la imagen exacta de WhatsApp (actualización instantánea ~50ms)
  const [previewDataUrl, setPreviewDataUrl] = useState<string>('');
  const [brandLogo, setBrandLogo] = useState<HTMLImageElement | null>(null);

  useEffect(() => {
    let active = true;
    void loadQuickCobroBrandLogo().then((img) => {
      if (active && img) {
        setBrandLogo(img);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (groupedOutputRows.length === 0) {
      const clearTimer = setTimeout(() => setPreviewDataUrl(''), 0);
      return () => clearTimeout(clearTimer);
    }

    const timer = setTimeout(() => {
      const canvas = renderQuickCobroCanvas(groupedOutputRows, {
        title: tituloImagen.trim() || undefined,
        logoImage: brandLogo,
        columns,
      });
      if (canvas) {
        setPreviewDataUrl(canvas.toDataURL('image/png'));
      }
    }, 50);

    return () => clearTimeout(timer);
  }, [groupedOutputRows, tituloImagen, brandLogo, columns]);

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
      const parsedRate = Number(tarifaGlobal.replace(',', '.'));
      const finalRows =
        parsedRate > 0 && Number.isFinite(parsedRate)
          ? applyTarifaPerKg(sorted, parsedRate, { onlyMissing: true })
          : sorted;

      setNumericDrafts({});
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

  const parsedGlobalRate = useMemo(() => {
    const rate = Number(tarifaGlobal.replace(',', '.'));
    return Number.isFinite(rate) && rate > 0 ? rate : 0;
  }, [tarifaGlobal]);

  const handleUpdateCell = (id: string, field: string, rawValue: string) => {
    if (field === 'peso' || field === 'precio') {
      const draftKey = `${id}:${field}`;
      const check = parseEditableDecimalInput(rawValue);
      if (!check.valid) return;

      setNumericDrafts((prev) => ({ ...prev, [draftKey]: rawValue }));
      setRows((prev) => {
        const result = updateQuickCobroRowField(prev, id, field, rawValue, {
          fallbackRate: parsedGlobalRate,
          getTarifaCliente,
        });
        if (result.recalculatedPrice) {
          setNumericDrafts((draftPrev) => {
            if (!(`${id}:precio` in draftPrev)) return draftPrev;
            const next = { ...draftPrev };
            delete next[`${id}:precio`];
            return next;
          });
        }
        return result.rows;
      });
      return;
    }

    setRows((prev) => {
      const result = updateQuickCobroRowField(prev, id, field, rawValue, {
        fallbackRate: parsedGlobalRate,
        getTarifaCliente,
      });
      if (result.recalculatedPrice) {
        setNumericDrafts((draftPrev) => {
          if (!(`${id}:precio` in draftPrev)) return draftPrev;
          const next = { ...draftPrev };
          delete next[`${id}:precio`];
          return next;
        });
      }
      return result.rows;
    });
  };

  const handleBlurNumericCell = (id: string, field: 'peso' | 'precio') => {
    const draftKey = `${id}:${field}`;
    setNumericDrafts((prev) => {
      if (!(draftKey in prev)) return prev;
      const next = { ...prev };
      delete next[draftKey];
      return next;
    });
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
      encontrado: true,
      tarifaAplicada: parsedGlobalRate > 0 ? parsedGlobalRate : undefined,
      customValues: {},
    };
    setRows((prev) => [...prev, newRow]);
  };

  const handleDeleteRow = (id: string) => {
    setRows((prev) => prev.filter((r) => r.id !== id));
    setNumericDrafts((prev) => {
      const next = { ...prev };
      delete next[`${id}:peso`];
      delete next[`${id}:precio`];
      return next;
    });
  };

  const handleMoveRow = (id: string, direction: 'up' | 'down') => {
    setRows((prev) => moveQuickCobroRow(prev, id, direction));
  };

  const handleDuplicateRow = (id: string) => {
    setRows((prev) => duplicateQuickCobroRow(prev, id));
  };

  const handleSortRowsByClient = () => {
    setRows((prev) => sortAndGroupQuickCobroRows(prev, groupByPortal));
    toast.success('Filas ordenadas', 'Se agruparon las filas alfabéticamente por cliente.');
  };

  const handleToggleColumnVisibility = (colKey: string) => {
    setColumns((prev) => {
      const visibleCount = prev.filter((c) => c.visible).length;
      const target = prev.find((c) => c.key === colKey);
      if (target?.visible && visibleCount <= 1) {
        toast.warning('Mínimo 1 columna', 'Debe quedar al menos una columna visible en la tabla.');
        return prev;
      }
      return prev.map((c) => (c.key === colKey ? { ...c, visible: !c.visible } : c));
    });
  };

  const handleRenameColumn = (colKey: string, nextLabel: string) => {
    setColumns((prev) =>
      prev.map((c) => (c.key === colKey ? { ...c, label: nextLabel } : c))
    );
  };

  const handleFinishRenameColumn = (colKey: string) => {
    setColumns((prev) =>
      prev.map((c) => {
        if (c.key !== colKey) return c;
        const clean = c.label.trim();
        if (clean) return { ...c, label: clean };
        const fallback = DEFAULT_QUICK_COBRO_COLUMNS.find((d) => d.key === colKey)?.label || 'COLUMNA';
        return { ...c, label: fallback };
      })
    );
    setEditingHeaderKey(null);
  };

  const handleAddCustomColumn = (labelInput?: string) => {
    const label = (labelInput ?? newColumnName).trim();
    if (!label) return;
    const newCol = createCustomQuickCobroColumn(label);
    setColumns((prev) => [...prev, newCol]);
    if (!labelInput) setNewColumnName('');
    toast.success('Columna agregada', `"${newCol.label}" ya está disponible en la tabla, imagen y Excel.`);
  };

  const handleDeleteCustomColumn = (colKey: string) => {
    setColumns((prev) => {
      const filtered = prev.filter((c) => c.key !== colKey);
      return normalizeQuickCobroColumns(filtered);
    });
    setRows((prev) =>
      prev.map((r) => {
        if (!r.customValues || !(colKey in r.customValues)) return r;
        const rest = { ...r.customValues };
        delete rest[colKey];
        return { ...r, customValues: rest };
      })
    );
  };

  const handleResetColumns = () => {
    setColumns(DEFAULT_QUICK_COBRO_COLUMNS.map((c) => ({ ...c })));
    setEditingHeaderKey(null);
    toast.success('Columnas restauradas', 'Se restablecieron las 5 columnas oficiales.');
  };

  const handleApplyGlobalTarifa = () => {
    const rate = Number(tarifaGlobal.replace(',', '.'));
    if (!Number.isFinite(rate) || rate <= 0) {
      setErrorMsg('Ingresa una tarifa $/kg válida mayor a 0 (ej. 6.50).');
      return;
    }
    setErrorMsg(null);
    setNumericDrafts({});
    setRows((prev) => applyTarifaPerKg(prev, rate, { onlyMissing: false }));
    toast.success('Tarifa aplicada', `Se calculó PRECIO $ usando $ ${rate.toFixed(2)} / kg.`);
  };

  const handleApplyClientTarifas = () => {
    if (!getTarifaCliente) return;
    setErrorMsg(null);
    setNumericDrafts({});
    setRows((prev) => applyClientTarifas(prev, getTarifaCliente));
    toast.success('Tarifas de clientes aplicadas', 'Se calcularon los precios según la tarifa de cada cliente.');
  };

  const validSelectedIdSet = useMemo(() => {
    const existingIds = new Set(rows.map((r) => r.id));
    return new Set(selectedRowIds.filter((id) => existingIds.has(id)));
  }, [rows, selectedRowIds]);

  const autoGroupStats = useMemo(() => countAutoGroupEligibleRows(rows, 1), [rows]);

  const groupedRowsCount = useMemo(
    () => rows.filter((r) => Array.isArray(r.groupedRows) && r.groupedRows.length > 1).length,
    [rows]
  );

  const handleToggleSelectRow = (id: string) => {
    setSelectedRowIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleMergeSelectedRows = () => {
    const ids = Array.from(validSelectedIdSet);
    if (ids.length < 2) {
      toast.info('Selecciona al menos 2 filas', 'Marca las casillas de las filas que deseas unir en una sola.');
      return;
    }
    setNumericDrafts({});
    setRows((prev) =>
      mergeQuickCobroRows(prev, ids, {
        fallbackTarifa: parsedGlobalRate > 0 ? parsedGlobalRate : undefined,
      })
    );
    setSelectedRowIds([]);
    toast.success(
      'Filas agrupadas',
      `Se consolidaron ${ids.length} filas en 1 sola sumando sus pesos.`
    );
  };

  const handleAutoGroupSmallWeights = () => {
    const outcome = autoGroupSmallQuickCobroRows(rows, {
      maxWeightKg: 1,
      fallbackTarifa: parsedGlobalRate > 0 ? parsedGlobalRate : undefined,
    });
    if (outcome.groupsCreated === 0) {
      toast.info(
        'Sin paquetes para auto-agrupar',
        'No se encontraron clientes con 2 o más filas menores a 1.00 kg.'
      );
      return;
    }
    setNumericDrafts({});
    setSelectedRowIds([]);
    setRows(outcome.rows);
    toast.success(
      'Auto-agrupación completada',
      `Se unieron ${outcome.rowsMerged} filas (< 1 kg) en ${outcome.groupsCreated} fila(s) consolidada(s).`
    );
  };

  const handleUnmergeRow = (id: string) => {
    setNumericDrafts({});
    setSelectedRowIds((prev) => prev.filter((item) => item !== id));
    setRows((prev) => unmergeQuickCobroRow(prev, id));
    toast.info('Fila desagrupada', 'Se restauraron los WRs individuales originales.');
  };

  const handleUnmergeAllRows = () => {
    if (groupedRowsCount === 0) return;
    setNumericDrafts({});
    setSelectedRowIds([]);
    setRows((prev) => unmergeAllQuickCobroRows(prev));
    toast.info('Todas las filas desagrupadas', 'Se restauraron todos los WRs individuales.');
  };

  const handleCopyExcel = async () => {
    if (groupedOutputRows.length === 0) return;
    setIsCopyingExcel(true);
    try {
      await copyQuickCobroForExcel(groupedOutputRows, { columns });
      toast.success(
        'Copiado para Excel',
        `Pega en Excel o Google Sheets con Ctrl+V (${visibleColumns.length} columnas + TOTAL).`
      );
    } catch (err) {
      toast.error('No se pudo copiar', err instanceof Error ? err.message : 'Error de portapapeles.');
    } finally {
      setIsCopyingExcel(false);
    }
  };

  const handleCopyImage = async () => {
    if (groupedOutputRows.length === 0) return;
    setIsCopyingImage(true);
    try {
      await copyQuickCobroImageToClipboard(groupedOutputRows, {
        title: tituloImagen.trim() || undefined,
        logoImage: brandLogo,
        columns,
      });
      toast.success('Imagen copiada (Ultra-HD)', 'Pégala directo en WhatsApp con Ctrl+V.');
    } catch (err) {
      toast.error('No se pudo copiar la imagen', err instanceof Error ? err.message : 'Usa Descargar PNG.');
    } finally {
      setIsCopyingImage(false);
    }
  };

  const handleDownloadPng = async () => {
    if (groupedOutputRows.length === 0) return;
    await downloadQuickCobroPng(groupedOutputRows, {
      title: tituloImagen.trim() || undefined,
      logoImage: brandLogo,
      columns,
    });
    toast.success('PNG descargado', 'Imagen Ultra-HD lista para enviar por WhatsApp.');
  };

  const handleDownloadXlsx = async () => {
    if (groupedOutputRows.length === 0) return;
    setIsExportingXlsx(true);
    try {
      await exportQuickCobroXlsx(groupedOutputRows, { columns });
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
    setNumericDrafts({});
    setSearchQuery('');
    setErrorMsg(null);
    setLastSourceUsed(null);
    setLastDurationMs(null);
  };

  return (
    <div className="cobros-rapidos-layout">
      {/* Columna izquierda: Paso 1 siempre desplegado + barra única limpia + tabla estilo hoja de cálculo */}
      <div className="cobros-rapidos-editor">
        {/* Paso 1: Pega los códigos WR (siempre visible y desplegado) */}
        <section
          style={{
            background: 'var(--amex-surface)',
            border: '1px solid var(--amex-border)',
            borderRadius: 12,
            padding: '14px 16px',
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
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
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <Zap size={15} style={{ color: 'var(--amex-brand)', flexShrink: 0 }} />
              <h2 style={{ margin: 0, fontSize: 13.5, fontWeight: 800, color: 'var(--amex-ink)' }}>
                1. Pegar códigos WR
              </h2>
              <span
                className="amex-status-tag"
                style={{
                  fontSize: 10,
                  background: vpsOnline ? 'var(--amex-ok-bg)' : 'var(--amex-amber-bg)',
                  color: vpsOnline ? 'var(--amex-ok)' : 'var(--amex-amber)',
                  borderColor: vpsOnline ? 'var(--amex-ok-border)' : 'var(--amex-amber-border)',
                }}
              >
                {vpsOnline === null
                  ? 'Verificando...'
                  : vpsOnline
                  ? 'VPS en vivo'
                  : 'Respaldo R2'}
              </span>
              {lastSourceUsed && (
                <span className="amex-status-tag amex-mono" style={{ fontSize: 10 }}>
                  {lastSourceUsed === 'vps' ? 'VPS' : 'R2'}
                  {lastDurationMs !== null ? ` · ${lastDurationMs} ms` : ''}
                </span>
              )}
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="amex-btn"
                onClick={() => void loadSources()}
                title="Actualizar estado de fuentes TIB"
                style={{ padding: '4px 9px', fontSize: 12 }}
              >
                <RefreshCw size={12} />
                <span>Fuentes</span>
              </button>
              <button
                type="button"
                className="amex-btn"
                onClick={() => void handleClearAll()}
                style={{ padding: '4px 9px', fontSize: 12 }}
              >
                <Eraser size={12} />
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
            placeholder={'Pega WRs uno por línea, por comas o desde Excel:\nWR000526902\n525090, 469622'}
            rows={3}
            className="form-control amex-mono"
            style={{ resize: 'vertical', fontSize: 12.5, lineHeight: 1.45 }}
          />

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: 8,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', fontSize: 12, color: 'var(--amex-ink-muted)' }}>
              <span>
                <strong style={{ color: 'var(--amex-ink)' }}>{parsedInput.wrs.length}</strong> WR(s) detectados
              </span>
              {parsedInput.duplicatesRemoved > 0 && (
                <span>· {parsedInput.duplicatesRemoved} repetidos omitidos</span>
              )}
              {!vpsOnline && fuentes.length > 0 && (
                <select
                  value={selectedEnviadoKey}
                  onChange={(e) => setSelectedEnviadoKey(e.target.value)}
                  className="form-control"
                  style={{ width: 'auto', minHeight: 30, padding: '3px 8px', fontSize: 11.5 }}
                >
                  {fuentes.map((f) => (
                    <option key={f.id || f.enviado_key} value={f.enviado_key}>
                      R2: {f.fecha || f.nombre}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <button type="button" className="amex-btn" onClick={handleAddManualRow}>
                <Plus size={13} />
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
                  padding: '7px 14px',
                  borderRadius: 8,
                }}
              >
                {isCrossing ? (
                  <>
                    <Loader2 size={13} className="animate-spin" /> Cruzando...
                  </>
                ) : (
                  <>
                    <Zap size={13} /> Cruzar con TIB ({parsedInput.wrs.length})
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
                padding: '8px 11px',
                fontSize: 12,
                fontWeight: 700,
                display: 'flex',
                alignItems: 'center',
                gap: 8,
              }}
            >
              <AlertCircle size={14} />
              <span>{errorMsg}</span>
            </div>
          )}
        </section>

        {/* Barra única limpia sobre la tabla + panel desplegable Opciones */}
        <section
          style={{
            background: 'var(--amex-surface)',
            border: '1px solid var(--amex-border)',
            borderRadius: 12,
            padding: '10px 12px',
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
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
            {/* Tarifa $/kg */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <input
                type="text"
                inputMode="decimal"
                value={tarifaGlobal}
                onChange={(e) => setTarifaGlobal(e.target.value)}
                placeholder="$/kg"
                title="Tarifa global por kilogramo (ej. 6.50)"
                className="form-control amex-mono"
                style={{ width: 82, minHeight: 32, padding: '4px 8px', fontSize: 12.5, textAlign: 'right' }}
              />
              <button
                type="button"
                className="amex-btn"
                onClick={handleApplyGlobalTarifa}
                disabled={rows.length === 0}
                style={{ padding: '5px 10px', fontSize: 12 }}
              >
                Aplicar $/kg
              </button>
              {getTarifaCliente && (
                <button
                  type="button"
                  className="amex-btn"
                  onClick={handleApplyClientTarifas}
                  disabled={rows.length === 0}
                  title="Aplicar tarifa configurada por cada cliente en Cobros"
                  style={{ padding: '5px 10px', fontSize: 12 }}
                >
                  Tarifas clientes
                </button>
              )}
            </div>

            {/* Buscador + menú compacto Opciones */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flex: '1 1 240px', justifyContent: 'flex-end' }}>
              <div style={{ position: 'relative', flex: '1 1 160px', maxWidth: 280 }}>
                <Search
                  size={13}
                  style={{
                    position: 'absolute',
                    left: 9,
                    top: '50%',
                    transform: 'translateY(-50%)',
                    color: 'var(--amex-ink-faint)',
                  }}
                />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Buscar..."
                  className="form-control"
                  style={{ paddingLeft: 28, minHeight: 32, fontSize: 12 }}
                />
              </div>

              <button
                type="button"
                onClick={() => setShowOptionsPanel((prev) => !prev)}
                className="amex-btn"
                style={{
                  padding: '5px 10px',
                  fontSize: 12,
                  background: showOptionsPanel ? 'var(--amex-brand-subtle)' : 'var(--amex-surface)',
                  borderColor: showOptionsPanel ? 'var(--amex-brand-border)' : 'var(--amex-border-strong)',
                  color: showOptionsPanel ? 'var(--amex-brand)' : 'var(--amex-ink-secondary)',
                  fontWeight: showOptionsPanel ? 800 : 600,
                }}
                title="Portal, orden A-Z y columnas personalizadas"
              >
                <SlidersHorizontal size={13} />
                <span>Opciones</span>
              </button>
            </div>
          </div>

          {/* Barra de agrupación de WRs (manual por selección + auto-agrupar < 1 kg) */}
          {rows.length > 0 && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: 8,
                paddingTop: 8,
                borderTop: '1px solid var(--amex-border-subtle)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={handleMergeSelectedRows}
                  disabled={validSelectedIdSet.size < 2}
                  className={validSelectedIdSet.size >= 2 ? 'amex-btn amex-btn-primary' : 'amex-btn'}
                  style={{
                    padding: '5px 10px',
                    fontSize: 12,
                    fontWeight: 700,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                  }}
                  title="Une las filas marcadas en una sola fila sumando sus pesos y separando los WRs con /"
                >
                  <Layers size={13} />
                  <span>
                    Agrupar seleccionadas
                    {validSelectedIdSet.size > 0 ? ` (${validSelectedIdSet.size})` : ''}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={handleAutoGroupSmallWeights}
                  disabled={autoGroupStats.eligibleRows < 2}
                  className="amex-btn"
                  style={{
                    padding: '5px 10px',
                    fontSize: 12,
                    fontWeight: autoGroupStats.eligibleRows >= 2 ? 700 : 600,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    background: autoGroupStats.eligibleRows >= 2 ? 'var(--amex-brand-subtle)' : undefined,
                    borderColor: autoGroupStats.eligibleRows >= 2 ? 'var(--amex-brand-border)' : undefined,
                    color: autoGroupStats.eligibleRows >= 2 ? 'var(--amex-brand)' : undefined,
                  }}
                  title="Agrupa automáticamente todos los paquetes menores a 1.00 kg de cada cliente en una sola fila"
                >
                  <Combine size={13} />
                  <span>
                    Auto-agrupar &lt; 1 kg
                    {autoGroupStats.eligibleRows >= 2 ? ` (${autoGroupStats.eligibleRows})` : ''}
                  </span>
                </button>

                {groupedRowsCount > 0 && (
                  <button
                    type="button"
                    onClick={handleUnmergeAllRows}
                    className="amex-btn"
                    style={{
                      padding: '5px 10px',
                      fontSize: 12,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 5,
                    }}
                    title="Restaura todas las filas agrupadas a sus WRs individuales"
                  >
                    <Split size={13} />
                    <span>Desagrupar todo ({groupedRowsCount})</span>
                  </button>
                )}
              </div>

              {validSelectedIdSet.size > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedRowIds([])}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    padding: '2px 4px',
                    fontSize: 11.5,
                    color: 'var(--amex-ink-muted)',
                    cursor: 'pointer',
                    textDecoration: 'underline',
                  }}
                >
                  Limpiar selección
                </button>
              )}
            </div>
          )}

          {/* Panel desplegable unificado: Agrupar por Portal, Orden A-Z y Personalizar columnas */}
          {showOptionsPanel && (
            <div
              style={{
                background: 'var(--amex-canvas)',
                border: '1px solid var(--amex-border)',
                borderRadius: 10,
                padding: 12,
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
                  paddingBottom: 10,
                  borderBottom: '1px solid var(--amex-border)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    onClick={handleToggleGroupByPortal}
                    className="amex-btn"
                    style={{
                      padding: '5px 10px',
                      fontSize: 12,
                      background: groupByPortal ? 'var(--amex-brand-subtle)' : 'var(--amex-surface)',
                      borderColor: groupByPortal ? 'var(--amex-brand-border)' : 'var(--amex-border-strong)',
                      color: groupByPortal ? 'var(--amex-brand)' : 'var(--amex-ink-secondary)',
                      fontWeight: groupByPortal ? 800 : 600,
                    }}
                  >
                    <Users size={13} />
                    <span>Agrupar por Portal: {groupByPortal ? 'Sí' : 'No'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleSortRowsByClient}
                    disabled={rows.length < 2}
                    className="amex-btn"
                    style={{ padding: '5px 10px', fontSize: 12 }}
                    title="Ordenar filas alfabéticamente para agrupar clientes en la tabla"
                  >
                    <ArrowUpDown size={13} />
                    <span>Ordenar A-Z</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={handleResetColumns}
                  className="amex-btn"
                  style={{ padding: '4px 9px', fontSize: 11.5 }}
                  title="Restaurar las 5 columnas oficiales"
                >
                  <RotateCcw size={12} />
                  <span>Restaurar columnas</span>
                </button>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11.5, fontWeight: 700, color: 'var(--amex-ink-secondary)' }}>
                <Columns3 size={13} style={{ color: 'var(--amex-brand)' }} />
                <span>Columnas visibles ({visibleColumns.length}/{columns.length})</span>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))', gap: 8 }}>
                {columns.map((col) => (
                  <div
                    key={col.key}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6,
                      background: 'var(--amex-surface)',
                      border: '1px solid var(--amex-border)',
                      borderRadius: 8,
                      padding: '4px 7px',
                      opacity: col.visible ? 1 : 0.65,
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => handleToggleColumnVisibility(col.key)}
                      title={col.visible ? 'Ocultar columna' : 'Mostrar columna'}
                      aria-label={col.visible ? `Ocultar ${col.label}` : `Mostrar ${col.label}`}
                      style={{
                        background: 'transparent',
                        border: 'none',
                        cursor: 'pointer',
                        padding: 4,
                        color: col.visible ? 'var(--amex-brand)' : 'var(--amex-ink-muted)',
                        display: 'inline-flex',
                        alignItems: 'center',
                      }}
                    >
                      {col.visible ? <Eye size={13} /> : <EyeOff size={13} />}
                    </button>
                    <input
                      type="text"
                      value={col.label}
                      onChange={(e) => handleRenameColumn(col.key, e.target.value)}
                      onBlur={() => handleFinishRenameColumn(col.key)}
                      className="cr-cell-input"
                      style={{ minHeight: 26, padding: '2px 6px', fontSize: 11.5, fontWeight: 700, flex: 1 }}
                      aria-label={`Título de columna ${col.key}`}
                    />
                    {col.isCustom && (
                      <button
                        type="button"
                        onClick={() => handleDeleteCustomColumn(col.key)}
                        title="Eliminar columna personalizada"
                        aria-label={`Eliminar columna ${col.label}`}
                        className="cr-row-btn cr-row-btn--danger"
                      >
                        <Trash2 size={12.5} />
                      </button>
                    )}
                  </div>
                ))}
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                <input
                  type="text"
                  value={newColumnName}
                  onChange={(e) => setNewColumnName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddCustomColumn();
                    }
                  }}
                  placeholder="Nueva columna (ej. OBSERVACIÓN)"
                  className="form-control"
                  style={{ flex: '1 1 180px', maxWidth: 260, minHeight: 30, padding: '3px 9px', fontSize: 12 }}
                />
                <button
                  type="button"
                  onClick={() => handleAddCustomColumn()}
                  disabled={!newColumnName.trim()}
                  className="amex-btn"
                  style={{ fontWeight: 700, fontSize: 12, padding: '4px 10px' }}
                >
                  <Plus size={12.5} />
                  <span>Agregar</span>
                </button>
                {['OBSERVACIÓN', 'TIPO', 'DIRECCIÓN'].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => handleAddCustomColumn(preset)}
                    className="amex-btn"
                    style={{ padding: '3px 8px', fontSize: 11 }}
                  >
                    + {preset}
                  </button>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* Tabla editable estilo hoja de cálculo limpia (sin cajas pesadas ni recortes) */}
        <section
          style={{
            background: 'var(--amex-surface)',
            border: '1px solid var(--amex-border)',
            borderRadius: 12,
            overflow: 'hidden',
          }}
        >
          <div style={{ overflowX: 'auto' }}>
            <table
              style={{
                width: '100%',
                minWidth: Math.max(640, visibleColumns.length * 118 + 98),
                borderCollapse: 'collapse',
                fontSize: 12.5,
              }}
            >
              <thead>
                <tr
                  style={{
                    background: 'var(--amex-canvas)',
                    borderBottom: '1px solid var(--amex-border)',
                    color: 'var(--amex-ink-secondary)',
                    fontWeight: 700,
                    fontSize: 11,
                    letterSpacing: '0.02em',
                  }}
                >
                  <th style={{ padding: '9px 4px 9px 10px', width: 32, textAlign: 'center' }}>
                    <input
                      type="checkbox"
                      aria-label="Seleccionar todas las filas visibles"
                      disabled={visibleRows.length === 0}
                      checked={
                        visibleRows.length > 0 &&
                        visibleRows.every((r) => validSelectedIdSet.has(r.id))
                      }
                      onChange={(e) => {
                        if (e.target.checked) {
                          setSelectedRowIds(visibleRows.map((r) => r.id));
                        } else {
                          const visibleSet = new Set(visibleRows.map((r) => r.id));
                          setSelectedRowIds((prev) => prev.filter((id) => !visibleSet.has(id)));
                        }
                      }}
                      style={{ cursor: 'pointer', width: 14, height: 14, accentColor: 'var(--amex-brand)' }}
                    />
                  </th>
                  {visibleColumns.map((col) => {
                    const colStyle: React.CSSProperties =
                      col.key === 'consignatario'
                        ? { padding: '9px 10px', textAlign: 'left', minWidth: 160 }
                        : col.key === 'peso'
                        ? { padding: '9px 8px', textAlign: 'right', width: 84, whiteSpace: 'nowrap' }
                        : col.key === 'precio'
                        ? { padding: '9px 8px', textAlign: 'right', width: 88, whiteSpace: 'nowrap' }
                        : col.key === 'wr'
                        ? { padding: '9px 8px', textAlign: 'center', minWidth: 138 }
                        : col.key === 'tracking'
                        ? { padding: '9px 8px', textAlign: 'left', minWidth: 124 }
                        : { padding: '9px 8px', textAlign: 'left', minWidth: 116 };

                    const isEditingThis = editingHeaderKey === col.key;

                    return (
                      <th key={col.key} style={colStyle}>
                        {isEditingThis ? (
                          <input
                            type="text"
                            value={col.label}
                            autoFocus
                            onChange={(e) => handleRenameColumn(col.key, e.target.value)}
                            onBlur={() => handleFinishRenameColumn(col.key)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === 'Escape') {
                                e.preventDefault();
                                handleFinishRenameColumn(col.key);
                              }
                            }}
                            className="cr-cell-input"
                            style={{
                              minHeight: 24,
                              padding: '2px 6px',
                              fontSize: 11,
                              fontWeight: 800,
                              textAlign: colStyle.textAlign,
                              borderColor: 'var(--amex-brand)',
                              background: 'var(--amex-surface)',
                            }}
                          />
                        ) : (
                          <button
                            type="button"
                            onClick={() => setEditingHeaderKey(col.key)}
                            title="Clic para renombrar columna"
                            style={{
                              background: 'transparent',
                              border: 'none',
                              padding: 0,
                              color: 'inherit',
                              font: 'inherit',
                              cursor: 'pointer',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 4,
                              maxWidth: '100%',
                            }}
                          >
                            <span>{col.label}</span>
                            <Pencil size={9.5} style={{ opacity: 0.4, flexShrink: 0 }} />
                          </button>
                        )}
                      </th>
                    );
                  })}
                  <th style={{ padding: '9px 6px', width: 118, textAlign: 'center' }} aria-label="Acciones de fila" />
                </tr>
              </thead>
              <tbody>
                {visibleRows.length === 0 ? (
                  <tr>
                    <td
                      colSpan={visibleColumns.length + 2}
                      style={{
                        textAlign: 'center',
                        padding: '44px 16px',
                        color: 'var(--amex-ink-muted)',
                      }}
                    >
                      <Zap size={26} style={{ opacity: 0.35, margin: '0 auto 8px auto', display: 'block' }} />
                      <div style={{ fontWeight: 700, color: 'var(--amex-ink-secondary)' }}>
                        Sin paquetes cargados
                      </div>
                      <div style={{ fontSize: 12, marginTop: 4 }}>
                        Pega tus WRs arriba y pulsa <strong>Cruzar con TIB</strong> o agrega una <strong>Fila manual</strong>.
                      </div>
                    </td>
                  </tr>
                ) : (
                  visibleRows.map((row, rowIdx) => {
                    const isSelected = validSelectedIdSet.has(row.id);
                    const isGrouped = Array.isArray(row.groupedRows) && row.groupedRows.length > 1;
                    return (
                    <tr
                      key={row.id}
                      style={{
                        borderBottom: '1px solid var(--amex-border-subtle)',
                        background: isSelected
                          ? 'var(--amex-brand-subtle)'
                          : !row.encontrado
                          ? 'var(--amex-danger-bg)'
                          : undefined,
                      }}
                    >
                      <td style={{ padding: '3px 4px 3px 10px', textAlign: 'center', verticalAlign: 'middle' }}>
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => handleToggleSelectRow(row.id)}
                          aria-label={`Seleccionar fila ${row.wr || rowIdx + 1}`}
                          style={{ cursor: 'pointer', width: 14, height: 14, accentColor: 'var(--amex-brand)' }}
                        />
                      </td>
                      {visibleColumns.map((col) => {
                        if (col.key === 'consignatario') {
                          return (
                            <td key={col.key} style={{ padding: '3px 6px' }}>
                              <input
                                type="text"
                                value={row.consignatario}
                                title={row.consignatario}
                                onChange={(e) => handleUpdateCell(row.id, 'consignatario', e.target.value)}
                                placeholder={row.encontrado ? 'Cliente...' : 'Escribir cliente'}
                                className="cr-cell-input"
                                style={{ fontWeight: 700 }}
                              />
                            </td>
                          );
                        }
                        if (col.key === 'peso') {
                          const draftKey = `${row.id}:peso`;
                          const displayVal =
                            draftKey in numericDrafts
                              ? numericDrafts[draftKey]
                              : row.peso === null
                              ? ''
                              : row.peso.toFixed(2);
                          return (
                            <td key={col.key} style={{ padding: '3px 4px' }}>
                              <input
                                type="text"
                                inputMode="decimal"
                                value={displayVal}
                                onChange={(e) => handleUpdateCell(row.id, 'peso', e.target.value)}
                                onBlur={() => handleBlurNumericCell(row.id, 'peso')}
                                placeholder="0.00"
                                className="cr-cell-input amex-mono"
                                style={{ textAlign: 'right' }}
                              />
                            </td>
                          );
                        }
                        if (col.key === 'precio') {
                          const draftKey = `${row.id}:precio`;
                          const displayVal =
                            draftKey in numericDrafts
                              ? numericDrafts[draftKey]
                              : row.precio === null
                              ? ''
                              : row.precio.toFixed(2);
                          return (
                            <td key={col.key} style={{ padding: '3px 4px' }}>
                              <input
                                type="text"
                                inputMode="decimal"
                                value={displayVal}
                                onChange={(e) => handleUpdateCell(row.id, 'precio', e.target.value)}
                                onBlur={() => handleBlurNumericCell(row.id, 'precio')}
                                placeholder="0.00"
                                title={
                                  row.tarifaPersonalizada && row.tarifaAplicada
                                    ? `Tarifa personalizada: $ ${row.tarifaAplicada.toFixed(2)} / kg`
                                    : row.tarifaAplicada
                                    ? `Tarifa aplicada: $ ${row.tarifaAplicada.toFixed(2)} / kg`
                                    : 'Monto manual ($)'
                                }
                                className="cr-cell-input amex-mono"
                                style={{
                                  textAlign: 'right',
                                  fontWeight: 700,
                                  color: 'var(--amex-ok)',
                                }}
                              />
                            </td>
                          );
                        }
                        if (col.key === 'wr') {
                          return (
                            <td key={col.key} style={{ padding: '3px 4px' }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                                {isGrouped && (
                                  <span
                                    className="amex-status-tag amex-mono"
                                    style={{
                                      fontSize: 9.5,
                                      padding: '1px 5px',
                                      flexShrink: 0,
                                      background: 'var(--amex-brand-subtle)',
                                      borderColor: 'var(--amex-brand-border)',
                                      color: 'var(--amex-brand)',
                                    }}
                                    title={`Fila agrupada (${row.groupedRows?.length} WRs)`}
                                  >
                                    ×{row.groupedRows?.length}
                                  </span>
                                )}
                                <input
                                  type="text"
                                  value={row.wr}
                                  title={row.wr}
                                  onChange={(e) => handleUpdateCell(row.id, 'wr', e.target.value)}
                                  placeholder="WR000..."
                                  className="cr-cell-input amex-mono"
                                  style={{ textAlign: isGrouped ? 'left' : 'center', fontWeight: 600, fontSize: 12 }}
                                />
                              </div>
                            </td>
                          );
                        }
                        if (col.key === 'tracking') {
                          return (
                            <td key={col.key} style={{ padding: '3px 4px' }}>
                              <input
                                type="text"
                                value={row.tracking}
                                title={row.tracking}
                                onChange={(e) => handleUpdateCell(row.id, 'tracking', e.target.value)}
                                placeholder="TRACKING"
                                className="cr-cell-input amex-mono"
                                style={{ textAlign: 'left', fontSize: 12 }}
                              />
                            </td>
                          );
                        }
                        return (
                          <td key={col.key} style={{ padding: '3px 4px' }}>
                            <input
                              type="text"
                              value={row.customValues?.[col.key] || ''}
                              onChange={(e) => handleUpdateCell(row.id, col.key, e.target.value)}
                              placeholder={col.label}
                              className="cr-cell-input"
                              style={{ fontSize: 12 }}
                            />
                          </td>
                        );
                      })}

                      <td style={{ padding: '3px 4px', textAlign: 'center', whiteSpace: 'nowrap' }}>
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 1 }}>
                          {isGrouped && (
                            <button
                              type="button"
                              onClick={() => handleUnmergeRow(row.id)}
                              title={`Desagrupar (${row.groupedRows?.length} WRs)`}
                              aria-label="Desagrupar fila"
                              className="cr-row-btn"
                              style={{ color: 'var(--amex-brand)' }}
                            >
                              <Split size={12.5} />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleMoveRow(row.id, 'up')}
                            disabled={rowIdx === 0 || Boolean(searchQuery.trim())}
                            title="Subir fila"
                            aria-label="Subir fila"
                            className="cr-row-btn"
                          >
                            <ArrowUp size={12.5} />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleMoveRow(row.id, 'down')}
                            disabled={rowIdx === visibleRows.length - 1 || Boolean(searchQuery.trim())}
                            title="Bajar fila"
                            aria-label="Bajar fila"
                            className="cr-row-btn"
                          >
                            <ArrowDown size={12.5} />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDuplicateRow(row.id)}
                            title="Duplicar fila"
                            aria-label="Duplicar fila"
                            className="cr-row-btn"
                          >
                            <Copy size={12} />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteRow(row.id)}
                            title="Quitar fila"
                            aria-label="Quitar fila"
                            className="cr-row-btn cr-row-btn--danger"
                          >
                            <Trash2 size={12.5} />
                          </button>
                        </div>
                      </td>
                    </tr>
                    );
                  })
                )}
              </tbody>
              {visibleRows.length > 0 && (
                <tfoot>
                  <tr
                    style={{
                      background: 'var(--amex-brand-subtle)',
                      borderTop: '1.5px solid var(--amex-brand-border)',
                      color: 'var(--amex-brand)',
                      fontWeight: 800,
                    }}
                  >
                    <td />
                    {visibleColumns.map((col, idx) => {
                      if (col.key === 'peso') {
                        return (
                          <td key={col.key} className="amex-mono" style={{ padding: '9px 11px', textAlign: 'right' }}>
                            {totals.pesoTotal.toFixed(2)}
                          </td>
                        );
                      }
                      if (col.key === 'precio') {
                        return (
                          <td key={col.key} className="amex-mono" style={{ padding: '9px 11px', textAlign: 'right' }}>
                            $ {totals.precioTotal.toFixed(2)}
                          </td>
                        );
                      }
                      if (idx === 0) {
                        return (
                          <td key={col.key} style={{ padding: '9px 12px', fontSize: 12 }}>
                            TOTAL ({totals.count} {totals.count === 1 ? 'bulto' : 'bultos'})
                          </td>
                        );
                      }
                      return <td key={col.key} />;
                    })}
                    <td />
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </section>
      </div>

      {/* Columna derecha fija: centro único de Vista Previa WhatsApp y Exportación */}
      <aside className="cobros-rapidos-preview">
        <section
          style={{
            background: 'var(--amex-surface)',
            border: '1px solid var(--amex-border)',
            borderRadius: 12,
            padding: 14,
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
              <ImageIcon size={15} style={{ color: 'var(--amex-brand)' }} />
              <h2 style={{ margin: 0, fontSize: 13.5, fontWeight: 800, color: 'var(--amex-ink)' }}>
                Vista Previa
              </h2>
              <span className="amex-status-tag amex-mono" style={{ fontSize: 9.5 }}>
                3x HD
              </span>
            </div>
            <span
              className="amex-status-tag"
              style={{
                fontSize: 10,
                background: 'var(--amex-ok-bg)',
                color: 'var(--amex-ok)',
                borderColor: 'var(--amex-ok-border)',
              }}
            >
              En vivo
            </span>
          </div>

          <input
            type="text"
            value={tituloImagen}
            onChange={(e) => setTituloImagen(e.target.value)}
            placeholder="Subtítulo en imagen (opcional · defecto: fecha de hoy)"
            title="Aparece debajo de RESUMEN DE COBRO en la imagen para WhatsApp"
            className="form-control"
            style={{ minHeight: 31, padding: '4px 10px', fontSize: 12 }}
          />

          <div
            style={{
              background: 'var(--amex-canvas)',
              border: '1px solid var(--amex-border)',
              borderRadius: 10,
              padding: 8,
              minHeight: 190,
              maxHeight: 'calc(100vh - 300px)',
              overflowY: 'auto',
              display: 'flex',
              alignItems: visibleRows.length === 0 ? 'center' : 'flex-start',
              justifyContent: 'center',
            }}
          >
            {visibleRows.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '24px 14px', color: 'var(--amex-ink-muted)' }}>
                <ImageIcon size={28} style={{ opacity: 0.35, margin: '0 auto 8px auto', display: 'block' }} />
                <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--amex-ink-secondary)' }}>
                  Vista previa lista
                </div>
                <div style={{ fontSize: 11.5, marginTop: 4, lineHeight: 1.4 }}>
                  Aquí verás en vivo la imagen exacta que enviarás por WhatsApp.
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
                }}
              />
            ) : (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: 20, fontSize: 12, color: 'var(--amex-ink-muted)' }}>
                <Loader2 size={14} className="animate-spin" />
                <span>Generando vista previa...</span>
              </div>
            )}
          </div>

          {/* Centro único de salidas: sin botones duplicados */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <button
              type="button"
              onClick={() => void handleCopyImage()}
              disabled={visibleRows.length === 0 || isCopyingImage}
              className="btn btn-primary"
              style={{
                width: '100%',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 6,
                fontWeight: 800,
                fontSize: 12.5,
                padding: '9px 14px',
                borderRadius: 8,
              }}
            >
              {isCopyingImage ? <Loader2 size={14} className="animate-spin" /> : <ImageIcon size={14} />}
              <span>Copiar Imagen WhatsApp</span>
            </button>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.25fr 1fr', gap: 6 }}>
              <button
                type="button"
                onClick={() => void handleDownloadPng()}
                disabled={visibleRows.length === 0}
                className="amex-btn"
                title="Descargar imagen PNG Ultra-HD"
                style={{ justifyContent: 'center', padding: '6px 8px', fontSize: 12 }}
              >
                <Download size={12.5} />
                <span>PNG</span>
              </button>

              <button
                type="button"
                onClick={() => void handleCopyExcel()}
                disabled={visibleRows.length === 0 || isCopyingExcel}
                className="amex-btn"
                style={{
                  justifyContent: 'center',
                  padding: '6px 8px',
                  fontSize: 12,
                  background: 'var(--amex-ok-bg)',
                  borderColor: 'var(--amex-ok-border)',
                  color: 'var(--amex-ok)',
                  fontWeight: 700,
                }}
              >
                {isCopyingExcel ? <Loader2 size={12.5} className="animate-spin" /> : <ClipboardCopy size={12.5} />}
                <span>Excel</span>
              </button>

              <button
                type="button"
                onClick={() => void handleDownloadXlsx()}
                disabled={visibleRows.length === 0 || isExportingXlsx}
                className="amex-btn"
                title="Descargar Excel .xlsx con fórmulas SUM"
                style={{ justifyContent: 'center', padding: '6px 8px', fontSize: 12 }}
              >
                {isExportingXlsx ? <Loader2 size={12.5} className="animate-spin" /> : <FileSpreadsheet size={12.5} />}
                <span>.xlsx</span>
              </button>
            </div>
          </div>
        </section>
      </aside>
    </div>
  );
}
