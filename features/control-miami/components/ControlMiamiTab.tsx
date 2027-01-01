'use client';

import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  Radio,
  Calendar,
  Search,
  RefreshCw,
  Download,
  Copy,
  Check,
  ExternalLink,
  Package,
  Weight,
  Clock,
  AlertCircle,
  Image as ImageIcon,
  FileText,
  Mail,
  X,
  ChevronLeft,
  ChevronRight,
  SlidersHorizontal,
  BarChart3,
  Users,
  Layers,
} from 'lucide-react';
import { alertDialog } from '@/lib/dialog';
import { resolveDisplayTicketUrl, splitPhotoUrls } from '@/lib/tib/cargoSystemHelpers';
import { getLimaDateString, getLimaYesterdayString } from '@/lib/utils/limaDate';
import {
  applyMiamiFilters,
  computeMiamiAnalytics,
  DEFAULT_MIAMI_FILTERS,
  exportMiamiMultiSheetExcel,
  getMonthDateRange,
  getPreviousYearMonth,
  type MiamiFilters,
  type MiamiPackage,
  type MiamiPhotoFilter,
  type MiamiSortKey,
} from '../utils/miamiAnalytics';
import ControlMiamiAnalytics from './ControlMiamiAnalytics';
import '@/features/manifiestos-tib/styles/manifiestos-mobile.css';
import '../styles/control-miami.css';

interface TibRangeResponse {
  success: boolean;
  source?: string;
  cached?: boolean;
  fechaConsultada: string;
  startDate?: string;
  endDate?: string;
  daysSpan?: number;
  filtroCliente: string;
  metricas: {
    totalPaquetes: number;
    totalPeso: number;
    primeraHora: string | null;
    ultimaHora: string | null;
    operadores: string[];
  };
  fechasDisponibles: Array<{
    date: string;
    amexCount: number;
    totalCount: number;
  }>;
  paquetes: MiamiPackage[];
}

type RangePreset = 'ayer' | 'hoy' | '3d' | '7d' | '15d' | '30d' | 'mes_actual' | 'mes_anterior' | 'month' | 'custom';

function shiftIsoDays(baseYmd: string, delta: number): string {
  const d = new Date(`${baseYmd}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return baseYmd;
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

function getSourceBadge(source?: string, cached?: boolean): { label: string; title: string } {
  if (!source || source === 'empty') return { label: 'Sin datos', title: 'Sin registros para el periodo' };
  const parts: string[] = [];
  if (source.includes('tib_v2')) parts.push('TIB en vivo');
  if (source.includes('espejo')) parts.push('Espejo DB');
  if (source.includes('tib_v1')) parts.push('Histórico v1');
  const label = parts.join(' + ') + (cached ? ' (caché)' : '');
  return {
    label,
    title: cached ? 'Servido desde caché temporal (3 min). Pulsa Actualizar para recargar.' : 'Datos actualizados',
  };
}

export default function ControlMiamiTab({
  initialSubTab = 'recepcion',
  onChangeSubTab,
}: {
  initialSubTab?: 'recepcion' | 'analitica';
  onChangeSubTab?: (sub: 'recepcion' | 'analitica') => void;
}) {
  const todayIso = useMemo(() => getLimaDateString(), []);
  const yesterdayIso = useMemo(() => getLimaYesterdayString(), []);
  const currentYearMonth = useMemo(() => todayIso.slice(0, 7), [todayIso]);
  const prevYearMonth = useMemo(() => getPreviousYearMonth(todayIso), [todayIso]);

  const [activeSubTab, setActiveSubTab] = useState<'recepcion' | 'analitica'>(initialSubTab);
  const [rangePreset, setRangePreset] = useState<RangePreset>('ayer');
  const [selectedMonth, setSelectedMonth] = useState<string>('');
  const [startDate, setStartDate] = useState<string>(yesterdayIso);
  const [endDate, setEndDate] = useState<string>(yesterdayIso);
  const [clientFilter] = useState<'AMEX'>('AMEX');

  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [data, setData] = useState<TibRangeResponse | null>(null);
  const [filters, setFilters] = useState<MiamiFilters>(DEFAULT_MIAMI_FILTERS);
  const [showAdvFilters, setShowAdvFilters] = useState(false);

  const [copiedWrs, setCopiedWrs] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [previewImage, setPreviewImage] = useState<{ urls: string[]; index: number; title: string } | null>(null);
  const [isSendingEmail, setIsSendingEmail] = useState(false);
  const activeFetchAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    setActiveSubTab(initialSubTab);
  }, [initialSubTab]);

  const switchSubTab = (sub: 'recepcion' | 'analitica') => {
    setActiveSubTab(sub);
    if (onChangeSubTab) onChangeSubTab(sub);
  };

  const applyPreset = (preset: Exclude<RangePreset, 'custom' | 'month'>) => {
    setRangePreset(preset);
    switch (preset) {
      case 'ayer':
        setSelectedMonth('');
        setStartDate(yesterdayIso);
        setEndDate(yesterdayIso);
        break;
      case 'hoy':
        setSelectedMonth('');
        setStartDate(todayIso);
        setEndDate(todayIso);
        break;
      case '3d':
        setSelectedMonth('');
        setStartDate(shiftIsoDays(todayIso, -2));
        setEndDate(todayIso);
        break;
      case '7d':
        setSelectedMonth('');
        setStartDate(shiftIsoDays(todayIso, -6));
        setEndDate(todayIso);
        break;
      case '15d':
        setSelectedMonth('');
        setStartDate(shiftIsoDays(todayIso, -14));
        setEndDate(todayIso);
        break;
      case '30d':
        setSelectedMonth('');
        setStartDate(shiftIsoDays(todayIso, -29));
        setEndDate(todayIso);
        break;
      case 'mes_actual': {
        const range = getMonthDateRange(currentYearMonth, todayIso);
        if (range) {
          setSelectedMonth(currentYearMonth);
          setStartDate(range.startDate);
          setEndDate(range.endDate);
        }
        break;
      }
      case 'mes_anterior': {
        const range = getMonthDateRange(prevYearMonth, todayIso);
        if (range) {
          setSelectedMonth(prevYearMonth);
          setStartDate(range.startDate);
          setEndDate(range.endDate);
        }
        break;
      }
    }
  };

  const applyMonth = (ym: string) => {
    const range = getMonthDateRange(ym, todayIso);
    if (!range) return;
    setSelectedMonth(ym);
    setRangePreset(ym === currentYearMonth ? 'mes_actual' : ym === prevYearMonth ? 'mes_anterior' : 'month');
    setStartDate(range.startDate);
    setEndDate(range.endDate);
  };

  const fetchMiamiData = useCallback(
    async (from: string, to: string, force = false) => {
      if (activeFetchAbortRef.current) {
        activeFetchAbortRef.current.abort();
      }
      const controller = new AbortController();
      activeFetchAbortRef.current = controller;

      setIsLoading(true);
      setErrorMsg(null);
      try {
        const params = new URLSearchParams({
          startDate: from,
          endDate: to,
          client: clientFilter,
        });
        if (force) params.set('force', '1');
        const res = await fetch(`/api/tib/recepcion-diaria?${params.toString()}`, {
          cache: 'no-store',
          signal: controller.signal,
        });
        const json: TibRangeResponse & { error?: string } = await res.json();
        if (!res.ok || !json.success) {
          throw new Error(json.error || 'Error al consultar TIBCARGO');
        }
        if (activeFetchAbortRef.current === controller) {
          setData(json);
        }
      } catch (err: unknown) {
        if (err instanceof Error && err.name === 'AbortError') return;
        const rawMsg = err instanceof Error ? err.message : 'Error inesperado';
        const friendlyMsg = /failed to fetch|networkerror/i.test(rawMsg)
          ? 'La consulta tardó demasiado o se perdió la conexión. Intenta nuevamente o usa un rango más corto.'
          : rawMsg;
        if (activeFetchAbortRef.current === controller) {
          setErrorMsg(friendlyMsg);
        }
      } finally {
        if (activeFetchAbortRef.current === controller) {
          setIsLoading(false);
        }
      }
    },
    [clientFilter]
  );

  useEffect(() => {
    fetchMiamiData(startDate, endDate, false);
    return () => {
      activeFetchAbortRef.current?.abort();
    };
  }, [fetchMiamiData, startDate, endDate]);

  useEffect(() => {
    if (!previewImage) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPreviewImage(null);
      } else if (e.key === 'ArrowRight' && previewImage.urls.length > 1) {
        setPreviewImage((prev) => (prev ? { ...prev, index: (prev.index + 1) % prev.urls.length } : null));
      } else if (e.key === 'ArrowLeft' && previewImage.urls.length > 1) {
        setPreviewImage((prev) =>
          prev ? { ...prev, index: (prev.index - 1 + prev.urls.length) % prev.urls.length } : null
        );
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [previewImage]);

  const rawPackages = useMemo(() => data?.paquetes || [], [data?.paquetes]);

  // Opciones dinámicas de filtros desde el rango cargado
  const filterOptions = useMemo(() => {
    const consignees = new Set<string>();
    const empaques = new Set<string>();
    const racks = new Set<string>();
    const estados = new Set<string>();
    for (const p of rawPackages) {
      if (p.cliente) consignees.add(p.cliente.trim().toUpperCase());
      if (p.tipoEmpaque) empaques.add(p.tipoEmpaque.trim().toUpperCase());
      racks.add((p.rackMiami || 'S/U').trim().toUpperCase());
      estados.add((p.estado || 'RECIBIDO').trim().toUpperCase());
    }
    return {
      consignees: Array.from(consignees).sort(),
      empaques: Array.from(empaques).sort(),
      racks: Array.from(racks).sort(),
      estados: Array.from(estados).sort(),
    };
  }, [rawPackages]);

  const filteredPackages = useMemo(
    () => applyMiamiFilters(rawPackages, filters),
    [rawPackages, filters]
  );

  const summary = useMemo(
    () => computeMiamiAnalytics(filteredPackages),
    [filteredPackages]
  );

  const activeAdvancedFilterCount = useMemo(() => {
    let count = 0;
    if (filters.consignatario !== 'TODOS') count++;
    if (filters.empaque !== 'TODOS') count++;
    if (filters.rack !== 'TODOS') count++;
    if (filters.estado !== 'TODOS') count++;
    if (filters.foto !== 'ALL') count++;
    if (filters.pesoMin.trim() !== '') count++;
    if (filters.pesoMax.trim() !== '') count++;
    return count;
  }, [filters]);

  const hasAnyFilter = activeAdvancedFilterCount > 0 || filters.search.trim().length > 0;

  const handleCopyAllWrs = async () => {
    if (filteredPackages.length === 0) return;
    await navigator.clipboard.writeText(filteredPackages.map((p) => p.wr).join('\n'));
    setCopiedWrs(true);
    setTimeout(() => setCopiedWrs(false), 2000);
  };

  const handleCopyValue = async (value: string, key: string) => {
    await navigator.clipboard.writeText(value);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1800);
  };

  const handleExportExcel = () => {
    if (filteredPackages.length === 0) return;
    exportMiamiMultiSheetExcel(filteredPackages, summary, startDate, endDate);
  };

  const handleSendEmailReport = async () => {
    if (filteredPackages.length === 0) return;
    setIsSendingEmail(true);
    try {
      const targetEmailDate = endDate;
      const res = await fetch('/api/tib/recepcion-diaria/enviar-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          date: targetEmailDate,
          recipients: ['sistemaamexcourier@gmail.com', 'maldonado4250@gmail.com'],
        }),
      });
      const result = await res.json();
      if (!res.ok) throw new Error(result.error || 'Error al enviar el reporte por correo.');
      alertDialog({
        title: 'Reporte enviado',
        message: `Reporte diario de Miami (${targetEmailDate}) con Excel adjunto (${result.kpis.totalBultos} bultos, ${Number(result.kpis.pesoTotalKg ?? result.kpis.pesoTotalLbs ?? 0).toFixed(2)} kg) enviado a:\n• sistemaamexcourier@gmail.com\n• maldonado4250@gmail.com`,
        variant: 'info',
      });
    } catch (err: unknown) {
      alertDialog({
        title: 'Error al enviar reporte',
        message: err instanceof Error ? err.message : 'Error inesperado al enviar correo',
        variant: 'danger',
      });
    } finally {
      setIsSendingEmail(false);
    }
  };

  const sourceBadge = getSourceBadge(data?.source, data?.cached);
  const maxDayMini = Math.max(1, ...summary.porDia.map((d) => d.count));

  const presets: Array<{ id: Exclude<RangePreset, 'custom' | 'month'>; label: string }> = [
    { id: 'hoy', label: 'Hoy' },
    { id: 'ayer', label: 'Ayer (7:30 AM)' },
    { id: '3d', label: '3 días' },
    { id: '7d', label: '7 días' },
    { id: '15d', label: '15 días' },
    { id: '30d', label: '30 días' },
    { id: 'mes_actual', label: 'Mes actual' },
    { id: 'mes_anterior', label: 'Mes anterior' },
  ];

  return (
    <div className="cm-shell">
      {/* Cabecera corporativa del módulo 20 */}
      <header className="cm-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <h1
            style={{
              margin: 0,
              fontSize: 16,
              fontWeight: 700,
              letterSpacing: '-0.015em',
              color: 'var(--amex-ink)',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 8,
            }}
          >
            <Radio size={16} style={{ color: 'var(--amex-ok)' }} />
            <span>Control Miami</span>
            <span className="amex-status-tag amex-mono" style={{ fontSize: 10.5 }}>20</span>
          </h1>
          <span
            className="amex-status-tag amex-status-tag--ok"
            title={sourceBadge.title}
          >
            <span className="amex-dot" style={{ background: 'var(--amex-ok)' }} />
            <span>{sourceBadge.label}</span>
          </span>
          <span style={{ color: 'var(--amex-ink-muted)', fontSize: 12 }}>
            Monitoreo, historial y analítica del almacén Miami (TIB)
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <div className="amex-segmented" role="tablist" aria-label="Submódulos de Control Miami">
            <button
              type="button"
              role="tab"
              aria-selected={activeSubTab === 'recepcion'}
              onClick={() => switchSubTab('recepcion')}
              className={`amex-segmented-btn ${activeSubTab === 'recepcion' ? 'is-active' : ''}`}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}
            >
              <span className="amex-mono" style={{ fontSize: 10, color: activeSubTab === 'recepcion' ? 'var(--amex-brand)' : 'var(--amex-ink-faint)' }}>20.1</span>
              <span>Recepción y Paquetes</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeSubTab === 'analitica'}
              onClick={() => switchSubTab('analitica')}
              className={`amex-segmented-btn ${activeSubTab === 'analitica' ? 'is-active' : ''}`}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}
            >
              <span className="amex-mono" style={{ fontSize: 10, color: activeSubTab === 'analitica' ? 'var(--amex-brand)' : 'var(--amex-ink-faint)' }}>20.2</span>
              <span>Analítica Avanzada</span>
            </button>
          </div>

          <button
            type="button"
            onClick={handleCopyAllWrs}
            disabled={filteredPackages.length === 0}
            className="amex-btn"
          >
            {copiedWrs ? <Check size={13} style={{ color: 'var(--amex-ok)' }} /> : <Copy size={13} />}
            <span>{copiedWrs ? 'WRs copiados' : 'Copiar WRs'}</span>
          </button>

          <button
            type="button"
            onClick={handleExportExcel}
            disabled={filteredPackages.length === 0}
            className="amex-btn"
            title="Exporta Excel multi-hoja: Paquetes, Por Día, Consignatarios y Estadísticas"
          >
            <Download size={13} />
            <span>Excel</span>
          </button>

          <button
            type="button"
            onClick={handleSendEmailReport}
            disabled={filteredPackages.length === 0 || isSendingEmail}
            title={`Envía el reporte diario de ${endDate} con Excel adjunto`}
            className="amex-btn amex-btn--primary"
          >
            {isSendingEmail ? <RefreshCw size={13} className="animate-spin" /> : <Mail size={13} />}
            <span>{isSendingEmail ? 'Enviando...' : 'Correo diario'}</span>
          </button>
        </div>
      </header>

      {/* Barra de rangos de fecha + búsqueda + filtros avanzados */}
      <div className="mtib-toolbar" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 0 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
          {/* Presets de rango */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            {presets.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => applyPreset(p.id)}
                className={`mtib-filter-pill ${rangePreset === p.id ? 'is-active' : ''}`}
              >
                {p.id === 'ayer' && <Clock size={12} />}
                <span>{p.label}</span>
              </button>
            ))}

            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5, marginLeft: 2 }}>
              <span style={{ fontSize: 10.5, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.03em', color: 'var(--amex-ink-faint)' }}>
                Mes
              </span>
              <input
                type="month"
                className="mtib-date-input"
                value={selectedMonth}
                max={currentYearMonth}
                onChange={(e) => {
                  if (e.target.value) applyMonth(e.target.value);
                }}
                aria-label="Filtrar por mes"
                title="Seleccionar un mes completo"
              />
            </div>

            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5, marginLeft: 2 }}>
              <Calendar size={13} style={{ color: 'var(--amex-ink-faint)' }} />
              <input
                type="date"
                className="mtib-date-input"
                value={startDate}
                max={endDate}
                onChange={(e) => {
                  if (!e.target.value) return;
                  setSelectedMonth('');
                  setRangePreset('custom');
                  setStartDate(e.target.value);
                }}
                aria-label="Fecha desde"
              />
              <span style={{ fontSize: 11.5, color: 'var(--amex-ink-faint)' }}>→</span>
              <input
                type="date"
                className="mtib-date-input"
                value={endDate}
                min={startDate}
                onChange={(e) => {
                  if (!e.target.value) return;
                  setSelectedMonth('');
                  setRangePreset('custom');
                  setEndDate(e.target.value);
                }}
                aria-label="Fecha hasta"
              />
            </div>
          </div>

          {/* Buscador + Filtros + Refrescar */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', flex: '1 1 280px', justifyContent: 'flex-end' }}>
            <div className="mtib-search-wrap" style={{ maxWidth: 300 }}>
              <Search size={14} className="mtib-search-icon" />
              <input
                type="text"
                className="mtib-search-input"
                placeholder="Buscar WR, cliente, tracking, rack..."
                value={filters.search}
                onChange={(e) => setFilters((prev) => ({ ...prev, search: e.target.value }))}
                aria-label="Buscar paquetes de Miami"
              />
              {filters.search && (
                <button
                  type="button"
                  className="mtib-search-clear"
                  onClick={() => setFilters((prev) => ({ ...prev, search: '' }))}
                  aria-label="Limpiar búsqueda"
                >
                  <X size={13} />
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => setShowAdvFilters((prev) => !prev)}
              className={`amex-btn ${showAdvFilters || activeAdvancedFilterCount > 0 ? 'amex-btn--primary' : ''}`}
            >
              <SlidersHorizontal size={13} />
              <span>Filtros{activeAdvancedFilterCount > 0 ? ` (${activeAdvancedFilterCount})` : ''}</span>
            </button>

            <button
              type="button"
              onClick={() => fetchMiamiData(startDate, endDate, true)}
              disabled={isLoading}
              className="amex-btn"
              title="Recargar datos en vivo ignorando caché"
            >
              <RefreshCw size={13} className={isLoading ? 'animate-spin' : ''} />
              <span>Actualizar</span>
            </button>
          </div>
        </div>

        {/* Panel desplegable de filtros avanzados */}
        {showAdvFilters && (
          <div className="cm-adv-filters">
            <div className="cm-field">
              <label className="cm-field-label">Consignatario</label>
              <select
                className="cm-input"
                value={filters.consignatario}
                onChange={(e) => setFilters((prev) => ({ ...prev, consignatario: e.target.value }))}
              >
                <option value="TODOS">Todos ({filterOptions.consignees.length})</option>
                {filterOptions.consignees.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>

            <div className="cm-field">
              <label className="cm-field-label">Tipo de empaque</label>
              <select
                className="cm-input"
                value={filters.empaque}
                onChange={(e) => setFilters((prev) => ({ ...prev, empaque: e.target.value }))}
              >
                <option value="TODOS">Todos</option>
                {filterOptions.empaques.map((emp) => (
                  <option key={emp} value={emp}>{emp}</option>
                ))}
              </select>
            </div>

            <div className="cm-field">
              <label className="cm-field-label">Rack Miami</label>
              <select
                className="cm-input"
                value={filters.rack}
                onChange={(e) => setFilters((prev) => ({ ...prev, rack: e.target.value }))}
              >
                <option value="TODOS">Todos</option>
                {filterOptions.racks.map((rk) => (
                  <option key={rk} value={rk}>{rk}</option>
                ))}
              </select>
            </div>

            <div className="cm-field">
              <label className="cm-field-label">Estado TIB</label>
              <select
                className="cm-input"
                value={filters.estado}
                onChange={(e) => setFilters((prev) => ({ ...prev, estado: e.target.value }))}
              >
                <option value="TODOS">Todos</option>
                {filterOptions.estados.map((st) => (
                  <option key={st} value={st}>{st}</option>
                ))}
              </select>
            </div>

            <div className="cm-field">
              <label className="cm-field-label">Evidencia fotográfica</label>
              <select
                className="cm-input"
                value={filters.foto}
                onChange={(e) => setFilters((prev) => ({ ...prev, foto: e.target.value as MiamiPhotoFilter }))}
              >
                <option value="ALL">Todas</option>
                <option value="WITH">Con foto</option>
                <option value="WITHOUT">Sin foto</option>
              </select>
            </div>

            <div className="cm-field">
              <label className="cm-field-label">Peso mín (kg)</label>
              <input
                type="number"
                min="0"
                step="0.1"
                className="cm-input amex-mono"
                placeholder="Ej. 1.0"
                value={filters.pesoMin}
                onChange={(e) => setFilters((prev) => ({ ...prev, pesoMin: e.target.value }))}
              />
            </div>

            <div className="cm-field">
              <label className="cm-field-label">Peso máx (kg)</label>
              <input
                type="number"
                min="0"
                step="0.1"
                className="cm-input amex-mono"
                placeholder="Ej. 10.0"
                value={filters.pesoMax}
                onChange={(e) => setFilters((prev) => ({ ...prev, pesoMax: e.target.value }))}
              />
            </div>

            <div className="cm-field">
              <label className="cm-field-label">Ordenar por</label>
              <select
                className="cm-input"
                value={filters.sortBy}
                onChange={(e) => setFilters((prev) => ({ ...prev, sortBy: e.target.value as MiamiSortKey }))}
              >
                <option value="fecha_desc">Más reciente</option>
                <option value="fecha_asc">Más antiguo</option>
                <option value="peso_desc">Mayor peso</option>
                <option value="peso_asc">Menor peso</option>
                <option value="wr_asc">WR (A–Z)</option>
                <option value="cliente_asc">Consignatario (A–Z)</option>
              </select>
            </div>

            {hasAnyFilter && (
              <div className="cm-field" style={{ justifyContent: 'flex-end' }}>
                <button
                  type="button"
                  onClick={() => setFilters(DEFAULT_MIAMI_FILTERS)}
                  className="amex-btn"
                  style={{ height: 30, fontSize: 12 }}
                >
                  <X size={13} />
                  <span>Limpiar filtros</span>
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Error */}
      {errorMsg && (
        <div
          className="cm-panel"
          style={{
            background: 'var(--amex-danger-bg)',
            borderColor: 'var(--amex-danger-border)',
            color: 'var(--amex-danger)',
            padding: '10px 14px',
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            fontSize: 12.5,
            fontWeight: 600,
          }}
        >
          <AlertCircle size={16} style={{ flexShrink: 0 }} />
          <span>No se pudo consultar Control Miami: {errorMsg}</span>
        </div>
      )}

      {/* Contenido de la pestaña activa */}
      {activeSubTab === 'analitica' ? (
        <ControlMiamiAnalytics
          summary={summary}
          startDate={startDate}
          endDate={endDate}
          onFilterConsignatario={(name) => {
            setFilters((prev) => ({ ...prev, consignatario: name }));
            setShowAdvFilters(true);
            switchSubTab('recepcion');
          }}
          onFilterEmpaque={(name) => {
            setFilters((prev) => ({ ...prev, empaque: name }));
            setShowAdvFilters(true);
            switchSubTab('recepcion');
          }}
          onFilterRack={(name) => {
            setFilters((prev) => ({ ...prev, rack: name }));
            setShowAdvFilters(true);
            switchSubTab('recepcion');
          }}
        />
      ) : (
        <>
          {/* KPIs */}
          <div className="cm-kpi-grid">
            <div className="cm-kpi">
              <div className="cm-kpi-head">
                <span className="cm-kpi-label">Paquetes recibidos</span>
                <span className="mtib-kpi-icon mtib-kpi-icon--ok"><Package size={14} /></span>
              </div>
              <div className="cm-kpi-value amex-mono">
                {isLoading ? '—' : summary.totalPaquetes}
              </div>
              <div className="cm-kpi-meta amex-mono">
                {startDate === endDate ? startDate : `${startDate} → ${endDate}`}
                {hasAnyFilter && rawPackages.length !== filteredPackages.length
                  ? ` · de ${rawPackages.length}`
                  : ''}
              </div>
            </div>

            <div className="cm-kpi">
              <div className="cm-kpi-head">
                <span className="cm-kpi-label">Peso total estimado</span>
                <span className="mtib-kpi-icon mtib-kpi-icon--brand"><Weight size={14} /></span>
              </div>
              <div className="cm-kpi-value amex-mono">
                {isLoading ? '—' : `${summary.totalPesoKg.toFixed(2)} kg`}
              </div>
              <div className="cm-kpi-meta amex-mono">
                Promedio: {summary.pesoPromedioKg} kg/bulto
              </div>
            </div>

            <div className="cm-kpi">
              <div className="cm-kpi-head">
                <span className="cm-kpi-label">Consignatarios</span>
                <span className="mtib-kpi-icon mtib-kpi-icon--purple"><Users size={14} /></span>
              </div>
              <div className="cm-kpi-value amex-mono">
                {isLoading ? '—' : summary.consignatariosUnicos}
              </div>
              <div className="cm-kpi-meta" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {summary.porConsignatario[0]
                  ? `Top: ${summary.porConsignatario[0].name}`
                  : 'Sin consignatarios'}
              </div>
            </div>

            <div className="cm-kpi">
              <div className="cm-kpi-head">
                <span className="cm-kpi-label">Última recepción</span>
                <span className="mtib-kpi-icon mtib-kpi-icon--amber"><Clock size={14} /></span>
              </div>
              <div className="cm-kpi-value amex-mono">
                {isLoading ? '—' : summary.ultimaHora ?? 'Sin datos'}
              </div>
              <div className="cm-kpi-meta amex-mono">
                Apertura: {summary.primeraHora ?? '—'} · Fotos: {summary.pctConFoto}%
              </div>
            </div>
          </div>

          {/* Resumen visual compacto */}
          {!isLoading && summary.totalPaquetes > 0 && (
            <div className="cm-summary-grid">
              <section className="cm-panel">
                <div className="cm-panel-head" style={{ marginBottom: 8 }}>
                  <h3 className="cm-panel-title">
                    <BarChart3 size={14} style={{ color: 'var(--amex-brand)' }} />
                    <span>Llegadas por día</span>
                  </h3>
                  <button
                    type="button"
                    onClick={() => switchSubTab('analitica')}
                    className="amex-btn amex-btn--ghost"
                    style={{ height: 24, fontSize: 11.5, padding: '0 8px' }}
                  >
                    Ver analítica completa →
                  </button>
                </div>
                <div className="cm-col-chart" style={{ height: 96, paddingTop: 4 }}>
                  {summary.porDia.map((d) => {
                    const pct = Math.max(6, Math.round((d.count / maxDayMini) * 100));
                    const shortDate = d.date.length >= 10 ? `${d.date.slice(8, 10)}/${d.date.slice(5, 7)}` : d.date;
                    return (
                      <div
                        key={d.date}
                        className="cm-col-item"
                        title={`${d.date}: ${d.count} paquetes · ${d.pesoKg} kg`}
                      >
                        <span className="cm-col-value">{d.count}</span>
                        <div className="cm-col-bar-wrap">
                          <div className="cm-col-bar" style={{ height: `${pct}%` }} />
                        </div>
                        <span className="cm-col-label">{shortDate}</span>
                      </div>
                    );
                  })}
                </div>
              </section>

              <section className="cm-panel">
                <div className="cm-panel-head" style={{ marginBottom: 8 }}>
                  <h3 className="cm-panel-title">
                    <Layers size={14} style={{ color: 'var(--amex-purple)' }} />
                    <span>Empaques principales</span>
                  </h3>
                  <span className="cm-panel-sub amex-mono">{summary.porEmpaque.length} tipo(s)</span>
                </div>
                <div className="cm-bar-list">
                  {summary.porEmpaque.slice(0, 4).map((emp) => (
                    <button
                      key={emp.name}
                      type="button"
                      className="cm-bar-row cm-bar-row--clickable"
                      onClick={() => {
                        setFilters((prev) => ({
                          ...prev,
                          empaque: prev.empaque === emp.name ? 'TODOS' : emp.name,
                        }));
                      }}
                    >
                      <div className="cm-bar-meta">
                        <span className="cm-bar-name">{emp.name}</span>
                        <span className="cm-bar-val">
                          {emp.count} ({emp.pctCount}%) · {emp.pesoKg} kg
                        </span>
                      </div>
                      <div className="cm-bar-track">
                        <div
                          className="cm-bar-fill"
                          style={{
                            width: `${Math.max(4, emp.pctCount)}%`,
                            background: filters.empaque === emp.name ? 'var(--amex-ok)' : 'var(--amex-purple)',
                          }}
                        />
                      </div>
                    </button>
                  ))}
                </div>
              </section>
            </div>
          )}

          {/* Tabla detallada de paquetes */}
          <div className="mtib-table-card">
            <div className="mtib-table-head-bar">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, fontWeight: 600, color: 'var(--amex-ink)' }}>
                <span>Bultos en Miami</span>
                <span className="amex-status-tag amex-mono">
                  {filteredPackages.length} de {rawPackages.length}
                </span>
                {hasAnyFilter && (
                  <button
                    type="button"
                    onClick={() => setFilters(DEFAULT_MIAMI_FILTERS)}
                    className="amex-btn amex-btn--ghost"
                    style={{ height: 24, fontSize: 11, padding: '0 8px' }}
                  >
                    <X size={12} />
                    <span>Quitar filtros</span>
                  </button>
                )}
              </div>
              <span className="amex-mono" style={{ fontSize: 11.5, color: 'var(--amex-ink-muted)' }}>
                {startDate === endDate ? startDate : `${startDate} → ${endDate}`}
              </span>
            </div>

            {isLoading ? (
              <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
                {[1, 2, 3, 4, 5].map((i) => (
                  <div key={i} className="mtib-skeleton-row" style={{ width: `${94 - i * 4}%` }} />
                ))}
              </div>
            ) : filteredPackages.length === 0 ? (
              <div className="mtib-empty">
                <Package size={26} style={{ color: 'var(--amex-ink-faint)' }} />
                <div style={{ fontWeight: 600, color: 'var(--amex-ink)', fontSize: 13.5 }}>
                  {hasAnyFilter
                    ? 'Ningún paquete coincide con los filtros'
                    : `No hay paquetes AMEX entre ${startDate} y ${endDate}`}
                </div>
                <div style={{ fontSize: 12.5 }}>
                  {hasAnyFilter
                    ? 'Ajusta los filtros o el término de búsqueda.'
                    : 'Prueba seleccionando un rango mayor como Últimos 7 o 30 días.'}
                </div>
                {hasAnyFilter && (
                  <button
                    type="button"
                    onClick={() => setFilters(DEFAULT_MIAMI_FILTERS)}
                    className="amex-btn"
                    style={{ marginTop: 4 }}
                  >
                    Limpiar filtros
                  </button>
                )}
              </div>
            ) : (
              <div className="mtib-table-scroll" style={{ maxHeight: 560 }}>
                <table className="mtib-table">
                  <thead>
                    <tr>
                      <th style={{ width: 44 }}>#</th>
                      <th>Guía WR</th>
                      <th>Consignatario</th>
                      <th>Tracking USA</th>
                      <th style={{ textAlign: 'right' }}>Peso</th>
                      <th>Empaque</th>
                      <th>Rack</th>
                      <th>Estado</th>
                      <th>Fecha / Hora</th>
                      <th style={{ textAlign: 'center' }}>Foto / Ticket</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredPackages.map((p, idx) => {
                      const pkgFotos =
                        Array.isArray(p.fotos) && p.fotos.length > 0
                          ? p.fotos
                          : splitPhotoUrls(p.fotoUrl);
                      const photoList = pkgFotos.length === 0 && p.fotoUrl ? [p.fotoUrl] : pkgFotos;
                      const displayTicket = resolveDisplayTicketUrl(p.ticketUrl, p.wr) || p.ticketUrl;
                      const wrKey = `cm-wr-${p.id || idx}`;
                      const trkKey = `cm-trk-${p.id || idx}`;
                      const statusTag =
                        p.estado === 'ENTREGADO'
                          ? 'amex-status-tag--ok'
                          : p.estado === 'ENVIADO'
                          ? 'amex-status-tag--info'
                          : '';

                      return (
                        <tr key={p.id || `${p.wr}-${idx}`}>
                          <td className="amex-mono" style={{ color: 'var(--amex-ink-faint)', fontSize: 11.5 }}>
                            {idx + 1}
                          </td>
                          <td>
                            <button
                              type="button"
                              onClick={() => handleCopyValue(p.wr, wrKey)}
                              className="mtib-wr-chip"
                              title="Copiar WR"
                            >
                              <span>{p.wr}</span>
                              {copiedKey === wrKey && <Check size={11} style={{ color: 'var(--amex-ok)' }} />}
                            </button>
                          </td>
                          <td style={{ fontWeight: 600, maxWidth: 210 }}>{p.cliente}</td>
                          <td>
                            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                              <span className="amex-mono" style={{ color: 'var(--amex-ink-secondary)', fontSize: 11.5 }}>
                                {p.tracking || '—'}
                              </span>
                              {p.tracking && p.tracking !== '—' && (
                                <button
                                  type="button"
                                  onClick={() => handleCopyValue(p.tracking, trkKey)}
                                  title="Copiar tracking"
                                  style={{
                                    border: 'none',
                                    background: 'transparent',
                                    padding: 2,
                                    cursor: 'pointer',
                                    color: 'var(--amex-ink-faint)',
                                    display: 'inline-flex',
                                  }}
                                >
                                  {copiedKey === trkKey ? (
                                    <Check size={12} style={{ color: 'var(--amex-ok)' }} />
                                  ) : (
                                    <Copy size={12} />
                                  )}
                                </button>
                              )}
                            </div>
                          </td>
                          <td className="amex-mono" style={{ textAlign: 'right', fontWeight: 600, whiteSpace: 'nowrap' }}>
                            {p.peso > 0 ? `${p.peso} kg` : '—'}
                          </td>
                          <td>
                            <span className="amex-status-tag">{p.tipoEmpaque || 'CAJA'}</span>
                          </td>
                          <td>
                            <span className="amex-status-tag amex-status-tag--ok amex-mono">
                              {p.rackMiami || 'S/U'}
                            </span>
                          </td>
                          <td>
                            <span className={`amex-status-tag ${statusTag}`}>
                              {p.estado || 'RECIBIDO'}
                            </span>
                          </td>
                          <td className="amex-mono" style={{ whiteSpace: 'nowrap', fontSize: 11.5 }}>
                            <div style={{ color: 'var(--amex-ink)', fontWeight: 600 }}>{p.fechaRegistro}</div>
                            <div style={{ color: 'var(--amex-ink-muted)', fontSize: 10.5 }}>{p.horaRegistro}</div>
                          </td>
                          <td style={{ textAlign: 'center', whiteSpace: 'nowrap' }}>
                            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                              {photoList.length > 0 ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setPreviewImage({
                                      urls: photoList,
                                      index: 0,
                                      title: `${p.wr} · ${p.cliente}`,
                                    })
                                  }
                                  className="amex-btn"
                                  style={{ height: 26, fontSize: 11, padding: '0 8px' }}
                                >
                                  <ImageIcon size={12} />
                                  <span>{photoList.length > 1 ? `Fotos (${photoList.length})` : 'Foto'}</span>
                                </button>
                              ) : (
                                <span style={{ color: 'var(--amex-ink-faint)', fontSize: 11.5 }}>—</span>
                              )}

                              {displayTicket && (
                                <a
                                  href={displayTicket}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="amex-btn"
                                  style={{
                                    height: 26,
                                    fontSize: 11,
                                    padding: '0 8px',
                                    textDecoration: 'none',
                                    background: 'var(--amex-amber-bg)',
                                    borderColor: 'var(--amex-amber-border)',
                                    color: 'var(--amex-amber)',
                                  }}
                                >
                                  <FileText size={12} />
                                  <span>PDF</span>
                                </a>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      {/* Modal de vista previa de fotos */}
      {previewImage && (
        <div
          className="mtib-modal-backdrop"
          onClick={() => setPreviewImage(null)}
          role="dialog"
          aria-modal="true"
          aria-label={previewImage.title}
        >
          <div
            className="mtib-modal-panel mtib-modal-panel--compact"
            style={{ maxWidth: 720 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mtib-modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                <ImageIcon size={15} style={{ color: 'var(--amex-brand)', flexShrink: 0 }} />
                <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--amex-ink)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {previewImage.title}
                </span>
                {previewImage.urls.length > 1 && (
                  <span className="amex-status-tag amex-mono">
                    {previewImage.index + 1}/{previewImage.urls.length}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => setPreviewImage(null)}
                className="amex-btn amex-btn--ghost amex-btn--icon"
                aria-label="Cerrar vista previa"
              >
                <X size={16} />
              </button>
            </div>

            <div className="mtib-modal-body" style={{ alignItems: 'center', background: 'var(--amex-canvas)' }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={previewImage.urls[previewImage.index] || previewImage.urls[0]}
                alt={`Foto ${previewImage.title}`}
                style={{
                  maxWidth: '100%',
                  maxHeight: '62vh',
                  borderRadius: 6,
                  objectFit: 'contain',
                  border: '1px solid var(--amex-border)',
                }}
              />
              {previewImage.urls.length > 1 && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', justifyContent: 'center' }}>
                  <button
                    type="button"
                    onClick={() =>
                      setPreviewImage((prev) =>
                        prev ? { ...prev, index: (prev.index - 1 + prev.urls.length) % prev.urls.length } : null
                      )
                    }
                    className="amex-btn amex-btn--icon"
                    aria-label="Foto anterior"
                  >
                    <ChevronLeft size={14} />
                  </button>
                  {previewImage.urls.map((_, i) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() => setPreviewImage((prev) => (prev ? { ...prev, index: i } : null))}
                      className={`mtib-filter-pill amex-mono ${i === previewImage.index ? 'is-active' : ''}`}
                    >
                      {i + 1}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() =>
                      setPreviewImage((prev) =>
                        prev ? { ...prev, index: (prev.index + 1) % prev.urls.length } : null
                      )
                    }
                    className="amex-btn amex-btn--icon"
                    aria-label="Foto siguiente"
                  >
                    <ChevronRight size={14} />
                  </button>
                </div>
              )}
            </div>

            <div className="mtib-modal-footer">
              <span style={{ fontSize: 11.5, color: 'var(--amex-ink-muted)' }}>
                {previewImage.urls.length > 1 ? 'Flechas ← → para cambiar foto · Esc para cerrar' : 'Esc para cerrar'}
              </span>
              <a
                href={previewImage.urls[previewImage.index] || previewImage.urls[0]}
                target="_blank"
                rel="noopener noreferrer"
                className="amex-btn amex-btn--primary"
                style={{ textDecoration: 'none' }}
              >
                <span>Abrir imagen original</span>
                <ExternalLink size={13} />
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
