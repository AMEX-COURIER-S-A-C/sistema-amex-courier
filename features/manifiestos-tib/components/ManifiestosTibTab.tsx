'use client';

import React, { useState, useRef, useEffect } from 'react';
import {
  FileText,
  UploadCloud,
  CheckCircle2,
  AlertTriangle,
  FileSpreadsheet,
  Layers,
  RefreshCw,
  Search,
  Filter,
  Check,
  Download,
  Database,
  ArrowRight,
  History,
  Sparkles,
  Radio
} from 'lucide-react';
import * as XLSX from 'xlsx';
import ManifiestosTibHistorial from './ManifiestosTibHistorial';
import TibMiamiRadarView from './TibMiamiRadarView';
import { alertDialog } from '@/lib/dialog';
import { normalizeWr } from '@/lib/validations/wr';
import {
  DIRECT_UPLOAD_FALLBACK_MAX_BYTES,
  parseApiResponseSafe,
  uploadManifestFileDirectToR2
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
    guias_multi_paquete: any[];
    total_guias_sin_paquete: number;
    guias_sin_paquete: any[];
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

export default function ManifiestosTibTab({ onRefreshData }: { onRefreshData?: () => Promise<void> }) {
  const [activeTab, setActiveTab] = useState<'extractor' | 'radar-miami' | 'historial'>('extractor');
  const [file, setFile] = useState<File | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [processingStep, setProcessingStep] = useState<string>('');
  const [processingStage, setProcessingStage] = useState<1 | 2 | 3>(1);
  const [processingPercent, setProcessingPercent] = useState<number>(0);
  const [encabezado, setEncabezado] = useState<HeaderData | null>(null);
  const [cuadre, setCuadre] = useState<ReconciliationData | null>(null);
  const [filas, setFilas] = useState<ManifestRow[]>([]);
  const [telemetria, setTelemetria] = useState<ManifestTelemetry | null>(null);
  const [liveStats, setLiveStats] = useState<LiveJobProgressStats | null>(null);
  const [filterType, setFilterType] = useState<'ALL' | 'MULTI' | 'EMPTY' | 'SUSPECT'>('ALL');
  const [searchTerm, setSearchTerm] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [saveSuccessMsg, setSaveSuccessMsg] = useState<string | null>(null);
  const [archivoUrl, setArchivoUrl] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      setFile(e.target.files[0]);
      setArchivoUrl(null);
      setEncabezado(null);
      setCuadre(null);
      setFilas([]);
      setTelemetria(null);
      setLiveStats(null);
      setSaveSuccessMsg(null);
    }
  };

  const handleProcess = async () => {
    if (!file) return;

    setIsProcessing(true);
    setProcessingStage(1);
    setProcessingPercent(6);
    setProcessingStep('Paso 1/3: Subiendo archivo directamente a la nube (0%)...');
    setLiveStats(null);
    setTelemetria(null);
    setSaveSuccessMsg(null);

    try {
      // 1. Subida directa navegador -> Cloudflare R2 (evita el límite de 4.5 MB de Vercel)
      let r2Uploaded: { key: string; contentType: string; archivoUrl: string } | null = null;
      try {
        r2Uploaded = await uploadManifestFileDirectToR2(file, (pct) => {
          setProcessingPercent(Math.max(6, Math.round(6 + pct * 0.14)));
          setProcessingStep(`Paso 1/3: Subiendo archivo directamente a la nube (${pct}%)...`);
        });
      } catch (r2Err) {
        if (file.size > DIRECT_UPLOAD_FALLBACK_MAX_BYTES) {
          throw r2Err;
        }
        console.warn('[ManifiestosTibTab] Fallback a FormData para archivo <= 4 MB:', r2Err);
      }

      setProcessingStage(1);
      setProcessingPercent(22);
      setProcessingStep('Paso 1/3: Enviando orden directa R2 → VPS Híbrido v3...');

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

      // Modo asíncrono VPS v3: polling real página por página sin timeouts
      if (data.async && data.jobId) {
        const jobId = data.jobId;
        let consecutiveErrors = 0;
        const maxPollDurationMs = 15 * 60 * 1000; // Hasta 15 min para PDFs masivos (50+ págs)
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

          // Mapear 0..100 del VPS al rango 22..100 de la barra total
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
        setProcessingStep('✓ Extracción híbrida completada y conciliada.');
        setEncabezado(finalResult.encabezado);
        setCuadre(finalResult.cuadre);
        setFilas(finalResult.filas || []);
        setTelemetria(finalResult.telemetria || null);
        if (resolvedArchivoUrl) {
          setArchivoUrl(resolvedArchivoUrl);
        }
        return;
      }

      // Respuesta síncrona directa (Plan B contingencia o motor legacy)
      if (!data.encabezado || !data.cuadre) {
        throw new Error('La respuesta del servidor no incluyó encabezado ni cuadre.');
      }

      setProcessingPercent(100);
      setProcessingStep('✓ Extracción completada y tabla conciliada.');
      setEncabezado(data.encabezado);
      setCuadre(data.cuadre);
      setFilas(data.filas || []);
      setTelemetria(data.telemetria || null);
      if (resolvedArchivoUrl) {
        setArchivoUrl(resolvedArchivoUrl);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error inesperado';
      await alertDialog({
        title: 'Error al procesar',
        message: `Error al procesar manifiesto: ${msg}`,
        variant: 'danger'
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

      setSaveSuccessMsg(data.mensaje || '¡Manifiesto guardado correctamente!');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error al guardar';
      await alertDialog({
        title: 'Error de guardado',
        message: `Error al guardar en base de datos: ${msg}`,
        variant: 'danger'
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleExportExcel = () => {
    if (filas.length === 0) return;

    const dataToExport: any[] = [];
    filas.forEach((f, idx) => {
      const wrsString = (f.wrs || []).map((w: string) => normalizeWr(w)).join(' / ');
      dataToExport.push({
        '# Item': idx + 1,
        'Guía AMX': f.guia,
        'Cantidad Paquetes': (f.wrs || []).length,
        'Códigos WR': wrsString,
        'Observación': f.observacion || '',
        'Página': f.pagina || 1,
      });
    });

    const worksheet = XLSX.utils.json_to_sheet(dataToExport);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Manifiesto TIB');

    const fileName = `Manifiesto_TIB_${encabezado?.fecha_vuelo || 'Extraido'}.xlsx`;
    XLSX.writeFile(workbook, fileName);
  };

  // Conjunto rápido de WRs duplicados para resaltado
  const duplicateWrSet = new Set(
    (telemetria?.wrs_duplicados || []).map((d) => d.wr)
  );
  const suspectRowCount = filas.filter(
    (f) => Boolean(f.dudoso) || (f.wrs || []).some((w) => duplicateWrSet.has(w))
  ).length;

  // Filtrado de filas
  const filteredRows = filas.filter((f) => {
    const wrs = f.wrs || [];
    if (filterType === 'MULTI' && wrs.length <= 1) return false;
    if (filterType === 'EMPTY' && wrs.length > 0) return false;
    if (filterType === 'SUSPECT' && !f.dudoso && !wrs.some((w) => duplicateWrSet.has(w))) return false;

    if (searchTerm) {
      const term = searchTerm.toLowerCase();
      const matchGuia = f.guia.toLowerCase().includes(term);
      const matchWr = wrs.some((w) => w.toLowerCase().includes(term));
      const matchObs = (f.observacion || '').toLowerCase().includes(term);
      return matchGuia || matchWr || matchObs;
    }

    return true;
  });

  return (
    <div className="manifiestos-tib-shell" style={{ padding: '24px', display: 'flex', flexDirection: 'column', gap: '24px', maxWidth: '1440px', margin: '0 auto' }}>
      {/* Cabecera del Módulo */}
      <div
        style={{
          background: 'linear-gradient(135deg, #0f172a 0%, #1e293b 100%)',
          borderRadius: '16px',
          padding: '24px',
          color: '#ffffff',
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '16px',
          boxShadow: '0 10px 25px -5px rgba(15, 23, 42, 0.3)'
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
          <div
            style={{
              width: '48px',
              height: '48px',
              borderRadius: '12px',
              background: 'rgba(59, 130, 246, 0.2)',
              border: '1px solid rgba(96, 165, 250, 0.4)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#60a5fa'
            }}
          >
            <FileSpreadsheet className="w-6 h-6" />
          </div>
          <div>
            <h1 style={{ margin: 0, fontSize: '20px', fontWeight: 800, letterSpacing: '-0.5px' }}>
              Digitalizador & Cuadrador de Manifiestos TIB
            </h1>
            <p style={{ margin: '4px 0 0 0', color: '#94a3b8', fontSize: '13px' }}>
              Extracción automatizada de guías AMX y paquetes WR con motor OpenCV + OMR y verificación matemática 100% libre de errores.
            </p>
          </div>
        </div>

        {activeTab === 'extractor' && cuadre && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <button
              type="button"
              onClick={handleExportExcel}
              style={{
                background: '#15803d',
                color: '#ffffff',
                border: 'none',
                padding: '8px 16px',
                borderRadius: '8px',
                fontWeight: 700,
                fontSize: '13px',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                boxShadow: '0 2px 4px rgba(21, 128, 61, 0.3)'
              }}
            >
              <Download className="w-4 h-4" /> Exportar a Excel
            </button>
            <button
              type="button"
              onClick={handleSaveToDatabase}
              disabled={isSaving}
              style={{
                background: '#2563eb',
                color: '#ffffff',
                border: 'none',
                padding: '8px 16px',
                borderRadius: '8px',
                fontWeight: 700,
                fontSize: '13px',
                cursor: isSaving ? 'wait' : 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                boxShadow: '0 2px 4px rgba(37, 99, 235, 0.3)'
              }}
            >
              <Database className="w-4 h-4" /> {isSaving ? 'Guardando...' : 'Guardar Manifiesto'}
            </button>
          </div>
        )}
      </div>

      {/* Selector de Submódulos */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          background: '#f1f5f9',
          padding: '6px',
          borderRadius: '12px',
          width: 'fit-content',
          border: '1px solid #e2e8f0',
        }}
      >
        <button
          type="button"
          onClick={() => setActiveTab('extractor')}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            padding: '8px 18px',
            borderRadius: '8px',
            border: 'none',
            fontWeight: 800,
            fontSize: '13px',
            cursor: 'pointer',
            transition: 'all 0.15s ease',
            background: activeTab === 'extractor' ? '#ffffff' : 'transparent',
            color: activeTab === 'extractor' ? '#0f172a' : '#64748b',
            boxShadow: activeTab === 'extractor' ? '0 2px 4px rgba(0,0,0,0.06)' : 'none',
          }}
        >
          <Sparkles className="w-4 h-4 text-blue-600" />
          17.1 Digitalizar Manifiesto
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('radar-miami')}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            padding: '8px 18px',
            borderRadius: '8px',
            border: 'none',
            fontWeight: 800,
            fontSize: '13px',
            cursor: 'pointer',
            transition: 'all 0.15s ease',
            background: activeTab === 'radar-miami' ? '#ffffff' : 'transparent',
            color: activeTab === 'radar-miami' ? '#0f172a' : '#64748b',
            boxShadow: activeTab === 'radar-miami' ? '0 2px 4px rgba(0,0,0,0.06)' : 'none',
          }}
        >
          <Radio className="w-4 h-4 text-emerald-600 animate-pulse" />
          17.2 📡 Recepción Diaria Miami
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('historial')}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            padding: '8px 18px',
            borderRadius: '8px',
            border: 'none',
            fontWeight: 800,
            fontSize: '13px',
            cursor: 'pointer',
            transition: 'all 0.15s ease',
            background: activeTab === 'historial' ? '#ffffff' : 'transparent',
            color: activeTab === 'historial' ? '#0f172a' : '#64748b',
            boxShadow: activeTab === 'historial' ? '0 2px 4px rgba(0,0,0,0.06)' : 'none',
          }}
        >
          <History className="w-4 h-4 text-violet-600" />
          17.3 Historial & Auditoría
        </button>
      </div>

      {saveSuccessMsg && (
        <div
          style={{
            background: '#ecfdf5',
            border: '1px solid #6ee7b7',
            padding: '14px 20px',
            borderRadius: '12px',
            color: '#065f46',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '12px',
            fontWeight: 700,
            fontSize: '14px',
            boxShadow: '0 2px 6px rgba(16, 185, 129, 0.1)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <CheckCircle2 className="w-5 h-5 text-emerald-600" />
            <span>{saveSuccessMsg}</span>
          </div>

          <button
            type="button"
            onClick={() => setActiveTab('historial')}
            style={{
              background: '#047857',
              color: '#ffffff',
              border: 'none',
              padding: '6px 14px',
              borderRadius: '8px',
              fontWeight: 800,
              fontSize: '12.5px',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              boxShadow: '0 2px 4px rgba(4, 120, 87, 0.25)',
            }}
          >
            Ver en Historial <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      )}

      {activeTab === 'historial' ? (
        <ManifiestosTibHistorial onRefreshParent={onRefreshData} />
      ) : activeTab === 'radar-miami' ? (
        <TibMiamiRadarView />
      ) : (
        <>
          {/* Zona de Carga de Documento */}
          {!cuadre && (
        <div
          style={{
            background: '#ffffff',
            border: '2px dashed #cbd5e1',
            borderRadius: '16px',
            padding: '48px 24px',
            textAlign: 'center',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: '16px',
            transition: 'border 0.2s ease'
          }}
        >
          <div
            style={{
              width: '64px',
              height: '64px',
              borderRadius: '50%',
              background: '#eff6ff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#2563eb'
            }}
          >
            <UploadCloud className="w-8 h-8" />
          </div>

          <div>
            <h3 style={{ margin: '0 0 6px 0', fontSize: '18px', fontWeight: 800, color: '#0f172a' }}>
              Arrastra o selecciona el PDF o fotos del Manifiesto TIB
            </h3>
            <p style={{ margin: 0, color: '#64748b', fontSize: '13.5px', maxWidth: '520px' }}>
              Admite PDFs escaneados multipágina (hasta 50 MB) o fotografías de las hojas. El motor enderezará automáticamente la orientación y segmentará las columnas.
            </p>
          </div>

          <input
            type="file"
            ref={fileInputRef}
            onChange={handleFileSelect}
            accept=".pdf,image/png,image/jpeg,image/jpg"
            style={{ display: 'none' }}
          />

          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              style={{
                background: '#f1f5f9',
                border: '1px solid #cbd5e1',
                padding: '10px 20px',
                borderRadius: '8px',
                fontWeight: 700,
                color: '#334155',
                cursor: 'pointer',
                fontSize: '13px'
              }}
            >
              Seleccionar Archivo...
            </button>

            {file && (
              <button
                type="button"
                onClick={handleProcess}
                disabled={isProcessing}
                style={{
                  background: '#2563eb',
                  border: 'none',
                  padding: '10px 22px',
                  borderRadius: '8px',
                  fontWeight: 800,
                  color: '#ffffff',
                  cursor: isProcessing ? 'wait' : 'pointer',
                  fontSize: '13px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  boxShadow: '0 4px 6px -1px rgba(37, 99, 235, 0.3)'
                }}
              >
                {isProcessing ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin" /> Procesando con OpenCV...
                  </>
                ) : (
                  <>
                    Digitalizar & Extraer <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            )}
          </div>

          {file && (
            <div style={{ fontSize: '13px', color: '#0284c7', fontWeight: 700 }}>
              📄 Archivo seleccionado: <strong>{file.name}</strong> ({(file.size / 1024 / 1024).toFixed(2)} MB)
            </div>
          )}

          {isProcessing && (
            <div
              style={{
                marginTop: '18px',
                padding: '20px',
                background: '#ffffff',
                border: '1px solid #e2e8f0',
                borderRadius: '12px',
                boxShadow: '0 4px 12px rgba(0, 0, 0, 0.05)',
              }}
            >
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '10px', marginBottom: '14px' }}>
                <div
                  style={{
                    padding: '8px 12px',
                    borderRadius: '8px',
                    background: processingStage >= 1 ? '#eff6ff' : '#f8fafc',
                    border: `1px solid ${processingStage >= 1 ? '#3b82f6' : '#e2e8f0'}`,
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    fontSize: '12px',
                    fontWeight: 700,
                    color: processingStage >= 1 ? '#1d4ed8' : '#94a3b8',
                  }}
                >
                  <span style={{ background: processingStage >= 1 ? '#3b82f6' : '#cbd5e1', color: '#fff', borderRadius: '50%', width: '20px', height: '20px', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '11px' }}>1</span>
                  <span>1. Nube R2 → VPS</span>
                </div>

                <div
                  style={{
                    padding: '8px 12px',
                    borderRadius: '8px',
                    background: processingStage >= 2 ? '#eff6ff' : '#f8fafc',
                    border: `1px solid ${processingStage >= 2 ? '#3b82f6' : '#e2e8f0'}`,
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    fontSize: '12px',
                    fontWeight: 700,
                    color: processingStage >= 2 ? '#1d4ed8' : '#94a3b8',
                  }}
                >
                  <span style={{ background: processingStage >= 2 ? '#3b82f6' : '#cbd5e1', color: '#fff', borderRadius: '50%', width: '20px', height: '20px', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '11px' }}>2</span>
                  <span>2. OCR Local ($0) + Deskew</span>
                </div>

                <div
                  style={{
                    padding: '8px 12px',
                    borderRadius: '8px',
                    background: processingStage >= 3 ? '#f0fdf4' : '#f8fafc',
                    border: `1px solid ${processingStage >= 3 ? '#22c55e' : '#e2e8f0'}`,
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    fontSize: '12px',
                    fontWeight: 700,
                    color: processingStage >= 3 ? '#15803d' : '#94a3b8',
                  }}
                >
                  <span style={{ background: processingStage >= 3 ? '#22c55e' : '#cbd5e1', color: '#fff', borderRadius: '50%', width: '20px', height: '20px', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '11px' }}>3</span>
                  <span>3. Rescate Multi-IA & Cuadre</span>
                </div>
              </div>

              <div style={{ width: '100%', height: '8px', background: '#e2e8f0', borderRadius: '999px', overflow: 'hidden' }}>
                <div
                  style={{
                    width: `${processingPercent}%`,
                    height: '100%',
                    background: 'linear-gradient(90deg, #3b82f6 0%, #10b981 100%)',
                    transition: 'width 0.4s ease-in-out',
                  }}
                />
              </div>

              <div style={{ marginTop: '10px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '12.5px', gap: '12px', flexWrap: 'wrap' }}>
                <span style={{ color: '#0f172a', fontWeight: 600 }}>
                  <i className="fa-solid fa-spinner fa-spin" style={{ marginRight: '6px', color: '#3b82f6' }}></i>
                  {processingStep}
                </span>
                <span style={{ fontWeight: 800, color: '#64748b' }}>{processingPercent}%</span>
              </div>

              {liveStats && liveStats.totalPages > 0 && (
                <div style={{ marginTop: '12px', display: 'flex', flexWrap: 'wrap', gap: '8px', justifyContent: 'center', fontSize: '11.5px', fontWeight: 700 }}>
                  <span style={{ background: '#eff6ff', color: '#1d4ed8', padding: '4px 10px', borderRadius: '999px', border: '1px solid #bfdbfe' }}>
                    📄 Página {liveStats.currentPage}/{liveStats.totalPages}
                  </span>
                  <span style={{ background: '#f5f3ff', color: '#6d28d9', padding: '4px 10px', borderRadius: '999px', border: '1px solid #ddd6fe' }}>
                    📦 {liveStats.wrsExtracted} WRs extraídos
                  </span>
                  <span style={{ background: '#ecfdf5', color: '#047857', padding: '4px 10px', borderRadius: '999px', border: '1px solid #a7f3d0' }}>
                    ⚡ {liveStats.ocrLocalPages} OCR local ($0)
                  </span>
                  {liveStats.aiRescuePages > 0 && (
                    <span style={{ background: '#fffbeb', color: '#b45309', padding: '4px 10px', borderRadius: '999px', border: '1px solid #fde68a' }}>
                      🤖 {liveStats.aiRescuePages} Rescate IA
                    </span>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Resultados de Extracción & Cuadre Matemático */}
      {cuadre && encabezado && (
        <>
          {/* Tarjetas de Métricas y Diagnóstico de Cuadre */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
              gap: '16px'
            }}
          >
            {/* Tarjeta 1: Fecha & Modalidad */}
            <div style={{ background: '#ffffff', padding: '18px', borderRadius: '12px', border: '1px solid #e2e8f0' }}>
              <div style={{ fontSize: '11px', color: '#64748b', fontWeight: 800, textTransform: 'uppercase' }}>
                Vuelo & Modalidad
              </div>
              <div style={{ fontSize: '20px', fontWeight: 900, color: '#0f172a', margin: '6px 0 4px 0' }}>
                {encabezado.fecha_vuelo || '04-10'}
              </div>
              <span
                style={{
                  display: 'inline-block',
                  background: '#f0fdf4',
                  color: '#15803d',
                  border: '1px solid #bbf7d0',
                  padding: '2px 8px',
                  borderRadius: '6px',
                  fontSize: '11px',
                  fontWeight: 800
                }}
              >
                MODALIDAD: {encabezado.modalidad || 'OFICINA'}
              </span>
            </div>

            {/* Tarjeta 2: Guías Totales */}
            <div style={{ background: '#ffffff', padding: '18px', borderRadius: '12px', border: '1px solid #e2e8f0' }}>
              <div style={{ fontSize: '11px', color: '#64748b', fontWeight: 800, textTransform: 'uppercase' }}>
                Guías AMX
              </div>
              {cuadre.sin_guias || (cuadre.totales.guias_declaradas === 0 && cuadre.totales.guias_extraidas === 0) ? (
                <>
                  <div style={{ fontSize: '18px', fontWeight: 900, color: '#475569', margin: '8px 0 4px 0' }}>
                    Solo WRs
                  </div>
                  <div style={{ fontSize: '12px', fontWeight: 700, color: '#15803d' }}>
                    ✓ Manifiesto sin columna Guía
                  </div>
                </>
              ) : (
                <>
                  <div style={{ display: 'flex', alignItems: 'baseline', gap: '8px', margin: '6px 0 4px 0' }}>
                    <span style={{ fontSize: '22px', fontWeight: 900, color: '#2563eb' }}>
                      {cuadre.totales.guias_extraidas}
                    </span>
                    <span style={{ fontSize: '13px', color: '#64748b' }}>
                      de {cuadre.totales.guias_declaradas || cuadre.totales.guias_extraidas} declaradas
                    </span>
                  </div>
                  <div style={{ fontSize: '12px', fontWeight: 700, color: cuadre.totales.diferencia_guias === 0 ? '#15803d' : '#dc2626' }}>
                    {cuadre.totales.diferencia_guias === 0 ? '✓ 100% Guías cuadradas' : `Diferencia: ${cuadre.totales.diferencia_guias}`}
                  </div>
                </>
              )}
            </div>

            {/* Tarjeta 3: Paquetes WR Totales */}
            <div style={{ background: '#ffffff', padding: '18px', borderRadius: '12px', border: '1px solid #e2e8f0' }}>
              <div style={{ fontSize: '11px', color: '#64748b', fontWeight: 800, textTransform: 'uppercase' }}>
                Paquetes WR Embarcados
              </div>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: '8px', margin: '6px 0 4px 0' }}>
                <span style={{ fontSize: '22px', fontWeight: 900, color: '#7c3aed' }}>
                  {cuadre.totales.paquetes_extraidos}
                </span>
                <span style={{ fontSize: '13px', color: '#64748b' }}>
                  de {cuadre.totales.paquetes_declarados || cuadre.totales.paquetes_extraidos} declarados
                </span>
              </div>
              <div style={{ fontSize: '12px', fontWeight: 700, color: cuadre.totales.diferencia_paquetes === 0 ? '#15803d' : '#dc2626' }}>
                {cuadre.totales.diferencia_paquetes === 0 ? '✓ 100% Paquetes cuadrados' : `Diferencia: ${cuadre.totales.diferencia_paquetes}`}
              </div>
            </div>

            {/* Tarjeta 4: Estado de Cuadre */}
            <div
              style={{
                background: cuadre.cuadre_perfecto ? '#ecfdf5' : '#fffbeb',
                padding: '18px',
                borderRadius: '12px',
                border: cuadre.cuadre_perfecto ? '1px solid #6ee7b7' : '1px solid #fde68a'
              }}
            >
              <div style={{ fontSize: '11px', color: cuadre.cuadre_perfecto ? '#047857' : '#b45309', fontWeight: 800, textTransform: 'uppercase' }}>
                Auditoría Matemática
              </div>
              <div
                style={{
                  fontSize: '15px',
                  fontWeight: 900,
                  color: cuadre.cuadre_perfecto ? '#065f46' : '#92400e',
                  margin: '6px 0 4px 0',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px'
                }}
              >
                {cuadre.cuadre_perfecto ? (
                  <>
                    <CheckCircle2 className="w-5 h-5 text-emerald-600" /> Cuadre Perfecto
                  </>
                ) : (
                  <>
                    <AlertTriangle className="w-5 h-5 text-amber-600" /> Descuadre Detectado
                  </>
                )}
              </div>
              <div style={{ fontSize: '12px', color: cuadre.cuadre_perfecto ? '#047857' : '#b45309' }}>
                {cuadre.mensaje}
              </div>
            </div>
          </div>

          {/* Panel de Telemetría del Motor Híbrido VPS v3 */}
          {telemetria && (
            <div
              style={{
                background: '#f8fafc',
                border: '1px solid #e2e8f0',
                borderRadius: '12px',
                padding: '14px 18px',
                display: 'flex',
                flexDirection: 'column',
                gap: '10px',
              }}
            >
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12.5px', fontWeight: 800, color: '#0f172a' }}>
                  <span>⚙️ Telemetría VPS Híbrido v3</span>
                  <span style={{ color: '#64748b', fontWeight: 600 }}>
                    • {(telemetria.tiempo_ms / 1000).toFixed(1)}s • {telemetria.paginas_totales} pág.
                  </span>
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', fontSize: '11.5px', fontWeight: 800 }}>
                  <span style={{ background: '#dcfce7', color: '#15803d', padding: '3px 10px', borderRadius: '999px' }}>
                    ⚡ OCR Local ($0): {telemetria.paginas_ocr_local}/{telemetria.paginas_totales} ({telemetria.ahorro_ia_pct}% ahorro IA)
                  </span>
                  {telemetria.paginas_rescate_openai > 0 && (
                    <span style={{ background: '#dbeafe', color: '#1d4ed8', padding: '3px 10px', borderRadius: '999px' }}>
                      🤖 Rescate OpenAI: {telemetria.paginas_rescate_openai} pág.
                    </span>
                  )}
                  {telemetria.paginas_rescate_gemini > 0 && (
                    <span style={{ background: '#f3e8ff', color: '#7e22ce', padding: '3px 10px', borderRadius: '999px' }}>
                      ✨ Rescate Gemini: {telemetria.paginas_rescate_gemini} pág.
                    </span>
                  )}
                  {(telemetria.wrs_duplicados?.length || 0) > 0 && (
                    <span style={{ background: '#fee2e2', color: '#b91c1c', padding: '3px 10px', borderRadius: '999px' }}>
                      ⚠️ {telemetria.wrs_duplicados?.length} WR duplicado(s)
                    </span>
                  )}
                </div>
              </div>

              {telemetria.alertas && telemetria.alertas.length > 0 && (
                <div
                  style={{
                    background: '#fffbeb',
                    border: '1px solid #fde68a',
                    borderRadius: '8px',
                    padding: '10px 12px',
                    fontSize: '12px',
                    color: '#92400e',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '4px',
                  }}
                >
                  <strong style={{ fontSize: '11.5px', textTransform: 'uppercase' }}>Alertas & Trazabilidad por Página:</strong>
                  {telemetria.alertas.map((alerta, idx) => (
                    <div key={idx}>• {alerta}</div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Opciones y Barra de Filtros */}
          <div
            style={{
              background: '#ffffff',
              padding: '16px',
              borderRadius: '12px',
              border: '1px solid #e2e8f0',
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '12px'
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flex: 1, minWidth: '260px' }}>
              <div style={{ position: 'relative', width: '100%', maxWidth: '340px' }}>
                <Search className="w-4 h-4 text-slate-400" style={{ position: 'absolute', left: '10px', top: '10px' }} />
                <input
                  type="text"
                  placeholder="Buscar por Guía AMX o WR..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '8px 12px 8px 34px',
                    borderRadius: '8px',
                    border: '1px solid #cbd5e1',
                    fontSize: '13px'
                  }}
                />
              </div>

              <div style={{ display: 'flex', gap: '6px' }}>
                <button
                  type="button"
                  onClick={() => setFilterType('ALL')}
                  style={{
                    padding: '6px 12px',
                    borderRadius: '6px',
                    border: '1px solid #cbd5e1',
                    background: filterType === 'ALL' ? '#0f172a' : '#f8fafc',
                    color: filterType === 'ALL' ? '#ffffff' : '#475569',
                    fontSize: '12px',
                    fontWeight: 700,
                    cursor: 'pointer'
                  }}
                >
                  Todas ({filas.length})
                </button>
                <button
                  type="button"
                  onClick={() => setFilterType('MULTI')}
                  style={{
                    padding: '6px 12px',
                    borderRadius: '6px',
                    border: '1px solid #cbd5e1',
                    background: filterType === 'MULTI' ? '#7c3aed' : '#f8fafc',
                    color: filterType === 'MULTI' ? '#ffffff' : '#475569',
                    fontSize: '12px',
                    fontWeight: 700,
                    cursor: 'pointer'
                  }}
                >
                  Múltiples WRs ({filas.filter((f) => (f.wrs || []).length > 1).length})
                </button>
                <button
                  type="button"
                  onClick={() => setFilterType('EMPTY')}
                  style={{
                    padding: '6px 12px',
                    borderRadius: '6px',
                    border: '1px solid #cbd5e1',
                    background: filterType === 'EMPTY' ? '#dc2626' : '#f8fafc',
                    color: filterType === 'EMPTY' ? '#ffffff' : '#475569',
                    fontSize: '12px',
                    fontWeight: 700,
                    cursor: 'pointer'
                  }}
                >
                  Sin WR ({filas.filter((f) => (f.wrs || []).length === 0).length})
                </button>
                {suspectRowCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setFilterType('SUSPECT')}
                    style={{
                      padding: '6px 12px',
                      borderRadius: '6px',
                      border: '1px solid #fbbf24',
                      background: filterType === 'SUSPECT' ? '#d97706' : '#fffbeb',
                      color: filterType === 'SUSPECT' ? '#ffffff' : '#92400e',
                      fontSize: '12px',
                      fontWeight: 700,
                      cursor: 'pointer'
                    }}
                  >
                    Revisar ({suspectRowCount})
                  </button>
                )}
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
              <button
                type="button"
                onClick={() => {
                  setCuadre(null);
                  setEncabezado(null);
                  setFilas([]);
                  setTelemetria(null);
                  setLiveStats(null);
                  setFile(null);
                  setFilterType('ALL');
                }}
                style={{
                  background: '#f1f5f9',
                  border: '1px solid #cbd5e1',
                  color: '#475569',
                  padding: '6px 12px',
                  borderRadius: '6px',
                  fontSize: '12px',
                  fontWeight: 700,
                  cursor: 'pointer'
                }}
              >
                Cargar Otro Manifiesto
              </button>
            </div>
          </div>

          {/* Tabla de Resultados Extraídos */}
          <div style={{ background: '#ffffff', borderRadius: '12px', border: '1px solid #e2e8f0', overflow: 'hidden' }}>
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '12.5px' }}>
                <thead>
                  <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', color: '#475569', fontWeight: 800 }}>
                    <th style={{ padding: '12px 16px', width: '60px' }}>#</th>
                    <th style={{ padding: '12px 16px' }}>Guía AMX</th>
                    <th style={{ padding: '12px 16px', width: '90px' }}>Bultos</th>
                    <th style={{ padding: '12px 16px' }}>Paquetes WR Asociados</th>
                    <th style={{ padding: '12px 16px' }}>Observación</th>
                    <th style={{ padding: '12px 16px', width: '120px' }}>Estado</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRows.map((row, idx) => {
                    const wrCount = (row.wrs || []).length;
                    return (
                      <tr
                        key={`${row.guia}-${idx}`}
                        style={{
                          borderBottom: '1px solid #f1f5f9',
                          background: wrCount > 1 ? '#faf5ff' : wrCount === 0 ? '#fff1f2' : '#ffffff'
                        }}
                      >
                        <td style={{ padding: '10px 16px', color: '#94a3b8', fontWeight: 700 }}>
                          <div>{idx + 1}</div>
                          {row.pagina && (
                            <div style={{ fontSize: '10px', color: '#64748b', fontWeight: 700 }}>
                              Pág. {row.pagina}
                            </div>
                          )}
                        </td>
                        <td style={{ padding: '10px 16px', fontWeight: 800, fontFamily: 'monospace', color: '#0f172a' }}>
                          {row.guia || <span style={{ color: '#94a3b8', fontWeight: 600 }}>—</span>}
                        </td>
                        <td style={{ padding: '10px 16px' }}>
                          <span
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              width: '24px',
                              height: '24px',
                              borderRadius: '6px',
                              background: wrCount > 1 ? '#f3e8ff' : wrCount === 0 ? '#fee2e2' : '#f1f5f9',
                              color: wrCount > 1 ? '#7e22ce' : wrCount === 0 ? '#b91c1c' : '#475569',
                              fontWeight: 900,
                              fontSize: '12px'
                            }}
                          >
                            {wrCount}
                          </span>
                        </td>
                        <td style={{ padding: '10px 16px' }}>
                          {wrCount > 0 ? (
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                              {row.wrs.map((wr, wIdx) => {
                                const isDup = duplicateWrSet.has(wr);
                                return (
                                  <span
                                    key={wIdx}
                                    title={isDup ? 'WR repetido en el manifiesto' : undefined}
                                    style={{
                                      fontFamily: 'monospace',
                                      fontWeight: 700,
                                      fontSize: '12px',
                                      padding: '2px 8px',
                                      borderRadius: '6px',
                                      background: isDup ? '#fef2f2' : row.dudoso ? '#fffbeb' : '#eff6ff',
                                      color: isDup ? '#b91c1c' : row.dudoso ? '#b45309' : '#1d4ed8',
                                      border: `1px solid ${isDup ? '#fca5a5' : row.dudoso ? '#fcd34d' : '#bfdbfe'}`
                                    }}
                                  >
                                    {wr}{isDup ? ' ⚠️' : ''}
                                  </span>
                                );
                              })}
                            </div>
                          ) : (
                            <span style={{ color: '#dc2626', fontWeight: 700, fontStyle: 'italic' }}>
                              Sin código WR registrado
                            </span>
                          )}
                        </td>
                        <td style={{ padding: '10px 16px', color: '#64748b' }}>
                          {row.observacion || '—'}
                        </td>
                        <td style={{ padding: '10px 16px' }}>
                          {wrCount > 1 ? (
                            <span style={{ color: '#7e22ce', background: '#f3e8ff', padding: '3px 8px', borderRadius: '6px', fontSize: '11px', fontWeight: 800 }}>
                              📦 {wrCount} Bultos
                            </span>
                          ) : wrCount === 1 ? (
                            <span style={{ color: '#15803d', background: '#dcfce7', padding: '3px 8px', borderRadius: '6px', fontSize: '11px', fontWeight: 800 }}>
                              ✓ 1 Bulto
                            </span>
                          ) : (
                            <span style={{ color: '#b91c1c', background: '#fee2e2', padding: '3px 8px', borderRadius: '6px', fontSize: '11px', fontWeight: 800 }}>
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
          </div>
        </>
      )}
    </>
  )}
</div>
  );
}
