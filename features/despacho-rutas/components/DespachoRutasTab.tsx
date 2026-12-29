'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  Camera,
  CheckCircle2,
  Clock,
  Edit3,
  ExternalLink,
  MessageCircle,
  Phone,
  Plus,
  RefreshCw,
  Search,
  Share2,
  Trash2,
  Truck,
  User,
  Wallet
} from 'lucide-react';
import type { Cliente, Paquete } from '@/types';
import type { DespachoRuta, DespachoRutaConParadas } from '@/types/despacho';
import { useDespachoRutas } from '../hooks/useDespachoRutas';
import { despachoService } from '../services/despacho.service';
import {
  calcularResumenCobros,
  formatDualCurrencySummary,
  getLimaDateString,
  normalizeNameKey
} from '../utils/despachoHelpers';
import RutaBuilderModal from './RutaBuilderModal';
import RutaDesktopControlView from './RutaDesktopControlView';
import ChoferMobileView from './ChoferMobileView';
import { alertDialog, confirmDialog } from '@/lib/dialog';
import { DeliveriesSkeleton } from '@/components/ui/Skeleton';
import { useModuleBackgroundSync } from '@/lib/sync/useModuleBackgroundSync';
import '../styles/despacho-mobile.css';

interface DespachoRutasTabProps {
  currentUser?: {
    nombre: string;
    email: string;
    rol: string;
    id?: string;
    isAdmin?: boolean;
  } | null;
  clientes?: Cliente[];
  paquetes?: Paquete[];
}

function formatFechaCreacion(isoString?: string): string {
  if (!isoString) return '';
  try {
    const d = new Date(isoString);
    const now = new Date();
    const isToday = d.toDateString() === now.toDateString();
    const timeStr = d.toLocaleTimeString('es-PE', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    });
    if (isToday) return `Hoy ${timeStr}`;
    const dateStr = d.toLocaleDateString('es-PE', { day: '2-digit', month: '2-digit' });
    return `${dateStr} ${timeStr}`;
  } catch {
    return '';
  }
}

export default function DespachoRutasTab({
  currentUser = null,
  clientes = [],
  paquetes = []
}: DespachoRutasTabProps) {
  const {
    rutas,
    allRutas,
    selectedRuta,
    isLoading,
    viewMode,
    setViewMode,
    openedFromUrl,
    filtroFecha,
    setFiltroFecha,
    busqueda,
    setBusqueda,
    loadRutas,
    selectRuta,
    goBackToTablero,
    handleCrearRuta,
    handleActualizarRuta,
    handleReordenarParadas,
    handleActualizarEstadoParada,
    handleActualizarMetodoCobro,
    handleSubirFotoParada,
    handleEliminarFotoParada,
    handleSubirFotoRuta,
    handleEliminarFotoRuta,
    handleEliminarRuta
  } = useDespachoRutas();

  useModuleBackgroundSync(isLoading && rutas.length > 0);

  const [isMobileDevice, setIsMobileDevice] = useState(false);
  const [isBuilderOpen, setIsBuilderOpen] = useState(false);
  const [editingRuta, setEditingRuta] = useState<DespachoRutaConParadas | null>(null);
  const [loadingEditId, setLoadingEditId] = useState<string | null>(null);
  const [copiedRutaId, setCopiedRutaId] = useState<string | null>(null);

  const hasAutoOpenedMobileRef = useRef(false);
  const hasManuallyExitedMobileRef = useRef(false);

  // Detectar viewport móvil vs PC de forma reactiva
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(max-width: 768px)');
    const sync = () => setIsMobileDevice(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  // Auto-abrir la ruta activa del chofer cuando abre el módulo en celular
  useEffect(() => {
    if (
      !isMobileDevice ||
      openedFromUrl ||
      hasAutoOpenedMobileRef.current ||
      hasManuallyExitedMobileRef.current ||
      viewMode !== 'tablero' ||
      isLoading ||
      allRutas.length === 0 ||
      !currentUser?.nombre
    ) {
      return;
    }

    const userKey = normalizeNameKey(currentUser.nombre);
    if (!userKey) return;

    const todayLima = getLimaDateString();
    const myActiveRoutes = allRutas.filter(
      r => r.estado === 'EN_RUTA' && normalizeNameKey(r.choferNombre) === userKey
    );

    const preferredRoute =
      myActiveRoutes.find(r => r.fechaDespacho === todayLima) || myActiveRoutes[0];

    if (preferredRoute) {
      hasAutoOpenedMobileRef.current = true;
      void selectRuta(preferredRoute.id, 'chofer');
    }
  }, [isMobileDevice, openedFromUrl, viewMode, isLoading, allRutas, currentUser, selectRuta]);

  const handleBackToTablero = () => {
    hasManuallyExitedMobileRef.current = true;
    goBackToTablero();
  };

  const handleOpenCreateModal = () => {
    setEditingRuta(null);
    setIsBuilderOpen(true);
  };

  const handleOpenEditModal = async (rutaId: string) => {
    if (selectedRuta && selectedRuta.id === rutaId) {
      setEditingRuta(selectedRuta);
      setIsBuilderOpen(true);
      return;
    }

    setLoadingEditId(rutaId);
    try {
      const fullRuta = await despachoService.getRutaById(rutaId);
      if (fullRuta) {
        setEditingRuta(fullRuta);
        setIsBuilderOpen(true);
      }
    } catch (err: unknown) {
      await alertDialog({
        title: 'Error al abrir edición',
        message: err instanceof Error ? err.message : 'No se pudo cargar la ruta para editar.',
        variant: 'danger'
      });
    } finally {
      setLoadingEditId(null);
    }
  };

  const handleCopiarEnlaceChofer = (ruta: DespachoRuta) => {
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    const url = `${origin}/despacho-rutas?rutaId=${ruta.id}&modo=chofer`;
    navigator.clipboard.writeText(url);
    setCopiedRutaId(ruta.id);
    setTimeout(() => setCopiedRutaId(null), 2500);
  };

  const handleEnviarRutaWhatsApp = (ruta: DespachoRuta) => {
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    const url = `${origin}/despacho-rutas?rutaId=${ruta.id}&modo=chofer`;
    const msg = `Hola ${ruta.choferNombre}, aquí tienes tu hoja de ruta del día: ${ruta.nombreRuta} (${ruta.totalParadas} paradas). Ábrela aquí: ${url}`;
    const digits = (ruta.choferTelefono || '').replace(/\D/g, '');
    const waPhone = digits.length === 9 && digits.startsWith('9') ? `51${digits}` : digits;
    const waUrl = waPhone
      ? `https://wa.me/${waPhone}?text=${encodeURIComponent(msg)}`
      : `https://wa.me/?text=${encodeURIComponent(msg)}`;
    window.open(waUrl, '_blank');
  };

  // Estadísticas globales del tablero
  const stats = useMemo(() => {
    const totalRutas = rutas.length;
    const rutasActivas = rutas.filter(r => r.estado === 'EN_RUTA').length;
    const totalParadasGlobal = rutas.reduce((acc, r) => acc + r.totalParadas, 0);
    const totalEntregadasGlobal = rutas.reduce((acc, r) => acc + r.paradasEntregadas, 0);
    const totalProblemaGlobal = rutas.reduce((acc, r) => acc + (r.paradasProblema || 0), 0);
    const porcentajeGlobal =
      totalParadasGlobal > 0 ? Math.round((totalEntregadasGlobal / totalParadasGlobal) * 100) : 0;

    let cobradoPen = 0;
    let cobradoUsd = 0;
    let pendientePen = 0;
    let pendienteUsd = 0;

    for (const r of rutas) {
      const rc = r.resumenCobros;
      if (!rc) continue;
      cobradoPen += rc.cobradoEfectivoPen + rc.cobradoDigitalPen + rc.yaPagadoOficinaPen;
      cobradoUsd += rc.cobradoEfectivoUsd + rc.cobradoDigitalUsd + rc.yaPagadoOficinaUsd;
      pendientePen += rc.pendienteCobroPen;
      pendienteUsd += rc.pendienteCobroUsd;
    }

    return {
      totalRutas,
      rutasActivas,
      totalParadasGlobal,
      totalEntregadasGlobal,
      totalProblemaGlobal,
      porcentajeGlobal,
      cobradoPen: Math.round(cobradoPen * 100) / 100,
      cobradoUsd: Math.round(cobradoUsd * 100) / 100,
      pendientePen: Math.round(pendientePen * 100) / 100,
      pendienteUsd: Math.round(pendienteUsd * 100) / 100
    };
  }, [rutas]);

  const showChoferMobileView =
    Boolean(selectedRuta) && (viewMode === 'chofer' || (viewMode === 'detalle' && isMobileDevice));

  const showDesktopControlView =
    Boolean(selectedRuta) && viewMode === 'detalle' && !isMobileDevice;

  return (
    <div className="despacho-root-container despacho-shell">
      <style>{`
        .despacho-root-container {
          display: flex;
          flex-direction: column;
          gap: 16px;
          max-width: 1400px;
          margin: 0 auto;
          width: 100%;
          box-sizing: border-box;
        }
        .despacho-header-card {
          background: transparent;
          border: none;
          border-bottom: 1px solid var(--amex-border, #e2e6ed);
          border-radius: 0;
          padding: 0 0 12px 0;
          display: flex;
          justify-content: space-between;
          align-items: center;
          flex-wrap: wrap;
          gap: 12px;
        }
        .despacho-header-title {
          margin: 0;
          font-size: 16px;
          font-weight: 700;
          letter-spacing: -0.015em;
          color: var(--amex-ink, #0f172a);
          display: flex;
          align-items: center;
          gap: 10px;
        }
        .despacho-header-actions {
          display: flex;
          gap: 10px;
          align-items: center;
        }
        .despacho-metrics-grid {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
          gap: 14px;
        }
        .despacho-metric-card {
          background: var(--amex-surface, #ffffff);
          border: 1px solid var(--amex-border, #e2e8f0);
          border-radius: 12px;
          padding: 14px 16px;
        }
        .despacho-filters-bar {
          background: var(--amex-surface, #ffffff);
          border: 1px solid var(--amex-border, #e2e8f0);
          border-radius: 12px;
          padding: 12px 16px;
          display: flex;
          gap: 12px;
          align-items: center;
          flex-wrap: wrap;
        }
        .despacho-ruta-card {
          background: var(--amex-surface, #ffffff);
          border: 1px solid var(--amex-border, #e2e8f0);
          border-radius: 12px;
          padding: 16px 18px;
          display: flex;
          align-items: center;
          justify-content: space-between;
          flex-wrap: wrap;
          gap: 14px;
          box-shadow: 0 1px 3px rgba(15,23,42,0.04);
          transition: all 0.15s ease;
          position: relative;
          box-sizing: border-box;
        }
        .despacho-ruta-col-info {
          flex: 1.2 1 280px;
          min-width: 240px;
          display: flex;
          flex-direction: column;
          gap: 4px;
        }
        .despacho-ruta-col-chofer {
          flex: 0.9 1 190px;
          min-width: 175px;
          display: flex;
          flex-direction: column;
          gap: 3px;
          padding: 0 12px;
          border-left: 1px solid var(--amex-border-subtle, #f1f5f9);
        }
        .despacho-ruta-col-progreso {
          flex: 1 1 220px;
          min-width: 200px;
          display: flex;
          flex-direction: column;
          gap: 5px;
          padding: 0 12px;
          border-left: 1px solid var(--amex-border-subtle, #f1f5f9);
        }
        .despacho-ruta-col-actions {
          display: flex;
          align-items: center;
          gap: 7px;
          justify-content: flex-end;
          flex: 0 0 auto;
          flex-wrap: wrap;
        }
        .despacho-btn-chofer-primary {
          background: #2563eb;
          color: #ffffff;
          border: none;
          border-radius: 8px;
          padding: 9px 14px;
          font-size: 12.5px;
          font-weight: 800;
          display: inline-flex;
          align-items: center;
          gap: 6px;
          cursor: pointer;
          min-height: 40px;
        }
        .despacho-btn-chofer-primary:hover {
          background: #1d4ed8;
        }
        .despacho-actions-row-secondary {
          display: inline-flex;
          align-items: center;
          gap: 6px;
        }
        .despacho-btn-edit {
          background: var(--amex-surface-subtle, #f8fafc);
          border: 1px solid var(--amex-border-strong, #cbd5e1);
          color: var(--amex-ink-secondary, #334155);
          border-radius: 8px;
          padding: 8px 11px;
          font-size: 12px;
          font-weight: 700;
          display: inline-flex;
          align-items: center;
          gap: 5px;
          cursor: pointer;
          min-height: 40px;
        }
        .despacho-btn-wa {
          background: #16a34a;
          color: #ffffff;
          border: none;
          border-radius: 8px;
          padding: 8px 11px;
          font-size: 12px;
          font-weight: 800;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 5px;
          cursor: pointer;
          min-height: 40px;
        }
        .despacho-btn-share {
          background: var(--amex-surface-subtle, #f8fafc);
          border: 1px solid var(--amex-border-strong, #cbd5e1);
          color: var(--amex-ink-secondary, #334155);
          border-radius: 8px;
          padding: 8px 11px;
          font-size: 12px;
          font-weight: 700;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 5px;
          cursor: pointer;
          min-height: 40px;
        }
        .despacho-btn-share.is-copied {
          background: var(--amex-ok-bg, #dcfce7);
          border-color: var(--amex-ok-border, #86efac);
          color: var(--amex-ok, #15803d);
        }
        .despacho-btn-delete {
          background: var(--amex-danger-bg, #fee2e2);
          border: 1px solid var(--amex-danger-border, #fecaca);
          color: var(--amex-danger, #ef4444);
          border-radius: 8px;
          padding: 8px 10px;
          cursor: pointer;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          min-height: 40px;
          min-width: 40px;
        }

        @media (max-width: 768px) {
          .despacho-root-container {
            padding: 0 4px 110px 4px !important;
            gap: 12px;
          }
          .despacho-header-actions {
            width: 100%;
            display: grid;
            grid-template-columns: 1fr 1.3fr;
            gap: 8px;
          }
          .despacho-header-actions button {
            width: 100%;
            justify-content: center;
          }
          .despacho-metrics-grid {
            grid-template-columns: 1fr 1fr;
            gap: 8px;
          }
          .despacho-metric-card {
            padding: 10px 12px;
          }
          .despacho-ruta-card {
            padding: 14px !important;
            gap: 10px !important;
            flex-direction: column !important;
            align-items: stretch !important;
          }
          .despacho-ruta-col-info,
          .despacho-ruta-col-chofer,
          .despacho-ruta-col-progreso,
          .despacho-ruta-col-actions {
            flex: 0 0 auto !important;
            width: 100% !important;
            min-width: 0 !important;
            border-left: none !important;
            padding: 8px 0 0 0 !important;
          }
          .despacho-ruta-col-info {
            padding-top: 0 !important;
          }
          .despacho-ruta-col-chofer,
          .despacho-ruta-col-progreso,
          .despacho-ruta-col-actions {
            border-top: 1px solid var(--amex-border-subtle, #f1f5f9) !important;
          }
          .despacho-ruta-col-actions {
            flex-direction: column !important;
            gap: 8px !important;
          }
          .despacho-btn-chofer-primary {
            width: 100% !important;
            justify-content: center !important;
            min-height: 44px !important;
          }
          .despacho-actions-row-secondary {
            width: 100% !important;
            display: grid !important;
            grid-template-columns: repeat(3, 1fr) 44px !important;
            gap: 6px !important;
          }
        }
      `}</style>

      {showChoferMobileView && selectedRuta ? (
        <ChoferMobileView
          ruta={selectedRuta}
          isDesktopDevice={!isMobileDevice}
          onBackToRutas={handleBackToTablero}
          onSwitchToDesktopControl={() => setViewMode('detalle')}
          onShareWhatsApp={() => handleEnviarRutaWhatsApp(selectedRuta)}
          onActualizarEstadoParada={handleActualizarEstadoParada}
          onActualizarMetodoCobro={handleActualizarMetodoCobro}
          onSubirFotoParada={handleSubirFotoParada}
          onEliminarFotoParada={handleEliminarFotoParada}
          onSubirFotoRuta={handleSubirFotoRuta}
          onEliminarFotoRuta={handleEliminarFotoRuta}
        />
      ) : showDesktopControlView && selectedRuta ? (
        <RutaDesktopControlView
          ruta={selectedRuta}
          onBack={handleBackToTablero}
          onOpenEditModal={() => handleOpenEditModal(selectedRuta.id)}
          onSwitchToChoferPreview={() => setViewMode('chofer')}
          onSendWhatsAppChofer={() => handleEnviarRutaWhatsApp(selectedRuta)}
          onCopyLinkChofer={() => handleCopiarEnlaceChofer(selectedRuta)}
          isLinkCopied={copiedRutaId === selectedRuta.id}
          onEliminarRuta={() => void handleEliminarRuta(selectedRuta.id, currentUser?.nombre)}
          onReordenarParadas={handleReordenarParadas}
          onActualizarEstadoParada={handleActualizarEstadoParada}
          onActualizarMetodoCobro={handleActualizarMetodoCobro}
          onSubirFotoParada={handleSubirFotoParada}
          onEliminarFotoParada={handleEliminarFotoParada}
          onSubirFotoRuta={handleSubirFotoRuta}
          onEliminarFotoRuta={handleEliminarFotoRuta}
        />
      ) : (
        /* TABLERO PRINCIPAL (Se adapta a PC y Celular) */
        <>
          <div className="despacho-header-card">
            <div>
              <h1 className="despacho-header-title">
                <span>Rutas &amp; Despacho Chofer</span>
                <span className="amex-status-tag amex-mono" style={{ fontSize: 10.5 }}>16</span>
              </h1>
              <p style={{ margin: '4px 0 0 0', fontSize: '13px', color: 'var(--amex-ink-muted, #64748b)' }}>
                Arma y supervisa rutas en PC; en celular el chofer opera entregas, cobros y evidencias con una mano
              </p>
            </div>

            <div className="despacho-header-actions">
              <button
                type="button"
                onClick={() => void loadRutas(filtroFecha)}
                className="btn"
                style={{
                  background: 'var(--amex-canvas, #f8fafc)',
                  border: '1px solid var(--amex-border-strong, #cbd5e1)',
                  color: 'var(--amex-ink-secondary, #334155)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '9px 14px',
                  borderRadius: '8px',
                  fontSize: '13px',
                  fontWeight: 700,
                  cursor: 'pointer'
                }}
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} /> Refrescar
              </button>

              <button
                type="button"
                onClick={handleOpenCreateModal}
                style={{
                  background: '#1e40af',
                  color: '#ffffff',
                  border: 'none',
                  borderRadius: '8px',
                  padding: '9px 18px',
                  fontSize: '13.5px',
                  fontWeight: 800,
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  cursor: 'pointer'
                }}
              >
                <Plus className="w-4 h-4" /> Armar Nueva Ruta
              </button>
            </div>
          </div>

          {/* Tarjetas KPI Operativas */}
          <div className="despacho-metrics-grid">
            <div className="despacho-metric-card">
              <div style={{ fontSize: '12px', color: 'var(--amex-ink-muted, #64748b)', fontWeight: 700, marginBottom: '4px' }}>
                Rutas Registradas
              </div>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: '8px' }}>
                <span style={{ fontSize: '24px', fontWeight: 900, color: 'var(--amex-ink, #0f172a)' }}>
                  {stats.totalRutas}
                </span>
                <span style={{ fontSize: '12px', fontWeight: 700, color: '#2563eb' }}>
                  {stats.rutasActivas} en ruta
                </span>
              </div>
            </div>

            <div className="despacho-metric-card">
              <div style={{ fontSize: '12px', color: 'var(--amex-ink-muted, #64748b)', fontWeight: 700, marginBottom: '4px' }}>
                Entregas / Cumplimiento
              </div>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: '8px' }}>
                <span style={{ fontSize: '24px', fontWeight: 900, color: '#16a34a' }}>
                  {stats.totalEntregadasGlobal}/{stats.totalParadasGlobal}
                </span>
                <span style={{ fontSize: '12.5px', fontWeight: 800, color: stats.porcentajeGlobal === 100 ? '#16a34a' : 'var(--amex-amber, #d97706)' }}>
                  ({stats.porcentajeGlobal}%)
                </span>
              </div>
            </div>

            <div
              className="despacho-metric-card"
              style={{
                borderColor: stats.totalProblemaGlobal > 0 ? 'var(--amex-danger-border, #fecaca)' : undefined,
                background: stats.totalProblemaGlobal > 0 ? 'var(--amex-danger-bg, #fff5f5)' : undefined
              }}
            >
              <div style={{ fontSize: '12px', color: stats.totalProblemaGlobal > 0 ? 'var(--amex-danger, #b91c1c)' : 'var(--amex-ink-muted, #64748b)', fontWeight: 700, marginBottom: '4px' }}>
                Paradas con Problema
              </div>
              <div style={{ fontSize: '24px', fontWeight: 900, color: stats.totalProblemaGlobal > 0 ? '#dc2626' : 'var(--amex-ink, #0f172a)' }}>
                {stats.totalProblemaGlobal}
              </div>
            </div>

            <div className="despacho-metric-card">
              <div style={{ fontSize: '12px', color: 'var(--amex-ink-muted, #64748b)', fontWeight: 700, marginBottom: '4px', display: 'flex', alignItems: 'center', gap: '5px' }}>
                <Wallet className="w-3.5 h-3.5 text-emerald-600" /> Cobrado en Ruta
              </div>
              <div style={{ fontSize: '17px', fontWeight: 900, color: 'var(--amex-ink, #0f172a)' }}>
                {formatDualCurrencySummary(stats.cobradoPen, stats.cobradoUsd)}
              </div>
              {(stats.pendientePen > 0 || stats.pendienteUsd > 0) && (
                <div style={{ fontSize: '11.5px', fontWeight: 700, color: 'var(--amex-amber, #b45309)', marginTop: '2px' }}>
                  Por cobrar: {formatDualCurrencySummary(stats.pendientePen, stats.pendienteUsd)}
                </div>
              )}
            </div>
          </div>

          {/* Filtros de Búsqueda */}
          <div className="despacho-filters-bar">
            <div style={{ position: 'relative', flex: '1 1 280px' }}>
              <Search
                style={{
                  position: 'absolute',
                  left: '10px',
                  top: '9px',
                  width: '15px',
                  height: '15px',
                  color: 'var(--amex-ink-faint, #94a3b8)'
                }}
              />
              <input
                type="text"
                placeholder="Buscar por Nombre de ruta, Chofer, Placa o Código..."
                value={busqueda}
                onChange={e => setBusqueda(e.target.value)}
                style={{
                  width: '100%',
                  padding: '7px 10px 7px 32px',
                  borderRadius: '6px',
                  border: '1px solid var(--amex-border-strong, #cbd5e1)',
                  fontSize: '12.5px'
                }}
              />
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Calendar className="w-4 h-4 text-slate-400" />
              <input
                type="date"
                value={filtroFecha}
                onChange={e => setFiltroFecha(e.target.value)}
                style={{
                  padding: '6px 10px',
                  borderRadius: '6px',
                  border: '1px solid var(--amex-border-strong, #cbd5e1)',
                  fontSize: '12.5px'
                }}
              />
              {filtroFecha && (
                <button
                  type="button"
                  onClick={() => setFiltroFecha('')}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    color: 'var(--amex-ink-muted, #64748b)',
                    fontSize: '11.5px',
                    cursor: 'pointer'
                  }}
                >
                  Ver todas
                </button>
              )}
            </div>
          </div>

          {/* Lista de Rutas */}
          {isLoading && rutas.length === 0 ? (
            <DeliveriesSkeleton />
          ) : rutas.length === 0 ? (
            <div
              style={{
                background: 'var(--amex-surface, #ffffff)',
                border: '1px dashed var(--amex-border-strong, #cbd5e1)',
                borderRadius: '16px',
                padding: '48px 24px',
                textAlign: 'center',
                color: 'var(--amex-ink-muted, #64748b)'
              }}
            >
              <Truck className="w-12 h-12 text-blue-300" style={{ margin: '0 auto 12px auto' }} />
              <h3 style={{ margin: '0 0 6px 0', fontSize: '16px', fontWeight: 800, color: 'var(--amex-ink, #0f172a)' }}>
                No hay rutas registradas
              </h3>
              <p style={{ margin: '0 0 16px 0', fontSize: '13px' }}>
                Crea tu primera hoja de ruta haciendo clic en &quot;Armar Nueva Ruta&quot; o pega paradas desde Excel.
              </p>
              <button
                type="button"
                onClick={handleOpenCreateModal}
                style={{
                  background: '#1e40af',
                  color: '#ffffff',
                  border: 'none',
                  borderRadius: '8px',
                  padding: '9px 18px',
                  fontSize: '13px',
                  fontWeight: 800,
                  cursor: 'pointer'
                }}
              >
                Armar Nueva Ruta
              </button>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', width: '100%' }}>
              {rutas.map((ruta, idx) => {
                const isCompletada = ruta.estado === 'COMPLETADO';
                const pct =
                  ruta.totalParadas > 0
                    ? Math.round((ruta.paradasEntregadas / ruta.totalParadas) * 100)
                    : 0;
                const problemaCount = ruta.paradasProblema || 0;
                const enCaminoCount = ruta.paradasEnCamino || 0;
                const pctVerde = ruta.totalParadas > 0 ? (ruta.paradasEntregadas / ruta.totalParadas) * 100 : 0;
                const pctAzul = ruta.totalParadas > 0 ? (enCaminoCount / ruta.totalParadas) * 100 : 0;
                const pctRojo = ruta.totalParadas > 0 ? (problemaCount / ruta.totalParadas) * 100 : 0;
                const paradasPendientes = Math.max(0, ruta.totalParadas - ruta.paradasEntregadas);
                const fechaCreacionTexto = formatFechaCreacion(ruta.creadoEn);
                const rc = ruta.resumenCobros || calcularResumenCobros([]);

                return (
                  <div
                    key={ruta.id}
                    className="despacho-ruta-card"
                    style={{
                      borderLeft: isCompletada
                        ? '5px solid #16a34a'
                        : problemaCount > 0
                          ? '5px solid #ef4444'
                          : '5px solid #2563eb'
                    }}
                  >
                    {idx === 0 && !busqueda.trim() && (
                      <div
                        style={{
                          position: 'absolute',
                          top: '-9px',
                          left: '16px',
                          background: '#1e40af',
                          color: '#ffffff',
                          fontSize: '9.5px',
                          fontWeight: 800,
                          padding: '2px 8px',
                          borderRadius: '999px',
                          textTransform: 'uppercase',
                          letterSpacing: '0.5px'
                        }}
                      >
                        Más Reciente
                      </div>
                    )}

                    {/* Columna 1: Info Ruta */}
                    <div className="despacho-ruta-col-info">
                      <div style={{ display: 'flex', alignItems: 'center', gap: '7px', flexWrap: 'wrap' }}>
                        <span
                          style={{
                            fontSize: '11px',
                            fontWeight: 800,
                            fontFamily: 'monospace',
                            color: 'var(--amex-brand, #2563eb)',
                            background: 'var(--amex-brand-subtle, #eff6ff)',
                            padding: '2px 7px',
                            borderRadius: '5px',
                            border: '1px solid #dbeafe'
                          }}
                        >
                          {ruta.codigoRuta}
                        </span>

                        <span
                          style={{
                            background: isCompletada ? 'var(--amex-ok-bg, #dcfce7)' : 'var(--amex-amber-bg, #fef3c7)',
                            color: isCompletada ? 'var(--amex-ok, #15803d)' : 'var(--amex-amber, #b45309)',
                            fontSize: '11px',
                            fontWeight: 800,
                            padding: '2px 8px',
                            borderRadius: '6px'
                          }}
                        >
                          {isCompletada ? 'Completado' : 'En Ruta'}
                        </span>

                        {problemaCount > 0 && (
                          <span
                            style={{
                              background: 'var(--amex-danger-bg, #fee2e2)',
                              color: 'var(--amex-danger, #b91c1c)',
                              fontSize: '11px',
                              fontWeight: 800,
                              padding: '2px 7px',
                              borderRadius: '6px',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '3px'
                            }}
                          >
                            <AlertTriangle className="w-3 h-3" /> {problemaCount} problema{problemaCount > 1 ? 's' : ''}
                          </span>
                        )}

                        {fechaCreacionTexto && (
                          <span style={{ fontSize: '11px', color: 'var(--amex-ink-muted, #64748b)', display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                            <Clock className="w-3 h-3" /> {fechaCreacionTexto}
                          </span>
                        )}
                      </div>

                      <h3 style={{ margin: '3px 0 1px 0', fontSize: '16px', fontWeight: 800, color: 'var(--amex-ink, #0f172a)' }}>
                        {ruta.nombreRuta}
                      </h3>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '9px', fontSize: '12px', color: 'var(--amex-ink-muted, #64748b)', flexWrap: 'wrap' }}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                          <Calendar className="w-3.5 h-3.5" />
                          Despacho: <strong style={{ color: 'var(--amex-ink-secondary, #334155)' }}>{ruta.fechaDespacho}</strong>
                        </span>
                        <span>·</span>
                        <span>
                          <strong style={{ color: 'var(--amex-ink, #0f172a)' }}>{ruta.totalParadas}</strong> paradas
                        </span>
                        {ruta.fotos && ruta.fotos.length > 0 && (
                          <>
                            <span>·</span>
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '3px', color: 'var(--amex-brand, #2563eb)', fontWeight: 700 }}>
                              <Camera className="w-3.5 h-3.5" /> {ruta.fotos.length} foto{ruta.fotos.length > 1 ? 's' : ''}
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    {/* Columna 2: Chofer */}
                    <div className="despacho-ruta-col-chofer">
                      <div style={{ fontSize: '10px', fontWeight: 700, color: 'var(--amex-ink-faint, #94a3b8)', textTransform: 'uppercase' }}>
                        Chofer / Repartidor
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px' }}>
                        <User className="w-4 h-4 text-blue-500 shrink-0" />
                        <strong style={{ color: 'var(--amex-ink, #0f172a)' }}>{ruta.choferNombre}</strong>
                      </div>
                      {ruta.choferTelefono && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: '5px', fontSize: '11.5px', color: 'var(--amex-ink-muted, #64748b)', fontFamily: 'monospace' }}>
                          <Phone className="w-3 h-3 text-emerald-600 shrink-0" />
                          <span>{ruta.choferTelefono}</span>
                        </div>
                      )}
                      {ruta.vehiculoPlaca && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', color: 'var(--amex-ink-muted, #64748b)' }}>
                          <Truck className="w-3.5 h-3.5 shrink-0" />
                          Placa: <span style={{ fontFamily: 'monospace', fontWeight: 700, color: 'var(--amex-ink, #0f172a)' }}>{ruta.vehiculoPlaca}</span>
                        </div>
                      )}
                    </div>

                    {/* Columna 3: Progreso Segmentado + Cobros */}
                    <div className="despacho-ruta-col-progreso">
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '12px' }}>
                        <span style={{ fontWeight: 700, color: 'var(--amex-ink-secondary, #475569)' }}>Entregas</span>
                        <strong style={{ color: isCompletada ? '#16a34a' : 'var(--amex-brand, #2563eb)' }}>
                          {ruta.paradasEntregadas} / {ruta.totalParadas} ({pct}%)
                        </strong>
                      </div>

                      <div style={{ height: '7px', background: 'var(--amex-surface-subtle, #f1f5f9)', borderRadius: '999px', overflow: 'hidden', display: 'flex' }}>
                        <div style={{ width: `${pctVerde}%`, background: '#16a34a', transition: 'width 0.3s ease' }} />
                        <div style={{ width: `${pctAzul}%`, background: '#3b82f6', transition: 'width 0.3s ease' }} />
                        <div style={{ width: `${pctRojo}%`, background: '#ef4444', transition: 'width 0.3s ease' }} />
                      </div>

                      <div style={{ fontSize: '11px', color: 'var(--amex-ink-muted, #64748b)', display: 'flex', justifyContent: 'space-between', gap: '6px', flexWrap: 'wrap' }}>
                        <span>
                          {paradasPendientes === 0 ? '¡Todas entregadas!' : `${paradasPendientes} por entregar`}
                        </span>
                        {rc.paradasConCobro > 0 && (
                          <span style={{ fontWeight: 800, color: 'var(--amex-amber, #b45309)' }}>
                            Cobro: {formatDualCurrencySummary(rc.totalPorCobrarPen, rc.totalPorCobrarUsd)}
                          </span>
                        )}
                        {isCompletada && (
                          <span style={{ color: '#16a34a', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                            <CheckCircle2 className="w-3 h-3" /> Lista
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Columna 4: Acciones Adaptadas */}
                    <div className="despacho-ruta-col-actions">
                      <button
                        type="button"
                        onClick={() => void selectRuta(ruta.id, isMobileDevice ? 'chofer' : 'detalle')}
                        className="despacho-btn-chofer-primary"
                      >
                        <ExternalLink className="w-4 h-4 shrink-0" />
                        <span>{isMobileDevice ? 'Abrir Hoja Chofer' : 'Supervisar Ruta'}</span>
                      </button>

                      <div className="despacho-actions-row-secondary">
                        <button
                          type="button"
                          onClick={() => void handleOpenEditModal(ruta.id)}
                          disabled={loadingEditId === ruta.id}
                          className="despacho-btn-edit"
                          title="Editar ruta o agregar/reordenar paradas"
                        >
                          <Edit3 className="w-3.5 h-3.5 shrink-0" />
                          <span>{loadingEditId === ruta.id ? '...' : 'Editar'}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleEnviarRutaWhatsApp(ruta)}
                          className="despacho-btn-wa"
                          title="Enviar enlace por WhatsApp al chofer"
                        >
                          <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                          <span>WhatsApp</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleCopiarEnlaceChofer(ruta)}
                          className={`despacho-btn-share ${copiedRutaId === ruta.id ? 'is-copied' : ''}`}
                          title="Copiar enlace de la ruta"
                        >
                          <Share2 className="w-3.5 h-3.5 shrink-0" />
                          <span>{copiedRutaId === ruta.id ? 'Copiado' : 'Link'}</span>
                        </button>

                        <button
                          type="button"
                          onClick={async () => {
                            const confirmed = await confirmDialog({
                              title: 'Eliminar ruta de despacho',
                              message: `¿Eliminar la ruta "${ruta.nombreRuta}" y todas sus paradas?`,
                              confirmText: 'Sí, eliminar ruta',
                              variant: 'danger'
                            });
                            if (confirmed) {
                              void handleEliminarRuta(ruta.id, currentUser?.nombre);
                            }
                          }}
                          className="despacho-btn-delete"
                          title="Eliminar ruta"
                        >
                          <Trash2 className="w-4 h-4 shrink-0" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* Modal Constructor / Editor de Rutas */}
      <RutaBuilderModal
        isOpen={isBuilderOpen}
        onClose={() => {
          setIsBuilderOpen(false);
          setEditingRuta(null);
        }}
        onSaveRuta={handleCrearRuta}
        onUpdateRuta={handleActualizarRuta}
        editingRuta={editingRuta}
        rutasExistentes={allRutas}
        clientes={clientes}
        paquetes={paquetes}
      />
    </div>
  );
}
