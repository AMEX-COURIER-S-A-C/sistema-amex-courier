'use client';

/* eslint-disable @next/next/no-img-element */
import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Banknote,
  Calendar,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Image as ImageIcon,
  Loader2,
  Monitor,
  Search,
  Share2,
  Trash2
} from 'lucide-react';
import type {
  DespachoRutaConParadas,
  EstadoParada,
  MetodoCobroParada
} from '@/types/despacho';
import type { ActualizarEstadoParadaOptions } from '../services/despacho.service';
import {
  calcularResumenCobros,
  formatDualCurrencySummary
} from '../utils/despachoHelpers';
import { compressImageFile } from '@/lib/utils/imageCompressor';
import { alertDialog, confirmDialog } from '@/lib/dialog';
import EvidenciaPhotoModal from '@/components/modals/EvidenciaPhotoModal';
import ChoferCardParada from './ChoferCardParada';

interface ChoferMobileViewProps {
  ruta: DespachoRutaConParadas;
  isDesktopDevice: boolean;
  onBackToRutas: () => void;
  onSwitchToDesktopControl?: () => void;
  onShareWhatsApp: () => void;
  onActualizarEstadoParada: (
    paradaId: string,
    nuevoEstado: EstadoParada,
    options?: string | ActualizarEstadoParadaOptions
  ) => Promise<void>;
  onActualizarMetodoCobro: (paradaId: string, metodoCobro: MetodoCobroParada | null) => Promise<void>;
  onSubirFotoParada: (paradaId: string, file: File, destinatario?: string) => Promise<string>;
  onEliminarFotoParada: (paradaId: string, fotoUrl: string) => Promise<void>;
  onSubirFotoRuta: (rutaId: string, file: File, nombreRuta?: string) => Promise<string>;
  onEliminarFotoRuta: (rutaId: string, fotoUrl: string) => Promise<void>;
}

type FiltroMovilParada = 'PENDIENTES' | 'PROBLEMA' | 'ENTREGADAS' | 'TODAS';

export default function ChoferMobileView({
  ruta,
  isDesktopDevice,
  onBackToRutas,
  onSwitchToDesktopControl,
  onShareWhatsApp,
  onActualizarEstadoParada,
  onActualizarMetodoCobro,
  onSubirFotoParada,
  onEliminarFotoParada,
  onSubirFotoRuta,
  onEliminarFotoRuta
}: ChoferMobileViewProps) {
  const [filtro, setFiltro] = useState<FiltroMovilParada>('TODAS');
  const [busqueda, setBusqueda] = useState('');
  const [manualExpandedIds, setManualExpandedIds] = useState<Record<string, boolean>>({});
  const [showCargaPhotos, setShowCargaPhotos] = useState(false);

  const [isUploadingFotoRuta, setIsUploadingFotoRuta] = useState(false);
  const [uploadRutaStatus, setUploadRutaStatus] = useState('');
  const [deletingRutaFotoUrl, setDeletingRutaFotoUrl] = useState<string | null>(null);
  const [selectedRutaFotoModal, setSelectedRutaFotoModal] = useState<string | null>(null);

  const rutaCameraInputRef = useRef<HTMLInputElement>(null);
  const rutaFileInputRef = useRef<HTMLInputElement>(null);

  const counts = useMemo(() => {
    const pendientes = ruta.paradas.filter(
      p => p.estado === 'PENDIENTE' || p.estado === 'EN_CAMINO'
    ).length;
    const problema = ruta.paradas.filter(
      p => p.estado === 'NO_ENTREGADO' || p.estado === 'REPROGRAMADO'
    ).length;
    const entregadas = ruta.paradas.filter(p => p.estado === 'ENTREGADO').length;
    return {
      todas: ruta.paradas.length,
      pendientes,
      problema,
      entregadas
    };
  }, [ruta.paradas]);

  // Siguiente parada activa: prioriza EN_CAMINO, luego primera PENDIENTE
  const nextStopId = useMemo(() => {
    const enCamino = ruta.paradas.find(p => p.estado === 'EN_CAMINO');
    if (enCamino) return enCamino.id;
    const pendiente = ruta.paradas.find(p => p.estado === 'PENDIENTE');
    return pendiente?.id || null;
  }, [ruta.paradas]);

  const paradasFiltradas = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    return ruta.paradas.filter(p => {
      if (filtro === 'PENDIENTES' && p.estado !== 'PENDIENTE' && p.estado !== 'EN_CAMINO') {
        return false;
      }
      if (filtro === 'PROBLEMA' && p.estado !== 'NO_ENTREGADO' && p.estado !== 'REPROGRAMADO') {
        return false;
      }
      if (filtro === 'ENTREGADAS' && p.estado !== 'ENTREGADO') {
        return false;
      }

      if (!q) return true;
      return (
        p.destinatario.toLowerCase().includes(q) ||
        p.wrBultos.toLowerCase().includes(q) ||
        p.direccion.toLowerCase().includes(q) ||
        p.distrito.toLowerCase().includes(q)
      );
    });
  }, [ruta.paradas, filtro, busqueda]);

  const resumenCobros = useMemo(
    () => ruta.resumenCobros || calcularResumenCobros(ruta.paradas),
    [ruta.resumenCobros, ruta.paradas]
  );

  const pct = ruta.totalParadas > 0 ? Math.round((counts.entregadas / ruta.totalParadas) * 100) : 0;

  const toggleExpand = (paradaId: string, currentlyExpanded: boolean) => {
    setManualExpandedIds(prev => ({
      ...prev,
      [paradaId]: !currentlyExpanded
    }));
  };

  const handleRutaFotoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const rawFile = e.target.files?.[0];
    if (!rawFile) return;

    setIsUploadingFotoRuta(true);
    setUploadRutaStatus('Optimizando...');
    try {
      const compressed = await compressImageFile(rawFile, 1600, 0.82);
      setUploadRutaStatus('Subiendo...');
      await onSubirFotoRuta(ruta.id, compressed, ruta.nombreRuta);
      setShowCargaPhotos(true);
    } catch (err: unknown) {
      await alertDialog({
        title: 'Error al subir foto',
        message: err instanceof Error ? err.message : 'No se pudo subir la foto de carga.',
        variant: 'danger'
      });
    } finally {
      setIsUploadingFotoRuta(false);
      setUploadRutaStatus('');
      if (rutaCameraInputRef.current) rutaCameraInputRef.current.value = '';
      if (rutaFileInputRef.current) rutaFileInputRef.current.value = '';
    }
  };

  const handleEliminarFotoRutaClick = async (fotoUrl: string) => {
    const confirmed = await confirmDialog({
      title: 'Eliminar foto de carga',
      message: '¿Estás seguro de eliminar esta foto general de la ruta?',
      confirmText: 'Sí, eliminar',
      variant: 'danger'
    });
    if (!confirmed) return;

    setDeletingRutaFotoUrl(fotoUrl);
    try {
      await onEliminarFotoRuta(ruta.id, fotoUrl);
      if (selectedRutaFotoModal === fotoUrl) {
        setSelectedRutaFotoModal(null);
      }
    } catch (err: unknown) {
      await alertDialog({
        title: 'Error',
        message: err instanceof Error ? err.message : 'No se pudo eliminar la foto.',
        variant: 'danger'
      });
    } finally {
      setDeletingRutaFotoUrl(null);
    }
  };

  const routePhotosCount = ruta.fotos?.length || 0;

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '12px',
        maxWidth: '640px',
        margin: '0 auto',
        width: '100%',
        paddingBottom: '96px'
      }}
    >
      {/* Barra superior compacta */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
        <button
          type="button"
          onClick={onBackToRutas}
          style={{
            background: 'var(--amex-surface, #ffffff)',
            border: '1px solid var(--amex-border-strong, #cbd5e1)',
            borderRadius: '10px',
            padding: '8px 12px',
            fontSize: '12.5px',
            fontWeight: 800,
            color: 'var(--amex-ink-secondary, #334155)',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            cursor: 'pointer'
          }}
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Mis Rutas</span>
        </button>

        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          {isDesktopDevice && onSwitchToDesktopControl && (
            <button
              type="button"
              onClick={onSwitchToDesktopControl}
              style={{
                background: 'var(--amex-surface, #ffffff)',
                border: '1px solid var(--amex-border-strong, #cbd5e1)',
                color: 'var(--amex-ink-secondary, #334155)',
                borderRadius: '10px',
                padding: '8px 11px',
                fontSize: '12px',
                fontWeight: 700,
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                cursor: 'pointer'
              }}
            >
              <Monitor className="w-3.5 h-3.5 text-blue-600" /> Consola PC
            </button>
          )}

          <button
            type="button"
            onClick={onShareWhatsApp}
            style={{
              background: '#16a34a',
              color: '#ffffff',
              border: 'none',
              borderRadius: '10px',
              padding: '8px 12px',
              fontSize: '12px',
              fontWeight: 800,
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              cursor: 'pointer'
            }}
          >
            <Share2 className="w-3.5 h-3.5" /> Compartir
          </button>
        </div>
      </div>

      {/* Tarjeta Resumen Móvil */}
      <div
        style={{
          background: 'linear-gradient(135deg, #1e3a8a 0%, #2563eb 100%)',
          color: '#ffffff',
          borderRadius: '16px',
          padding: '16px 18px',
          boxShadow: '0 6px 16px rgba(37, 99, 235, 0.25)',
          display: 'flex',
          flexDirection: 'column',
          gap: '10px'
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
          <span
            style={{
              fontSize: '11px',
              background: 'rgba(255,255,255,0.2)',
              padding: '3px 8px',
              borderRadius: '5px',
              fontWeight: 800,
              fontFamily: 'monospace'
            }}
          >
            {ruta.codigoRuta}
          </span>
          <span style={{ fontSize: '12px', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
            <Calendar className="w-3.5 h-3.5" /> {ruta.fechaDespacho}
          </span>
        </div>

        <div>
          <h2 style={{ margin: '0 0 3px 0', fontSize: '17px', fontWeight: 900, lineHeight: 1.2 }}>
            {ruta.nombreRuta}
          </h2>
          <div style={{ fontSize: '12.5px', opacity: 0.92 }}>
            Chofer: <strong>{ruta.choferNombre}</strong>
            {ruta.vehiculoPlaca ? ` · Placa ${ruta.vehiculoPlaca}` : ''}
          </div>
        </div>

        {/* Progreso + Resumen de Efectivo en Ruta */}
        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', fontWeight: 800, marginBottom: '5px' }}>
            <span>Entregas</span>
            <span>
              {counts.entregadas} / {ruta.totalParadas} ({pct}%)
            </span>
          </div>
          <div style={{ height: '7px', background: 'rgba(255,255,255,0.28)', borderRadius: '999px', overflow: 'hidden' }}>
            <div
              style={{
                height: '100%',
                background: '#22c55e',
                borderRadius: '999px',
                width: `${pct}%`,
                transition: 'width 0.3s ease'
              }}
            />
          </div>
        </div>

        {resumenCobros.paradasConCobro > 0 && (
          <div
            style={{
              background: 'rgba(15, 23, 42, 0.25)',
              borderRadius: '10px',
              padding: '8px 10px',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              fontSize: '11.5px',
              flexWrap: 'wrap',
              gap: '6px'
            }}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontWeight: 700 }}>
              <Banknote className="w-3.5 h-3.5 text-emerald-300" />
              Efectivo: <strong>{formatDualCurrencySummary(resumenCobros.cobradoEfectivoPen, resumenCobros.cobradoEfectivoUsd)}</strong>
            </span>
            <span style={{ opacity: 0.92, fontWeight: 700 }}>
              Por cobrar: <strong>{formatDualCurrencySummary(resumenCobros.pendienteCobroPen, resumenCobros.pendienteCobroUsd)}</strong>
            </span>
          </div>
        )}
      </div>

      {/* Notas de la ruta si existen */}
      {ruta.notas && (
        <div
          style={{
            background: 'var(--amex-amber-bg, #fef3c7)',
            border: '1px solid var(--amex-amber-border, #fde68a)',
            color: 'var(--amex-amber, #92400e)',
            borderRadius: '10px',
            padding: '9px 12px',
            fontSize: '12px',
            fontWeight: 700
          }}
        >
          Instrucciones: {ruta.notas}
        </div>
      )}

      {/* Acordeón compacto de Fotos de Carga / Hoja de Ruta */}
      <div
        style={{
          background: 'var(--amex-surface, #ffffff)',
          border: '1px solid var(--amex-border, #e2e8f0)',
          borderRadius: '12px',
          padding: '10px 12px'
        }}
      >
        <input
          ref={rutaCameraInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          style={{ display: 'none' }}
          onChange={handleRutaFotoChange}
        />
        <input
          ref={rutaFileInputRef}
          type="file"
          accept="image/*"
          style={{ display: 'none' }}
          onChange={handleRutaFotoChange}
        />

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
          <button
            type="button"
            onClick={() => setShowCargaPhotos(prev => !prev)}
            style={{
              background: 'transparent',
              border: 'none',
              padding: 0,
              color: 'var(--amex-ink, #0f172a)',
              fontSize: '12.5px',
              fontWeight: 800,
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              cursor: 'pointer'
            }}
          >
            <Camera className="w-4 h-4 text-blue-600" />
            <span>Fotos de Carga</span>
            <span
              style={{
                background: 'var(--amex-brand-subtle, #eff6ff)',
                color: 'var(--amex-brand, #1d4ed8)',
                padding: '1px 7px',
                borderRadius: '999px',
                fontSize: '11px',
                fontWeight: 800
              }}
            >
              {routePhotosCount}
            </span>
            {showCargaPhotos ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>

          <div style={{ display: 'flex', gap: '6px' }}>
            <button
              type="button"
              disabled={isUploadingFotoRuta}
              onClick={() => rutaCameraInputRef.current?.click()}
              style={{
                background: 'var(--amex-brand-subtle, #eff6ff)',
                border: '1px solid var(--amex-brand-border, #bfdbfe)',
                color: 'var(--amex-brand, #1d4ed8)',
                borderRadius: '8px',
                padding: '5px 10px',
                fontSize: '11.5px',
                fontWeight: 800,
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                cursor: 'pointer'
              }}
            >
              {isUploadingFotoRuta ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" /> {uploadRutaStatus}
                </>
              ) : (
                <>
                  <Camera className="w-3.5 h-3.5" /> Foto Carga
                </>
              )}
            </button>

            <button
              type="button"
              disabled={isUploadingFotoRuta}
              onClick={() => rutaFileInputRef.current?.click()}
              style={{
                background: 'var(--amex-canvas, #f8fafc)',
                border: '1px solid var(--amex-border-strong, #cbd5e1)',
                color: 'var(--amex-ink-secondary, #475569)',
                borderRadius: '8px',
                padding: '5px 9px',
                fontSize: '11.5px',
                fontWeight: 700,
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                cursor: 'pointer'
              }}
              title="Subir desde galería"
            >
              <ImageIcon className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {showCargaPhotos && (
          <div style={{ marginTop: '10px', paddingTop: '10px', borderTop: '1px solid var(--amex-border-subtle, #f1f5f9)' }}>
            {routePhotosCount === 0 ? (
              <div style={{ fontSize: '11.5px', color: 'var(--amex-ink-muted, #64748b)' }}>
                Aún no hay fotos de carga o planilla física.
              </div>
            ) : (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                {ruta.fotos!.map((fotoUrl, idx) => (
                  <div
                    key={fotoUrl + idx}
                    style={{
                      position: 'relative',
                      width: '66px',
                      height: '66px',
                      borderRadius: '8px',
                      overflow: 'hidden',
                      border: '1px solid var(--amex-border-strong, #cbd5e1)',
                      background: '#0f172a'
                    }}
                  >
                    <img
                      src={fotoUrl}
                      alt={`Foto Carga ${idx + 1}`}
                      onClick={() => setSelectedRutaFotoModal(fotoUrl)}
                      style={{ width: '100%', height: '100%', objectFit: 'cover', cursor: 'pointer' }}
                    />
                    <button
                      type="button"
                      data-compact="true"
                      onClick={() => handleEliminarFotoRutaClick(fotoUrl)}
                      disabled={deletingRutaFotoUrl === fotoUrl}
                      style={{
                        position: 'absolute',
                        top: '2px',
                        right: '2px',
                        background: 'rgba(239, 68, 68, 0.9)',
                        color: '#ffffff',
                        border: 'none',
                        borderRadius: '999px',
                        width: '20px',
                        height: '20px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        cursor: 'pointer',
                        padding: 0
                      }}
                    >
                      {deletingRutaFotoUrl === fotoUrl ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <Trash2 className="w-3 h-3" />
                      )}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Buscador rápido + Filtros en 1 fila desplazable */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
        <div style={{ position: 'relative' }}>
          <Search
            style={{
              position: 'absolute',
              left: '11px',
              top: '12px',
              width: '15px',
              height: '15px',
              color: 'var(--amex-ink-faint, #94a3b8)'
            }}
          />
          <input
            type="text"
            placeholder="Buscar parada por cliente, WR, distrito..."
            value={busqueda}
            onChange={e => setBusqueda(e.target.value)}
            style={{
              width: '100%',
              padding: '9px 12px 9px 34px',
              borderRadius: '10px',
              border: '1px solid var(--amex-border-strong, #cbd5e1)',
              background: 'var(--amex-surface, #ffffff)',
              color: 'var(--amex-ink, #0f172a)',
              fontSize: '13.5px',
              boxSizing: 'border-box'
            }}
          />
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '6px' }}>
          {(
            [
              { id: 'TODAS', label: 'Todas', count: counts.todas, color: '#2563eb' },
              { id: 'PENDIENTES', label: 'Pend.', count: counts.pendientes, color: '#d97706' },
              { id: 'PROBLEMA', label: 'Probl.', count: counts.problema, color: '#dc2626' },
              { id: 'ENTREGADAS', label: 'Entreg.', count: counts.entregadas, color: '#16a34a' }
            ] as Array<{ id: FiltroMovilParada; label: string; count: number; color: string }>
          ).map(tab => {
            const active = filtro === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFiltro(tab.id)}
                style={{
                  padding: '8px 4px',
                  borderRadius: '9px',
                  fontSize: '11.5px',
                  fontWeight: 800,
                  border: active ? `1.5px solid ${tab.color}` : '1px solid var(--amex-border-strong, #cbd5e1)',
                  background: active ? 'var(--amex-surface, #ffffff)' : 'var(--amex-canvas, #f8fafc)',
                  color: active ? tab.color : 'var(--amex-ink-muted, #64748b)',
                  cursor: 'pointer',
                  textAlign: 'center'
                }}
              >
                {tab.label} ({tab.count})
              </button>
            );
          })}
        </div>
      </div>

      {/* Lista de Paradas (Siguiente Parada destacada + Acordeón compacto) */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
        {paradasFiltradas.length === 0 ? (
          <div
            style={{
              textAlign: 'center',
              padding: '32px 16px',
              background: 'var(--amex-surface, #ffffff)',
              borderRadius: '14px',
              border: '1px solid var(--amex-border, #e2e8f0)',
              color: 'var(--amex-ink-muted, #64748b)'
            }}
          >
            <CheckCircle2 className="w-9 h-9 text-green-500" style={{ margin: '0 auto 8px auto' }} />
            <div style={{ fontWeight: 800, fontSize: '14px' }}>No hay paradas en este filtro</div>
          </div>
        ) : (
          paradasFiltradas.map(parada => {
            const isNextStop = parada.id === nextStopId;
            const hasManual = Object.prototype.hasOwnProperty.call(manualExpandedIds, parada.id);
            // Por defecto, solo la Siguiente Parada (o cuando solo hay 1 parada visible) se abre sola
            const isExpanded = hasManual
              ? manualExpandedIds[parada.id]
              : isNextStop || paradasFiltradas.length === 1;

            return (
              <ChoferCardParada
                key={parada.id}
                parada={parada}
                isNextStop={isNextStop}
                isExpanded={isExpanded}
                onToggleExpand={() => toggleExpand(parada.id, isExpanded)}
                onActualizarEstado={onActualizarEstadoParada}
                onActualizarMetodoCobro={onActualizarMetodoCobro}
                onSubirFoto={onSubirFotoParada}
                onEliminarFoto={onEliminarFotoParada}
              />
            );
          })
        )}
      </div>

      {/* Modal Fullscreen para Fotos de Ruta */}
      <EvidenciaPhotoModal
        isOpen={Boolean(selectedRutaFotoModal)}
        onClose={() => setSelectedRutaFotoModal(null)}
        title={`Foto de Carga: ${ruta.nombreRuta}`}
        subtitle={ruta.codigoRuta}
        photos={ruta.fotos && ruta.fotos.length > 0 ? ruta.fotos : (selectedRutaFotoModal ? [selectedRutaFotoModal] : [])}
        initialIndex={selectedRutaFotoModal && ruta.fotos ? Math.max(0, ruta.fotos.indexOf(selectedRutaFotoModal)) : 0}
        onDeletePhoto={handleEliminarFotoRutaClick}
      />
    </div>
  );
}
