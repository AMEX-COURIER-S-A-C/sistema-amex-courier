'use client';

/* eslint-disable @next/next/no-img-element */
import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  Banknote,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Image as ImageIcon,
  Loader2,
  MapPin,
  Maximize2,
  MessageCircle,
  Navigation,
  Phone,
  RotateCcw,
  Send,
  Trash2,
  XCircle
} from 'lucide-react';
import type {
  DespachoParada,
  EstadoParada,
  MetodoCobroParada
} from '@/types/despacho';
import type { ActualizarEstadoParadaOptions } from '../services/despacho.service';
import {
  getGoogleMapsUrl,
  getWazeUrl,
  getWhatsAppEnCaminoUrl,
  getWhatsAppUrl,
  normalizePhoneNumber,
  parseWrAndBultos
} from '@/lib/utils/phoneUtils';
import { getMetodoCobroLabel } from '../utils/despachoHelpers';
import { alertDialog, confirmDialog } from '@/lib/dialog';
import { compressImageFile } from '@/lib/utils/imageCompressor';
import EvidenciaPhotoModal from '@/components/modals/EvidenciaPhotoModal';

interface ChoferCardParadaProps {
  parada: DespachoParada;
  isNextStop?: boolean;
  isExpanded?: boolean;
  onToggleExpand?: () => void;
  onActualizarEstado: (
    paradaId: string,
    nuevoEstado: EstadoParada,
    options?: string | ActualizarEstadoParadaOptions
  ) => Promise<void> | void;
  onActualizarMetodoCobro?: (paradaId: string, metodoCobro: MetodoCobroParada | null) => Promise<void> | void;
  onSubirFoto?: (paradaId: string, file: File, destinatario?: string) => Promise<string>;
  onEliminarFoto?: (paradaId: string, fotoUrl: string) => Promise<void>;
}

const METODO_OPTIONS: Array<{ value: MetodoCobroParada; label: string }> = [
  { value: 'EFECTIVO', label: 'Efectivo' },
  { value: 'YAPE_PLIN', label: 'Yape / Plin' },
  { value: 'TRANSFERENCIA', label: 'Transferencia' },
  { value: 'YA_PAGADO_OFICINA', label: 'Pagó oficina' }
];

export default function ChoferCardParada({
  parada,
  isNextStop = false,
  isExpanded = true,
  onToggleExpand,
  onActualizarEstado,
  onActualizarMetodoCobro,
  onSubirFoto,
  onEliminarFoto
}: ChoferCardParadaProps) {
  const [isPromptingNoEntrega, setIsPromptingNoEntrega] = useState(false);
  const [customMotivo, setCustomMotivo] = useState('');
  const [isPromptingSinFoto, setIsPromptingSinFoto] = useState(false);
  const [isPromptingCobro, setIsPromptingCobro] = useState(false);
  const [showAllWrs, setShowAllWrs] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadStatusText, setUploadStatusText] = useState('');
  const [isPendingEntregaAfterPhoto, setIsPendingEntregaAfterPhoto] = useState(false);
  const [deletingFotoUrl, setDeletingFotoUrl] = useState<string | null>(null);
  const [selectedFotoModal, setSelectedFotoModal] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);

  const phoneInfo = normalizePhoneNumber(parada.telefonoRaw || parada.telefonoNormalizado);
  const waUrl = getWhatsAppUrl(parada.telefonoNormalizado || parada.telefonoRaw);
  const waEnCaminoUrl = getWhatsAppEnCaminoUrl(
    parada.telefonoNormalizado || parada.telefonoRaw,
    parada.destinatario,
    parada.wrBultos,
    parada.direccion
  );
  const mapsUrl = getGoogleMapsUrl(parada.direccion, parada.distrito);
  const wazeUrl = getWazeUrl(parada.direccion, parada.distrito);

  const parsedWr = parseWrAndBultos(
    parada.wrCodes ? `${parada.wrCodes} ${parada.bultos || ''}` : (parada.wrBultos || '')
  );
  const bultosLabel = parada.bultos || parsedWr.bultos || parada.wrBultos || '1 CJ';

  const isEntregado = parada.estado === 'ENTREGADO';
  const isEnCamino = parada.estado === 'EN_CAMINO';
  const isReprogramado = parada.estado === 'REPROGRAMADO';
  const isNoEntregado = parada.estado === 'NO_ENTREGADO';
  const isProblema = isNoEntregado || isReprogramado;
  const fotos = parada.fotos || [];
  const hasCobro = parada.montoCobro > 0;
  const monedaSymbol = parada.monedaCobro === 'USD' ? '$' : 'S/';

  const sealEntrega = async (metodoCobro?: MetodoCobroParada | null) => {
    setIsUpdating(true);
    try {
      await onActualizarEstado(parada.id, 'ENTREGADO', {
        metodoCobro: metodoCobro ?? parada.metodoCobro ?? null
      });
      setIsPromptingCobro(false);
    } finally {
      setIsUpdating(false);
    }
  };

  const proceedToEntrega = async () => {
    setIsPromptingSinFoto(false);
    setIsPromptingNoEntrega(false);
    if (hasCobro && !parada.metodoCobro) {
      setIsPromptingCobro(true);
      return;
    }
    await sealEntrega();
  };

  const handleEntregarClick = async () => {
    if (fotos.length === 0 && onSubirFoto) {
      setIsPromptingSinFoto(true);
      setIsPromptingNoEntrega(false);
      return;
    }
    await proceedToEntrega();
  };

  const handleTomarFotoYEntregar = () => {
    setIsPendingEntregaAfterPhoto(true);
    setIsPromptingSinFoto(false);
    setIsPromptingNoEntrega(false);
    cameraInputRef.current?.click();
  };

  const handleConfirmarIncidencia = async (estado: EstadoParada, motivo: string) => {
    setIsUpdating(true);
    try {
      await onActualizarEstado(parada.id, estado, { motivo });
      setIsPromptingNoEntrega(false);
      setCustomMotivo('');
    } finally {
      setIsUpdating(false);
    }
  };

  const handleMarcarEnCamino = async () => {
    setIsUpdating(true);
    try {
      await onActualizarEstado(parada.id, 'EN_CAMINO');
    } finally {
      setIsUpdating(false);
    }
  };

  const handleCambiarMetodoCobro = async (metodo: MetodoCobroParada) => {
    if (!onActualizarMetodoCobro) return;
    setIsUpdating(true);
    try {
      await onActualizarMetodoCobro(parada.id, metodo);
    } finally {
      setIsUpdating(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const rawFile = e.target.files?.[0];
    if (!rawFile) {
      setIsPendingEntregaAfterPhoto(false);
      return;
    }
    if (!onSubirFoto) return;

    setIsUploading(true);
    setUploadStatusText('Optimizando...');
    try {
      const compressedFile = await compressImageFile(rawFile, 1600, 0.82);
      setUploadStatusText('Subiendo...');
      await onSubirFoto(parada.id, compressedFile, parada.destinatario);

      if (isPendingEntregaAfterPhoto) {
        setIsPendingEntregaAfterPhoto(false);
        if (hasCobro && !parada.metodoCobro) {
          setIsPromptingCobro(true);
        } else {
          await onActualizarEstado(parada.id, 'ENTREGADO');
        }
      }
    } catch (err: unknown) {
      setIsPendingEntregaAfterPhoto(false);
      await alertDialog({
        title: 'Error al subir foto',
        message: err instanceof Error ? err.message : 'No se pudo subir la imagen.',
        variant: 'danger'
      });
    } finally {
      setIsUploading(false);
      setUploadStatusText('');
      if (fileInputRef.current) fileInputRef.current.value = '';
      if (cameraInputRef.current) cameraInputRef.current.value = '';
    }
  };

  const handleEliminar = async (fotoUrl: string) => {
    if (!onEliminarFoto) return;
    const confirmed = await confirmDialog({
      title: 'Eliminar foto',
      message: '¿Deseas eliminar esta foto de evidencia?',
      confirmText: 'Sí, eliminar foto',
      variant: 'danger'
    });
    if (!confirmed) return;
    setDeletingFotoUrl(fotoUrl);
    try {
      await onEliminarFoto(parada.id, fotoUrl);
      if (selectedFotoModal === fotoUrl) {
        setSelectedFotoModal(null);
      }
    } catch (err: unknown) {
      await alertDialog({
        title: 'Error de eliminación',
        message: err instanceof Error ? err.message : 'Error al eliminar la foto',
        variant: 'danger'
      });
    } finally {
      setDeletingFotoUrl(null);
    }
  };

  const badgeBg = isEntregado
    ? 'var(--amex-ok-bg, #dcfce7)'
    : isProblema
      ? 'var(--amex-danger-bg, #fee2e2)'
      : isEnCamino
        ? 'var(--amex-brand-subtle, #dbeafe)'
        : 'var(--amex-surface-subtle, #f1f5f9)';

  const badgeColor = isEntregado
    ? 'var(--amex-ok, #15803d)'
    : isProblema
      ? 'var(--amex-danger, #b91c1c)'
      : isEnCamino
        ? 'var(--amex-brand, #1d4ed8)'
        : 'var(--amex-ink-secondary, #475569)';

  const badgeText = isEntregado
    ? 'Entregado'
    : isReprogramado
      ? 'Reprogramado'
      : isNoEntregado
        ? (parada.motivoNoEntrega || 'No entregado')
        : isEnCamino
          ? 'En camino'
          : 'Pendiente';

  const visibleWrs = showAllWrs ? parsedWr.wrs : parsedWr.wrs.slice(0, 3);
  const hiddenWrCount = Math.max(0, parsedWr.wrs.length - visibleWrs.length);

  return (
    <div
      style={{
        background: isEntregado ? 'var(--amex-canvas, #f8fafc)' : 'var(--amex-surface, #ffffff)',
        border: isNextStop && !isEntregado
          ? '2px solid #2563eb'
          : isProblema
            ? '1px solid var(--amex-danger-border, #fecaca)'
            : '1px solid var(--amex-border, #e2e8f0)',
        borderRadius: '14px',
        padding: isExpanded ? '14px' : '11px 13px',
        display: 'flex',
        flexDirection: 'column',
        gap: isExpanded ? '11px' : '0',
        boxShadow: isNextStop && !isEntregado
          ? '0 6px 18px rgba(37, 99, 235, 0.14)'
          : isEntregado
            ? 'none'
            : '0 2px 6px rgba(15, 23, 42, 0.05)',
        transition: 'all 0.18s ease'
      }}
    >
      {/* Inputs ocultos para Cámara y Galería (una sola instancia) */}
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        style={{ display: 'none' }}
        onChange={handleFileChange}
      />
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        style={{ display: 'none' }}
        onChange={handleFileChange}
      />

      {/* Cabecera / Fila Compacta (siempre visible, clickeable para colapsar/expandir) */}
      <div
        onClick={onToggleExpand}
        role={onToggleExpand ? 'button' : undefined}
        tabIndex={onToggleExpand ? 0 : undefined}
        onKeyDown={e => {
          if (onToggleExpand && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            onToggleExpand();
          }
        }}
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '8px',
          cursor: onToggleExpand ? 'pointer' : 'default'
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0, flex: 1 }}>
          <span
            style={{
              background: isEntregado ? '#10b981' : isProblema ? '#ef4444' : '#2563eb',
              color: '#ffffff',
              fontSize: '12px',
              fontWeight: 900,
              padding: '4px 8px',
              borderRadius: '7px',
              flexShrink: 0
            }}
          >
            #{parada.orden}
          </span>

          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
              {isNextStop && !isEntregado && (
                <span
                  style={{
                    fontSize: '9.5px',
                    fontWeight: 900,
                    background: '#2563eb',
                    color: '#ffffff',
                    padding: '1px 6px',
                    borderRadius: '999px',
                    letterSpacing: '0.03em'
                  }}
                >
                  SIGUIENTE
                </span>
              )}
              <h3
                style={{
                  margin: 0,
                  fontSize: '15px',
                  fontWeight: 800,
                  color: isEntregado ? 'var(--amex-ink-muted, #64748b)' : 'var(--amex-ink, #0f172a)',
                  lineHeight: 1.2,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: isExpanded ? 'normal' : 'nowrap'
                }}
              >
                {parada.destinatario}
              </h3>
            </div>

            {!isExpanded && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  marginTop: '3px',
                  fontSize: '11.5px',
                  color: 'var(--amex-ink-muted, #64748b)',
                  flexWrap: 'wrap'
                }}
              >
                <span style={{ fontWeight: 700, color: 'var(--amex-brand, #2563eb)' }}>{parada.distrito}</span>
                <span>·</span>
                <span style={{ fontWeight: 700 }}>{bultosLabel}</span>
                {hasCobro && (
                  <>
                    <span>·</span>
                    <span style={{ fontWeight: 800, color: 'var(--amex-amber, #b45309)' }}>
                      {monedaSymbol} {parada.montoCobro.toFixed(2)}
                    </span>
                  </>
                )}
              </div>
            )}
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
          <span
            style={{
              background: badgeBg,
              color: badgeColor,
              fontSize: '10.5px',
              fontWeight: 800,
              padding: '3px 7px',
              borderRadius: '6px',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '3px',
              maxWidth: '120px',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap'
            }}
          >
            {isEntregado && <CheckCircle2 className="w-3 h-3 shrink-0" />}
            {isProblema && <XCircle className="w-3 h-3 shrink-0" />}
            {badgeText}
          </span>

          {onToggleExpand && (
            <span style={{ color: 'var(--amex-ink-muted, #64748b)', display: 'inline-flex' }}>
              {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </span>
          )}
        </div>
      </div>

      {/* Cuerpo Expandido */}
      {isExpanded && (
        <>
          {/* Bultos, WRs (colapsables) y chip rápido "En camino" */}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'center' }}>
            <span
              style={{
                background: 'var(--amex-brand-subtle, #eff6ff)',
                color: 'var(--amex-brand, #1d4ed8)',
                border: '1px solid var(--amex-brand-border, #bfdbfe)',
                fontSize: '11.5px',
                fontWeight: 800,
                padding: '3px 9px',
                borderRadius: '6px'
              }}
            >
              {bultosLabel}
            </span>

            {visibleWrs.map((wr, i) => (
              <span
                key={wr + i}
                style={{
                  background: 'var(--amex-canvas, #f8fafc)',
                  color: 'var(--amex-ink, #0f172a)',
                  border: '1px solid var(--amex-border-strong, #cbd5e1)',
                  fontSize: '11px',
                  fontFamily: 'monospace',
                  fontWeight: 800,
                  padding: '2px 7px',
                  borderRadius: '5px'
                }}
              >
                {wr}
              </span>
            ))}

            {hiddenWrCount > 0 && (
              <button
                type="button"
                data-compact="true"
                onClick={() => setShowAllWrs(true)}
                style={{
                  background: 'var(--amex-surface-subtle, #f1f5f9)',
                  border: '1px solid var(--amex-border-strong, #cbd5e1)',
                  color: 'var(--amex-ink-secondary, #334155)',
                  fontSize: '11px',
                  fontWeight: 800,
                  padding: '2px 7px',
                  borderRadius: '5px',
                  cursor: 'pointer'
                }}
              >
                +{hiddenWrCount} más
              </button>
            )}

            {parada.estado === 'PENDIENTE' && (
              <button
                type="button"
                data-compact="true"
                onClick={handleMarcarEnCamino}
                disabled={isUpdating}
                style={{
                  marginLeft: 'auto',
                  background: 'var(--amex-brand-subtle, #eff6ff)',
                  border: '1px solid var(--amex-brand-border, #bfdbfe)',
                  color: 'var(--amex-brand, #1d4ed8)',
                  fontSize: '11px',
                  fontWeight: 800,
                  padding: '3px 8px',
                  borderRadius: '6px',
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px'
                }}
              >
                <Send className="w-3 h-3" /> En camino
              </button>
            )}
          </div>

          {/* Banner destacado de Cobro contra entrega */}
          {hasCobro && (
            <div
              style={{
                background: parada.metodoCobro ? 'var(--amex-ok-bg, #f0fdf4)' : 'var(--amex-amber-bg, #fef3c7)',
                border: parada.metodoCobro
                  ? '1px solid var(--amex-ok-border, #bbf7d0)'
                  : '1px solid var(--amex-amber-border, #fde68a)',
                borderRadius: '10px',
                padding: '9px 11px',
                display: 'flex',
                flexDirection: 'column',
                gap: '7px'
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                <span
                  style={{
                    fontSize: '12.5px',
                    fontWeight: 900,
                    color: parada.metodoCobro ? 'var(--amex-ok, #15803d)' : 'var(--amex-amber, #b45309)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '5px'
                  }}
                >
                  <Banknote className="w-4 h-4" />
                  {parada.metodoCobro ? 'Cobrado:' : 'Cobrar:'} {monedaSymbol} {parada.montoCobro.toFixed(2)}
                </span>
                <span
                  style={{
                    fontSize: '11px',
                    fontWeight: 800,
                    padding: '2px 7px',
                    borderRadius: '999px',
                    background: 'var(--amex-surface, #ffffff)',
                    color: parada.metodoCobro ? 'var(--amex-ok, #15803d)' : 'var(--amex-amber, #92400e)'
                  }}
                >
                  {getMetodoCobroLabel(parada.metodoCobro)}
                </span>
              </div>

              {/* Si ya fue entregado, permite corregir o seleccionar método en 1 toque */}
              {isEntregado && onActualizarMetodoCobro && (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '5px' }}>
                  {METODO_OPTIONS.map(opt => {
                    const selected = parada.metodoCobro === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        disabled={isUpdating}
                        onClick={() => handleCambiarMetodoCobro(opt.value)}
                        style={{
                          padding: '6px 4px',
                          borderRadius: '6px',
                          fontSize: '10.5px',
                          fontWeight: 800,
                          border: selected
                            ? '1.5px solid #16a34a'
                            : '1px solid var(--amex-border-strong, #cbd5e1)',
                          background: selected ? '#16a34a' : 'var(--amex-surface, #ffffff)',
                          color: selected ? '#ffffff' : 'var(--amex-ink-secondary, #334155)',
                          cursor: 'pointer'
                        }}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Dirección + Botones Maps & Waze */}
          <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '8px' }}>
            <div style={{ fontSize: '13px', color: 'var(--amex-ink-secondary, #334155)', minWidth: 0, flex: 1, wordBreak: 'break-word' }}>
              <div style={{ fontWeight: 700, color: 'var(--amex-ink, #0f172a)' }}>{parada.direccion}</div>
              <div
                style={{
                  fontSize: '12px',
                  color: 'var(--amex-ink-muted, #64748b)',
                  fontWeight: 600,
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  gap: '2px 6px',
                  marginTop: '2px'
                }}
              >
                <span>
                  Distrito: <span style={{ color: 'var(--amex-brand, #2563eb)', fontWeight: 800 }}>{parada.distrito}</span>
                </span>
                {phoneInfo.isValid && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>
                      Tel:{' '}
                      <span style={{ fontFamily: 'monospace', fontWeight: 700, color: 'var(--amex-ink, #0f172a)' }}>
                        {phoneInfo.display}
                      </span>
                    </span>
                  </>
                )}
              </div>
            </div>

            <div style={{ display: 'flex', gap: '5px', flexShrink: 0 }}>
              <a
                href={mapsUrl}
                target="_blank"
                rel="noopener noreferrer"
                style={{
                  background: 'var(--amex-surface-subtle, #f1f5f9)',
                  color: 'var(--amex-ink-secondary, #334155)',
                  border: '1px solid var(--amex-border-strong, #cbd5e1)',
                  borderRadius: '8px',
                  padding: '8px 9px',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                  fontSize: '11.5px',
                  fontWeight: 700,
                  textDecoration: 'none'
                }}
              >
                <MapPin className="w-3.5 h-3.5 text-red-500" /> Maps
              </a>
              <a
                href={wazeUrl}
                target="_blank"
                rel="noopener noreferrer"
                style={{
                  background: 'var(--amex-surface-subtle, #f1f5f9)',
                  color: 'var(--amex-ink-secondary, #334155)',
                  border: '1px solid var(--amex-border-strong, #cbd5e1)',
                  borderRadius: '8px',
                  padding: '8px 9px',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                  fontSize: '11.5px',
                  fontWeight: 700,
                  textDecoration: 'none'
                }}
              >
                <Navigation className="w-3.5 h-3.5 text-sky-500" /> Waze
              </a>
            </div>
          </div>

          {/* Botones de Comunicación a 1 mano (WhatsApp, Voy en camino, Llamar) */}
          {phoneInfo.isValid ? (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.15fr 1fr', gap: '7px' }}>
              <a
                href={waUrl}
                target="_blank"
                rel="noopener noreferrer"
                style={{
                  background: '#16a34a',
                  color: '#ffffff',
                  borderRadius: '10px',
                  padding: '10px 6px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '5px',
                  fontSize: '12px',
                  fontWeight: 800,
                  textDecoration: 'none'
                }}
              >
                <MessageCircle className="w-4 h-4" /> WhatsApp
              </a>

              <a
                href={waEnCaminoUrl}
                target="_blank"
                rel="noopener noreferrer"
                style={{
                  background: '#059669',
                  color: '#ffffff',
                  borderRadius: '10px',
                  padding: '10px 6px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '5px',
                  fontSize: '11.5px',
                  fontWeight: 800,
                  textDecoration: 'none'
                }}
                title="Enviar aviso rápido: Voy en camino"
              >
                <Send className="w-3.5 h-3.5" /> Voy en camino
              </a>

              <a
                href={phoneInfo.telUri}
                style={{
                  background: '#2563eb',
                  color: '#ffffff',
                  borderRadius: '10px',
                  padding: '10px 6px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '5px',
                  fontSize: '12px',
                  fontWeight: 800,
                  textDecoration: 'none'
                }}
              >
                <Phone className="w-4 h-4" /> Llamar
              </a>
            </div>
          ) : (
            <div style={{ fontSize: '11.5px', color: 'var(--amex-ink-faint, #94a3b8)', textAlign: 'center' }}>
              Sin número de teléfono registrado
            </div>
          )}

          {/* Evidencias integradas (sin caja duplicada gigante) */}
          {(fotos.length > 0 || isUploading || isEntregado || isProblema) && onSubirFoto && (
            <div
              style={{
                background: 'var(--amex-canvas, #f8fafc)',
                border: '1px solid var(--amex-border, #e2e8f0)',
                borderRadius: '10px',
                padding: '9px 10px',
                display: 'flex',
                flexDirection: 'column',
                gap: '8px'
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                <span style={{ fontSize: '12px', fontWeight: 800, color: 'var(--amex-ink, #0f172a)' }}>
                  Evidencias ({fotos.length})
                </span>
                <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                  {isUploading && (
                    <span style={{ fontSize: '11px', color: '#2563eb', fontWeight: 800, display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" /> {uploadStatusText}
                    </span>
                  )}
                  {(isEntregado || isProblema) && (
                    <>
                      <button
                        type="button"
                        disabled={isUploading}
                        onClick={() => {
                          setIsPendingEntregaAfterPhoto(false);
                          cameraInputRef.current?.click();
                        }}
                        style={{
                          background: 'var(--amex-surface, #ffffff)',
                          border: '1px solid #3b82f6',
                          color: 'var(--amex-brand, #2563eb)',
                          borderRadius: '7px',
                          padding: '5px 9px',
                          fontSize: '11px',
                          fontWeight: 700,
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                          cursor: 'pointer'
                        }}
                      >
                        <Camera className="w-3.5 h-3.5" /> + Foto
                      </button>
                      <button
                        type="button"
                        disabled={isUploading}
                        onClick={() => {
                          setIsPendingEntregaAfterPhoto(false);
                          fileInputRef.current?.click();
                        }}
                        style={{
                          background: 'var(--amex-surface, #ffffff)',
                          border: '1px solid var(--amex-border-strong, #cbd5e1)',
                          color: 'var(--amex-ink-secondary, #475569)',
                          borderRadius: '7px',
                          padding: '5px 9px',
                          fontSize: '11px',
                          fontWeight: 700,
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                          cursor: 'pointer'
                        }}
                      >
                        <ImageIcon className="w-3.5 h-3.5" /> Galería
                      </button>
                    </>
                  )}
                </div>
              </div>

              {fotos.length > 0 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '7px' }}>
                  {fotos.map((fotoUrl, idx) => (
                    <div
                      key={fotoUrl + idx}
                      style={{
                        position: 'relative',
                        width: '62px',
                        height: '62px',
                        borderRadius: '8px',
                        overflow: 'hidden',
                        border: '1px solid var(--amex-border-strong, #cbd5e1)',
                        background: '#0f172a'
                      }}
                    >
                      <img
                        src={fotoUrl}
                        alt={`Evidencia ${idx + 1}`}
                        onClick={() => setSelectedFotoModal(fotoUrl)}
                        style={{ width: '100%', height: '100%', objectFit: 'cover', cursor: 'pointer' }}
                      />
                      {onEliminarFoto && (
                        <button
                          type="button"
                          data-compact="true"
                          onClick={e => {
                            e.stopPropagation();
                            handleEliminar(fotoUrl);
                          }}
                          disabled={deletingFotoUrl === fotoUrl}
                          style={{
                            position: 'absolute',
                            top: '2px',
                            right: '2px',
                            background: 'rgba(239, 68, 68, 0.9)',
                            color: '#ffffff',
                            border: 'none',
                            borderRadius: '50%',
                            width: '19px',
                            height: '19px',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            cursor: 'pointer',
                            padding: 0
                          }}
                        >
                          {deletingFotoUrl === fotoUrl ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <Trash2 className="w-3 h-3" />
                          )}
                        </button>
                      )}
                      <div
                        onClick={() => setSelectedFotoModal(fotoUrl)}
                        style={{
                          position: 'absolute',
                          bottom: '2px',
                          left: '2px',
                          background: 'rgba(0,0,0,0.6)',
                          borderRadius: '4px',
                          padding: '2px',
                          cursor: 'pointer',
                          display: 'flex'
                        }}
                      >
                        <Maximize2 className="w-2.5 h-2.5 text-white" />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Confirmación de Cobro en 1 toque (cuando la parada tiene montoCobro > 0) */}
          {!isEntregado && isPromptingCobro && (
            <div
              style={{
                background: 'var(--amex-ok-bg, #f0fdf4)',
                border: '1.5px solid #16a34a',
                borderRadius: '12px',
                padding: '12px',
                display: 'flex',
                flexDirection: 'column',
                gap: '8px'
              }}
            >
              <div style={{ fontSize: '12.5px', fontWeight: 900, color: 'var(--amex-ok, #15803d)' }}>
                Confirmar cobro ({monedaSymbol} {parada.montoCobro.toFixed(2)}) y entregar:
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '7px' }}>
                {METODO_OPTIONS.map(opt => (
                  <button
                    key={opt.value}
                    type="button"
                    disabled={isUpdating}
                    onClick={() => sealEntrega(opt.value)}
                    style={{
                      background: 'var(--amex-surface, #ffffff)',
                      border: '1px solid #16a34a',
                      color: 'var(--amex-ok, #15803d)',
                      borderRadius: '8px',
                      padding: '10px 8px',
                      fontSize: '12px',
                      fontWeight: 800,
                      cursor: 'pointer'
                    }}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '2px' }}>
                <button
                  type="button"
                  disabled={isUpdating}
                  onClick={() => sealEntrega(null)}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    color: 'var(--amex-ink-secondary, #475569)',
                    fontSize: '11.5px',
                    fontWeight: 700,
                    cursor: 'pointer',
                    textDecoration: 'underline'
                  }}
                >
                  Entregar sin registrar método
                </button>
                <button
                  type="button"
                  onClick={() => setIsPromptingCobro(false)}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    color: 'var(--amex-ink-muted, #64748b)',
                    fontSize: '11.5px',
                    cursor: 'pointer'
                  }}
                >
                  Cancelar
                </button>
              </div>
            </div>
          )}

          {/* Aviso suave si intenta entregar sin foto adjunta */}
          {!isEntregado && isPromptingSinFoto && !isPromptingCobro && !isPromptingNoEntrega && (
            <div
              style={{
                background: 'var(--amex-brand-subtle, #eff6ff)',
                border: '1.5px solid #3b82f6',
                borderRadius: '12px',
                padding: '12px',
                display: 'flex',
                flexDirection: 'column',
                gap: '8px'
              }}
            >
              <div style={{ fontSize: '12.5px', fontWeight: 800, color: 'var(--amex-ink, #0f172a)' }}>
                Aún no hay foto de evidencia. ¿Qué deseas hacer?
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '7px' }}>
                <button
                  type="button"
                  disabled={isUpdating || isUploading}
                  onClick={handleTomarFotoYEntregar}
                  style={{
                    background: 'linear-gradient(135deg, #16a34a, #15803d)',
                    color: '#ffffff',
                    border: 'none',
                    borderRadius: '9px',
                    padding: '10px 8px',
                    fontSize: '12px',
                    fontWeight: 800,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '5px',
                    cursor: 'pointer'
                  }}
                >
                  <Camera className="w-4 h-4 shrink-0" /> Tomar Foto
                </button>
                <button
                  type="button"
                  disabled={isUpdating || isUploading}
                  onClick={() => void proceedToEntrega()}
                  style={{
                    background: 'var(--amex-surface, #ffffff)',
                    border: '1px solid #16a34a',
                    color: 'var(--amex-ok, #15803d)',
                    borderRadius: '9px',
                    padding: '10px 8px',
                    fontSize: '12px',
                    fontWeight: 800,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '5px',
                    cursor: 'pointer'
                  }}
                >
                  <CheckCircle2 className="w-4 h-4 shrink-0" /> Entregar sin foto
                </button>
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <button
                  type="button"
                  onClick={() => setIsPromptingSinFoto(false)}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    color: 'var(--amex-ink-muted, #64748b)',
                    fontSize: '11.5px',
                    cursor: 'pointer'
                  }}
                >
                  Cancelar
                </button>
              </div>
            </div>
          )}

          {/* Grilla 2x2 de 4 botones: Tomar Foto, Galería, Entregar y Problema */}
          {!isEntregado && !isPromptingNoEntrega && !isPromptingCobro && !isPromptingSinFoto && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '2px' }}>
              {onSubirFoto && (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                  <button
                    type="button"
                    onClick={() => {
                      setIsPendingEntregaAfterPhoto(false);
                      cameraInputRef.current?.click();
                    }}
                    disabled={isUpdating || isUploading}
                    style={{
                      background: 'var(--amex-surface, #ffffff)',
                      border: '1px solid #3b82f6',
                      color: 'var(--amex-brand, #2563eb)',
                      borderRadius: '10px',
                      padding: '10px 10px',
                      fontSize: '12.5px',
                      fontWeight: 800,
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '6px',
                      cursor: isUpdating || isUploading ? 'not-allowed' : 'pointer',
                      opacity: isUpdating || isUploading ? 0.65 : 1
                    }}
                  >
                    {isUploading ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin shrink-0" /> {uploadStatusText || 'Subiendo...'}
                      </>
                    ) : (
                      <>
                        <Camera className="w-4 h-4 shrink-0" /> Tomar Foto
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setIsPendingEntregaAfterPhoto(false);
                      fileInputRef.current?.click();
                    }}
                    disabled={isUpdating || isUploading}
                    style={{
                      background: 'var(--amex-canvas, #f8fafc)',
                      color: 'var(--amex-ink-secondary, #475569)',
                      border: '1px solid var(--amex-border-strong, #cbd5e1)',
                      borderRadius: '10px',
                      padding: '10px 10px',
                      fontSize: '12.5px',
                      fontWeight: 800,
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '6px',
                      cursor: isUpdating || isUploading ? 'not-allowed' : 'pointer',
                      opacity: isUpdating || isUploading ? 0.65 : 1
                    }}
                  >
                    <ImageIcon className="w-4 h-4 shrink-0" /> Galería
                  </button>
                </div>
              )}

              <div style={{ display: 'grid', gridTemplateColumns: '1.3fr 1fr', gap: '8px' }}>
                <button
                  type="button"
                  onClick={() => void handleEntregarClick()}
                  disabled={isUpdating || isUploading}
                  style={{
                    background: 'linear-gradient(135deg, #16a34a, #15803d)',
                    color: '#ffffff',
                    border: 'none',
                    borderRadius: '10px',
                    padding: '11px 12px',
                    fontSize: '13.5px',
                    fontWeight: 800,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '7px',
                    cursor: isUpdating || isUploading ? 'not-allowed' : 'pointer',
                    boxShadow: '0 2px 8px rgba(22, 163, 74, 0.3)',
                    opacity: isUpdating || isUploading ? 0.7 : 1
                  }}
                >
                  <CheckCircle2 className="w-4 h-4 shrink-0" /> Entregar
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setIsPromptingSinFoto(false);
                    setIsPromptingNoEntrega(true);
                  }}
                  disabled={isUpdating || isUploading}
                  style={{
                    background: 'var(--amex-danger-bg, #fff1f2)',
                    color: '#e11d48',
                    border: '1px solid var(--amex-danger-border, #fecdd3)',
                    borderRadius: '10px',
                    padding: '11px 12px',
                    fontSize: '13px',
                    fontWeight: 800,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '6px',
                    cursor: 'pointer'
                  }}
                >
                  <AlertCircle className="w-4 h-4 shrink-0" /> Problema
                </button>
              </div>
            </div>
          )}

          {/* Prompt de Incidencia (NO_ENTREGADO o REPROGRAMADO real) */}
          {isPromptingNoEntrega && (
            <div
              style={{
                background: 'var(--amex-danger-bg, #fff1f2)',
                border: '1px solid var(--amex-danger-border, #fecdd3)',
                borderRadius: '10px',
                padding: '12px',
                display: 'flex',
                flexDirection: 'column',
                gap: '8px'
              }}
            >
              <div style={{ fontSize: '12px', fontWeight: 800, color: 'var(--amex-danger, #9f1239)' }}>
                ¿Por qué no se pudo entregar?
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
                {[
                  { label: 'Cliente Ausente', estado: 'NO_ENTREGADO' as EstadoParada },
                  { label: 'No Contesta', estado: 'NO_ENTREGADO' as EstadoParada },
                  { label: 'Dirección Incorrecta', estado: 'NO_ENTREGADO' as EstadoParada },
                  { label: 'Reprogramado', estado: 'REPROGRAMADO' as EstadoParada }
                ].map(item => (
                  <button
                    key={item.label}
                    type="button"
                    onClick={() => handleConfirmarIncidencia(item.estado, item.label)}
                    disabled={isUpdating}
                    style={{
                      background: 'var(--amex-surface, #ffffff)',
                      border: '1px solid var(--amex-danger-border, #fda4af)',
                      color: 'var(--amex-danger, #be123c)',
                      borderRadius: '7px',
                      padding: '9px 6px',
                      fontSize: '11.5px',
                      fontWeight: 800,
                      cursor: 'pointer'
                    }}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              <div style={{ display: 'flex', gap: '6px' }}>
                <input
                  type="text"
                  placeholder="Otro motivo (opcional)..."
                  value={customMotivo}
                  onChange={e => setCustomMotivo(e.target.value)}
                  style={{
                    flex: 1,
                    padding: '6px 9px',
                    borderRadius: '7px',
                    border: '1px solid var(--amex-danger-border, #fda4af)',
                    background: 'var(--amex-surface, #ffffff)',
                    fontSize: '12px'
                  }}
                />
                {customMotivo.trim() && (
                  <button
                    type="button"
                    disabled={isUpdating}
                    onClick={() => handleConfirmarIncidencia('NO_ENTREGADO', customMotivo.trim())}
                    style={{
                      background: '#dc2626',
                      color: '#ffffff',
                      border: 'none',
                      borderRadius: '7px',
                      padding: '6px 10px',
                      fontSize: '11.5px',
                      fontWeight: 800,
                      cursor: 'pointer'
                    }}
                  >
                    Guardar
                  </button>
                )}
              </div>

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: '2px' }}>
                {onSubirFoto ? (
                  <button
                    type="button"
                    onClick={() => cameraInputRef.current?.click()}
                    disabled={isUploading}
                    style={{
                      background: 'var(--amex-surface, #ffffff)',
                      border: '1px dashed var(--amex-danger-border, #fda4af)',
                      color: '#e11d48',
                      borderRadius: '6px',
                      padding: '6px 10px',
                      fontSize: '11px',
                      fontWeight: 700,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px',
                      cursor: 'pointer'
                    }}
                  >
                    <Camera className="w-3.5 h-3.5" /> Foto de evidencia
                  </button>
                ) : <span />}
                <button
                  type="button"
                  onClick={() => setIsPromptingNoEntrega(false)}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    color: 'var(--amex-ink-muted, #64748b)',
                    fontSize: '11.5px',
                    cursor: 'pointer'
                  }}
                >
                  Cancelar
                </button>
              </div>
            </div>
          )}

          {/* Revertir a Pendiente si ya fue entregada o marcada con problema */}
          {(isEntregado || isProblema) && (
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button
                type="button"
                onClick={() => onActualizarEstado(parada.id, 'PENDIENTE')}
                disabled={isUpdating}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: 'var(--amex-ink-muted, #64748b)',
                  fontSize: '11.5px',
                  fontWeight: 700,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                  cursor: 'pointer'
                }}
              >
                <RotateCcw className="w-3.5 h-3.5" /> Revertir a Pendiente
              </button>
            </div>
          )}
        </>
      )}

      {/* Modal Fullscreen de Foto */}
      <EvidenciaPhotoModal
        isOpen={Boolean(selectedFotoModal)}
        onClose={() => setSelectedFotoModal(null)}
        title={`Evidencia: ${parada.destinatario}`}
        subtitle={`Parada #${parada.orden} · ${parada.distrito}`}
        photos={fotos.length > 0 ? fotos : (selectedFotoModal ? [selectedFotoModal] : [])}
        initialIndex={selectedFotoModal ? Math.max(0, fotos.indexOf(selectedFotoModal)) : 0}
        onDeletePhoto={onEliminarFoto ? handleEliminar : undefined}
      />
    </div>
  );
}
