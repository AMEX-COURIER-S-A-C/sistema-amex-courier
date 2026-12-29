'use client';

import AppIcon from '@/components/ui/AppIcon';
import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { inventoryService } from '@/features/inventory/services/inventory.service';
import KardexView from '@/features/inventory/components/KardexView';
import { MovimientoKardex } from '@/types';
import { exportKardexToExcel } from '@/lib/excelExport';
import { supabase } from '@/lib/supabase/client';
import { confirmDialog, alertDialog } from '@/lib/dialog';
import { subscribeModuleResync } from '@/lib/sync/dataSyncBus';
import { useModuleBackgroundSync } from '@/lib/sync/useModuleBackgroundSync';
import { TableSkeleton } from '@/components/ui/Skeleton';
import {
  LIVE_PRESENCE_CHANNEL,
  type OnlineOperatorPresence,
} from '../hooks/useGlobalActivityAndPresence';
import { useUrlSubTab } from '@/lib/navigation/useUrlSubTab';
import '../styles/auditoria-mobile.css';

const AUDITORIA_SUB_TABS = ['radar', 'forense', 'papelera', 'productividad', 'kardex'] as const;
const AUDITORIA_SUB_TAB_LABELS: Record<GovernanceTab, string> = {
  radar: 'Radar en Vivo',
  forense: 'Forense',
  papelera: 'Papelera',
  productividad: 'Productividad',
  kardex: 'Kardex',
};

interface AuditRecord {
  id: string;
  usuario_id: string | null;
  usuario_nombre: string;
  usuario_email: string;
  modulo: string;
  accion: string;
  categoria?: string;
  severidad?: string;
  tabla_afectada?: string | null;
  registro_id: string | null;
  detalles: string | null;
  valores_anteriores: Record<string, unknown> | null;
  valores_nuevos: Record<string, unknown> | null;
  ip_origen: string | null;
  user_agent?: string | null;
  es_lote?: boolean;
  cantidad_afectada?: number;
  creado_en: string;
  _from_r2_archive?: boolean;
}

interface TrashItem {
  id: string;
  modulo: string;
  moduloLabel: string;
  titulo: string;
  detalle: string;
  eliminadoEn: string;
  eliminadoPor: string;
  motivo: string;
  esLote?: boolean;
  cantidadFilas?: number;
}

interface ProductivityUserRow {
  usuario_id: string;
  usuario_nombre: string;
  usuario_email: string;
  segundos_activos: number;
  sesiones_count: number;
  acciones_totales: number;
  creaciones_count: number;
  ediciones_count: number;
  eliminaciones_count: number;
  busquedas_count: number;
  exportaciones_count: number;
  impresiones_count: number;
  escaneos_count: number;
  ultimo_modulo: string;
  ultimo_dispositivo: string;
  ultima_ip: string;
  ultima_actividad_en: string;
  modulos_segundos: Record<string, number>;
}

type GovernanceTab = 'radar' | 'forense' | 'papelera' | 'productividad' | 'kardex';

function formatActiveDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m`;
  return `${s}s`;
}

function getSeverityStyle(severidad?: string) {
  switch (String(severidad || 'INFO').toUpperCase()) {
    case 'CRITICA':
      return { bg: 'var(--amex-danger-bg, #fef2f2)', color: 'var(--amex-danger, #991b1b)', border: 'var(--amex-danger-border, #fca5a5)', label: 'CRÍTICA' };
    case 'ALTA':
      return { bg: 'var(--amex-amber-bg, #fff7ed)', color: 'var(--amex-amber, #9a3412)', border: 'var(--amex-amber-border, #fdba74)', label: 'ALTA' };
    case 'MEDIA':
      return { bg: 'var(--amex-amber-bg, #fefce8)', color: 'var(--amex-amber, #854d0e)', border: 'var(--amex-amber-border, #fde047)', label: 'MEDIA' };
    default:
      return { bg: 'var(--amex-canvas, #f8fafc)', color: 'var(--amex-ink-secondary, #475569)', border: 'var(--amex-border-strong, #cbd5e1)', label: 'INFO' };
  }
}

export default function AuditoriaTab() {
  const [activeSubTab, setActiveSubTab] = useUrlSubTab<GovernanceTab>({
    moduleTab: 'auditoria',
    allowedValues: AUDITORIA_SUB_TABS,
    defaultValue: 'forense',
    labels: AUDITORIA_SUB_TAB_LABELS,
  });

  // 14.1 Radar en Vivo (Presencia Realtime sin impacto en disco)
  const [onlineUsers, setOnlineUsers] = useState<OnlineOperatorPresence[]>([]);

  // 14.2 Timeline Forense Universal
  const [logs, setLogs] = useState<AuditRecord[]>([]);
  const [includedR2Archive, setIncludedR2Archive] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [filterModulo, setFilterModulo] = useState<string>('TODOS');
  const [filterAccion, setFilterAccion] = useState<string>('TODOS');
  const [filterSeveridad, setFilterSeveridad] = useState<string>('TODOS');
  const [filterDateFrom, setFilterDateFrom] = useState<string>('');
  const [filterDateTo, setFilterDateTo] = useState<string>('');
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [expandedLogId, setExpandedLogId] = useState<string | null>(null);
  const [restoringId, setRestoringId] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<{ text: string; type: 'success' | 'error' } | null>(null);

  // 14.3 Papelera Centralizada Universal
  const [trashItems, setTrashItems] = useState<TrashItem[]>([]);
  const [isLoadingTrash, setIsLoadingTrash] = useState(false);
  const [trashFilterModulo, setTrashFilterModulo] = useState<string>('TODOS');
  const [trashSearch, setTrashSearch] = useState<string>('');
  const [actingTrashId, setActingTrashId] = useState<string | null>(null);

  // 14.4 Productividad por Usuario
  const [prodRows, setProdRows] = useState<ProductivityUserRow[]>([]);
  const [prodDays, setProdDays] = useState<number>(7);
  const [isLoadingProd, setIsLoadingProd] = useState(false);

  // Kardex WMS
  const [kardexList, setKardexList] = useState<MovimientoKardex[]>([]);
  const [kardexSearch, setKardexSearch] = useState('');
  const [kardexTypeFilter, setKardexTypeFilter] = useState('ALL');
  const [isLoadingKardex, setIsLoadingKardex] = useState(false);

  // Alertas de Riesgo (últimas 24h)
  const [riskSummary, setRiskSummary] = useState<{ riskCount24h: number; pendingRowSnapshots: number }>({
    riskCount24h: 0,
    pendingRowSnapshots: 0,
  });

  const fetchRiskSummary = useCallback(async () => {
    try {
      const res = await fetch('/api/auditoria?view=risk_summary', { cache: 'no-store' });
      if (!res.ok) return;
      const payload = await res.json();
      setRiskSummary({
        riskCount24h: Number(payload.riskCount24h || 0),
        pendingRowSnapshots: Number(payload.pendingRowSnapshots || 0),
      });
    } catch {
      // silencioso
    }
  }, []);

  const fetchAuditLogs = useCallback(async () => {
    setIsLoading(true);
    try {
      const params = new URLSearchParams({ view: 'timeline', limit: '150' });
      if (filterModulo !== 'TODOS') params.set('modulo', filterModulo);
      if (filterAccion !== 'TODOS') params.set('accion', filterAccion);
      if (filterSeveridad !== 'TODOS') params.set('severidad', filterSeveridad);
      if (filterDateFrom) params.set('dateFrom', filterDateFrom);
      if (filterDateTo) params.set('dateTo', filterDateTo);

      const response = await fetch(`/api/auditoria?${params.toString()}`, { cache: 'no-store' });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || 'No se pudo consultar la auditoría.');
      setLogs((payload.logs as AuditRecord[]) || []);
      setIncludedR2Archive(Boolean(payload.includedR2Archive));
    } catch (err) {
      console.warn('Error fetching auditoria_sistema:', err);
    } finally {
      setIsLoading(false);
    }
  }, [filterModulo, filterAccion, filterSeveridad, filterDateFrom, filterDateTo]);

  const fetchTrash = useCallback(async () => {
    setIsLoadingTrash(true);
    try {
      const response = await fetch('/api/auditoria?view=trash', { cache: 'no-store' });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || 'No se pudo consultar la papelera centralizada.');
      setTrashItems((payload.trash as TrashItem[]) || []);
    } catch (err) {
      console.warn('Error fetching universal trash:', err);
    } finally {
      setIsLoadingTrash(false);
    }
  }, []);

  const fetchProductivity = useCallback(async () => {
    setIsLoadingProd(true);
    try {
      const response = await fetch(`/api/auditoria?view=productivity&days=${prodDays}`, { cache: 'no-store' });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || 'No se pudo consultar la productividad.');
      setProdRows((payload.usuarios as ProductivityUserRow[]) || []);
    } catch (err) {
      console.warn('Error fetching productivity:', err);
    } finally {
      setIsLoadingProd(false);
    }
  }, [prodDays]);

  const fetchKardexLogs = useCallback(async () => {
    setIsLoadingKardex(true);
    try {
      const data = await inventoryService.getKardex(200);
      setKardexList(data);
    } catch (err) {
      console.error('Error fetching kardex in auditoria:', err);
    } finally {
      setIsLoadingKardex(false);
    }
  }, []);

  useEffect(() => {
    void fetchRiskSummary();
    void fetchAuditLogs();
  }, [fetchAuditLogs, fetchRiskSummary]);

  useEffect(() => {
    if (activeSubTab === 'papelera') void fetchTrash();
    if (activeSubTab === 'productividad') void fetchProductivity();
  }, [activeSubTab, fetchTrash, fetchProductivity]);

  // Suscripción Realtime a Presencia en Vivo (Radar 14.1)
  useEffect(() => {
    const channel = supabase.channel(LIVE_PRESENCE_CHANNEL);
    const syncState = () => {
      const state = channel.presenceState<OnlineOperatorPresence>();
      const flattened: OnlineOperatorPresence[] = [];
      Object.values(state).forEach((entries) => {
        if (Array.isArray(entries) && entries.length > 0) {
          flattened.push(entries[entries.length - 1]);
        }
      });
      flattened.sort((a, b) => a.nombre.localeCompare(b.nombre));
      setOnlineUsers(flattened);
    };

    channel
      .on('presence', { event: 'sync' }, syncState)
      .on('presence', { event: 'join' }, syncState)
      .on('presence', { event: 'leave' }, syncState)
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, []);

  // Suscripción Realtime Kardex WMS
  useEffect(() => {
    void fetchKardexLogs();
    const kardexChannel = supabase
      .channel('auditoria_kardex_realtime')
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'movimientos_kardex' },
        (payload) => {
          const row = payload.new as Record<string, unknown>;
          if (!row) return;
          setKardexList((prev) => [
            {
              id: String(row.id),
              paqueteId: String(row.paquete_id || ''),
              codigoPaquete: String(row.codigo_paquete || ''),
              consignatario: String(row.consignatario || ''),
              origenDescripcion: String(row.origen_descripcion || ''),
              destinoDescripcion: String(row.destino_descripcion || ''),
              tipoMovimiento: String(row.tipo_movimiento || '') as MovimientoKardex['tipoMovimiento'],
              motivo: String(row.motivo || ''),
              usuarioOperador: String(row.usuario_operador || 'Operador AMEX'),
              creadoEn: String(row.creado_en || new Date().toISOString()),
            },
            ...prev,
          ]);
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(kardexChannel);
    };
  }, [fetchKardexLogs]);

  useEffect(() => {
    return subscribeModuleResync(() => {
      void fetchRiskSummary();
      void fetchAuditLogs();
      if (activeSubTab === 'papelera') void fetchTrash();
      if (activeSubTab === 'productividad') void fetchProductivity();
      void fetchKardexLogs();
    });
  }, [activeSubTab, fetchAuditLogs, fetchTrash, fetchProductivity, fetchKardexLogs, fetchRiskSummary]);

  useModuleBackgroundSync(
    (isLoading && logs.length > 0) ||
      (isLoadingTrash && trashItems.length > 0) ||
      (isLoadingProd && prodRows.length > 0) ||
      (isLoadingKardex && kardexList.length > 0)
  );

  const filteredLogs = useMemo(() => {
    const q = searchTerm.toLowerCase().trim();
    if (!q) return logs;
    return logs.filter(
      (item) =>
        item.usuario_nombre.toLowerCase().includes(q) ||
        item.usuario_email.toLowerCase().includes(q) ||
        item.modulo.toLowerCase().includes(q) ||
        (item.registro_id && item.registro_id.toLowerCase().includes(q)) ||
        (item.detalles && item.detalles.toLowerCase().includes(q))
    );
  }, [logs, searchTerm]);

  const filteredTrash = useMemo(() => {
    return trashItems.filter((item) => {
      if (trashFilterModulo !== 'TODOS' && item.modulo !== trashFilterModulo) return false;
      const q = trashSearch.toLowerCase().trim();
      if (!q) return true;
      return (
        item.titulo.toLowerCase().includes(q) ||
        item.moduloLabel.toLowerCase().includes(q) ||
        item.eliminadoPor.toLowerCase().includes(q) ||
        item.detalle.toLowerCase().includes(q)
      );
    });
  }, [trashItems, trashFilterModulo, trashSearch]);

  const filteredKardex = useMemo(() => {
    return kardexList.filter((k) => {
      const q = kardexSearch.toLowerCase().trim();
      const matchesSearch =
        !q ||
        (k.codigoPaquete || '').toLowerCase().includes(q) ||
        (k.consignatario || '').toLowerCase().includes(q) ||
        (k.origenDescripcion || '').toLowerCase().includes(q) ||
        (k.destinoDescripcion || '').toLowerCase().includes(q) ||
        (k.usuarioOperador || '').toLowerCase().includes(q);
      const matchesType = kardexTypeFilter === 'ALL' || k.tipoMovimiento === kardexTypeFilter;
      return matchesSearch && matchesType;
    });
  }, [kardexList, kardexSearch, kardexTypeFilter]);

  const handleRestoreFromTimeline = async (log: AuditRecord) => {
    if (!log.registro_id) {
      await alertDialog({
        title: 'Identificador no disponible',
        message: 'Este evento no tiene identificador de registro para restaurar.',
        variant: 'warning',
      });
      return;
    }
    const ok = await confirmDialog({
      title: 'Restaurar registro',
      message: `¿Restaurar ${log.registro_id} en ${log.modulo}?`,
      confirmText: 'Sí, restaurar',
      variant: 'info',
    });
    if (!ok) return;

    setRestoringId(log.id);
    setStatusMessage(null);
    try {
      const res = await fetch('/api/auditoria', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          modulo: log.modulo,
          registro_id: log.registro_id,
          audit_log_id: log.id,
        }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.error || 'No se pudo restaurar el registro.');
      setStatusMessage({ text: `Registro restaurado correctamente en ${log.modulo}.`, type: 'success' });
      await fetchAuditLogs();
      void fetchRiskSummary();
    } catch (err) {
      setStatusMessage({
        text: err instanceof Error ? err.message : 'Error restaurando el registro.',
        type: 'error',
      });
    } finally {
      setRestoringId(null);
    }
  };

  const handleRestoreTrashItem = async (item: TrashItem) => {
    const ok = await confirmDialog({
      title: 'Restaurar desde Papelera',
      message: `¿Deseas restaurar "${item.titulo}" a ${item.moduloLabel}?`,
      confirmText: 'Restaurar ahora',
      variant: 'info',
    });
    if (!ok) return;

    setActingTrashId(item.id);
    setStatusMessage(null);
    try {
      const res = await fetch('/api/auditoria', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          modulo: item.modulo,
          registro_id: item.id,
          audit_log_id: `trash-ui-${item.id}`,
        }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.error || 'No se pudo restaurar.');
      setTrashItems((prev) => prev.filter((t) => !(t.id === item.id && t.modulo === item.modulo)));
      setStatusMessage({
        text: `✓ "${item.titulo}" restaurado correctamente en ${item.moduloLabel}.`,
        type: 'success',
      });
      void fetchRiskSummary();
    } catch (err) {
      setStatusMessage({
        text: err instanceof Error ? err.message : 'Error restaurando desde papelera.',
        type: 'error',
      });
    } finally {
      setActingTrashId(null);
    }
  };

  const handlePermanentDeleteTrashItem = async (item: TrashItem) => {
    const ok = await confirmDialog({
      title: 'Eliminar DEFINITIVAMENTE',
      message: `Esta acción NO se puede deshacer. ¿Eliminar definitivamente "${item.titulo}" de la Papelera?`,
      confirmText: 'Sí, eliminar para siempre',
      variant: 'danger',
    });
    if (!ok) return;

    setActingTrashId(item.id);
    setStatusMessage(null);
    try {
      const res = await fetch(
        `/api/auditoria?modulo=${encodeURIComponent(item.modulo)}&id=${encodeURIComponent(item.id)}`,
        { method: 'DELETE' }
      );
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.error || 'No se pudo eliminar definitivamente.');
      setTrashItems((prev) => prev.filter((t) => !(t.id === item.id && t.modulo === item.modulo)));
      setStatusMessage({ text: `Eliminado definitivamente: "${item.titulo}".`, type: 'success' });
      void fetchRiskSummary();
    } catch (err) {
      setStatusMessage({
        text: err instanceof Error ? err.message : 'Error eliminando definitivamente.',
        type: 'error',
      });
    } finally {
      setActingTrashId(null);
    }
  };

  const handleRefreshActive = () => {
    void fetchRiskSummary();
    if (activeSubTab === 'forense') void fetchAuditLogs();
    if (activeSubTab === 'papelera') void fetchTrash();
    if (activeSubTab === 'productividad') void fetchProductivity();
    if (activeSubTab === 'kardex') void fetchKardexLogs();
  };

  const tabButtonStyle = (id: GovernanceTab, activeBg: string) => ({
    padding: '9px 14px',
    borderRadius: '10px',
    border: activeSubTab === id ? 'none' : '1px solid var(--amex-border, #e2e8f0)',
    background: activeSubTab === id ? activeBg : 'var(--amex-surface, #ffffff)',
    color: activeSubTab === id ? '#ffffff' : 'var(--amex-ink-secondary, #475569)',
    fontWeight: 800,
    fontSize: '12.5px',
    cursor: 'pointer',
    display: 'inline-flex',
    alignItems: 'center',
    gap: '7px',
    boxShadow: activeSubTab === id ? '0 3px 8px rgba(15,23,42,0.16)' : 'none',
    whiteSpace: 'nowrap' as const,
  });

  return (
    <div className="auditoria-shell amex-page-canvas">
      {/* Cabecera plana corporativa */}
      <header
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          paddingBottom: 12,
          borderBottom: '1px solid var(--amex-border, #e2e6ed)',
          flexWrap: 'wrap',
          gap: '10px 16px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
          <h1
            style={{
              fontSize: 16,
              fontWeight: 700,
              letterSpacing: '-0.015em',
              color: 'var(--amex-ink, #0f172a)',
              margin: 0,
              display: 'inline-flex',
              alignItems: 'center',
              gap: 8,
            }}
          >
            <span>Auditoría & Gobernanza</span>
            <span className="amex-status-tag amex-mono" style={{ fontSize: 10.5 }}>14</span>
          </h1>
          <span style={{ fontSize: 12, color: 'var(--amex-ink-muted, #64748b)' }}>
            Radar en vivo, trazabilidad forense, papelera universal y productividad
          </span>
          {riskSummary.riskCount24h > 0 && (
            <span className="amex-status-tag amex-status-tag--danger">
              <span className="amex-dot" style={{ background: '#b91c1c' }} />
              {riskSummary.riskCount24h} alerta(s) 24h
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={handleRefreshActive}
          className="amex-btn"
        >
          <AppIcon className="fa-solid fa-arrows-rotate" />
          Actualizar
        </button>
      </header>

      {/* Selector de Sub-Centros */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginBottom: '16px' }}>
        <button type="button" onClick={() => setActiveSubTab('radar')} style={tabButtonStyle('radar', '#059669')}>
          <AppIcon className="fa-solid fa-tower-broadcast" />
          14.1 Radar en Vivo ({onlineUsers.length})
        </button>
        <button type="button" onClick={() => setActiveSubTab('forense')} style={tabButtonStyle('forense', '#0f172a')}>
          <AppIcon className="fa-solid fa-timeline" />
          14.2 Timeline Forense
        </button>
        <button type="button" onClick={() => setActiveSubTab('papelera')} style={tabButtonStyle('papelera', '#dc2626')}>
          <AppIcon className="fa-solid fa-trash-arrow-up" />
          14.3 Papelera Universal
          {riskSummary.pendingRowSnapshots > 0 && (
            <span style={{ background: 'rgba(255,255,255,0.22)', padding: '1px 6px', borderRadius: '999px', fontSize: '11px' }}>
              +{riskSummary.pendingRowSnapshots} lotes
            </span>
          )}
        </button>
        <button type="button" onClick={() => setActiveSubTab('productividad')} style={tabButtonStyle('productividad', '#2563eb')}>
          <AppIcon className="fa-solid fa-chart-column" />
          14.4 Productividad
        </button>
        <button type="button" onClick={() => setActiveSubTab('kardex')} style={tabButtonStyle('kardex', '#7c3aed')}>
          <AppIcon className="fa-solid fa-boxes-stacked" />
          Kardex WMS
        </button>
      </div>

      {statusMessage && (
        <div
          style={{
            marginBottom: '14px',
            padding: '10px 14px',
            borderRadius: '10px',
            fontWeight: 700,
            fontSize: '13px',
            background: statusMessage.type === 'success' ? 'var(--amex-ok-bg, #ecfdf5)' : 'var(--amex-danger-bg, #fef2f2)',
            color: statusMessage.type === 'success' ? 'var(--amex-ok, #065f46)' : 'var(--amex-danger, #991b1b)',
            border: `1px solid ${statusMessage.type === 'success' ? '#6ee7b7' : 'var(--amex-danger-border, #fca5a5)'}`,
          }}
        >
          {statusMessage.text}
        </div>
      )}

      {/* ==================== 14.1 RADAR EN VIVO ==================== */}
      {activeSubTab === 'radar' && (
        <div style={{ background: 'var(--amex-surface, #ffffff)', border: '1px solid var(--amex-border, #e2e8f0)', borderRadius: '14px', padding: '18px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px', flexWrap: 'wrap', gap: '8px' }}>
            <h2 style={{ margin: 0, fontSize: '16px', fontWeight: 900, color: 'var(--amex-ink, #0f172a)' }}>
              🟢 Operadores conectados ahora mismo ({onlineUsers.length})
            </h2>
            <span style={{ fontSize: '12px', color: 'var(--amex-ink-muted, #64748b)' }}>
              Sincronizado por Supabase Realtime Presence (0 escrituras en disco por latido)
            </span>
          </div>

          {onlineUsers.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '36px', color: 'var(--amex-ink-muted, #64748b)', fontSize: '13px' }}>
              Aún no se detectan otros operadores conectados en este canal.
            </div>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(270px, 1fr))', gap: '12px' }}>
              {onlineUsers.map((u) => (
                <div
                  key={`${u.userId}-${u.tabId}`}
                  style={{
                    border: '1px solid #d1fae5',
                    background: 'linear-gradient(180deg, var(--amex-ok-bg, #f0fdf4) 0%, var(--amex-surface, #ffffff) 100%)',
                    borderRadius: '12px',
                    padding: '14px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '6px',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                    <strong style={{ fontSize: '14px', color: 'var(--amex-ink, #0f172a)' }}>{u.nombre}</strong>
                    <span style={{ fontSize: '10.5px', fontWeight: 800, background: '#10b981', color: '#fff', padding: '2px 8px', borderRadius: '999px' }}>
                      ONLINE
                    </span>
                  </div>
                  <div style={{ fontSize: '12px', color: 'var(--amex-ink-secondary, #475569)' }}>{u.email}</div>
                  <div style={{ fontSize: '12px', fontWeight: 800, color: 'var(--amex-brand, #1d4ed8)', marginTop: '4px' }}>
                    📍 Módulo actual: {u.modulo}
                  </div>
                  <div style={{ fontSize: '11.5px', color: 'var(--amex-ink-muted, #64748b)' }}>
                    💻 {u.dispositivo} • Rol: {u.rol}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ==================== 14.2 TIMELINE FORENSE UNIVERSAL ==================== */}
      {activeSubTab === 'forense' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div style={{ background: 'var(--amex-surface, #ffffff)', border: '1px solid var(--amex-border, #e2e8f0)', borderRadius: '12px', padding: '14px', display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'center' }}>
            <input
              type="text"
              placeholder="Buscar usuario, WR, detalle o ID..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              style={{ flex: '1 1 220px', padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--amex-border-strong, #cbd5e1)', fontSize: '13px' }}
            />
            <select value={filterModulo} onChange={(e) => setFilterModulo(e.target.value)} style={{ padding: '8px 10px', borderRadius: '8px', border: '1px solid var(--amex-border-strong, #cbd5e1)', fontSize: '12.5px', fontWeight: 700 }}>
              <option value="TODOS">Todos los Módulos</option>
              <option value="AMEX_EXCEL">AMEX Excel</option>
              <option value="INVENTARIO">Inventario</option>
              <option value="COBROS">Cobros</option>
              <option value="CLIENTES">Clientes</option>
              <option value="ESCANER">Escáner</option>
              <option value="ROTULOS">Rótulos</option>
              <option value="BOLETAS_SHALOM">Boletas Shalom</option>
              <option value="FORMATO_ENTREGA">Formato Entrega</option>
              <option value="INVOICES_USA">Invoices USA</option>
              <option value="USUARIOS">Usuarios & Permisos</option>
              <option value="DESPACHO_RUTAS">Rutas & Despacho</option>
              <option value="MANIFIESTOS_TIB">Manifiestos TIB</option>
            </select>
            <select value={filterAccion} onChange={(e) => setFilterAccion(e.target.value)} style={{ padding: '8px 10px', borderRadius: '8px', border: '1px solid var(--amex-border-strong, #cbd5e1)', fontSize: '12.5px', fontWeight: 700 }}>
              <option value="TODOS">Todas las Acciones</option>
              <option value="LOGIN">Login / Sesión</option>
              <option value="VER_MODULO">Ver Módulo</option>
              <option value="BUSCAR">Buscar</option>
              <option value="CREAR">Crear</option>
              <option value="EDITAR">Editar</option>
              <option value="PEGAR_LOTE">Pegar Lote Excel</option>
              <option value="LIMPIAR_FILAS">Limpiar Filas Excel</option>
              <option value="ELIMINAR_SOFT">Enviado a Papelera</option>
              <option value="RESTAURAR">Restaurar</option>
              <option value="ELIMINAR_DEFINITIVO">Borrado Definitivo</option>
              <option value="EXPORTAR">Exportar</option>
              <option value="IMPRIMIR">Imprimir</option>
            </select>
            <select value={filterSeveridad} onChange={(e) => setFilterSeveridad(e.target.value)} style={{ padding: '8px 10px', borderRadius: '8px', border: '1px solid var(--amex-border-strong, #cbd5e1)', fontSize: '12.5px', fontWeight: 700 }}>
              <option value="TODOS">Toda Severidad</option>
              <option value="CRITICA">Crítica</option>
              <option value="ALTA">Alta</option>
              <option value="MEDIA">Media</option>
              <option value="INFO">Info</option>
            </select>
            <input type="date" value={filterDateFrom} onChange={(e) => setFilterDateFrom(e.target.value)} title="Desde fecha (lee archivo frío R2 si >60 días)" style={{ padding: '7px 8px', borderRadius: '8px', border: '1px solid var(--amex-border-strong, #cbd5e1)', fontSize: '12px' }} />
            <input type="date" value={filterDateTo} onChange={(e) => setFilterDateTo(e.target.value)} title="Hasta fecha" style={{ padding: '7px 8px', borderRadius: '8px', border: '1px solid var(--amex-border-strong, #cbd5e1)', fontSize: '12px' }} />
          </div>

          {includedR2Archive && (
            <div style={{ background: 'var(--amex-brand-subtle, #eff6ff)', border: '1px solid var(--amex-brand-border, #bfdbfe)', color: 'var(--amex-brand, #1d4ed8)', padding: '8px 12px', borderRadius: '8px', fontSize: '12px', fontWeight: 700 }}>
              ❄️ Esta vista incluye eventos antiguos leídos de forma transparente desde el archivo comprimido en Cloudflare R2.
            </div>
          )}

          <div style={{ background: 'var(--amex-surface, #ffffff)', border: '1px solid var(--amex-border, #e2e8f0)', borderRadius: '12px', overflow: 'hidden' }}>
            {isLoading && logs.length === 0 ? (
              <div style={{ padding: '20px' }}><TableSkeleton rows={6} /></div>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '12.5px' }}>
                  <thead>
                    <tr style={{ background: 'var(--amex-canvas, #f8fafc)', borderBottom: '1px solid var(--amex-border, #e2e8f0)', color: 'var(--amex-ink-secondary, #475569)', fontWeight: 800 }}>
                      <th style={{ padding: '11px 14px' }}>Fecha / Hora</th>
                      <th style={{ padding: '11px 14px' }}>Operador</th>
                      <th style={{ padding: '11px 14px' }}>Módulo / Acción</th>
                      <th style={{ padding: '11px 14px' }}>Riesgo</th>
                      <th style={{ padding: '11px 14px' }}>Detalle</th>
                      <th style={{ padding: '11px 14px', textAlign: 'right' }}>Acciones</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredLogs.map((log) => {
                      const sev = getSeverityStyle(log.severidad);
                      const isExpanded = expandedLogId === log.id;
                      const hasDiff = Boolean(log.valores_anteriores || log.valores_nuevos);
                      return (
                        <React.Fragment key={log.id}>
                          <tr style={{ borderBottom: '1px solid var(--amex-border-subtle, #f1f5f9)', background: log._from_r2_archive ? 'var(--amex-canvas, #f8fafc)' : 'var(--amex-surface, #ffffff)' }}>
                            <td style={{ padding: '10px 14px', whiteSpace: 'nowrap', color: 'var(--amex-ink-secondary, #475569)', fontSize: '12px' }}>
                              {new Date(log.creado_en).toLocaleString('es-PE')}
                              {log._from_r2_archive && (
                                <div style={{ fontSize: '10px', color: 'var(--amex-brand, #2563eb)', fontWeight: 800 }}>❄️ Archivo R2</div>
                              )}
                            </td>
                            <td style={{ padding: '10px 14px' }}>
                              <div style={{ fontWeight: 800, color: 'var(--amex-ink, #0f172a)' }}>{log.usuario_nombre}</div>
                              <div style={{ fontSize: '11px', color: 'var(--amex-ink-muted, #64748b)' }}>
                                {log.usuario_email} {log.ip_origen ? `• ${log.ip_origen}` : ''}
                              </div>
                            </td>
                            <td style={{ padding: '10px 14px' }}>
                              <div style={{ fontWeight: 800, color: 'var(--amex-ink, #1e293b)' }}>{log.modulo}</div>
                              <span style={{ fontSize: '11px', fontWeight: 700, color: 'var(--amex-brand, #2563eb)' }}>{log.accion}</span>
                            </td>
                            <td style={{ padding: '10px 14px' }}>
                              <span style={{ background: sev.bg, color: sev.color, border: `1px solid ${sev.border}`, padding: '2px 8px', borderRadius: '999px', fontSize: '10.5px', fontWeight: 900 }}>
                                {sev.label}
                              </span>
                            </td>
                            <td style={{ padding: '10px 14px', maxWidth: '380px', color: 'var(--amex-ink-secondary, #334155)' }}>
                              {log.detalles || log.registro_id || '—'}
                            </td>
                            <td style={{ padding: '10px 14px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                              {hasDiff && (
                                <button
                                  type="button"
                                  onClick={() => setExpandedLogId(isExpanded ? null : log.id)}
                                  style={{ background: 'var(--amex-surface-subtle, #f1f5f9)', border: '1px solid var(--amex-border-strong, #cbd5e1)', borderRadius: '6px', padding: '4px 8px', fontSize: '11px', fontWeight: 700, cursor: 'pointer', marginRight: '6px' }}
                                >
                                  {isExpanded ? 'Ocultar Diff' : 'Antes/Después'}
                                </button>
                              )}
                              {log.accion === 'ELIMINAR_SOFT' && log.registro_id && !log._from_r2_archive && (
                                <button
                                  type="button"
                                  onClick={() => void handleRestoreFromTimeline(log)}
                                  disabled={restoringId === log.id}
                                  style={{ background: '#059669', color: '#fff', border: 'none', borderRadius: '6px', padding: '4px 10px', fontSize: '11px', fontWeight: 800, cursor: 'pointer' }}
                                >
                                  {restoringId === log.id ? '...' : 'Restaurar'}
                                </button>
                              )}
                            </td>
                          </tr>
                          {isExpanded && (
                            <tr style={{ background: 'var(--amex-canvas, #f8fafc)', borderBottom: '1px solid var(--amex-border, #e2e8f0)' }}>
                              <td colSpan={6} style={{ padding: '12px 16px' }}>
                                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '12px' }}>
                                  <div style={{ background: 'var(--amex-danger-bg, #fef2f2)', border: '1px solid var(--amex-danger-border, #fecaca)', borderRadius: '8px', padding: '10px' }}>
                                    <div style={{ fontSize: '11px', fontWeight: 900, color: 'var(--amex-danger, #991b1b)', marginBottom: '6px' }}>VALORES ANTERIORES</div>
                                    <pre style={{ margin: 0, fontSize: '11px', whiteSpace: 'pre-wrap', wordBreak: 'break-word', color: 'var(--amex-danger, #7f1d1d)' }}>
                                      {JSON.stringify(log.valores_anteriores || {}, null, 2)}
                                    </pre>
                                  </div>
                                  <div style={{ background: 'var(--amex-ok-bg, #f0fdf4)', border: '1px solid var(--amex-ok-border, #bbf7d0)', borderRadius: '8px', padding: '10px' }}>
                                    <div style={{ fontSize: '11px', fontWeight: 900, color: 'var(--amex-ok, #166534)', marginBottom: '6px' }}>VALORES NUEVOS</div>
                                    <pre style={{ margin: 0, fontSize: '11px', whiteSpace: 'pre-wrap', wordBreak: 'break-word', color: 'var(--amex-ok, #14532d)' }}>
                                      {JSON.stringify(log.valores_nuevos || {}, null, 2)}
                                    </pre>
                                  </div>
                                </div>
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })}
                    {filteredLogs.length === 0 && (
                      <tr>
                        <td colSpan={6} style={{ textAlign: 'center', padding: '28px', color: 'var(--amex-ink-muted, #64748b)' }}>
                          No hay eventos registrados con esos filtros.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================== 14.3 PAPELERA CENTRALIZADA UNIVERSAL ==================== */}
      {activeSubTab === 'papelera' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div style={{ background: 'var(--amex-surface, #ffffff)', border: '1px solid var(--amex-border, #e2e8f0)', borderRadius: '12px', padding: '14px', display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'center' }}>
            <input
              type="text"
              placeholder="Buscar en papelera de todos los módulos..."
              value={trashSearch}
              onChange={(e) => setTrashSearch(e.target.value)}
              style={{ flex: '1 1 240px', padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--amex-border-strong, #cbd5e1)', fontSize: '13px' }}
            />
            <select value={trashFilterModulo} onChange={(e) => setTrashFilterModulo(e.target.value)} style={{ padding: '8px 10px', borderRadius: '8px', border: '1px solid var(--amex-border-strong, #cbd5e1)', fontSize: '12.5px', fontWeight: 700 }}>
              <option value="TODOS">Todos los Módulos ({trashItems.length})</option>
              <option value="AMEX_EXCEL">2. AMEX Excel (Hojas)</option>
              <option value="AMEX_EXCEL_LOTE">2. AMEX Excel (Filas Borradas)</option>
              <option value="INVENTARIO">3. Inventario (Paquetes)</option>
              <option value="ESTANTERIAS">3. Estanterías</option>
              <option value="COBROS">4. Cobros</option>
              <option value="CLIENTES">5. Clientes</option>
              <option value="ROTULOS">8. Rótulos</option>
              <option value="BOLETAS_SHALOM">9. Boletas Shalom</option>
              <option value="FORMATO_ENTREGA">10. Formato de Entrega</option>
              <option value="INVOICES_USA">11. Invoices USA</option>
              <option value="DESPACHO_RUTAS">16. Rutas & Despacho</option>
              <option value="MANIFIESTOS_TIB">17. Manifiestos TIB</option>
            </select>
          </div>

          <div style={{ background: 'var(--amex-surface, #ffffff)', border: '1px solid var(--amex-border, #e2e8f0)', borderRadius: '12px', overflow: 'hidden' }}>
            {isLoadingTrash && trashItems.length === 0 ? (
              <div style={{ padding: '20px' }}><TableSkeleton rows={5} /></div>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '12.5px' }}>
                  <thead>
                    <tr style={{ background: 'var(--amex-danger-bg, #fef2f2)', borderBottom: '1px solid var(--amex-danger-border, #fecaca)', color: 'var(--amex-danger, #991b1b)', fontWeight: 800 }}>
                      <th style={{ padding: '11px 14px' }}>Módulo</th>
                      <th style={{ padding: '11px 14px' }}>Registro / Lote</th>
                      <th style={{ padding: '11px 14px' }}>Eliminado Por</th>
                      <th style={{ padding: '11px 14px' }}>Fecha</th>
                      <th style={{ padding: '11px 14px', textAlign: 'right' }}>Acciones</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredTrash.map((item) => (
                      <tr key={`${item.modulo}-${item.id}`} style={{ borderBottom: '1px solid var(--amex-border-subtle, #f1f5f9)' }}>
                        <td style={{ padding: '10px 14px', fontWeight: 800, color: 'var(--amex-ink, #0f172a)', whiteSpace: 'nowrap' }}>
                          {item.moduloLabel}
                        </td>
                        <td style={{ padding: '10px 14px' }}>
                          <div style={{ fontWeight: 800, color: 'var(--amex-ink, #0f172a)' }}>{item.titulo}</div>
                          <div style={{ fontSize: '11.5px', color: 'var(--amex-ink-muted, #64748b)' }}>{item.detalle}</div>
                        </td>
                        <td style={{ padding: '10px 14px', color: 'var(--amex-ink-secondary, #334155)' }}>
                          <div>{item.eliminadoPor}</div>
                          <div style={{ fontSize: '11px', color: 'var(--amex-ink-faint, #94a3b8)' }}>{item.motivo}</div>
                        </td>
                        <td style={{ padding: '10px 14px', whiteSpace: 'nowrap', color: 'var(--amex-ink-muted, #64748b)' }}>
                          {new Date(item.eliminadoEn).toLocaleString('es-PE')}
                        </td>
                        <td style={{ padding: '10px 14px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                          <button
                            type="button"
                            disabled={actingTrashId === item.id}
                            onClick={() => void handleRestoreTrashItem(item)}
                            style={{ background: '#059669', color: '#fff', border: 'none', borderRadius: '6px', padding: '6px 12px', fontSize: '11.5px', fontWeight: 800, cursor: 'pointer', marginRight: '6px' }}
                          >
                            Restaurar 1-Clic
                          </button>
                          <button
                            type="button"
                            disabled={actingTrashId === item.id}
                            onClick={() => void handlePermanentDeleteTrashItem(item)}
                            style={{ background: 'var(--amex-surface, #ffffff)', color: 'var(--amex-danger, #dc2626)', border: '1px solid var(--amex-danger-border, #fca5a5)', borderRadius: '6px', padding: '6px 10px', fontSize: '11.5px', fontWeight: 800, cursor: 'pointer' }}
                          >
                            Borrar Definitivo
                          </button>
                        </td>
                      </tr>
                    ))}
                    {filteredTrash.length === 0 && (
                      <tr>
                        <td colSpan={5} style={{ textAlign: 'center', padding: '32px', color: 'var(--amex-ink-muted, #64748b)' }}>
                          La Papelera Universal está vacía. ¡Todos los módulos protegidos!
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================== 14.4 PRODUCTIVIDAD POR USUARIO ==================== */}
      {activeSubTab === 'productividad' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'var(--amex-surface, #ffffff)', border: '1px solid var(--amex-border, #e2e8f0)', borderRadius: '12px', padding: '12px 16px', flexWrap: 'wrap', gap: '10px' }}>
            <strong style={{ fontSize: '14px', color: 'var(--amex-ink, #0f172a)' }}>
              📊 Rendimiento & Tiempo Activo Real por Operador (se pausa tras 60s inactivo)
            </strong>
            <div style={{ display: 'flex', gap: '6px' }}>
              {[1, 7, 30].map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setProdDays(d)}
                  style={{
                    padding: '6px 12px',
                    borderRadius: '8px',
                    border: '1px solid var(--amex-border-strong, #cbd5e1)',
                    background: prodDays === d ? '#2563eb' : 'var(--amex-canvas, #f8fafc)',
                    color: prodDays === d ? '#fff' : 'var(--amex-ink-secondary, #334155)',
                    fontWeight: 800,
                    fontSize: '12px',
                    cursor: 'pointer',
                  }}
                >
                  {d === 1 ? 'Hoy' : `${d} días`}
                </button>
              ))}
            </div>
          </div>

          <div style={{ background: 'var(--amex-surface, #ffffff)', border: '1px solid var(--amex-border, #e2e8f0)', borderRadius: '12px', overflow: 'hidden' }}>
            {isLoadingProd && prodRows.length === 0 ? (
              <div style={{ padding: '20px' }}><TableSkeleton rows={5} /></div>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '12.5px' }}>
                  <thead>
                    <tr style={{ background: 'var(--amex-brand-subtle, #eff6ff)', borderBottom: '1px solid var(--amex-brand-border, #bfdbfe)', color: 'var(--amex-brand, #1e3a8a)', fontWeight: 800 }}>
                      <th style={{ padding: '11px 14px' }}>Operador</th>
                      <th style={{ padding: '11px 14px' }}>Tiempo Activo</th>
                      <th style={{ padding: '11px 14px' }}>Sesiones</th>
                      <th style={{ padding: '11px 14px' }}>Acciones</th>
                      <th style={{ padding: '11px 14px' }}>Creados</th>
                      <th style={{ padding: '11px 14px' }}>Editados</th>
                      <th style={{ padding: '11px 14px' }}>Papelera</th>
                      <th style={{ padding: '11px 14px' }}>Búsquedas</th>
                      <th style={{ padding: '11px 14px' }}>Export./Imp.</th>
                      <th style={{ padding: '11px 14px' }}>Último Módulo</th>
                    </tr>
                  </thead>
                  <tbody>
                    {prodRows.map((u) => (
                      <tr key={u.usuario_email} style={{ borderBottom: '1px solid var(--amex-border-subtle, #f1f5f9)' }}>
                        <td style={{ padding: '10px 14px' }}>
                          <div style={{ fontWeight: 800, color: 'var(--amex-ink, #0f172a)' }}>{u.usuario_nombre}</div>
                          <div style={{ fontSize: '11px', color: 'var(--amex-ink-muted, #64748b)' }}>
                            {u.usuario_email} • {u.ultimo_dispositivo}
                          </div>
                        </td>
                        <td style={{ padding: '10px 14px', fontWeight: 900, color: '#059669' }}>
                          {formatActiveDuration(u.segundos_activos)}
                        </td>
                        <td style={{ padding: '10px 14px' }}>{u.sesiones_count}</td>
                        <td style={{ padding: '10px 14px', fontWeight: 800 }}>{u.acciones_totales}</td>
                        <td style={{ padding: '10px 14px', color: 'var(--amex-ok, #15803d)', fontWeight: 700 }}>{u.creaciones_count}</td>
                        <td style={{ padding: '10px 14px', color: 'var(--amex-brand, #1d4ed8)', fontWeight: 700 }}>{u.ediciones_count}</td>
                        <td style={{ padding: '10px 14px', color: u.eliminaciones_count > 5 ? 'var(--amex-danger, #dc2626)' : 'var(--amex-ink-muted, #64748b)', fontWeight: 700 }}>
                          {u.eliminaciones_count}
                        </td>
                        <td style={{ padding: '10px 14px' }}>{u.busquedas_count}</td>
                        <td style={{ padding: '10px 14px' }}>
                          {u.exportaciones_count} / {u.impresiones_count}
                        </td>
                        <td style={{ padding: '10px 14px', fontSize: '11.5px', color: 'var(--amex-ink-secondary, #475569)' }}>
                          <div><strong>{u.ultimo_modulo}</strong></div>
                          <div>{u.ultima_actividad_en ? new Date(u.ultima_actividad_en).toLocaleString('es-PE') : '—'}</div>
                        </td>
                      </tr>
                    ))}
                    {prodRows.length === 0 && (
                      <tr>
                        <td colSpan={10} style={{ textAlign: 'center', padding: '28px', color: 'var(--amex-ink-muted, #64748b)' }}>
                          Aún no hay métricas acumuladas para este período (se empiezan a sumar automáticamente desde ahora).
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================== KARDEX WMS ==================== */}
      {activeSubTab === 'kardex' && (
        <KardexView
          kardexList={kardexList}
          filteredKardex={filteredKardex}
          kardexSearch={kardexSearch}
          setKardexSearch={setKardexSearch}
          kardexTypeFilter={kardexTypeFilter}
          setKardexTypeFilter={setKardexTypeFilter}
          isLoadingKardex={isLoadingKardex}
          onRefreshKardex={fetchKardexLogs}
          onExportExcel={() => exportKardexToExcel(filteredKardex, 'Bitacora_Movimientos_Custodia_AMEX')}
        />
      )}
    </div>
  );
}
