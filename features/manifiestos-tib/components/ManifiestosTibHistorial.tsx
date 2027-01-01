'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  FileSpreadsheet,
  Search,
  RefreshCw,
  Eye,
  Download,
  Trash2,
  CheckCircle2,
  AlertTriangle,
  X,
  UserCheck,
  FileText,
  Boxes,
  Copy,
  Check,
  ExternalLink,
  Upload,
  Package,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import PdfViewerModal from '@/components/modals/PdfViewerModal';
import { getR2ViewUrl } from '@/lib/r2/client';
import { confirmDialog, alertDialog } from '@/lib/dialog';
import {
  DIRECT_UPLOAD_FALLBACK_MAX_BYTES,
  parseApiResponseSafe,
  uploadManifestFileDirectToR2,
} from '../services/manifestUpload';

export interface SavedManifest {
  id: string;
  fecha_vuelo: string;
  cliente: string;
  modalidad: string;
  guias_declaradas: number;
  paquetes_declarados: number;
  guias_extraidas: number;
  paquetes_extraidos: number;
  es_cuadre_perfecto: boolean;
  archivo_nombre: string;
  archivo_url?: string | null;
  creado_por: string;
  creado_en: string;
}

export interface ManifestDetailRow {
  guia: string;
  wrs: string[];
  observacion: string;
  fila_index: number;
}

export default function ManifiestosTibHistorial({
  onRefreshParent,
}: {
  onRefreshParent?: () => Promise<void> | void;
}) {
  const [manifiestos, setManifiestos] = useState<SavedManifest[]>([]);
  const [stats, setStats] = useState({
    totalManifiestos: 0,
    totalGuias: 0,
    totalPaquetes: 0,
    totalCuadrePerfecto: 0,
    tasaCuadre: 100,
  });
  const [isLoading, setIsLoading] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [filterModalidad, setFilterModalidad] = useState('TODAS');
  const [filterCuadre, setFilterCuadre] = useState('TODOS');

  // Detalle / Modal
  const [selectedManifestId, setSelectedManifestId] = useState<string | null>(null);
  const [manifestDetail, setManifestDetail] = useState<{
    manifiesto: SavedManifest;
    filas: ManifestDetailRow[];
    totalDetalles: number;
    sinGuias?: boolean;
  } | null>(null);
  const [isLoadingDetail, setIsLoadingDetail] = useState(false);
  const [detailSearchTerm, setDetailSearchTerm] = useState('');
  const [detailFilterType, setDetailFilterType] = useState<'ALL' | 'MULTI' | 'EMPTY'>('ALL');

  // Feedback
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [isDeletingId, setIsDeletingId] = useState<string | null>(null);

  // Visor PDF y vinculación de escaneo
  const [selectedPdfManifest, setSelectedPdfManifest] = useState<SavedManifest | null>(null);
  const [manifestToAttachScan, setManifestToAttachScan] = useState<SavedManifest | null>(null);
  const [isUploadingScanFile, setIsUploadingScanFile] = useState(false);
  const [isUploadingScan, setIsUploadingScan] = useState(false);
  const [isAttachDragging, setIsAttachDragging] = useState(false);

  const handleCloseDetail = useCallback(() => {
    setSelectedManifestId(null);
    setManifestDetail(null);
  }, []);

  useEffect(() => {
    if (!selectedManifestId && !manifestToAttachScan) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (manifestToAttachScan && !isUploadingScanFile) {
        setManifestToAttachScan(null);
      } else if (selectedManifestId && !manifestToAttachScan) {
        handleCloseDetail();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedManifestId, manifestToAttachScan, isUploadingScanFile, handleCloseDetail]);

  const handleOpenPdf = (m: SavedManifest) => {
    if (!m.archivo_url) {
      setManifestToAttachScan(m);
      return;
    }
    setSelectedPdfManifest(m);
  };

  const handleOpenPdfInNewTab = (m: SavedManifest) => {
    if (!m.archivo_url) {
      setManifestToAttachScan(m);
      return;
    }
    window.open(getR2ViewUrl(m.archivo_url), '_blank', 'noopener,noreferrer');
  };

  const uploadAttachPdfRequest = async (manifestId: string, fileToUpload: File) => {
    let r2Uploaded: { key: string; contentType: string; archivoUrl: string } | null = null;
    try {
      r2Uploaded = await uploadManifestFileDirectToR2(fileToUpload);
    } catch (r2Err) {
      if (fileToUpload.size > DIRECT_UPLOAD_FALLBACK_MAX_BYTES) {
        throw r2Err;
      }
      console.warn('[ManifiestosTibHistorial] Fallback FormData para adjuntar <= 4 MB:', r2Err);
    }

    let res: Response;
    if (r2Uploaded) {
      res = await fetch('/api/manifiestos-tib/adjuntar-pdf', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: manifestId,
          r2Key: r2Uploaded.key,
          filename: fileToUpload.name,
        }),
      });
    } else {
      const formData = new FormData();
      formData.append('id', manifestId);
      formData.append('file', fileToUpload);
      res = await fetch('/api/manifiestos-tib/adjuntar-pdf', {
        method: 'POST',
        body: formData,
      });
    }

    const { data, errorMessage } = await parseApiResponseSafe<{
      archivo_url?: string;
      archivo_nombre?: string;
      error?: string;
    }>(res);

    if (!res.ok || !data) {
      throw new Error(errorMessage || 'Error al adjuntar archivo');
    }
    return data;
  };

  const handleAttachScanForManifest = async (fileToUpload: File) => {
    if (!manifestToAttachScan) return;
    setIsUploadingScanFile(true);
    try {
      const data = await uploadAttachPdfRequest(manifestToAttachScan.id, fileToUpload);
      const updatedManifest: SavedManifest = {
        ...manifestToAttachScan,
        archivo_url: data.archivo_url || null,
        archivo_nombre: data.archivo_nombre || fileToUpload.name,
      };
      setManifiestos((prev) =>
        prev.map((item) => (item.id === manifestToAttachScan.id ? updatedManifest : item))
      );
      if (manifestDetail && manifestDetail.manifiesto.id === manifestToAttachScan.id) {
        setManifestDetail((prev) => (prev ? { ...prev, manifiesto: updatedManifest } : null));
      }
      setManifestToAttachScan(null);
      setSelectedPdfManifest(updatedManifest);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error al subir archivo';
      await alertDialog({ title: 'Error de carga', message: msg, variant: 'danger' });
    } finally {
      setIsUploadingScanFile(false);
    }
  };

  const handleUploadScanFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!manifestDetail || !e.target.files?.[0]) return;
    const fileToUpload = e.target.files[0];
    setIsUploadingScan(true);
    try {
      const data = await uploadAttachPdfRequest(manifestDetail.manifiesto.id, fileToUpload);
      await alertDialog({
        title: 'Archivo adjuntado',
        message: 'Archivo PDF original adjuntado con éxito.',
        variant: 'success',
      });
      await fetchHistorial();
      setManifestDetail((prev) =>
        prev
          ? {
              ...prev,
              manifiesto: {
                ...prev.manifiesto,
                archivo_url: data.archivo_url || null,
                archivo_nombre: data.archivo_nombre || fileToUpload.name,
              },
            }
          : null
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error al subir';
      await alertDialog({ title: 'Error al subir', message: msg, variant: 'danger' });
    } finally {
      setIsUploadingScan(false);
      e.target.value = '';
    }
  };

  const fetchHistorial = useCallback(async () => {
    setIsLoading(true);
    try {
      const params = new URLSearchParams();
      if (searchTerm.trim()) params.set('search', searchTerm.trim());
      if (filterModalidad !== 'TODAS') params.set('modalidad', filterModalidad);
      if (filterCuadre !== 'TODOS') params.set('cuadre', filterCuadre);

      const res = await fetch(`/api/manifiestos-tib/historial?${params.toString()}`);
      const data = await res.json();

      if (res.ok && data.success) {
        setManifiestos(data.manifiestos || []);
        if (data.stats) setStats(data.stats);
      } else {
        console.warn('Error obteniendo historial:', data.error);
      }
    } catch (err) {
      console.error('Error de red al cargar historial:', err);
    } finally {
      setIsLoading(false);
    }
  }, [searchTerm, filterModalidad, filterCuadre]);

  useEffect(() => {
    fetchHistorial();
  }, [fetchHistorial]);

  const handleOpenDetail = async (id: string) => {
    setSelectedManifestId(id);
    setIsLoadingDetail(true);
    setDetailSearchTerm('');
    setDetailFilterType('ALL');

    try {
      const res = await fetch(`/api/manifiestos-tib/detalle?id=${id}`);
      const data = await res.json();
      if (res.ok && data.success) {
        setManifestDetail({
          manifiesto: data.manifiesto,
          filas: data.filas || [],
          totalDetalles: data.totalDetalles || 0,
          sinGuias: Boolean(data.sinGuias),
        });
      } else {
        await alertDialog({
          title: 'Error de detalle',
          message: data.error || 'No se pudo cargar el detalle del manifiesto',
          variant: 'danger',
        });
        setSelectedManifestId(null);
      }
    } catch (err) {
      console.error(err);
      await alertDialog({
        title: 'Error de conexión',
        message: 'Error de conexión al cargar detalle.',
        variant: 'danger',
      });
      setSelectedManifestId(null);
    } finally {
      setIsLoadingDetail(false);
    }
  };

  const handleExportSingleExcel = async (manifest: SavedManifest) => {
    try {
      const res = await fetch(`/api/manifiestos-tib/detalle?id=${manifest.id}`);
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'No se pudieron descargar los datos para Excel');
      }

      const filas: ManifestDetailRow[] = data.filas || [];
      const exportRows = filas.map((f, idx) => ({
        '# Fila': idx + 1,
        'Guía AMX': f.guia,
        'Cantidad Bultos': (f.wrs || []).length,
        'Códigos WR': (f.wrs || []).join(' / '),
        'Observación': f.observacion || '',
        'Vuelo': manifest.fecha_vuelo,
        'Modalidad': manifest.modalidad,
        'Fecha Guardado': new Date(manifest.creado_en).toLocaleString('es-PE'),
      }));

      const ws = XLSX.utils.json_to_sheet(exportRows);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Manifiesto');
      XLSX.writeFile(wb, `Manifiesto_TIB_${manifest.fecha_vuelo}_${manifest.modalidad}.xlsx`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error al exportar';
      await alertDialog({ title: 'Error al exportar', message: msg, variant: 'danger' });
    }
  };

  const handleDeleteManifest = async (id: string, vuelo: string) => {
    const confirm = await confirmDialog({
      title: 'Eliminar manifiesto',
      message: `¿Estás seguro de que deseas eliminar permanentemente el manifiesto del vuelo ${vuelo}? Esta acción eliminará también sus filas de detalle.`,
      confirmText: 'Sí, eliminar manifiesto',
      variant: 'danger',
    });
    if (!confirm) return;

    setIsDeletingId(id);
    try {
      const res = await fetch(`/api/manifiestos-tib/eliminar?id=${id}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Error al eliminar');
      }
      setManifiestos((prev) => prev.filter((m) => m.id !== id));
      if (selectedManifestId === id) handleCloseDetail();
      if (onRefreshParent) await onRefreshParent();
      await fetchHistorial();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error inesperado';
      await alertDialog({ title: 'Error al eliminar', message: `No se pudo eliminar: ${msg}`, variant: 'danger' });
    } finally {
      setIsDeletingId(null);
    }
  };

  const copyToClipboard = async (text: string, key = text) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedCode(key);
      setTimeout(() => setCopiedCode((prev) => (prev === key ? null : prev)), 1800);
    } catch {
      /* noop */
    }
  };

  const modalFilteredRows = useMemo(() => {
    if (!manifestDetail) return [];
    return manifestDetail.filas.filter((f) => {
      const wrs = f.wrs || [];
      if (detailFilterType === 'MULTI' && wrs.length <= 1) return false;
      if (detailFilterType === 'EMPTY' && wrs.length > 0) return false;

      if (detailSearchTerm.trim()) {
        const term = detailSearchTerm.toLowerCase().trim();
        const matchGuia = (f.guia || '').toLowerCase().includes(term);
        const matchWr = wrs.some((w) => w.toLowerCase().includes(term));
        const matchObs = (f.observacion || '').toLowerCase().includes(term);
        return matchGuia || matchWr || matchObs;
      }
      return true;
    });
  }, [manifestDetail, detailFilterType, detailSearchTerm]);

  const hasActiveFilters = searchTerm.trim().length > 0 || filterModalidad !== 'TODAS' || filterCuadre !== 'TODOS';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* KPIs globales */}
      <div className="mtib-kpi-grid">
        <div className="mtib-kpi">
          <div className="mtib-kpi-head">
            <span className="mtib-kpi-label">Manifiestos guardados</span>
            <span className="mtib-kpi-icon mtib-kpi-icon--brand"><FileSpreadsheet size={14} /></span>
          </div>
          <div className="mtib-kpi-value amex-mono">{stats.totalManifiestos}</div>
          <div className="mtib-kpi-meta">Registros en base de datos</div>
        </div>

        <div className="mtib-kpi">
          <div className="mtib-kpi-head">
            <span className="mtib-kpi-label">Total guías AMX</span>
            <span className="mtib-kpi-icon mtib-kpi-icon--info"><FileText size={14} /></span>
          </div>
          <div className="mtib-kpi-value amex-mono">{stats.totalGuias}</div>
          <div className="mtib-kpi-meta">Guías auditadas acumuladas</div>
        </div>

        <div className="mtib-kpi">
          <div className="mtib-kpi-head">
            <span className="mtib-kpi-label">Total paquetes WR</span>
            <span className="mtib-kpi-icon mtib-kpi-icon--purple"><Boxes size={14} /></span>
          </div>
          <div className="mtib-kpi-value amex-mono">{stats.totalPaquetes}</div>
          <div className="mtib-kpi-meta">Bultos embarcados</div>
        </div>

        <div className="mtib-kpi">
          <div className="mtib-kpi-head">
            <span className="mtib-kpi-label">Tasa cuadre perfecto</span>
            <span className="mtib-kpi-icon mtib-kpi-icon--ok"><CheckCircle2 size={14} /></span>
          </div>
          <div className="mtib-kpi-value amex-mono" style={{ color: 'var(--amex-ok)' }}>
            {stats.tasaCuadre}%
          </div>
          <div className="mtib-kpi-meta">
            {stats.totalCuadrePerfecto} de {stats.totalManifiestos} sin discrepancias
          </div>
        </div>
      </div>

      {/* Barra de búsqueda y filtros */}
      <div className="mtib-toolbar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flex: '1 1 300px', flexWrap: 'wrap' }}>
          <div className="mtib-search-wrap">
            <Search size={14} className="mtib-search-icon" />
            <input
              type="text"
              className="mtib-search-input"
              placeholder="Buscar vuelo, guía AMX, WR o archivo..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              aria-label="Buscar en historial de manifiestos"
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
            onClick={fetchHistorial}
            disabled={isLoading}
            className="amex-btn"
          >
            <RefreshCw size={13} className={isLoading ? 'animate-spin' : ''} />
            <span>Actualizar</span>
          </button>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <select
            className="mtib-select"
            value={filterModalidad}
            onChange={(e) => setFilterModalidad(e.target.value)}
            aria-label="Filtrar por modalidad"
          >
            <option value="TODAS">Modalidad: Todas</option>
            <option value="OFICINA">Oficina</option>
            <option value="DOMICILIO">Domicilio</option>
            <option value="PROVINCIA">Provincia</option>
          </select>

          <select
            className="mtib-select"
            value={filterCuadre}
            onChange={(e) => setFilterCuadre(e.target.value)}
            aria-label="Filtrar por estado de cuadre"
          >
            <option value="TODOS">Cuadre: Todos</option>
            <option value="PERFECTO">Cuadre perfecto</option>
            <option value="DESCUADRE">Con descuadre</option>
          </select>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={() => {
                setSearchTerm('');
                setFilterModalidad('TODAS');
                setFilterCuadre('TODOS');
              }}
              className="amex-btn amex-btn--ghost"
              style={{ fontSize: 12 }}
            >
              <X size={13} />
              <span>Limpiar</span>
            </button>
          )}
        </div>
      </div>

      {/* Tabla de manifiestos */}
      <div className="mtib-table-card">
        <div className="mtib-table-head-bar">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, fontWeight: 600, color: 'var(--amex-ink)' }}>
            <span>Historial de manifiestos</span>
            <span className="amex-status-tag amex-mono">{manifiestos.length}</span>
          </div>
          <span style={{ fontSize: 11.5, color: 'var(--amex-ink-muted)' }}>
            Haz clic en el nombre del archivo para ver o vincular el PDF
          </span>
        </div>

        {isLoading && manifiestos.length === 0 ? (
          <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="mtib-skeleton-row" style={{ width: `${94 - i * 5}%` }} />
            ))}
          </div>
        ) : manifiestos.length === 0 ? (
          <div className="mtib-empty">
            <FileSpreadsheet size={26} style={{ color: 'var(--amex-ink-faint)' }} />
            <div style={{ fontWeight: 600, fontSize: 13.5, color: 'var(--amex-ink)' }}>
              No se encontraron manifiestos guardados
            </div>
            <div style={{ fontSize: 12.5 }}>
              {hasActiveFilters
                ? 'No hay registros que coincidan con los filtros aplicados.'
                : 'Digitaliza y guarda tu primer manifiesto desde la pestaña 17.1 Digitalizador.'}
            </div>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={() => {
                  setSearchTerm('');
                  setFilterModalidad('TODAS');
                  setFilterCuadre('TODOS');
                }}
                className="amex-btn"
                style={{ marginTop: 4 }}
              >
                Limpiar filtros
              </button>
            )}
          </div>
        ) : (
          <div className="mtib-table-scroll">
            <table className="mtib-table">
              <thead>
                <tr>
                  <th style={{ padding: '9px 8px' }}>Vuelo</th>
                  <th style={{ padding: '9px 8px' }}>Mod.</th>
                  <th style={{ padding: '9px 8px' }}>Archivo original</th>
                  <th style={{ padding: '9px 6px', textAlign: 'center' }}>Guías</th>
                  <th style={{ padding: '9px 6px', textAlign: 'center' }}>WRs</th>
                  <th style={{ padding: '9px 8px' }}>Auditoría</th>
                  <th style={{ padding: '9px 8px' }}>Usuario</th>
                  <th style={{ padding: '9px 8px' }}>Fecha</th>
                  <th style={{ padding: '9px 8px', textAlign: 'right' }}>Acciones</th>
                </tr>
              </thead>
              <tbody>
                {manifiestos.map((m) => {
                  const fechaObj = new Date(m.creado_en);
                  const fechaFormateada = fechaObj.toLocaleDateString('es-PE', {
                    day: '2-digit',
                    month: 'short',
                    year: 'numeric',
                  });
                  const horaFormateada = fechaObj.toLocaleTimeString('es-PE', {
                    hour: '2-digit',
                    minute: '2-digit',
                  });
                  const modalidadTag =
                    m.modalidad === 'OFICINA'
                      ? 'amex-status-tag--ok'
                      : m.modalidad === 'DOMICILIO'
                      ? 'amex-status-tag--info'
                      : 'amex-status-tag--amber';

                  return (
                    <tr key={m.id}>
                      <td style={{ padding: '8px' }}>
                        <span className="amex-status-tag amex-status-tag--info amex-mono" style={{ fontSize: 11, fontWeight: 700, padding: '2px 6px' }}>
                          {m.fecha_vuelo}
                        </span>
                      </td>
                      <td style={{ padding: '8px' }}>
                        <span className={`amex-status-tag ${modalidadTag}`} style={{ fontSize: 10.5, padding: '2px 6px' }}>{m.modalidad}</span>
                      </td>
                      <td style={{ padding: '8px', maxWidth: 165 }}>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                          <button
                            type="button"
                            onClick={() => handleOpenPdf(m)}
                            title={m.archivo_url ? `Abrir PDF: ${m.archivo_nombre}` : `Vincular escaneo: ${m.archivo_nombre}`}
                            style={{
                              background: 'transparent',
                              border: 'none',
                              padding: 0,
                              cursor: 'pointer',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 4,
                              maxWidth: '100%',
                              textAlign: 'left',
                              color: m.archivo_url ? 'var(--amex-ink)' : 'var(--amex-amber)',
                              fontWeight: 600,
                              fontSize: 11.5,
                            }}
                          >
                            <FileText size={12} style={{ flexShrink: 0, color: m.archivo_url ? 'var(--amex-danger)' : 'var(--amex-amber)' }} />
                            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {m.archivo_nombre || 'manifiesto.pdf'}
                            </span>
                          </button>
                          <span
                            style={{
                              fontSize: 10,
                              color: m.archivo_url ? 'var(--amex-ok)' : 'var(--amex-amber)',
                              fontWeight: 600,
                            }}
                          >
                            {m.archivo_url ? 'En nube R2' : 'Falta scan'}
                          </span>
                        </div>
                      </td>
                      <td style={{ padding: '8px 6px', textAlign: 'center', whiteSpace: 'nowrap' }} className="amex-mono">
                        <span style={{ fontWeight: 700, color: 'var(--amex-info)' }}>{m.guias_extraidas}</span>
                        <span style={{ color: 'var(--amex-ink-faint)', fontSize: 10.5 }}>/{m.guias_declaradas}</span>
                      </td>
                      <td style={{ padding: '8px 6px', textAlign: 'center', whiteSpace: 'nowrap' }} className="amex-mono">
                        <span style={{ fontWeight: 700, color: 'var(--amex-purple)' }}>{m.paquetes_extraidos}</span>
                        <span style={{ color: 'var(--amex-ink-faint)', fontSize: 10.5 }}>/{m.paquetes_declarados}</span>
                      </td>
                      <td style={{ padding: '8px' }}>
                        {m.es_cuadre_perfecto ? (
                          <span className="amex-status-tag amex-status-tag--ok" style={{ fontSize: 10.5, padding: '2px 6px' }}>
                            <CheckCircle2 size={11} />
                            Cuadre perfecto
                          </span>
                        ) : (
                          <span className="amex-status-tag amex-status-tag--danger" style={{ fontSize: 10.5, padding: '2px 6px' }}>
                            <AlertTriangle size={11} />
                            Descuadre
                          </span>
                        )}
                      </td>
                      <td style={{ padding: '8px', color: 'var(--amex-ink-secondary)', fontSize: 11.5, maxWidth: 105 }}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, maxWidth: '100%' }}>
                          <UserCheck size={12} style={{ color: 'var(--amex-ink-faint)', flexShrink: 0 }} />
                          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{m.creado_por || 'Sistema'}</span>
                        </span>
                      </td>
                      <td style={{ padding: '8px', fontSize: 11, color: 'var(--amex-ink-muted)', whiteSpace: 'nowrap' }}>
                        <div>{fechaFormateada}</div>
                        <div className="amex-mono" style={{ fontSize: 10, color: 'var(--amex-ink-faint)' }}>
                          {horaFormateada}
                        </div>
                      </td>
                      <td style={{ padding: '8px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                          <button
                            type="button"
                            onClick={() => handleOpenDetail(m.id)}
                            className="amex-btn"
                            style={{ height: 26, fontSize: 11, padding: '0 7px' }}
                            title="Ver detalle y auditoría"
                          >
                            <Eye size={12} />
                            <span>Detalle</span>
                          </button>

                          {m.archivo_url ? (
                            <>
                              <button
                                type="button"
                                onClick={() => handleOpenPdf(m)}
                                className="amex-btn"
                                style={{ height: 26, fontSize: 11, padding: '0 7px' }}
                                title="Ver PDF escaneado"
                              >
                                <FileText size={12} style={{ color: 'var(--amex-danger)' }} />
                                <span>PDF</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleOpenPdfInNewTab(m)}
                                className="amex-btn amex-btn--icon"
                                style={{ height: 26, width: 26 }}
                                title="Abrir PDF en nueva pestaña"
                                aria-label="Abrir PDF en nueva pestaña"
                              >
                                <ExternalLink size={12} />
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleOpenPdf(m)}
                              className="amex-btn"
                              style={{
                                height: 26,
                                fontSize: 11,
                                padding: '0 7px',
                                background: 'var(--amex-amber-bg)',
                                borderColor: 'var(--amex-amber-border)',
                                color: 'var(--amex-amber)',
                              }}
                              title="Subir PDF escaneado original"
                            >
                              <Upload size={12} />
                              <span>Vincular</span>
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => handleExportSingleExcel(m)}
                            className="amex-btn amex-btn--icon"
                            style={{ height: 26, width: 26 }}
                            title="Descargar Excel"
                            aria-label="Descargar Excel"
                          >
                            <Download size={12} />
                          </button>

                          <button
                            type="button"
                            onClick={() => handleDeleteManifest(m.id, m.fecha_vuelo)}
                            disabled={isDeletingId === m.id}
                            className="amex-btn amex-btn--danger-ghost amex-btn--icon"
                            style={{ height: 26, width: 26 }}
                            title="Eliminar manifiesto"
                            aria-label="Eliminar manifiesto"
                          >
                            <Trash2 size={12} />
                          </button>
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

      {/* Modal de detalle y auditoría */}
      {selectedManifestId && (
        <div
          className="mtib-modal-backdrop"
          onClick={handleCloseDetail}
          role="dialog"
          aria-modal="true"
          aria-label="Detalle y auditoría del manifiesto"
        >
          <div className="mtib-modal-panel" onClick={(e) => e.stopPropagation()}>
            <div className="mtib-modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
                <div className="mtib-kpi-icon mtib-kpi-icon--brand" style={{ width: 36, height: 36, borderRadius: 8 }}>
                  <FileSpreadsheet size={17} />
                </div>
                <div style={{ minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <h2 style={{ margin: 0, fontSize: 15.5, fontWeight: 700, color: 'var(--amex-ink)' }}>
                      Vuelo {manifestDetail?.manifiesto.fecha_vuelo || '...'}
                    </h2>
                    {manifestDetail && (
                      manifestDetail.manifiesto.es_cuadre_perfecto ? (
                        <span className="amex-status-tag amex-status-tag--ok">Cuadre perfecto</span>
                      ) : (
                        <span className="amex-status-tag amex-status-tag--danger">Descuadre</span>
                      )
                    )}
                  </div>
                  <p style={{ margin: '2px 0 0 0', fontSize: 12, color: 'var(--amex-ink-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {manifestDetail?.manifiesto.modalidad} · {manifestDetail?.manifiesto.creado_por || 'Sistema'} · {manifestDetail?.manifiesto.archivo_nombre}
                  </p>
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                {manifestDetail && (
                  <>
                    <button
                      type="button"
                      onClick={() => handleOpenPdf(manifestDetail.manifiesto)}
                      className="amex-btn"
                    >
                      <FileText size={13} style={{ color: 'var(--amex-danger)' }} />
                      <span>Ver PDF</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleOpenPdfInNewTab(manifestDetail.manifiesto)}
                      className="amex-btn amex-btn--icon"
                      title="Abrir PDF en nueva pestaña"
                      aria-label="Abrir PDF en nueva pestaña"
                    >
                      <ExternalLink size={13} />
                    </button>
                    {!manifestDetail.manifiesto.archivo_url && (
                      <label className="amex-btn" style={{ cursor: isUploadingScan ? 'wait' : 'pointer' }}>
                        <Upload size={13} />
                        <span>{isUploadingScan ? 'Subiendo...' : 'Adjuntar scan'}</span>
                        <input
                          type="file"
                          accept=".pdf,application/pdf"
                          disabled={isUploadingScan}
                          style={{ display: 'none' }}
                          onChange={handleUploadScanFile}
                        />
                      </label>
                    )}
                    <button
                      type="button"
                      onClick={() => handleExportSingleExcel(manifestDetail.manifiesto)}
                      className="amex-btn amex-btn--primary"
                    >
                      <Download size={13} />
                      <span>Exportar Excel</span>
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={handleCloseDetail}
                  className="amex-btn amex-btn--ghost amex-btn--icon"
                  aria-label="Cerrar visor"
                >
                  <X size={16} />
                </button>
              </div>
            </div>

            <div className="mtib-modal-body">
              {isLoadingDetail ? (
                <div style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {[1, 2, 3, 4, 5].map((i) => (
                    <div key={i} className="mtib-skeleton-row" style={{ width: `${94 - i * 4}%` }} />
                  ))}
                </div>
              ) : manifestDetail ? (
                <>
                  <div className="mtib-kpi-grid">
                    <div className="mtib-kpi">
                      <span className="mtib-kpi-label">Guías AMX</span>
                      {manifestDetail.sinGuias ||
                      (manifestDetail.manifiesto.guias_declaradas === 0 &&
                        manifestDetail.filas.every((f) => !f.guia)) ? (
                        <div className="mtib-kpi-value" style={{ fontSize: 17 }}>Solo WRs</div>
                      ) : (
                        <div className="mtib-kpi-value amex-mono">
                          {manifestDetail.filas.length}{' '}
                          <span style={{ fontSize: 12.5, fontWeight: 500, color: 'var(--amex-ink-muted)' }}>
                            / {manifestDetail.manifiesto.guias_declaradas}
                          </span>
                        </div>
                      )}
                    </div>
                    <div className="mtib-kpi">
                      <span className="mtib-kpi-label">Paquetes WR</span>
                      <div className="mtib-kpi-value amex-mono">
                        {manifestDetail.totalDetalles}{' '}
                        <span style={{ fontSize: 12.5, fontWeight: 500, color: 'var(--amex-ink-muted)' }}>
                          / {manifestDetail.manifiesto.paquetes_declarados}
                        </span>
                      </div>
                    </div>
                    <div className="mtib-kpi">
                      <span className="mtib-kpi-label">Guías multi-bulto</span>
                      <div className="mtib-kpi-value amex-mono" style={{ color: 'var(--amex-purple)' }}>
                        {manifestDetail.filas.filter((f) => (f.wrs || []).length > 1).length}
                      </div>
                    </div>
                    <div className="mtib-kpi">
                      <span className="mtib-kpi-label">Guías sin WR</span>
                      <div className="mtib-kpi-value amex-mono" style={{ color: 'var(--amex-danger)' }}>
                        {manifestDetail.filas.filter((f) => (f.wrs || []).length === 0).length}
                      </div>
                    </div>
                  </div>

                  <div className="mtib-toolbar">
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flex: '1 1 280px', flexWrap: 'wrap' }}>
                      <div className="mtib-search-wrap">
                        <Search size={14} className="mtib-search-icon" />
                        <input
                          type="text"
                          className="mtib-search-input"
                          placeholder="Buscar guía AMX o WR..."
                          value={detailSearchTerm}
                          onChange={(e) => setDetailSearchTerm(e.target.value)}
                        />
                        {detailSearchTerm && (
                          <button
                            type="button"
                            className="mtib-search-clear"
                            onClick={() => setDetailSearchTerm('')}
                            aria-label="Limpiar búsqueda"
                          >
                            <X size={13} />
                          </button>
                        )}
                      </div>

                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          onClick={() => setDetailFilterType('ALL')}
                          className={`mtib-filter-pill ${detailFilterType === 'ALL' ? 'is-active' : ''}`}
                        >
                          Todas ({manifestDetail.filas.length})
                        </button>
                        <button
                          type="button"
                          onClick={() => setDetailFilterType('MULTI')}
                          className={`mtib-filter-pill is-purple ${detailFilterType === 'MULTI' ? 'is-active' : ''}`}
                        >
                          Multi-WR ({manifestDetail.filas.filter((f) => (f.wrs || []).length > 1).length})
                        </button>
                        <button
                          type="button"
                          onClick={() => setDetailFilterType('EMPTY')}
                          className={`mtib-filter-pill is-danger ${detailFilterType === 'EMPTY' ? 'is-active' : ''}`}
                        >
                          Sin WR ({manifestDetail.filas.filter((f) => (f.wrs || []).length === 0).length})
                        </button>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        const wrList = modalFilteredRows.flatMap((r) => r.wrs || []);
                        if (wrList.length > 0) copyToClipboard(wrList.join('\n'), '__MODAL_WRS__');
                      }}
                      disabled={modalFilteredRows.every((r) => (r.wrs || []).length === 0)}
                      className="amex-btn"
                    >
                      {copiedCode === '__MODAL_WRS__' ? <Check size={13} style={{ color: 'var(--amex-ok)' }} /> : <Copy size={13} />}
                      <span>{copiedCode === '__MODAL_WRS__' ? 'WRs copiados' : 'Copiar WRs'}</span>
                    </button>
                  </div>

                  <div className="mtib-table-card" style={{ flex: 1, minHeight: 240, display: 'flex', flexDirection: 'column' }}>
                    {modalFilteredRows.length === 0 ? (
                      <div className="mtib-empty">
                        <Search size={22} style={{ color: 'var(--amex-ink-faint)' }} />
                        <div style={{ fontWeight: 600, color: 'var(--amex-ink)' }}>
                          Ninguna fila coincide con el filtro
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setDetailFilterType('ALL');
                            setDetailSearchTerm('');
                          }}
                          className="amex-btn"
                        >
                          Limpiar filtros
                        </button>
                      </div>
                    ) : (
                      <div className="mtib-table-scroll" style={{ flex: 1, maxHeight: 'none' }}>
                        <table className="mtib-table">
                          <thead>
                            <tr>
                              <th style={{ width: 52 }}>#</th>
                              <th style={{ width: 155 }}>Guía AMX</th>
                              <th style={{ width: 72, textAlign: 'center' }}>Bultos</th>
                              <th>Códigos WR asociados</th>
                              <th>Observación</th>
                              <th style={{ width: 112 }}>Estado</th>
                            </tr>
                          </thead>
                          <tbody>
                            {modalFilteredRows.map((row, idx) => {
                              const wrCount = (row.wrs || []).length;
                              const rowClass = wrCount > 1 ? 'is-multi' : wrCount === 0 ? 'is-empty' : '';
                              return (
                                <tr key={`${row.guia}-${idx}`} className={rowClass}>
                                  <td className="amex-mono" style={{ color: 'var(--amex-ink-faint)', fontSize: 11.5 }}>
                                    {row.fila_index || idx + 1}
                                  </td>
                                  <td>
                                    {row.guia ? (
                                      <button
                                        type="button"
                                        onClick={() => copyToClipboard(row.guia)}
                                        className="amex-mono"
                                        title="Copiar guía"
                                        style={{
                                          border: 'none',
                                          background: 'transparent',
                                          padding: 0,
                                          display: 'inline-flex',
                                          alignItems: 'center',
                                          gap: 5,
                                          cursor: 'pointer',
                                          color: 'var(--amex-ink)',
                                          fontWeight: 600,
                                        }}
                                      >
                                        <span>{row.guia}</span>
                                        {copiedCode === row.guia ? (
                                          <Check size={12} style={{ color: 'var(--amex-ok)' }} />
                                        ) : (
                                          <Copy size={11} style={{ color: 'var(--amex-ink-faint)' }} />
                                        )}
                                      </button>
                                    ) : (
                                      <span style={{ color: 'var(--amex-ink-faint)' }}>—</span>
                                    )}
                                  </td>
                                  <td style={{ textAlign: 'center' }}>
                                    <span
                                      className={`amex-status-tag amex-mono ${wrCount === 0 ? 'amex-status-tag--danger' : ''}`}
                                      style={
                                        wrCount > 1
                                          ? {
                                              background: 'var(--amex-purple-bg)',
                                              borderColor: 'var(--amex-purple-border)',
                                              color: 'var(--amex-purple)',
                                            }
                                          : undefined
                                      }
                                    >
                                      {wrCount}
                                    </span>
                                  </td>
                                  <td>
                                    {wrCount > 0 ? (
                                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                                        {row.wrs.map((wr, wIdx) => (
                                          <button
                                            key={wIdx}
                                            type="button"
                                            onClick={() => copyToClipboard(wr)}
                                            className="mtib-wr-chip"
                                            title="Copiar WR"
                                          >
                                            <span>{wr}</span>
                                            {copiedCode === wr && <Check size={11} style={{ color: 'var(--amex-ok)' }} />}
                                          </button>
                                        ))}
                                      </div>
                                    ) : (
                                      <span style={{ color: 'var(--amex-danger)', fontWeight: 600, fontSize: 12 }}>
                                        Sin código WR
                                      </span>
                                    )}
                                  </td>
                                  <td style={{ color: 'var(--amex-ink-muted)', fontSize: 12 }}>
                                    {row.observacion || '—'}
                                  </td>
                                  <td>
                                    {wrCount > 1 ? (
                                      <span
                                        className="amex-status-tag"
                                        style={{
                                          background: 'var(--amex-purple-bg)',
                                          borderColor: 'var(--amex-purple-border)',
                                          color: 'var(--amex-purple)',
                                        }}
                                      >
                                        <Package size={11} />
                                        {wrCount} bultos
                                      </span>
                                    ) : wrCount === 1 ? (
                                      <span className="amex-status-tag amex-status-tag--ok">
                                        <Check size={11} />
                                        1 bulto
                                      </span>
                                    ) : (
                                      <span className="amex-status-tag amex-status-tag--danger">Pendiente</span>
                                    )}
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
              ) : null}
            </div>

            <div className="mtib-modal-footer">
              <div style={{ fontSize: 12, color: 'var(--amex-ink-muted)' }}>
                Mostrando <strong className="amex-mono" style={{ color: 'var(--amex-ink)' }}>{modalFilteredRows.length}</strong> de{' '}
                <strong className="amex-mono" style={{ color: 'var(--amex-ink)' }}>{manifestDetail?.filas.length ?? 0}</strong>{' '}
                {manifestDetail?.sinGuias ? 'filas (solo WRs)' : 'guías'} ·{' '}
                <strong className="amex-mono" style={{ color: 'var(--amex-ink)' }}>
                  {modalFilteredRows.reduce((acc, r) => acc + (r.wrs || []).length, 0)}
                </strong>{' '}
                paquetes WR
              </div>
              <button type="button" onClick={handleCloseDetail} className="amex-btn">
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Visor PDF */}
      {selectedPdfManifest && (
        <PdfViewerModal
          url={
            selectedPdfManifest.archivo_url
              ? getR2ViewUrl(selectedPdfManifest.archivo_url)
              : `/api/manifiestos-tib/pdf?id=${selectedPdfManifest.id}`
          }
          title={`Escaneo original TIB — Vuelo ${selectedPdfManifest.fecha_vuelo} (${selectedPdfManifest.archivo_nombre || 'manifiesto.pdf'})`}
          subtitle={`Modalidad: ${selectedPdfManifest.modalidad} • ${selectedPdfManifest.guias_extraidas} Guías AMX • ${selectedPdfManifest.paquetes_extraidos} Paquetes WR`}
          fileName={selectedPdfManifest.archivo_nombre || `manifiesto_vuelo_${selectedPdfManifest.fecha_vuelo}.pdf`}
          onClose={() => setSelectedPdfManifest(null)}
        />
      )}

      {/* Modal para vincular escaneo original */}
      {manifestToAttachScan && (
        <div
          className="mtib-modal-backdrop"
          onClick={() => !isUploadingScanFile && setManifestToAttachScan(null)}
          role="dialog"
          aria-modal="true"
          aria-label="Vincular escaneo físico original"
        >
          <div
            className="mtib-modal-panel mtib-modal-panel--compact"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mtib-modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <div className="mtib-kpi-icon mtib-kpi-icon--amber" style={{ width: 34, height: 34 }}>
                  <FileText size={16} />
                </div>
                <div>
                  <h3 style={{ margin: 0, fontSize: 14.5, fontWeight: 700, color: 'var(--amex-ink)' }}>
                    Vincular escaneo original
                  </h3>
                  <span style={{ fontSize: 12, color: 'var(--amex-ink-muted)' }}>
                    Vuelo <strong>{manifestToAttachScan.fecha_vuelo}</strong> · {manifestToAttachScan.modalidad}
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setManifestToAttachScan(null)}
                disabled={isUploadingScanFile}
                className="amex-btn amex-btn--ghost amex-btn--icon"
                aria-label="Cerrar"
              >
                <X size={16} />
              </button>
            </div>

            <div className="mtib-modal-body">
              <div
                className="mtib-card--subtle"
                style={{ padding: '10px 12px', fontSize: 12.5, color: 'var(--amex-ink-secondary)', lineHeight: 1.45 }}
              >
                Este manifiesto no tiene PDF vinculado en la nube. Selecciona o arrastra el archivo original para guardarlo en Cloudflare R2 y abrirlo en el visor.
                <div style={{ marginTop: 6, color: 'var(--amex-info)', fontWeight: 600, display: 'flex', alignItems: 'center', gap: 6 }}>
                  <FileText size={13} />
                  <span className="amex-mono" style={{ fontSize: 11.5 }}>
                    {manifestToAttachScan.archivo_nombre || 'manifiesto.pdf'}
                  </span>
                </div>
              </div>

              <label
                className={`mtib-dropzone ${isAttachDragging ? 'is-dragging' : ''}`}
                style={{ padding: '26px 16px', cursor: isUploadingScanFile ? 'wait' : 'pointer' }}
                onDragOver={(e) => {
                  e.preventDefault();
                  if (!isUploadingScanFile) setIsAttachDragging(true);
                }}
                onDragLeave={() => setIsAttachDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsAttachDragging(false);
                  if (isUploadingScanFile) return;
                  const dropped = e.dataTransfer.files?.[0];
                  if (dropped) handleAttachScanForManifest(dropped);
                }}
              >
                <input
                  type="file"
                  accept=".pdf,application/pdf"
                  disabled={isUploadingScanFile}
                  style={{ display: 'none' }}
                  onChange={(e) => {
                    if (e.target.files?.[0]) handleAttachScanForManifest(e.target.files[0]);
                  }}
                />
                {isUploadingScanFile ? (
                  <>
                    <RefreshCw size={24} className="animate-spin" style={{ color: 'var(--amex-brand)' }} />
                    <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--amex-brand)' }}>
                      Subiendo PDF a Cloudflare R2...
                    </span>
                  </>
                ) : (
                  <>
                    <div className="mtib-dropzone-icon" style={{ width: 42, height: 42 }}>
                      <Upload size={19} />
                    </div>
                    <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--amex-ink)' }}>
                      Haz clic o arrastra el PDF escaneado aquí
                    </span>
                    <span style={{ fontSize: 11.5, color: 'var(--amex-ink-muted)' }}>
                      Solo archivos PDF (hasta 50 MB)
                    </span>
                  </>
                )}
              </label>
            </div>

            <div className="mtib-modal-footer" style={{ justifyContent: 'flex-end' }}>
              <button
                type="button"
                onClick={() => setManifestToAttachScan(null)}
                disabled={isUploadingScanFile}
                className="amex-btn"
              >
                Cancelar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
