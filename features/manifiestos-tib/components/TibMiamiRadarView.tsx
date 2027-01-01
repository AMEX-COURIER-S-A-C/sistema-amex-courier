'use client';

import React, { useState, useEffect, useMemo, useCallback } from 'react';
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
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { alertDialog } from '@/lib/dialog';
import { resolveDisplayTicketUrl, splitPhotoUrls } from '@/lib/tib/cargoSystemHelpers';
import { getLimaDateString, getLimaYesterdayString } from '@/lib/utils/limaDate';

interface TibPackage {
  index: number;
  id: string;
  wr: string;
  rawWr: string;
  cliente: string;
  tracking: string;
  peso: number;
  tipoEmpaque: string;
  rackMiami: string;
  postal: string;
  fechaRegistro: string;
  horaRegistro: string;
  timestampCompleto: string;
  operador: string;
  fotoUrl: string | null;
  fotos?: string[];
  ticketUrl: string | null;
  estado: string;
}

interface TibResponse {
  success: boolean;
  fechaConsultada: string;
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
  paquetes: TibPackage[];
}

export default function TibMiamiRadarView() {
  const getYesterdayIso = () => getLimaYesterdayString();
  const getTodayIso = () => getLimaDateString();

  const [selectedDate, setSelectedDate] = useState<string>(getYesterdayIso());
  const [clientFilter] = useState('AMEX');
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [data, setData] = useState<TibResponse | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [copiedWrs, setCopiedWrs] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [previewImage, setPreviewImage] = useState<{ urls: string[]; index: number; title: string } | null>(null);
  const [isSendingEmail, setIsSendingEmail] = useState(false);

  const fetchTibData = useCallback(async (dateToQuery: string) => {
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch(
        `/api/tib/recepcion-diaria?date=${encodeURIComponent(dateToQuery)}&client=${encodeURIComponent(clientFilter)}`
      );
      const json: TibResponse & { error?: string } = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || 'Error al conectar con TIBCARGO');
      }
      setData(json);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error inesperado';
      setErrorMsg(msg);
    } finally {
      setIsLoading(false);
    }
  }, [clientFilter]);

  useEffect(() => {
    fetchTibData(selectedDate);
  }, [fetchTibData, selectedDate]);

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

  const filteredPackages = useMemo(() => {
    if (!data?.paquetes) return [];
    if (!searchTerm.trim()) return data.paquetes;

    const term = searchTerm.toLowerCase().trim();
    return data.paquetes.filter((p) => {
      return (
        p.wr.toLowerCase().includes(term) ||
        p.cliente.toLowerCase().includes(term) ||
        p.tracking.toLowerCase().includes(term) ||
        p.rackMiami.toLowerCase().includes(term) ||
        p.tipoEmpaque.toLowerCase().includes(term)
      );
    });
  }, [data?.paquetes, searchTerm]);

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
    if (!data?.paquetes || data.paquetes.length === 0) return;

    const rows = data.paquetes.map((p, idx) => ({
      '#': idx + 1,
      'Guía WR': p.wr,
      'Consignatario': p.cliente,
      'Tracking USA': p.tracking,
      'Peso (kg)': p.peso,
      'Tipo de Empaque': p.tipoEmpaque,
      'Rack / Ubicación Miami': p.rackMiami,
      'Postal / Carrier': p.postal,
      'Fecha Registro': p.fechaRegistro,
      'Hora Registro': p.horaRegistro,
      'Operador TIB': p.operador,
      'Enlace Foto': p.fotoUrl || 'Sin foto',
      'Enlace Ticket': p.ticketUrl || 'Sin ticket',
    }));

    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Recepcion_Miami');
    XLSX.writeFile(wb, `Recepcion_Miami_AMEX_${data.fechaConsultada}.xlsx`);
  };

  const handleSendEmailReport = async () => {
    if (!data?.paquetes || data.paquetes.length === 0) return;
    setIsSendingEmail(true);
    try {
      const res = await fetch('/api/tib/recepcion-diaria/enviar-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          date: selectedDate,
          recipients: ['sistemaamexcourier@gmail.com', 'maldonado4250@gmail.com'],
        }),
      });
      const result = await res.json();
      if (!res.ok) {
        throw new Error(result.error || 'Error al enviar el reporte por correo.');
      }
      alertDialog({
        title: 'Reporte enviado',
        message: `El reporte matutino de Miami con Excel adjunto (${result.kpis.totalBultos} bultos, ${Number(result.kpis.pesoTotalKg ?? result.kpis.pesoTotalLbs ?? 0).toFixed(2)} kg) fue enviado a:\n• sistemaamexcourier@gmail.com\n• maldonado4250@gmail.com`,
        variant: 'info',
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error inesperado al enviar correo';
      alertDialog({
        title: 'Error al enviar reporte',
        message: msg,
        variant: 'danger',
      });
    } finally {
      setIsSendingEmail(false);
    }
  };

  const yesterdayIso = getYesterdayIso();
  const todayIso = getTodayIso();
  const avgWeight =
    data && data.metricas.totalPaquetes > 0
      ? (data.metricas.totalPeso / data.metricas.totalPaquetes).toFixed(2)
      : '0.00';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* Cabecera integrada con el sistema */}
      <div className="mtib-radar-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
          <div className="mtib-kpi-icon mtib-kpi-icon--ok" style={{ width: 40, height: 40, borderRadius: 10 }}>
            <Radio size={18} />
          </div>
          <div style={{ minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <h2 style={{ margin: 0, fontSize: 15, fontWeight: 700, color: 'var(--amex-ink)' }}>
                Recepción diaria en Miami
              </h2>
              <span className="amex-status-tag amex-status-tag--ok">
                <span className="amex-dot" style={{ background: 'var(--amex-ok)' }} />
                <span>TIB en vivo</span>
              </span>
            </div>
            <p style={{ margin: '2px 0 0 0', fontSize: 12.5, color: 'var(--amex-ink-muted)' }}>
              Paquetes AMEX ingresados en almacén Miami. Ideal para revisar a las <strong>7:30 AM (Lima)</strong> el cierre del día anterior.
            </p>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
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
            disabled={!data || data.paquetes.length === 0}
            className="amex-btn"
          >
            <Download size={13} />
            <span>Exportar Excel</span>
          </button>

          <button
            type="button"
            onClick={handleSendEmailReport}
            disabled={!data || data.paquetes.length === 0 || isSendingEmail}
            title="Enviar reporte con Excel adjunto a sistemaamexcourier@gmail.com y maldonado4250@gmail.com"
            className="amex-btn amex-btn--primary"
          >
            {isSendingEmail ? <RefreshCw size={13} className="animate-spin" /> : <Mail size={13} />}
            <span>{isSendingEmail ? 'Enviando...' : 'Enviar al correo'}</span>
          </button>
        </div>
      </div>

      {/* Barra de fecha y búsqueda */}
      <div className="mtib-toolbar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--amex-ink-muted)', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
            Fecha
          </span>

          <button
            type="button"
            onClick={() => setSelectedDate(yesterdayIso)}
            className={`mtib-filter-pill ${selectedDate === yesterdayIso ? 'is-active' : ''}`}
          >
            <Clock size={12} />
            <span>Ayer (7:30 AM)</span>
          </button>

          <button
            type="button"
            onClick={() => setSelectedDate(todayIso)}
            className={`mtib-filter-pill ${selectedDate === todayIso ? 'is-active' : ''}`}
          >
            <span>Hoy</span>
          </button>

          {data?.fechasDisponibles?.slice(0, 3).map((f) => {
            if (f.date === yesterdayIso || f.date === todayIso) return null;
            return (
              <button
                key={f.date}
                type="button"
                onClick={() => setSelectedDate(f.date)}
                className={`mtib-filter-pill amex-mono ${selectedDate === f.date ? 'is-active' : ''}`}
              >
                <span>{f.date}</span>
                <span style={{ opacity: 0.75 }}>({f.amexCount})</span>
              </button>
            );
          })}

          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <Calendar size={14} style={{ color: 'var(--amex-ink-faint)' }} />
            <input
              type="date"
              className="mtib-date-input"
              value={selectedDate}
              onChange={(e) => e.target.value && setSelectedDate(e.target.value)}
              aria-label="Seleccionar fecha de recepción en Miami"
            />
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', flex: '1 1 260px', justifyContent: 'flex-end' }}>
          <div className="mtib-search-wrap">
            <Search size={14} className="mtib-search-icon" />
            <input
              type="text"
              className="mtib-search-input"
              placeholder="Buscar WR, cliente, tracking, rack..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              aria-label="Buscar paquetes en recepción Miami"
            />
            {searchTerm && (
              <button
                type="button"
                className="mtib-search-clear"
                onClick={() => setSearchTerm('')}
                aria-label="Limpiar búsqueda"
              >
                <X size={13} />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => fetchTibData(selectedDate)}
            disabled={isLoading}
            className="amex-btn"
          >
            <RefreshCw size={13} className={isLoading ? 'animate-spin' : ''} />
            <span>{isLoading ? 'Consultando...' : 'Actualizar'}</span>
          </button>
        </div>
      </div>

      {/* Error */}
      {errorMsg && (
        <div
          className="mtib-card"
          style={{
            background: 'var(--amex-danger-bg)',
            borderColor: 'var(--amex-danger-border)',
            padding: '10px 14px',
            color: 'var(--amex-danger)',
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            fontSize: 13,
            fontWeight: 600,
          }}
        >
          <AlertCircle size={16} style={{ flexShrink: 0 }} />
          <span>No se pudo consultar TIBCARGO: {errorMsg}</span>
        </div>
      )}

      {/* KPIs */}
      <div className="mtib-kpi-grid">
        <div className="mtib-kpi">
          <div className="mtib-kpi-head">
            <span className="mtib-kpi-label">Paquetes recibidos</span>
            <span className="mtib-kpi-icon mtib-kpi-icon--ok"><Package size={14} /></span>
          </div>
          <div className="mtib-kpi-value amex-mono">{isLoading ? '—' : data?.metricas.totalPaquetes ?? 0}</div>
          <div className="mtib-kpi-meta amex-mono">Fecha: {selectedDate}</div>
        </div>

        <div className="mtib-kpi">
          <div className="mtib-kpi-head">
            <span className="mtib-kpi-label">Peso total estimado</span>
            <span className="mtib-kpi-icon mtib-kpi-icon--brand"><Weight size={14} /></span>
          </div>
          <div className="mtib-kpi-value amex-mono">{isLoading ? '—' : `${data?.metricas.totalPeso ?? 0} kg`}</div>
          <div className="mtib-kpi-meta amex-mono">Promedio: {avgWeight} kg/bulto</div>
        </div>

        <div className="mtib-kpi">
          <div className="mtib-kpi-head">
            <span className="mtib-kpi-label">Última recepción</span>
            <span className="mtib-kpi-icon mtib-kpi-icon--amber"><Clock size={14} /></span>
          </div>
          <div className="mtib-kpi-value amex-mono">
            {isLoading ? '—' : data?.metricas.ultimaHora ?? 'Sin datos'}
          </div>
          <div className="mtib-kpi-meta">Corte de turno Miami</div>
        </div>

        <div className="mtib-kpi">
          <div className="mtib-kpi-head">
            <span className="mtib-kpi-label">Primera recepción</span>
            <span className="mtib-kpi-icon mtib-kpi-icon--purple"><Clock size={14} /></span>
          </div>
          <div className="mtib-kpi-value amex-mono">
            {isLoading ? '—' : data?.metricas.primeraHora ?? 'Sin datos'}
          </div>
          <div className="mtib-kpi-meta">Apertura de recepción</div>
        </div>
      </div>

      {/* Tabla de paquetes */}
      <div className="mtib-table-card">
        <div className="mtib-table-head-bar">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, fontWeight: 600, color: 'var(--amex-ink)' }}>
            <span>Bultos recibidos en Miami</span>
            <span className="amex-status-tag amex-mono">
              {filteredPackages.length} de {data?.metricas.totalPaquetes ?? 0}
            </span>
          </div>
          <span className="amex-mono" style={{ fontSize: 11.5, color: 'var(--amex-ink-muted)' }}>
            {selectedDate}
          </span>
        </div>

        {isLoading ? (
          <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
            {[1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="mtib-skeleton-row" style={{ width: `${92 - i * 4}%` }} />
            ))}
          </div>
        ) : filteredPackages.length === 0 ? (
          <div className="mtib-empty">
            <Package size={26} style={{ color: 'var(--amex-ink-faint)' }} />
            <div style={{ fontWeight: 600, color: 'var(--amex-ink)', fontSize: 13.5 }}>
              {searchTerm.trim()
                ? 'Sin coincidencias para tu búsqueda'
                : `No se encontraron paquetes AMEX el ${selectedDate}`}
            </div>
            <div style={{ fontSize: 12.5 }}>
              {searchTerm.trim()
                ? 'Prueba con otro WR, cliente o tracking.'
                : 'El almacén de Miami pudo estar cerrado o no registró carga AMEX en esta fecha.'}
            </div>
            {searchTerm.trim() && (
              <button type="button" onClick={() => setSearchTerm('')} className="amex-btn" style={{ marginTop: 4 }}>
                Limpiar búsqueda
              </button>
            )}
          </div>
        ) : (
          <div className="mtib-table-scroll" style={{ maxHeight: 540 }}>
            <table className="mtib-table">
              <thead>
                <tr>
                  <th style={{ width: 48 }}>#</th>
                  <th>Guía WR</th>
                  <th>Consignatario</th>
                  <th>Tracking USA</th>
                  <th style={{ textAlign: 'right' }}>Peso</th>
                  <th>Empaque</th>
                  <th>Rack Miami</th>
                  <th>Hora Miami</th>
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
                  const wrKey = `m-wr-${p.id || idx}`;
                  const trkKey = `m-trk-${p.id || idx}`;

                  return (
                    <tr key={p.id || idx}>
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
                      <td style={{ fontWeight: 600, maxWidth: 220 }}>{p.cliente}</td>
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
                      <td className="amex-mono" style={{ textAlign: 'right', fontWeight: 600 }}>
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
                      <td className="amex-mono" style={{ color: 'var(--amex-ink-secondary)', fontWeight: 600 }}>
                        {p.horaRegistro}
                      </td>
                      <td style={{ textAlign: 'center' }}>
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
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
                {previewImage.urls.length > 1 ? 'Usa las flechas ← → para cambiar de foto · Esc para cerrar' : 'Esc para cerrar'}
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
