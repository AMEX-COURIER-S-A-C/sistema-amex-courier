'use client';

/* eslint-disable @next/next/no-img-element */
import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Banknote,
  Camera,
  Clock,
  Edit3,
  Image as ImageIcon,
  Loader2,
  MapPin,
  MessageCircle,
  Navigation,
  Phone,
  Search,
  Share2,
  Smartphone,
  Trash2,
  Truck,
  User,
  Wallet
} from 'lucide-react';
import type {
  DespachoParada,
  DespachoRutaConParadas,
  EstadoParada,
  MetodoCobroParada
} from '@/types/despacho';
import type { ActualizarEstadoParadaOptions } from '../services/despacho.service';
import {
  getGoogleMapsUrl,
  getWazeUrl,
  getWhatsAppUrl,
  normalizePhoneNumber,
  parseWrAndBultos
} from '@/lib/utils/phoneUtils';
import {
  calcularResumenCobros,
  formatDualCurrencySummary,
  getMetodoCobroLabel
} from '../utils/despachoHelpers';
import { compressImageFile } from '@/lib/utils/imageCompressor';
import { alertDialog, confirmDialog } from '@/lib/dialog';
import EvidenciaPhotoModal from '@/components/modals/EvidenciaPhotoModal';

interface RutaDesktopControlViewProps {
  ruta: DespachoRutaConParadas;
  onBack: () => void;
  onOpenEditModal: () => void;
  onSwitchToChoferPreview: () => void;
  onSendWhatsAppChofer: () => void;
  onCopyLinkChofer: () => void;
  isLinkCopied: boolean;
  onEliminarRuta: () => void;
  onReordenarParadas: (rutaId: string, orderedIds: string[]) => Promise<void>;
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

type FiltroPcParada = 'TODAS' | 'PENDIENTES' | 'EN_CAMINO' | 'PROBLEMA' | 'ENTREGADAS';

function formatHora(iso?: string | null): string {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleTimeString('es-PE', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    });
  } catch {
    return '';
  }
}

export default function RutaDesktopControlView({
  ruta,
  onBack,
  onOpenEditModal,
  onSwitchToChoferPreview,
  onSendWhatsAppChofer,
  onCopyLinkChofer,
  isLinkCopied,
  onEliminarRuta,
  onReordenarParadas,
  onActualizarEstadoParada,
  onActualizarMetodoCobro,
  onSubirFotoParada,
  onEliminarFotoParada,
  onSubirFotoRuta,
  onEliminarFotoRuta
}: RutaDesktopControlViewProps) {
  const [filtro, setFiltro] = useState<FiltroPcParada>('TODAS');
  const [busqueda, setBusqueda] = useState('');
  const [isReordering, setIsReordering] = useState(false);
  const [updatingParadaId, setUpdatingParadaId] = useState<string | null>(null);

  // Fotos de ruta y parada
  const [isUploadingRutaFoto, setIsUploadingRutaFoto] = useState(false);
  const [uploadingParadaFotoId, setUploadingParadaFotoId] = useState<string | null>(null);
  const [photoViewerState, setPhotoViewerState] = useState<{
    title: string;
    subtitle?: string;
    photos: string[];
    initialIndex: number;
    onDelete?: (url: string) => Promise<void>;
  } | null>(null);

  const rutaFileInputRef = useRef<HTMLInputElement>(null);
  const paradaFileInputRef = useRef<HTMLInputElement>(null);
  const activeUploadParadaRef = useRef<DespachoParada | null>(null);

  const resumenCobros = useMemo(
    () => ruta.resumenCobros || calcularResumenCobros(ruta.paradas),
    [ruta.resumenCobros, ruta.paradas]
  );

  const counts = useMemo(() => {
    const pendientes = ruta.paradas.filter(p => p.estado === 'PENDIENTE').length;
    const enCamino = ruta.paradas.filter(p => p.estado === 'EN_CAMINO').length;
    const problema = ruta.paradas.filter(
      p => p.estado === 'NO_ENTREGADO' || p.estado === 'REPROGRAMADO'
    ).length;
    const entregadas = ruta.paradas.filter(p => p.estado === 'ENTREGADO').length;
    return {
      todas: ruta.paradas.length,
      pendientes,
      enCamino,
      problema,
      entregadas
    };
  }, [ruta.paradas]);

  const paradasFiltradas = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    return ruta.paradas.filter(p => {
      if (filtro === 'PENDIENTES' && p.estado !== 'PENDIENTE') return false;
      if (filtro === 'EN_CAMINO' && p.estado !== 'EN_CAMINO') return false;
      if (filtro === 'PROBLEMA' && p.estado !== 'NO_ENTREGADO' && p.estado !== 'REPROGRAMADO') {
        return false;
      }
      if (filtro === 'ENTREGADAS' && p.estado !== 'ENTREGADO') return false;

      if (!q) return true;
      return (
        p.destinatario.toLowerCase().includes(q) ||
        p.wrBultos.toLowerCase().includes(q) ||
        p.direccion.toLowerCase().includes(q) ||
        p.distrito.toLowerCase().includes(q) ||
        (p.telefonoRaw && p.telefonoRaw.toLowerCase().includes(q))
      );
    });
  }, [ruta.paradas, filtro, busqueda]);

  const pctEntregado =
    ruta.totalParadas > 0 ? Math.round((counts.entregadas / ruta.totalParadas) * 100) : 0;
  const pctEnCamino =
    ruta.totalParadas > 0 ? (counts.enCamino / ruta.totalParadas) * 100 : 0;
  const pctProblema =
    ruta.totalParadas > 0 ? (counts.problema / ruta.totalParadas) * 100 : 0;
  const pctEntregadoExact =
    ruta.totalParadas > 0 ? (counts.entregadas / ruta.totalParadas) * 100 : 0;

  const isCompletada = ruta.estado === 'COMPLETADO';

  const handleMoveStop = async (indexInAll: number, direction: 'up' | 'down') => {
    const targetIdx = direction === 'up' ? indexInAll - 1 : indexInAll + 1;
    if (targetIdx < 0 || targetIdx >= ruta.paradas.length) return;
    const ids = ruta.paradas.map(p => p.id);
    const [moved] = ids.splice(indexInAll, 1);
    ids.splice(targetIdx, 0, moved);
    setIsReordering(true);
    try {
      await onReordenarParadas(ruta.id, ids);
    } catch (err: unknown) {
      await alertDialog({
        title: 'Error al reordenar',
        message: err instanceof Error ? err.message : 'No se pudo cambiar el orden.',
        variant: 'danger'
      });
    } finally {
      setIsReordering(false);
    }
  };

  const handleRutaFotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const rawFile = e.target.files?.[0];
    if (!rawFile) return;
    setIsUploadingRutaFoto(true);
    try {
      const compressed = await compressImageFile(rawFile, 1600, 0.82);
      await onSubirFotoRuta(ruta.id, compressed, ruta.nombreRuta);
    } catch (err: unknown) {
      await alertDialog({
        title: 'Error al subir foto',
        message: err instanceof Error ? err.message : 'No se pudo subir la foto.',
        variant: 'danger'
      });
    } finally {
      setIsUploadingRutaFoto(false);
      if (rutaFileInputRef.current) rutaFileInputRef.current.value = '';
    }
  };

  const handleParadaFotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const rawFile = e.target.files?.[0];
    const targetParada = activeUploadParadaRef.current;
    if (!rawFile || !targetParada) return;
    setUploadingParadaFotoId(targetParada.id);
    try {
      const compressed = await compressImageFile(rawFile, 1600, 0.82);
      await onSubirFotoParada(targetParada.id, compressed, targetParada.destinatario);
    } catch (err: unknown) {
      await alertDialog({
        title: 'Error al subir evidencia',
        message: err instanceof Error ? err.message : 'No se pudo subir la foto.',
        variant: 'danger'
      });
    } finally {
      setUploadingParadaFotoId(null);
      activeUploadParadaRef.current = null;
      if (paradaFileInputRef.current) paradaFileInputRef.current.value = '';
    }
  };

  const handleEstadoSelect = async (parada: DespachoParada, nuevoEstado: EstadoParada) => {
    let motivo: string | undefined;
    if (nuevoEstado === 'NO_ENTREGADO' || nuevoEstado === 'REPROGRAMADO') {
      motivo =
        parada.motivoNoEntrega ||
        (nuevoEstado === 'REPROGRAMADO' ? 'Reprogramado desde oficina' : 'No entregado');
    }
    setUpdatingParadaId(parada.id);
    try {
      await onActualizarEstadoParada(parada.id, nuevoEstado, { motivo });
    } catch (err: unknown) {
      await alertDialog({
        title: 'Error al actualizar parada',
        message: err instanceof Error ? err.message : 'No se pudo actualizar el estado.',
        variant: 'danger'
      });
    } finally {
      setUpdatingParadaId(null);
    }
  };

  const handleMetodoSelect = async (parada: DespachoParada, val: string) => {
    const metodo = val ? (val as MetodoCobroParada) : null;
    setUpdatingParadaId(parada.id);
    try {
      await onActualizarMetodoCobro(parada.id, metodo);
    } catch (err: unknown) {
      await alertDialog({
        title: 'Error al guardar cobro',
        message: err instanceof Error ? err.message : 'No se pudo registrar el método de cobro.',
        variant: 'danger'
      });
    } finally {
      setUpdatingParadaId(null);
    }
  };

  const confirmDeleteRuta = async () => {
    const ok = await confirmDialog({
      title: 'Eliminar ruta de despacho',
      message: `¿Mover a la papelera "${ruta.nombreRuta}" y sus ${ruta.totalParadas} paradas?`,
      confirmText: 'Sí, eliminar ruta',
      variant: 'danger'
    });
    if (ok) onEliminarRuta();
  };

  const hasFiltersActive = filtro !== 'TODAS' || busqueda.trim().length > 0;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', width: '100%' }}>
      {/* Barra superior de acciones de Consola PC */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '10px'
        }}
      >
        <button
          type="button"
          onClick={onBack}
          style={{
            background: 'var(--amex-surface, #ffffff)',
            border: '1px solid var(--amex-border-strong, #cbd5e1)',
            color: 'var(--amex-ink-secondary, #334155)',
            borderRadius: '8px',
            padding: '8px 14px',
            fontSize: '13px',
            fontWeight: 700,
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            cursor: 'pointer'
          }}
        >
          <ArrowLeft className="w-4 h-4" /> Volver al tablero
        </button>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={onSwitchToChoferPreview}
            style={{
              background: 'var(--amex-surface, #ffffff)',
              border: '1px solid var(--amex-border-strong, #cbd5e1)',
              color: 'var(--amex-ink-secondary, #334155)',
              borderRadius: '8px',
              padding: '8px 12px',
              fontSize: '12.5px',
              fontWeight: 700,
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              cursor: 'pointer'
            }}
            title="Abrir la vista tal como la ve el chofer en su celular"
          >
            <Smartphone className="w-4 h-4 text-blue-600" /> Vista Chofer
          </button>

          <button
            type="button"
            onClick={onOpenEditModal}
            style={{
              background: '#1e40af',
              color: '#ffffff',
              border: 'none',
              borderRadius: '8px',
              padding: '8px 14px',
              fontSize: '12.5px',
              fontWeight: 800,
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              cursor: 'pointer'
            }}
          >
            <Edit3 className="w-4 h-4" /> Editar Ruta y Paradas
          </button>

          <button
            type="button"
            onClick={onSendWhatsAppChofer}
            style={{
              background: '#16a34a',
              color: '#ffffff',
              border: 'none',
              borderRadius: '8px',
              padding: '8px 13px',
              fontSize: '12.5px',
              fontWeight: 800,
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              cursor: 'pointer'
            }}
          >
            <MessageCircle className="w-4 h-4" /> WhatsApp Chofer
          </button>

          <button
            type="button"
            onClick={onCopyLinkChofer}
            style={{
              background: isLinkCopied ? 'var(--amex-ok-bg, #dcfce7)' : 'var(--amex-surface, #ffffff)',
              border: isLinkCopied
                ? '1px solid var(--amex-ok-border, #86efac)'
                : '1px solid var(--amex-border-strong, #cbd5e1)',
              color: isLinkCopied ? 'var(--amex-ok, #15803d)' : 'var(--amex-ink-secondary, #334155)',
              borderRadius: '8px',
              padding: '8px 12px',
              fontSize: '12.5px',
              fontWeight: 700,
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              cursor: 'pointer'
            }}
          >
            <Share2 className="w-4 h-4" /> {isLinkCopied ? 'Link copiado' : 'Copiar Link'}
          </button>

          <button
            type="button"
            onClick={confirmDeleteRuta}
            style={{
              background: 'var(--amex-danger-bg, #fee2e2)',
              border: '1px solid var(--amex-danger-border, #fecaca)',
              color: 'var(--amex-danger, #dc2626)',
              borderRadius: '8px',
              padding: '8px 10px',
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center'
            }}
            title="Eliminar ruta"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Cabecera Operativa + Cuadre Financiero */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'minmax(0, 1.3fr) minmax(300px, 1fr)',
          gap: '14px',
          alignItems: 'stretch'
        }}
      >
        {/* Resumen de Ruta */}
        <div
          style={{
            background: 'var(--amex-surface, #ffffff)',
            border: '1px solid var(--amex-border, #e2e8f0)',
            borderRadius: '14px',
            padding: '18px 20px',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            gap: '12px'
          }}
        >
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '6px' }}>
              <span
                style={{
                  fontSize: '11.5px',
                  fontWeight: 800,
                  fontFamily: 'monospace',
                  color: 'var(--amex-brand, #2563eb)',
                  background: 'var(--amex-brand-subtle, #eff6ff)',
                  border: '1px solid var(--amex-brand-border, #bfdbfe)',
                  padding: '2px 8px',
                  borderRadius: '6px'
                }}
              >
                {ruta.codigoRuta}
              </span>
              <span
                style={{
                  background: isCompletada ? 'var(--amex-ok-bg, #dcfce7)' : 'var(--amex-amber-bg, #fef3c7)',
                  color: isCompletada ? 'var(--amex-ok, #15803d)' : 'var(--amex-amber, #b45309)',
                  fontSize: '11.5px',
                  fontWeight: 800,
                  padding: '2px 9px',
                  borderRadius: '6px'
                }}
              >
                {isCompletada ? 'Completado' : 'En Ruta'}
              </span>
              <span style={{ fontSize: '12px', color: 'var(--amex-ink-muted, #64748b)', fontWeight: 600 }}>
                Despacho: <strong style={{ color: 'var(--amex-ink, #0f172a)' }}>{ruta.fechaDespacho}</strong>
              </span>
            </div>

            <h2 style={{ margin: '0 0 8px 0', fontSize: '19px', fontWeight: 900, color: 'var(--amex-ink, #0f172a)' }}>
              {ruta.nombreRuta}
            </h2>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '16px', fontSize: '13px', color: 'var(--amex-ink-secondary, #334155)' }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                <User className="w-4 h-4 text-blue-600" />
                <strong>{ruta.choferNombre}</strong>
              </span>
              {ruta.choferTelefono && (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontFamily: 'monospace' }}>
                  <Phone className="w-3.5 h-3.5 text-emerald-600" />
                  {ruta.choferTelefono}
                </span>
              )}
              {ruta.vehiculoPlaca && (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                  <Truck className="w-4 h-4 text-slate-500" />
                  Placa: <strong style={{ fontFamily: 'monospace' }}>{ruta.vehiculoPlaca}</strong>
                </span>
              )}
            </div>

            {ruta.notas && (
              <div
                style={{
                  marginTop: '10px',
                  background: 'var(--amex-amber-bg, #fef3c7)',
                  border: '1px solid var(--amex-amber-border, #fde68a)',
                  color: 'var(--amex-amber, #92400e)',
                  padding: '8px 12px',
                  borderRadius: '8px',
                  fontSize: '12px',
                  fontWeight: 600
                }}
              >
                <strong>Instrucciones:</strong> {ruta.notas}
              </div>
            )}
          </div>

          {/* Barra de progreso segmentada */}
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', fontWeight: 700, marginBottom: '6px' }}>
              <span style={{ color: 'var(--amex-ink-secondary, #475569)' }}>
                Progreso en vivo: <strong style={{ color: 'var(--amex-ink, #0f172a)' }}>{counts.entregadas}/{ruta.totalParadas}</strong> entregadas
                {counts.enCamino > 0 && <span style={{ color: '#2563eb' }}> · {counts.enCamino} en camino</span>}
                {counts.problema > 0 && <span style={{ color: '#dc2626' }}> · {counts.problema} con problema</span>}
              </span>
              <span style={{ color: isCompletada ? '#16a34a' : '#2563eb', fontWeight: 900 }}>{pctEntregado}%</span>
            </div>
            <div
              style={{
                height: '9px',
                background: 'var(--amex-surface-subtle, #f1f5f9)',
                borderRadius: '999px',
                overflow: 'hidden',
                display: 'flex'
              }}
            >
              <div style={{ width: `${pctEntregadoExact}%`, background: '#16a34a', transition: 'width 0.3s ease' }} />
              <div style={{ width: `${pctEnCamino}%`, background: '#3b82f6', transition: 'width 0.3s ease' }} />
              <div style={{ width: `${pctProblema}%`, background: '#ef4444', transition: 'width 0.3s ease' }} />
            </div>
          </div>
        </div>

        {/* Panel de Cuadre de Cobros + Fotos de Carga */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {/* Cuadre Financiero del Chofer */}
          <div
            style={{
              background: 'var(--amex-surface, #ffffff)',
              border: '1px solid var(--amex-border, #e2e8f0)',
              borderRadius: '14px',
              padding: '14px 16px',
              display: 'flex',
              flexDirection: 'column',
              gap: '10px'
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: '13px', fontWeight: 800, color: 'var(--amex-ink, #0f172a)', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                <Wallet className="w-4 h-4 text-emerald-600" /> Cuadre de Cobros del Chofer
              </span>
              <span style={{ fontSize: '11.5px', fontWeight: 700, color: 'var(--amex-ink-muted, #64748b)' }}>
                {resumenCobros.paradasCobradas}/{resumenCobros.paradasConCobro} paradas liquidadas
              </span>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
              <div style={{ background: 'var(--amex-ok-bg, #f0fdf4)', border: '1px solid var(--amex-ok-border, #bbf7d0)', borderRadius: '8px', padding: '8px 10px' }}>
                <div style={{ fontSize: '10.5px', fontWeight: 700, color: 'var(--amex-ok, #15803d)', display: 'flex', alignItems: 'center', gap: '4px' }}>
                  <Banknote className="w-3.5 h-3.5" /> Efectivo a rendir
                </div>
                <div style={{ fontSize: '15px', fontWeight: 900, color: 'var(--amex-ink, #0f172a)', marginTop: '2px' }}>
                  {formatDualCurrencySummary(resumenCobros.cobradoEfectivoPen, resumenCobros.cobradoEfectivoUsd)}
                </div>
              </div>

              <div style={{ background: 'var(--amex-brand-subtle, #eff6ff)', border: '1px solid var(--amex-brand-border, #bfdbfe)', borderRadius: '8px', padding: '8px 10px' }}>
                <div style={{ fontSize: '10.5px', fontWeight: 700, color: 'var(--amex-brand, #1d4ed8)' }}>
                  Yape / Plin / Transf.
                </div>
                <div style={{ fontSize: '15px', fontWeight: 900, color: 'var(--amex-ink, #0f172a)', marginTop: '2px' }}>
                  {formatDualCurrencySummary(resumenCobros.cobradoDigitalPen, resumenCobros.cobradoDigitalUsd)}
                </div>
              </div>

              <div style={{ background: 'var(--amex-surface-subtle, #f8fafc)', border: '1px solid var(--amex-border, #e2e8f0)', borderRadius: '8px', padding: '7px 10px' }}>
                <div style={{ fontSize: '10.5px', fontWeight: 700, color: 'var(--amex-ink-muted, #64748b)' }}>
                  Pagado a oficina
                </div>
                <div style={{ fontSize: '13.5px', fontWeight: 800, color: 'var(--amex-ink, #0f172a)' }}>
                  {formatDualCurrencySummary(resumenCobros.yaPagadoOficinaPen, resumenCobros.yaPagadoOficinaUsd)}
                </div>
              </div>

              <div style={{ background: 'var(--amex-amber-bg, #fef3c7)', border: '1px solid var(--amex-amber-border, #fde68a)', borderRadius: '8px', padding: '7px 10px' }}>
                <div style={{ fontSize: '10.5px', fontWeight: 700, color: 'var(--amex-amber, #b45309)' }}>
                  Pendiente de cobro
                </div>
                <div style={{ fontSize: '13.5px', fontWeight: 800, color: 'var(--amex-amber, #92400e)' }}>
                  {formatDualCurrencySummary(resumenCobros.pendienteCobroPen, resumenCobros.pendienteCobroUsd)}
                </div>
              </div>
            </div>
          </div>

          {/* Fotos de Carga / Planilla Física */}
          <div
            style={{
              background: 'var(--amex-surface, #ffffff)',
              border: '1px solid var(--amex-border, #e2e8f0)',
              borderRadius: '14px',
              padding: '12px 16px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '10px',
              flexWrap: 'wrap'
            }}
          >
            <input
              ref={rutaFileInputRef}
              type="file"
              accept="image/*"
              style={{ display: 'none' }}
              onChange={handleRutaFotoUpload}
            />
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <span style={{ fontSize: '12.5px', fontWeight: 800, color: 'var(--amex-ink, #0f172a)', display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                <Camera className="w-4 h-4 text-blue-600" /> Fotos de Carga ({ruta.fotos?.length || 0})
              </span>
              {(ruta.fotos || []).slice(0, 4).map((url, i) => (
                <img
                  key={url + i}
                  src={url}
                  alt={`Carga ${i + 1}`}
                  onClick={() =>
                    setPhotoViewerState({
                      title: `Fotos de Carga: ${ruta.nombreRuta}`,
                      subtitle: ruta.codigoRuta,
                      photos: ruta.fotos || [],
                      initialIndex: i,
                      onDelete: async (delUrl) => {
                        await onEliminarFotoRuta(ruta.id, delUrl);
                      }
                    })
                  }
                  style={{
                    width: '36px',
                    height: '36px',
                    borderRadius: '6px',
                    objectFit: 'cover',
                    border: '1px solid var(--amex-border-strong, #cbd5e1)',
                    cursor: 'pointer'
                  }}
                />
              ))}
              {(ruta.fotos?.length || 0) > 4 && (
                <span style={{ fontSize: '11px', fontWeight: 700, color: 'var(--amex-ink-muted, #64748b)' }}>
                  +{(ruta.fotos?.length || 0) - 4}
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={() => rutaFileInputRef.current?.click()}
              disabled={isUploadingRutaFoto}
              style={{
                background: 'var(--amex-canvas, #f8fafc)',
                border: '1px solid var(--amex-border-strong, #cbd5e1)',
                color: 'var(--amex-ink-secondary, #334155)',
                borderRadius: '7px',
                padding: '6px 10px',
                fontSize: '12px',
                fontWeight: 700,
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                cursor: 'pointer'
              }}
            >
              {isUploadingRutaFoto ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ImageIcon className="w-3.5 h-3.5" />}
              Agregar foto carga
            </button>
          </div>
        </div>
      </div>

      {/* Barra de Filtros y Búsqueda */}
      <div
        style={{
          background: 'var(--amex-surface, #ffffff)',
          border: '1px solid var(--amex-border, #e2e8f0)',
          borderRadius: '12px',
          padding: '10px 14px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '12px',
          flexWrap: 'wrap'
        }}
      >
        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
          {(
            [
              { id: 'TODAS', label: `Todas (${counts.todas})` },
              { id: 'PENDIENTES', label: `Pendientes (${counts.pendientes})` },
              { id: 'EN_CAMINO', label: `En Camino (${counts.enCamino})` },
              { id: 'PROBLEMA', label: `Con Problema (${counts.problema})`, danger: counts.problema > 0 },
              { id: 'ENTREGADAS', label: `Entregadas (${counts.entregadas})` }
            ] as Array<{ id: FiltroPcParada; label: string; danger?: boolean }>
          ).map(tab => {
            const active = filtro === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFiltro(tab.id)}
                style={{
                  padding: '6px 12px',
                  borderRadius: '8px',
                  fontSize: '12px',
                  fontWeight: 800,
                  border: active
                    ? tab.danger
                      ? '1px solid #ef4444'
                      : '1px solid #2563eb'
                    : '1px solid var(--amex-border, #e2e8f0)',
                  background: active
                    ? tab.danger
                      ? 'var(--amex-danger-bg, #fee2e2)'
                      : 'var(--amex-brand-subtle, #eff6ff)'
                    : 'var(--amex-canvas, #f8fafc)',
                  color: active
                    ? tab.danger
                      ? 'var(--amex-danger, #b91c1c)'
                      : 'var(--amex-brand, #1d4ed8)'
                    : tab.danger
                      ? 'var(--amex-danger, #dc2626)'
                      : 'var(--amex-ink-secondary, #475569)',
                  cursor: 'pointer'
                }}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div style={{ position: 'relative', minWidth: '260px', flex: '0 1 320px' }}>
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
            placeholder="Filtrar parada por cliente, WR, distrito..."
            value={busqueda}
            onChange={e => setBusqueda(e.target.value)}
            style={{
              width: '100%',
              padding: '7px 10px 7px 32px',
              borderRadius: '8px',
              border: '1px solid var(--amex-border-strong, #cbd5e1)',
              background: 'var(--amex-surface, #ffffff)',
              color: 'var(--amex-ink, #0f172a)',
              fontSize: '12.5px'
            }}
          />
        </div>
      </div>

      {/* Input oculto para subir foto de parada */}
      <input
        ref={paradaFileInputRef}
        type="file"
        accept="image/*"
        style={{ display: 'none' }}
        onChange={handleParadaFotoUpload}
      />

      {/* Tabla de Paradas en Vivo (Consola Escritorio) */}
      <div
        style={{
          background: 'var(--amex-surface, #ffffff)',
          border: '1px solid var(--amex-border, #e2e8f0)',
          borderRadius: '14px',
          overflowX: 'auto'
        }}
      >
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12.5px', minWidth: '1060px' }}>
          <thead>
            <tr
              style={{
                background: 'var(--amex-canvas, #f8fafc)',
                borderBottom: '1px solid var(--amex-border, #e2e8f0)',
                color: 'var(--amex-ink-secondary, #475569)',
                fontWeight: 800,
                textAlign: 'left'
              }}
            >
              <th style={{ padding: '10px 12px', width: '78px' }}>Orden</th>
              <th style={{ padding: '10px 12px', minWidth: '170px' }}>Destinatario</th>
              <th style={{ padding: '10px 12px', minWidth: '185px' }}>WRs / Bultos</th>
              <th style={{ padding: '10px 12px', minWidth: '210px' }}>Dirección y Distrito</th>
              <th style={{ padding: '10px 12px', width: '130px' }}>Contacto</th>
              <th style={{ padding: '10px 12px', width: '175px' }}>Cobro y Método</th>
              <th style={{ padding: '10px 12px', width: '175px' }}>Estado en Vivo</th>
              <th style={{ padding: '10px 12px', width: '130px' }}>Evidencias</th>
            </tr>
          </thead>
          <tbody>
            {paradasFiltradas.length === 0 ? (
              <tr>
                <td colSpan={8} style={{ padding: '32px', textAlign: 'center', color: 'var(--amex-ink-muted, #64748b)' }}>
                  No hay paradas que coincidan con el filtro seleccionado.
                </td>
              </tr>
            ) : (
              paradasFiltradas.map(parada => {
                const indexInAll = ruta.paradas.findIndex(p => p.id === parada.id);
                const parsedWr = parseWrAndBultos(parada.wrBultos);
                const phoneInfo = normalizePhoneNumber(parada.telefonoRaw || parada.telefonoNormalizado);
                const waUrl = getWhatsAppUrl(parada.telefonoNormalizado || parada.telefonoRaw);
                const mapsUrl = getGoogleMapsUrl(parada.direccion, parada.distrito);
                const wazeUrl = getWazeUrl(parada.direccion, parada.distrito);
                const fotos = parada.fotos || [];
                const isProblema = parada.estado === 'NO_ENTREGADO' || parada.estado === 'REPROGRAMADO';
                const isEntregado = parada.estado === 'ENTREGADO';
                const isBusy = updatingParadaId === parada.id;

                return (
                  <tr
                    key={parada.id}
                    style={{
                      borderBottom: '1px solid var(--amex-border-subtle, #f1f5f9)',
                      background: isProblema
                        ? 'rgba(254, 226, 226, 0.25)'
                        : isEntregado
                          ? 'rgba(240, 253, 244, 0.35)'
                          : 'transparent'
                    }}
                  >
                    {/* Orden + Subir/Bajar */}
                    <td style={{ padding: '10px 12px', verticalAlign: 'top' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <span
                          style={{
                            background: isEntregado ? '#16a34a' : isProblema ? '#dc2626' : '#2563eb',
                            color: '#ffffff',
                            fontSize: '11.5px',
                            fontWeight: 800,
                            padding: '3px 7px',
                            borderRadius: '6px'
                          }}
                        >
                          #{parada.orden}
                        </span>
                        {!hasFiltersActive && (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                            <button
                              type="button"
                              disabled={isReordering || indexInAll === 0}
                              onClick={() => handleMoveStop(indexInAll, 'up')}
                              style={{
                                background: 'var(--amex-canvas, #f8fafc)',
                                border: '1px solid var(--amex-border, #e2e8f0)',
                                borderRadius: '4px',
                                padding: '1px 3px',
                                cursor: indexInAll === 0 ? 'not-allowed' : 'pointer',
                                opacity: indexInAll === 0 ? 0.35 : 1
                              }}
                              title="Subir orden"
                            >
                              <ArrowUp className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              disabled={isReordering || indexInAll === ruta.paradas.length - 1}
                              onClick={() => handleMoveStop(indexInAll, 'down')}
                              style={{
                                background: 'var(--amex-canvas, #f8fafc)',
                                border: '1px solid var(--amex-border, #e2e8f0)',
                                borderRadius: '4px',
                                padding: '1px 3px',
                                cursor: indexInAll === ruta.paradas.length - 1 ? 'not-allowed' : 'pointer',
                                opacity: indexInAll === ruta.paradas.length - 1 ? 0.35 : 1
                              }}
                              title="Bajar orden"
                            >
                              <ArrowDown className="w-3 h-3" />
                            </button>
                          </div>
                        )}
                      </div>
                    </td>

                    {/* Destinatario */}
                    <td style={{ padding: '10px 12px', verticalAlign: 'top' }}>
                      <div style={{ fontWeight: 800, color: 'var(--amex-ink, #0f172a)' }}>{parada.destinatario}</div>
                      {parada.motivoNoEntrega && (
                        <div style={{ marginTop: '4px', fontSize: '11px', color: 'var(--amex-danger, #b91c1c)', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                          <AlertTriangle className="w-3 h-3" /> {parada.motivoNoEntrega}
                        </div>
                      )}
                    </td>

                    {/* WRs / Bultos */}
                    <td style={{ padding: '10px 12px', verticalAlign: 'top' }}>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                        <span
                          style={{
                            background: 'var(--amex-brand-subtle, #eff6ff)',
                            color: 'var(--amex-brand, #1d4ed8)',
                            border: '1px solid var(--amex-brand-border, #bfdbfe)',
                            fontSize: '11px',
                            fontWeight: 800,
                            padding: '2px 6px',
                            borderRadius: '5px'
                          }}
                        >
                          {parsedWr.bultos || parada.wrBultos}
                        </span>
                        {parsedWr.wrs.map(wr => (
                          <span
                            key={wr}
                            style={{
                              background: 'var(--amex-canvas, #f8fafc)',
                              border: '1px solid var(--amex-border-strong, #cbd5e1)',
                              fontFamily: 'monospace',
                              fontSize: '11px',
                              fontWeight: 700,
                              padding: '2px 6px',
                              borderRadius: '4px'
                            }}
                          >
                            {wr}
                          </span>
                        ))}
                      </div>
                    </td>

                    {/* Dirección y Distrito */}
                    <td style={{ padding: '10px 12px', verticalAlign: 'top' }}>
                      <div style={{ fontWeight: 600, color: 'var(--amex-ink, #0f172a)' }}>{parada.direccion}</div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '4px', flexWrap: 'wrap' }}>
                        <span style={{ fontSize: '11px', fontWeight: 800, color: 'var(--amex-brand, #2563eb)' }}>
                          {parada.distrito}
                        </span>
                        <a
                          href={mapsUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          style={{ fontSize: '11px', fontWeight: 700, color: 'var(--amex-ink-muted, #64748b)', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '2px' }}
                        >
                          <MapPin className="w-3 h-3 text-red-500" /> Maps
                        </a>
                        <a
                          href={wazeUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          style={{ fontSize: '11px', fontWeight: 700, color: 'var(--amex-ink-muted, #64748b)', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '2px' }}
                        >
                          <Navigation className="w-3 h-3 text-sky-500" /> Waze
                        </a>
                      </div>
                    </td>

                    {/* Contacto */}
                    <td style={{ padding: '10px 12px', verticalAlign: 'top' }}>
                      {phoneInfo.isValid ? (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                          <span style={{ fontFamily: 'monospace', fontWeight: 700 }}>{phoneInfo.display}</span>
                          <div style={{ display: 'flex', gap: '6px' }}>
                            {waUrl && (
                              <a
                                href={waUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                style={{
                                  background: '#16a34a',
                                  color: '#ffffff',
                                  borderRadius: '5px',
                                  padding: '3px 7px',
                                  fontSize: '11px',
                                  fontWeight: 700,
                                  textDecoration: 'none',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '3px'
                                }}
                              >
                                <MessageCircle className="w-3 h-3" /> WA
                              </a>
                            )}
                            <a
                              href={phoneInfo.telUri}
                              style={{
                                background: '#2563eb',
                                color: '#ffffff',
                                borderRadius: '5px',
                                padding: '3px 7px',
                                fontSize: '11px',
                                fontWeight: 700,
                                textDecoration: 'none',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '3px'
                              }}
                            >
                              <Phone className="w-3 h-3" />
                            </a>
                          </div>
                        </div>
                      ) : (
                        <span style={{ color: 'var(--amex-ink-faint, #94a3b8)', fontSize: '11.5px' }}>Sin teléfono</span>
                      )}
                    </td>

                    {/* Cobro y Método */}
                    <td style={{ padding: '10px 12px', verticalAlign: 'top' }}>
                      {parada.montoCobro > 0 ? (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                          <span style={{ fontWeight: 900, fontSize: '13px', color: 'var(--amex-amber, #b45309)' }}>
                            {parada.monedaCobro === 'USD' ? '$' : 'S/'} {parada.montoCobro.toFixed(2)}
                          </span>
                          <select
                            value={parada.metodoCobro || ''}
                            disabled={isBusy}
                            onChange={e => handleMetodoSelect(parada, e.target.value)}
                            aria-label={`Método de cobro parada ${parada.orden}`}
                            style={{
                              padding: '4px 6px',
                              borderRadius: '6px',
                              border: '1px solid var(--amex-border-strong, #cbd5e1)',
                              background: parada.metodoCobro ? 'var(--amex-ok-bg, #f0fdf4)' : 'var(--amex-surface, #ffffff)',
                              color: 'var(--amex-ink, #0f172a)',
                              fontSize: '11.5px',
                              fontWeight: 700
                            }}
                          >
                            <option value="">{getMetodoCobroLabel(null)}</option>
                            <option value="EFECTIVO">Efectivo</option>
                            <option value="YAPE_PLIN">Yape / Plin</option>
                            <option value="TRANSFERENCIA">Transferencia</option>
                            <option value="YA_PAGADO_OFICINA">Pagó a oficina</option>
                          </select>
                        </div>
                      ) : (
                        <span style={{ color: 'var(--amex-ink-faint, #94a3b8)', fontSize: '11.5px' }}>Sin cobro</span>
                      )}
                    </td>

                    {/* Estado en Vivo */}
                    <td style={{ padding: '10px 12px', verticalAlign: 'top' }}>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                        <select
                          value={parada.estado}
                          disabled={isBusy}
                          onChange={e => handleEstadoSelect(parada, e.target.value as EstadoParada)}
                          aria-label={`Estado parada ${parada.orden}`}
                          style={{
                            padding: '5px 8px',
                            borderRadius: '7px',
                            border: '1px solid var(--amex-border-strong, #cbd5e1)',
                            background: isEntregado
                              ? 'var(--amex-ok-bg, #dcfce7)'
                              : isProblema
                                ? 'var(--amex-danger-bg, #fee2e2)'
                                : 'var(--amex-surface, #ffffff)',
                            color: isEntregado
                              ? 'var(--amex-ok, #15803d)'
                              : isProblema
                                ? 'var(--amex-danger, #b91c1c)'
                                : 'var(--amex-ink, #0f172a)',
                            fontSize: '12px',
                            fontWeight: 800
                          }}
                        >
                          <option value="PENDIENTE">Pendiente</option>
                          <option value="EN_CAMINO">En Camino</option>
                          <option value="ENTREGADO">Entregado</option>
                          <option value="NO_ENTREGADO">No Entregado</option>
                          <option value="REPROGRAMADO">Reprogramado</option>
                        </select>
                        {parada.entregadoEn && (
                          <span style={{ fontSize: '11px', color: 'var(--amex-ok, #15803d)', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                            <Clock className="w-3 h-3" /> {formatHora(parada.entregadoEn)}
                          </span>
                        )}
                      </div>
                    </td>

                    {/* Evidencias */}
                    <td style={{ padding: '10px 12px', verticalAlign: 'top' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexWrap: 'wrap' }}>
                        {fotos.map((url, idx) => (
                          <img
                            key={url + idx}
                            src={url}
                            alt={`Evidencia ${idx + 1}`}
                            onClick={() =>
                              setPhotoViewerState({
                                title: `Evidencia: ${parada.destinatario}`,
                                subtitle: `Parada #${parada.orden} · ${parada.distrito}`,
                                photos: fotos,
                                initialIndex: idx,
                                onDelete: async (delUrl) => {
                                  await onEliminarFotoParada(parada.id, delUrl);
                                }
                              })
                            }
                            style={{
                              width: '32px',
                              height: '32px',
                              borderRadius: '5px',
                              objectFit: 'cover',
                              border: '1px solid var(--amex-border-strong, #cbd5e1)',
                              cursor: 'pointer'
                            }}
                          />
                        ))}
                        <button
                          type="button"
                          disabled={uploadingParadaFotoId === parada.id}
                          onClick={() => {
                            activeUploadParadaRef.current = parada;
                            paradaFileInputRef.current?.click();
                          }}
                          style={{
                            background: 'var(--amex-canvas, #f8fafc)',
                            border: '1px dashed var(--amex-border-strong, #cbd5e1)',
                            color: 'var(--amex-ink-secondary, #475569)',
                            borderRadius: '6px',
                            padding: '5px 7px',
                            fontSize: '11px',
                            fontWeight: 700,
                            cursor: 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '3px'
                          }}
                          title="Subir foto de evidencia"
                        >
                          {uploadingParadaFotoId === parada.id ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <Camera className="w-3 h-3" />
                          )}
                          <span>+</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Modal Fullscreen de Fotos */}
      <EvidenciaPhotoModal
        isOpen={Boolean(photoViewerState)}
        onClose={() => setPhotoViewerState(null)}
        title={photoViewerState?.title || 'Evidencia'}
        subtitle={photoViewerState?.subtitle}
        photos={photoViewerState?.photos || []}
        initialIndex={photoViewerState?.initialIndex || 0}
        onDeletePhoto={photoViewerState?.onDelete}
      />
    </div>
  );
}
