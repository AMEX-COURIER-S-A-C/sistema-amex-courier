'use client';

import React, { useState, useRef, useEffect, useMemo } from 'react';
import {
  FileText,
  UploadCloud,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  Search,
  Download,
  Database,
  ArrowRight,
  Copy,
  Check,
  X,
  ChevronDown,
  ChevronUp,
  Layers,
  Package,
  Calendar,
  Cpu,
  Sparkles,
  Trash2,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import ManifiestosTibHistorial from './ManifiestosTibHistorial';
import TibMiamiRadarView from './TibMiamiRadarView';
import { alertDialog } from '@/lib/dialog';
import { normalizeWr } from '@/lib/validations/wr';
import { normalizeAndGroupManifestRows } from '@/lib/manifiestos-tib/reconcile';
import {
  DIRECT_UPLOAD_FALLBACK_MAX_BYTES,
  parseApiResponseSafe,
  uploadManifestFileDirectToR2,
} from '../services/manifestUpload';
import '../styles/manifiestos-mobile.css';

interface HeaderData {
  fecha_vuelo: string;
  cliente: string;
  modalidad: string;
  guias_declaradas: number;
  paquetes_declarados: number;
}

interface ReconciliationData {
  cuadre_perfecto: boolean;
  status_code: string;
  mensaje: string;
  sin_guias?: boolean;
  totales: {
    guias_declaradas: number;
    guias_extraidas: number;
    diferencia_guias: number;
    paquetes_declarados: number;
    paquetes_extraidos: number;
    diferencia_paquetes: number;
  };
  auditoria?: {
    total_guias_con_multiples_paquetes: number;
    guias_multi_paquete: unknown[];
    total_guias_sin_paquete: number;
    guias_sin_paquete: unknown[];
  };
}

interface ManifestRow {
  guia: string;
  wrs: string[];
  observacion: string;
  total_paquetes?: number;
  pagina?: number;
  arbitrado?: boolean;
  consenso_directo?: boolean;
  fuente?: string;
  confianza?: number;
  dudoso?: boolean;
}

interface DuplicateWrEntry {
  wr: string;
  veces: number;
  paginas: number[];
}

interface PageTelemetryEntry {
  pagina: number;
  fuente: string;
  filas: number;
  wrs: number;
  confianza_promedio: number;
  inclinacion_grados: number;
  dudosos: number;
  alerta?: string | null;
}

interface ManifestTelemetry {
  tiempo_ms: number;
  paginas_totales: number;
  paginas_ocr_local: number;
  paginas_rescate_openai: number;
  paginas_rescate_gemini: number;
  ahorro_ia_pct: number;
  openai_estado?: string;
  gemini_estado?: string;
  wrs_duplicados?: DuplicateWrEntry[];
  alertas?: string[];
  paginas?: PageTelemetryEntry[];
  memoria_rss_mb?: number;
}

interface LiveJobProgressStats {
  currentPage: number;
  totalPages: number;
  ocrLocalPages: number;
  aiRescuePages: number;
  wrsExtracted: number;
}

const ACCEPTED_MIME_OR_EXT = /\.(pdf|png|jpe?g)$/i;
const MAX_MANIFEST_BYTES = 50 * 1024 * 1024;

function formatSourceLabel(fuente: string): { label: string; tone: string } {
  if (fuente === 'rescate_openai') {
    return { label: 'OpenAI', tone: 'amex-status-tag--info' };
  }
  if (fuente === 'rescate_gemini') {
    return { label: 'Gemini', tone: 'amex-status-tag--amber' };
  }
  return { label: 'OCR local', tone: 'amex-status-tag--ok' };
}

export default function ManifiestosTibTab({ onRefreshData }: { onRefreshData?: () => Promise<void> }) {
  const [activeTab, setActiveTab] = useState<'extractor' | 'radar-miami' | 'historial'>('extractor');
  const [file, setFile] = useState<File | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [processingStep, setProcessingStep] = useState<string>('');
  const [processingStage, setProcessingStage] = useState<1 | 2 | 3>(1);
  const [processingPercent, setProcessingPercent] = useState<number>(0);
  const [encabezado, setEncabezado] = useState<HeaderData | null>(null);
  const [cuadre, setCuadre] = useState<ReconciliationData | null>(null);
  const [filas, setFilas] = useState<ManifestRow[]>([]);
  const [telemetria, setTelemetria] = useState<ManifestTelemetry | null>(null);
  const [showPageTelemetry, setShowPageTelemetry] = useState(false);
  const [liveStats, setLiveStats] = useState<LiveJobProgressStats | null>(null);
  const [filterType, setFilterType] = useState<'ALL' | 'MULTI' | 'EMPTY' | 'SUSPECT'>('ALL');
  const [searchTerm, setSearchTerm] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [saveSuccessMsg, setSaveSuccessMsg] = useState<string | null>(null);
  const [archivoUrl, setArchivoUrl] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const resetExtraction = (clearFile = false) => {
    if (clearFile) {
      setFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
    setFileError(null);
    setArchivoUrl(null);
    setEncabezado(null);
    setCuadre(null);
    setFilas([]);
    setTelemetria(null);
    setShowPageTelemetry(false);
    setLiveStats(null);
    setSaveSuccessMsg(null);
    setFilterType('ALL');
    setSearchTerm('');
  };

  const applySelectedFile = (candidate: File | null | undefined) => {
    if (!candidate) return;
    if (!ACCEPTED_MIME_OR_EXT.test(candidate.name)) {
      setFileError('Formato no compatible. Sube un archivo PDF, PNG o JPG.');
      return;
    }
    if (candidate.size > MAX_MANIFEST_BYTES) {
      setFileError('El archivo supera el límite de 50 MB.');
      return;
    }
    resetExtraction(false);
    setFile(candidate);
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    applySelectedFile(e.target.files?.[0]);
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isProcessing) setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    if (isProcessing) return;
    applySelectedFile(e.dataTransfer.files?.[0]);
  };

  const handleCopy = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1800);
    } catch {
      /* noop */
    }
  };

  const handleProcess = async () => {
    if (!file) return;

    setIsProcessing(true);
    setProcessingStage(1);
    setProcessingPercent(6);
    setProcessingStep('Subiendo archivo a la nube (0%)...');
    setLiveStats(null);
    setTelemetria(null);
    setShowPageTelemetry(false);
    setSaveSuccessMsg(null);
    setFileError(null);

    try {
      let r2Uploaded: { key: string; contentType: string; archivoUrl: string } | null = null;
      try {
        r2Uploaded = await uploadManifestFileDirectToR2(file, (pct) => {
          setProcessingPercent(Math.max(6, Math.round(6 + pct * 0.14)));
          setProcessingStep(`Subiendo archivo a la nube (${pct}%)...`);
        });
      } catch (r2Err) {
        if (file.size > DIRECT_UPLOAD_FALLBACK_MAX_BYTES) {
          throw r2Err;
        }
        console.warn('[ManifiestosTibTab] Fallback a FormData para archivo <= 4 MB:', r2Err);
      }

      setProcessingStage(1);
      setProcessingPercent(22);
      setProcessingStep('Enviando documento al motor OCR VPS v3...');

      let res: Response;
      if (r2Uploaded) {
        res = await fetch('/api/manifiestos-tib/procesar', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            r2Key: r2Uploaded.key,
            filename: file.name,
            contentType: r2Uploaded.contentType,
          }),
        });
      } else {
        const formData = new FormData();
        formData.append('file', file);
        res = await fetch('/api/manifiestos-tib/procesar', {
          method: 'POST',
          body: formData,
        });
      }

      const { data, errorMessage } = await parseApiResponseSafe<{
        async?: boolean;
        jobId?: string;
        encabezado?: HeaderData;
        cuadre?: ReconciliationData;
        filas?: ManifestRow[];
        telemetria?: ManifestTelemetry | null;
        archivo_url?: string | null;
        error?: string;
      }>(res);

      if (!res.ok || !data) {
        throw new Error(errorMessage || 'Error al procesar el archivo');
      }

      const resolvedArchivoUrl = data.archivo_url || r2Uploaded?.archivoUrl || null;

      if (data.async && data.jobId) {
        const jobId = data.jobId;
        let consecutiveErrors = 0;
        const maxPollDurationMs = 15 * 60 * 1000;
        const startedAt = Date.now();

        let finalResult: {
          encabezado: HeaderData;
          cuadre: ReconciliationData;
          filas?: ManifestRow[];
          telemetria?: ManifestTelemetry | null;
        } | null = null;

        while (isMountedRef.current) {
          if (Date.now() - startedAt > maxPollDurationMs) {
            throw new Error('Tiempo máximo de espera superado para el job en el VPS.');
          }

          await new Promise((resolve) => setTimeout(resolve, 1150));
          if (!isMountedRef.current) return;

          const pollRes = await fetch(`/api/manifiestos-tib/job/${encodeURIComponent(jobId)}`, {
            method: 'GET',
            cache: 'no-store',
          });

          const { data: pollData, errorMessage: pollErr } = await parseApiResponseSafe<{
            status?: string;
            stage?: number;
            current_page?: number;
            total_pages?: number;
            percent?: number;
            message?: string;
            stats?: {
              ocr_local_pages?: number;
              ai_rescue_openai_pages?: number;
              ai_rescue_gemini_pages?: number;
              wrs_extracted?: number;
            };
            result?: {
              encabezado: HeaderData;
              cuadre: ReconciliationData;
              filas?: ManifestRow[];
              telemetria?: ManifestTelemetry | null;
            } | null;
            error?: string | null;
          }>(pollRes);

          if (!pollRes.ok || !pollData) {
            consecutiveErrors++;
            if (pollRes.status === 404 || consecutiveErrors >= 5) {
              throw new Error(pollErr || 'Se perdió la conexión con el motor VPS.');
            }
            continue;
          }

          consecutiveErrors = 0;
          const stageNum = pollData.stage === 3 ? 3 : pollData.stage === 2 ? 2 : 1;
          setProcessingStage(stageNum);

          const vpsPct = Math.max(0, Math.min(100, Number(pollData.percent || 0)));
          setProcessingPercent(Math.min(99, Math.round(22 + vpsPct * 0.77)));
          if (pollData.message) {
            setProcessingStep(pollData.message);
          }

          if (pollData.stats || pollData.total_pages) {
            setLiveStats({
              currentPage: Number(pollData.current_page || 0),
              totalPages: Number(pollData.total_pages || 0),
              ocrLocalPages: Number(pollData.stats?.ocr_local_pages || 0),
              aiRescuePages:
                Number(pollData.stats?.ai_rescue_openai_pages || 0) +
                Number(pollData.stats?.ai_rescue_gemini_pages || 0),
              wrsExtracted: Number(pollData.stats?.wrs_extracted || 0),
            });
          }

          if (pollData.status === 'failed') {
            throw new Error(pollData.error || 'El motor VPS reportó un error al procesar el documento.');
          }

          if (pollData.status === 'completed' && pollData.result) {
            finalResult = pollData.result;
            break;
          }
        }

        if (!isMountedRef.current || !finalResult) return;

        setProcessingPercent(100);
        setProcessingStep('Extracción híbrida completada y conciliada.');
        const normalizedVpsRows = normalizeAndGroupManifestRows(finalResult.encabezado, finalResult.filas || []);
        setEncabezado(finalResult.encabezado);
        setCuadre(finalResult.cuadre);
        setFilas(normalizedVpsRows);
        setTelemetria(finalResult.telemetria || null);
        if (resolvedArchivoUrl) setArchivoUrl(resolvedArchivoUrl);
        return;
      }

      if (!data.encabezado || !data.cuadre) {
        throw new Error('La respuesta del servidor no incluyó encabezado ni cuadre.');
      }

      setProcessingPercent(100);
      setProcessingStep('Extracción completada y tabla conciliada.');
      const normalizedSyncRows = normalizeAndGroupManifestRows(data.encabezado, data.filas || []);
      setEncabezado(data.encabezado);
      setCuadre(data.cuadre);
      setFilas(normalizedSyncRows);
      setTelemetria(data.telemetria || null);
      if (resolvedArchivoUrl) setArchivoUrl(resolvedArchivoUrl);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error inesperado';
      await alertDialog({
        title: 'Error al procesar',
        message: `Error al procesar manifiesto: ${msg}`,
        variant: 'danger',
      });
    } finally {
      if (isMountedRef.current) {
        setIsProcessing(false);
        setProcessingStep('');
      }
    }
  };

  const handleSaveToDatabase = async () => {
    if (!encabezado || filas.length === 0) return;

    setIsSaving(true);
    try {
      const res = await fetch('/api/manifiestos-tib/guardar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          encabezado,
          cuadre,
          filas,
          archivoNombre: file?.name || 'manifiesto.pdf',
          archivoUrl: archivoUrl || null,
        }),
      });

      const { data, errorMessage } = await parseApiResponseSafe<{ mensaje?: string; error?: string }>(res);
      if (!res.ok || !data) {
        throw new Error(errorMessage || 'Error al guardar');
      }

      setSaveSuccessMsg(data.mensaje || 'Manifiesto guardado correctamente.');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error al guardar';
      await alertDialog({
        title: 'Error de guardado',
        message: `Error al guardar en base de datos: ${msg}`,
        variant: 'danger',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleExportExcel = () => {
    if (filas.length === 0) return;

    const dataToExport = filas.map((f, idx) => ({
      '# Item': idx + 1,
      'Guía AMX': f.guia,
      'Cantidad Paquetes': (f.wrs || []).length,
      'Códigos WR': (f.wrs || []).map((w: string) => normalizeWr(w)).join(' / '),
      'Observación': f.observacion || '',
      'Página': f.pagina || 1,
    }));

    const worksheet = XLSX.utils.json_to_sheet(dataToExport);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Manifiesto TIB');
    XLSX.writeFile(workbook, `Manifiesto_TIB_${encabezado?.fecha_vuelo || 'Extraido'}.xlsx`);
  };

  const duplicateWrSet = useMemo(
    () => new Set((telemetria?.wrs_duplicados || []).map((d) => d.wr)),
    [telemetria]
  );

  const multiRowCount = useMemo(() => filas.filter((f) => (f.wrs || []).length > 1).length, [filas]);
  const emptyRowCount = useMemo(() => filas.filter((f) => (f.wrs || []).length === 0).length, [filas]);
  const suspectRowCount = useMemo(
    () => filas.filter((f) => Boolean(f.dudoso) || (f.wrs || []).some((w) => duplicateWrSet.has(w))).length,
    [filas, duplicateWrSet]
  );

  const filteredRows = useMemo(() => {
    return filas.filter((f) => {
      const wrs = f.wrs || [];
      if (filterType === 'MULTI' && wrs.length <= 1) return false;
      if (filterType === 'EMPTY' && wrs.length > 0) return false;
      if (filterType === 'SUSPECT' && !f.dudoso && !wrs.some((w) => duplicateWrSet.has(w))) return false;

      if (searchTerm.trim()) {
        const term = searchTerm.toLowerCase().trim();
        const matchGuia = (f.guia || '').toLowerCase().includes(term);
        const matchWr = wrs.some((w) => w.toLowerCase().includes(term));
        const matchObs = (f.observacion || '').toLowerCase().includes(term);
        return matchGuia || matchWr || matchObs;
      }
      return true;
    });
  }, [filas, filterType, searchTerm, duplicateWrSet]);

  const handleCopyFilteredWrs = () => {
    const allWrs = filteredRows.flatMap((f) => f.wrs || []);
    if (allWrs.length === 0) return;
    handleCopy(allWrs.join('\n'), '__ALL_WRS__');
  };

  const hasActiveFilters = filterType !== 'ALL' || searchTerm.trim().length > 0;

  return (
    <div className="manifiestos-tib-shell amex-page-canvas">
      {/* Cabecera corporativa plana */}
      <header
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '10px 16px',
          paddingBottom: 12,
          borderBottom: '1px solid var(--amex-border)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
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
            <span>Manifiestos TIB</span>
            <span className="amex-status-tag amex-mono" style={{ fontSize: 10.5 }}>17</span>
          </h1>
          <span style={{ color: 'var(--amex-ink-muted)', fontSize: 12 }}>
            Digitalización OCR, recepción diaria en Miami e historial de auditoría
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <div className="amex-segmented" role="tablist" aria-label="Submódulos de Manifiestos TIB">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'extractor'}
              onClick={() => setActiveTab('extractor')}
              className={`amex-segmented-btn ${activeTab === 'extractor' ? 'is-active' : ''}`}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}
            >
              <span className="amex-mono" style={{ fontSize: 10, color: activeTab === 'extractor' ? 'var(--amex-brand)' : 'var(--amex-ink-faint)' }}>17.1</span>
              <span>Digitalizador</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'radar-miami'}
              onClick={() => setActiveTab('radar-miami')}
              className={`amex-segmented-btn ${activeTab === 'radar-miami' ? 'is-active' : ''}`}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}
            >
              <span className="amex-mono" style={{ fontSize: 10, color: activeTab === 'radar-miami' ? 'var(--amex-brand)' : 'var(--amex-ink-faint)' }}>17.2</span>
              <span>Recepción Miami</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'historial'}
              onClick={() => setActiveTab('historial')}
              className={`amex-segmented-btn ${activeTab === 'historial' ? 'is-active' : ''}`}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}
            >
              <span className="amex-mono" style={{ fontSize: 10, color: activeTab === 'historial' ? 'var(--amex-brand)' : 'var(--amex-ink-faint)' }}>17.3</span>
              <span>Historial</span>
            </button>
          </div>

          {activeTab === 'extractor' && cuadre && (
            <>
              <button type="button" onClick={handleExportExcel} className="amex-btn">
                <Download size={13} strokeWidth={1.8} />
                <span>Exportar Excel</span>
              </button>
              <button
                type="button"
                onClick={handleSaveToDatabase}
                disabled={isSaving}
                className="amex-btn amex-btn--primary"
              >
                <Database size={13} strokeWidth={1.8} />
                <span>{isSaving ? 'Guardando...' : 'Guardar manifiesto'}</span>
              </button>
            </>
          )}
        </div>
      </header>

      {saveSuccessMsg && (
        <div
          className="mtib-card"
          style={{
            background: 'var(--amex-ok-bg)',
            borderColor: 'var(--amex-ok-border)',
            padding: '10px 14px',
            color: 'var(--amex-ok)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 10,
            fontSize: 13,
            fontWeight: 600,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <CheckCircle2 size={16} />
            <span>{saveSuccessMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setActiveTab('historial')}
            className="amex-btn amex-btn--primary"
            style={{ height: 28, fontSize: 12 }}
          >
            <span>Ver en historial</span>
            <ArrowRight size={13} />
          </button>
        </div>
      )}

      {activeTab === 'historial' ? (
        <ManifiestosTibHistorial onRefreshParent={onRefreshData} />
      ) : activeTab === 'radar-miami' ? (
        <TibMiamiRadarView />
      ) : (
        <>
          {/* Zona de carga Drag & Drop */}
          {!cuadre && (
            <div
              className={`mtib-dropzone ${isDragging ? 'is-dragging' : ''}`}
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
              role="region"
              aria-label="Área de carga de manifiesto TIB"
            >
              <div className="mtib-dropzone-icon">
                <UploadCloud size={26} strokeWidth={1.75} />
              </div>

              <div style={{ maxWidth: 520 }}>
                <h2 style={{ margin: '0 0 4px 0', fontSize: 16, fontWeight: 700, color: 'var(--amex-ink)' }}>
                  {isDragging ? 'Suelta el archivo para cargarlo' : 'Arrastra o selecciona el PDF o imagen del manifiesto'}
                </h2>
                <p style={{ margin: 0, color: 'var(--amex-ink-muted)', fontSize: 13, lineHeight: 1.45 }}>
                  Admite PDFs escaneados multipágina (hasta 50 MB) y fotos PNG/JPG. El motor endereza la página, detecta los bordes de celda y concilia automáticamente.
                </p>
              </div>

              <input
                type="file"
                ref={fileInputRef}
                onChange={handleFileSelect}
                accept=".pdf,image/png,image/jpeg,image/jpg"
                style={{ display: 'none' }}
              />

              {fileError && (
                <div
                  className="amex-status-tag amex-status-tag--danger"
                  style={{ fontSize: 12, padding: '6px 10px' }}
                >
                  <AlertTriangle size={13} />
                  <span>{fileError}</span>
                </div>
              )}

              {file && (
                <div className="mtib-file-chip">
                  <FileText size={15} style={{ color: 'var(--amex-brand)', flexShrink: 0 }} />
                  <span style={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 320 }}>
                    {file.name}
                  </span>
                  <span className="amex-mono" style={{ fontSize: 11.5, color: 'var(--amex-ink-muted)' }}>
                    {(file.size / 1024 / 1024).toFixed(2)} MB
                  </span>
                  {!isProcessing && (
                    <button
                      type="button"
                      onClick={() => resetExtraction(true)}
                      aria-label="Quitar archivo seleccionado"
                      style={{
                        border: 'none',
                        background: 'transparent',
                        color: 'var(--amex-ink-muted)',
                        cursor: 'pointer',
                        display: 'inline-flex',
                        padding: 2,
                      }}
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>
              )}

              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', justifyContent: 'center' }}>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isProcessing}
                  className="amex-btn"
                >
                  <FileText size={13} />
                  <span>{file ? 'Cambiar archivo' : 'Seleccionar archivo'}</span>
                </button>

                {file && (
                  <button
                    type="button"
                    onClick={handleProcess}
                    disabled={isProcessing}
                    className="amex-btn amex-btn--primary"
                  >
                    {isProcessing ? (
                      <>
                        <RefreshCw size={13} className="animate-spin" />
                        <span>Procesando...</span>
                      </>
                    ) : (
                      <>
                        <span>Digitalizar y extraer</span>
                        <ArrowRight size={13} />
                      </>
                    )}
                  </button>
                )}
              </div>

              {isProcessing && (
                <div className="mtib-progress-card">
                  <div className="mtib-step-grid">
                    <div className={`mtib-step-pill ${processingStage > 1 ? 'is-done' : 'is-active'}`}>
                      <span className="mtib-step-num">{processingStage > 1 ? <Check size={11} /> : '1'}</span>
                      <span>Subida R2 → VPS</span>
                    </div>
                    <div className={`mtib-step-pill ${processingStage > 2 ? 'is-done' : processingStage === 2 ? 'is-active' : ''}`}>
                      <span className="mtib-step-num">{processingStage > 2 ? <Check size={11} /> : '2'}</span>
                      <span>OCR local y deskew</span>
                    </div>
                    <div className={`mtib-step-pill ${processingStage === 3 ? 'is-active' : ''}`}>
                      <span className="mtib-step-num">3</span>
                      <span>Rescate IA y cuadre</span>
                    </div>
                  </div>

                  <div className="mtib-progress-track">
                    <div className="mtib-progress-bar" style={{ width: `${processingPercent}%` }} />
                  </div>

                  <div style={{ marginTop: 10, display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12, gap: 12, flexWrap: 'wrap' }}>
                    <span style={{ color: 'var(--amex-ink)', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <RefreshCw size={12} className="animate-spin" style={{ color: 'var(--amex-brand)' }} />
                      {processingStep}
                    </span>
                    <span className="amex-mono" style={{ fontWeight: 700, color: 'var(--amex-ink-muted)' }}>
                      {processingPercent}%
                    </span>
                  </div>

                  {liveStats && liveStats.totalPages > 0 && (
                    <div style={{ marginTop: 10, display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                      <span className="amex-status-tag amex-status-tag--info amex-mono">
                        Pág. {liveStats.currentPage}/{liveStats.totalPages}
                      </span>
                      <span className="amex-status-tag amex-mono">
                        {liveStats.wrsExtracted} WRs
                      </span>
                      <span className="amex-status-tag amex-status-tag--ok amex-mono">
                        {liveStats.ocrLocalPages} OCR local
                      </span>
                      {liveStats.aiRescuePages > 0 && (
                        <span className="amex-status-tag amex-status-tag--amber amex-mono">
                          {liveStats.aiRescuePages} rescate IA
                        </span>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Resultados de extracción y cuadre */}
          {cuadre && encabezado && (
            <>
              <div className="mtib-kpi-grid">
                <div className="mtib-kpi">
                  <div className="mtib-kpi-head">
                    <span className="mtib-kpi-label">Vuelo y modalidad</span>
                    <span className="mtib-kpi-icon mtib-kpi-icon--brand"><Calendar size={14} /></span>
                  </div>
                  <div className="mtib-kpi-value amex-mono">{encabezado.fecha_vuelo || 'S/F'}</div>
                  <div className="mtib-kpi-meta">
                    <span className="amex-status-tag amex-status-tag--info">{encabezado.modalidad || 'OFICINA'}</span>
                    {file?.name && (
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 160 }} title={file.name}>
                        {file.name}
                      </span>
                    )}
                  </div>
                </div>

                <div className="mtib-kpi">
                  <div className="mtib-kpi-head">
                    <span className="mtib-kpi-label">Guías AMX</span>
                    <span className="mtib-kpi-icon mtib-kpi-icon--info"><FileText size={14} /></span>
                  </div>
                  {cuadre.sin_guias || (cuadre.totales.guias_declaradas === 0 && cuadre.totales.guias_extraidas === 0) ? (
                    <>
                      <div className="mtib-kpi-value" style={{ fontSize: 18 }}>Solo WRs</div>
                      <div className="mtib-kpi-meta" style={{ color: 'var(--amex-ok)', fontWeight: 600 }}>
                        Manifiesto sin columna Guía
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="mtib-kpi-value amex-mono" style={{ display: 'flex', alignItems: 'baseline', gap: 6 }}>
                        <span>{cuadre.totales.guias_extraidas}</span>
                        <span style={{ fontSize: 13, fontWeight: 500, color: 'var(--amex-ink-muted)' }}>
                          / {cuadre.totales.guias_declaradas || cuadre.totales.guias_extraidas}
                        </span>
                      </div>
                      <div
                        className="mtib-kpi-meta"
                        style={{
                          fontWeight: 600,
                          color: cuadre.totales.diferencia_guias === 0 ? 'var(--amex-ok)' : 'var(--amex-danger)',
                        }}
                      >
                        {cuadre.totales.diferencia_guias === 0
                          ? 'Cuadre exacto de guías'
                          : `Diferencia: ${cuadre.totales.diferencia_guias}`}
                      </div>
                    </>
                  )}
                </div>

                <div className="mtib-kpi">
                  <div className="mtib-kpi-head">
                    <span className="mtib-kpi-label">Paquetes WR</span>
                    <span className="mtib-kpi-icon mtib-kpi-icon--purple"><Package size={14} /></span>
                  </div>
                  <div className="mtib-kpi-value amex-mono" style={{ display: 'flex', alignItems: 'baseline', gap: 6 }}>
                    <span>{cuadre.totales.paquetes_extraidos}</span>
                    <span style={{ fontSize: 13, fontWeight: 500, color: 'var(--amex-ink-muted)' }}>
                      / {cuadre.totales.paquetes_declarados || cuadre.totales.paquetes_extraidos}
                    </span>
                  </div>
                  <div
                    className="mtib-kpi-meta"
                    style={{
                      fontWeight: 600,
                      color: cuadre.totales.diferencia_paquetes === 0 ? 'var(--amex-ok)' : 'var(--amex-danger)',
                    }}
                  >
                    {cuadre.totales.diferencia_paquetes === 0
                      ? 'Cuadre exacto de paquetes'
                      : `Diferencia: ${cuadre.totales.diferencia_paquetes}`}
                  </div>
                </div>

                <div className={`mtib-kpi ${cuadre.cuadre_perfecto ? 'mtib-kpi--ok' : 'mtib-kpi--amber'}`}>
                  <div className="mtib-kpi-head">
                    <span
                      className="mtib-kpi-label"
                      style={{ color: cuadre.cuadre_perfecto ? 'var(--amex-ok)' : 'var(--amex-amber)' }}
                    >
                      Auditoría matemática
                    </span>
                    {cuadre.cuadre_perfecto ? (
                      <CheckCircle2 size={16} style={{ color: 'var(--amex-ok)' }} />
                    ) : (
                      <AlertTriangle size={16} style={{ color: 'var(--amex-amber)' }} />
                    )}
                  </div>
                  <div
                    className="mtib-kpi-value"
                    style={{
                      fontSize: 18,
                      color: cuadre.cuadre_perfecto ? 'var(--amex-ok)' : 'var(--amex-amber)',
                    }}
                  >
                    {cuadre.cuadre_perfecto ? 'Cuadre perfecto' : 'Descuadre detectado'}
                  </div>
                  <div
                    className="mtib-kpi-meta"
                    style={{ color: cuadre.cuadre_perfecto ? 'var(--amex-ok)' : 'var(--amex-amber)' }}
                  >
                    {cuadre.mensaje}
                  </div>
                </div>
              </div>

              {/* Telemetría expandible por página del motor VPS v3 */}
              {telemetria && (
                <div className="mtib-card" style={{ overflow: 'hidden' }}>
                  <div
                    style={{
                      padding: '10px 14px',
                      display: 'flex',
                      flexWrap: 'wrap',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '8px 12px',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, fontWeight: 600, color: 'var(--amex-ink)' }}>
                      <Cpu size={14} style={{ color: 'var(--amex-brand)' }} />
                      <span>Motor híbrido VPS v3</span>
                      <span className="amex-mono" style={{ color: 'var(--amex-ink-muted)', fontWeight: 500 }}>
                        {(telemetria.tiempo_ms / 1000).toFixed(1)}s · {telemetria.paginas_totales} pág.
                      </span>
                    </div>

                    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
                      <span className="amex-status-tag amex-status-tag--ok amex-mono">
                        OCR local: {telemetria.paginas_ocr_local}/{telemetria.paginas_totales} ({telemetria.ahorro_ia_pct}% ahorro)
                      </span>
                      {telemetria.paginas_rescate_openai > 0 && (
                        <span className="amex-status-tag amex-status-tag--info amex-mono">
                          OpenAI: {telemetria.paginas_rescate_openai} pág.
                        </span>
                      )}
                      {telemetria.paginas_rescate_gemini > 0 && (
                        <span className="amex-status-tag amex-status-tag--amber amex-mono">
                          <Sparkles size={11} />
                          Gemini: {telemetria.paginas_rescate_gemini} pág.
                        </span>
                      )}
                      {(telemetria.wrs_duplicados?.length || 0) > 0 && (
                        <span className="amex-status-tag amex-status-tag--danger amex-mono">
                          {telemetria.wrs_duplicados?.length} duplicado(s)
                        </span>
                      )}
                      {telemetria.paginas && telemetria.paginas.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setShowPageTelemetry((prev) => !prev)}
                          className="amex-btn amex-btn--ghost"
                          style={{ height: 26, fontSize: 11.5, padding: '0 8px' }}
                        >
                          <span>{showPageTelemetry ? 'Ocultar páginas' : 'Ver detalle por página'}</span>
                          {showPageTelemetry ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                        </button>
                      )}
                    </div>
                  </div>

                  {telemetria.alertas && telemetria.alertas.length > 0 && (
                    <div
                      style={{
                        borderTop: '1px solid var(--amex-amber-border)',
                        background: 'var(--amex-amber-bg)',
                        padding: '8px 14px',
                        fontSize: 12,
                        color: 'var(--amex-amber)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 2,
                      }}
                    >
                      <strong style={{ fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                        Alertas de extracción
                      </strong>
                      {telemetria.alertas.map((alerta, idx) => (
                        <span key={idx}>• {alerta}</span>
                      ))}
                    </div>
                  )}

                  {showPageTelemetry && telemetria.paginas && telemetria.paginas.length > 0 && (
                    <div style={{ borderTop: '1px solid var(--amex-border)', overflowX: 'auto' }}>
                      <table className="mtib-table" style={{ fontSize: 12 }}>
                        <thead>
                          <tr>
                            <th>Página</th>
                            <th>Fuente</th>
                            <th style={{ textAlign: 'right' }}>Filas</th>
                            <th style={{ textAlign: 'right' }}>WRs</th>
                            <th style={{ textAlign: 'right' }}>Confianza</th>
                            <th style={{ textAlign: 'right' }}>Inclinación</th>
                            <th style={{ textAlign: 'right' }}>Dudosos</th>
                            <th>Observación</th>
                          </tr>
                        </thead>
                        <tbody>
                          {telemetria.paginas.map((pg) => {
                            const src = formatSourceLabel(pg.fuente);
                            return (
                              <tr key={pg.pagina}>
                                <td className="amex-mono" style={{ fontWeight: 600 }}>Pág. {pg.pagina}</td>
                                <td>
                                  <span className={`amex-status-tag ${src.tone}`}>{src.label}</span>
                                </td>
                                <td className="amex-mono" style={{ textAlign: 'right' }}>{pg.filas}</td>
                                <td className="amex-mono" style={{ textAlign: 'right' }}>{pg.wrs}</td>
                                <td className="amex-mono" style={{ textAlign: 'right' }}>
                                  {(Number(pg.confianza_promedio || 0) * 100).toFixed(1)}%
                                </td>
                                <td className="amex-mono" style={{ textAlign: 'right', color: 'var(--amex-ink-muted)' }}>
                                  {Number(pg.inclinacion_grados || 0).toFixed(2)}°
                                </td>
                                <td
                                  className="amex-mono"
                                  style={{
                                    textAlign: 'right',
                                    color: pg.dudosos > 0 ? 'var(--amex-amber)' : 'var(--amex-ink-muted)',
                                    fontWeight: pg.dudosos > 0 ? 700 : 400,
                                  }}
                                >
                                  {pg.dudosos}
                                </td>
                                <td style={{ color: 'var(--amex-ink-muted)', fontSize: 11.5 }}>
                                  {pg.alerta || '—'}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}

              {/* Barra de filtros */}
              <div className="mtib-toolbar">
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flex: '1 1 300px', flexWrap: 'wrap' }}>
                  <div className="mtib-search-wrap">
                    <Search size={14} className="mtib-search-icon" />
                    <input
                      type="text"
                      className="mtib-search-input"
                      placeholder="Buscar por guía AMX, WR u observación..."
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      aria-label="Buscar en resultados del manifiesto"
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

                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      onClick={() => setFilterType('ALL')}
                      className={`mtib-filter-pill ${filterType === 'ALL' ? 'is-active' : ''}`}
                    >
                      <span>Todas</span>
                      <span className="amex-mono" style={{ opacity: 0.85 }}>{filas.length}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setFilterType('MULTI')}
                      className={`mtib-filter-pill is-purple ${filterType === 'MULTI' ? 'is-active' : ''}`}
                    >
                      <span>Multi-WR</span>
                      <span className="amex-mono" style={{ opacity: 0.85 }}>{multiRowCount}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setFilterType('EMPTY')}
                      className={`mtib-filter-pill is-danger ${filterType === 'EMPTY' ? 'is-active' : ''}`}
                    >
                      <span>Sin WR</span>
                      <span className="amex-mono" style={{ opacity: 0.85 }}>{emptyRowCount}</span>
                    </button>
                    {suspectRowCount > 0 && (
                      <button
                        type="button"
                        onClick={() => setFilterType('SUSPECT')}
                        className={`mtib-filter-pill is-amber ${filterType === 'SUSPECT' ? 'is-active' : ''}`}
                      >
                        <span>Revisar</span>
                        <span className="amex-mono">{suspectRowCount}</span>
                      </button>
                    )}
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    onClick={handleCopyFilteredWrs}
                    disabled={filteredRows.every((f) => (f.wrs || []).length === 0)}
                    className="amex-btn"
                  >
                    {copiedKey === '__ALL_WRS__' ? <Check size={13} style={{ color: 'var(--amex-ok)' }} /> : <Copy size={13} />}
                    <span>{copiedKey === '__ALL_WRS__' ? 'WRs copiados' : 'Copiar WRs'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => resetExtraction(true)}
                    className="amex-btn"
                  >
                    <Trash2 size={13} />
                    <span>Cargar otro</span>
                  </button>
                </div>
              </div>

              {/* Tabla de resultados */}
              <div className="mtib-table-card">
                <div className="mtib-table-head-bar">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, fontWeight: 600, color: 'var(--amex-ink)' }}>
                    <Layers size={14} style={{ color: 'var(--amex-ink-muted)' }} />
                    <span>Filas extraídas</span>
                    <span className="amex-status-tag amex-mono">
                      {filteredRows.length} de {filas.length}
                    </span>
                  </div>
                  <span style={{ fontSize: 11.5, color: 'var(--amex-ink-muted)' }}>
                    Haz clic en un código para copiarlo
                  </span>
                </div>

                {filteredRows.length === 0 ? (
                  <div className="mtib-empty">
                    <Search size={24} style={{ color: 'var(--amex-ink-faint)' }} />
                    <div style={{ fontWeight: 600, color: 'var(--amex-ink)', fontSize: 13.5 }}>
                      Ninguna fila coincide con los filtros actuales
                    </div>
                    {hasActiveFilters && (
                      <button
                        type="button"
                        onClick={() => {
                          setFilterType('ALL');
                          setSearchTerm('');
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
                          <th style={{ width: 64 }}>#</th>
                          <th style={{ width: 155 }}>Guía AMX</th>
                          <th style={{ width: 72, textAlign: 'center' }}>Bultos</th>
                          <th>Códigos WR asociados</th>
                          <th>Observación</th>
                          <th style={{ width: 118 }}>Estado</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredRows.map((row, idx) => {
                          const wrCount = (row.wrs || []).length;
                          const rowClass = wrCount > 1 ? 'is-multi' : wrCount === 0 ? 'is-empty' : '';
                          const guiaCopyKey = `g-${idx}-${row.guia}`;
                          return (
                            <tr key={`${row.guia}-${idx}`} className={rowClass}>
                              <td className="amex-mono" style={{ color: 'var(--amex-ink-muted)', fontSize: 11.5 }}>
                                <div style={{ fontWeight: 600 }}>{idx + 1}</div>
                                {row.pagina && (
                                  <div style={{ fontSize: 10, color: 'var(--amex-ink-faint)' }}>
                                    P.{row.pagina}
                                  </div>
                                )}
                              </td>
                              <td>
                                {row.guia ? (
                                  <button
                                    type="button"
                                    onClick={() => handleCopy(row.guia, guiaCopyKey)}
                                    title="Copiar guía AMX"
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
                                      fontSize: 12.5,
                                    }}
                                    className="amex-mono"
                                  >
                                    <span>{row.guia}</span>
                                    {copiedKey === guiaCopyKey ? (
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
                                  className={`amex-status-tag amex-mono ${
                                    wrCount > 1
                                      ? ''
                                      : wrCount === 0
                                      ? 'amex-status-tag--danger'
                                      : ''
                                  }`}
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
                                    {row.wrs.map((wr, wIdx) => {
                                      const isDup = duplicateWrSet.has(wr);
                                      const wrKey = `w-${idx}-${wIdx}-${wr}`;
                                      return (
                                        <button
                                          key={wrKey}
                                          type="button"
                                          onClick={() => handleCopy(wr, wrKey)}
                                          title={isDup ? 'WR repetido en el manifiesto · clic para copiar' : 'Copiar WR'}
                                          className={`mtib-wr-chip ${isDup ? 'is-dup' : row.dudoso ? 'is-suspect' : ''}`}
                                        >
                                          <span>{wr}</span>
                                          {copiedKey === wrKey ? (
                                            <Check size={11} style={{ color: 'var(--amex-ok)' }} />
                                          ) : isDup ? (
                                            <AlertTriangle size={11} />
                                          ) : null}
                                        </button>
                                      );
                                    })}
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
                                  <span className="amex-status-tag amex-status-tag--danger">
                                    Pendiente
                                  </span>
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
          )}
        </>
      )}
    </div>
  );
}
