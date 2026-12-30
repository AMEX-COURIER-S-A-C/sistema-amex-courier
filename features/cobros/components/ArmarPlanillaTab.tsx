'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Upload,
  FileSpreadsheet,
  Download,
  RefreshCw,
  AlertTriangle,
  CheckCircle2,
  Eraser,
  Search,
  Layers,
  Users,
} from 'lucide-react';
import '../styles/armar-planilla.css';
import { parseInstructivo, type InstructivoParseResult } from '../services/instructivo-parser';
import { exportarPlanillaCobros, type FilaResultadoCobro } from '../services/planilla-exporter';
import {
  createPortalCuentaIndex,
  type PortalCuentaMatch,
  type PortalCuentaRule,
} from '../services/portal-matching';
import {
  buildRecurringHomogeneousGroupClientKeySet,
  buildSimpleClientKeySet,
  classifyMultiWrGroup,
  deduplicateBillingRowsByWr,
  detectDuplicateWrs,
  extractMissingWrCodes,
  formatDuplicateWrNote,
  isGroupedWrRow,
  makeWrOccurrenceKey,
  normalizeClientNameKey,
  resolveEffectiveBillingClientKey,
  updateMultiWrDetail,
  updateSimpleRow,
} from '../services/wr-matching';
import type { FuenteTibOpcion } from '@/app/api/cobros/ultimo-enviado/route';
import type { PortalCuentasApiResponse } from '@/app/api/cobros/portal-cuentas/route';

type Fase = 'idle' | 'cruzando' | 'listo';
type FiltroEstado = 'todos' | 'portal' | 'multi' | 'sin-match' | 'repetidos';

interface ArmarPlanillaTabProps {
  getTarifaCliente?: (clienteNombre: string) => { tarifa: number; personalizada: boolean };
}

export default function ArmarPlanillaTab({ getTarifaCliente }: ArmarPlanillaTabProps = {}) {
  const [fuentes, setFuentes] = useState<FuenteTibOpcion[]>([]);
  const [selectedEnviadoKey, setSelectedEnviadoKey] = useState<string>('');
  const [vpsOnline, setVpsOnline] = useState<boolean | null>(null);
  const [cargandoFuentes, setCargandoFuentes] = useState(true);
  const [portalCuentas, setPortalCuentas] = useState<PortalCuentaRule[]>([]);
  const [portalAvailable, setPortalAvailable] = useState<boolean | null>(null);
  const [portalWarning, setPortalWarning] = useState<string | null>(null);
  const [agruparPorPortal, setAgruparPorPortal] = useState<boolean>(true);
  const [isSyncingTib, setIsSyncingTib] = useState(false);
  const [syncSuccessMsg, setSyncSuccessMsg] = useState<string | null>(null);
  const [instructivo, setInstructivo] = useState<InstructivoParseResult | null>(null);
  const [parseando, setParseando] = useState(false);
  const [fase, setFase] = useState<Fase>('idle');
  const [filas, setFilas] = useState<FilaResultadoCobro[]>([]);
  const [pesoDrafts, setPesoDrafts] = useState<Record<string, string>>({});
  const [descargando, setDescargando] = useState(false);
  const [busqueda, setBusqueda] = useState('');
  const [filtro, setFiltro] = useState<FiltroEstado>('todos');
  const [error, setError] = useState('');
  const [isDragOver, setIsDragOver] = useState(false);

  const handleSyncTibApi = async () => {
    try {
      setIsSyncingTib(true);
      setError('');
      setSyncSuccessMsg(null);
      const res = await fetch('/api/tib/sync-inventario', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ only_cloud_files: true }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Error al sincronizar con la API de TIB.');
      }
      const counts = data.countsBySlot || {};
      const enviadas = counts.sent ?? 0;
      const recibidas = counts.received ?? 0;
      const entregadas = counts.delivered ?? 0;
      setSyncSuccessMsg(
        `TIB actualizado: ${enviadas.toLocaleString()} enviados, ${recibidas.toLocaleString()} recibidos, ${entregadas.toLocaleString()} entregados.`
      );
      await cargarFuentes();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Error al conectar con la API de TIB.');
    } finally {
      setIsSyncingTib(false);
    }
  };

  const cargarFuentes = useCallback(async () => {
    try {
      setCargandoFuentes(true);
      const [tibResult, portalResult] = await Promise.allSettled([
        fetch('/api/cobros/ultimo-enviado').then((r) => r.json()),
        fetch('/api/cobros/portal-cuentas').then((r) => r.json() as Promise<PortalCuentasApiResponse>),
      ]);

      if (portalResult.status === 'fulfilled' && portalResult.value) {
        const pData = portalResult.value;
        if (pData.available && Array.isArray(pData.cuentas)) {
          setPortalCuentas(pData.cuentas);
          setPortalAvailable(true);
          setPortalWarning(null);
        } else {
          setPortalCuentas([]);
          setPortalAvailable(false);
          setPortalWarning(pData.warning || 'Portal de Clientes no disponible.');
        }
      } else {
        setPortalCuentas([]);
        setPortalAvailable(false);
        setPortalWarning('No se pudo conectar al Portal de Clientes.');
      }

      if (tibResult.status === 'rejected') {
        throw tibResult.reason;
      }

      const res = tibResult.value;
      if (res.error) throw new Error(res.error);
      const list: FuenteTibOpcion[] = res.fuentes_disponibles || [];
      setFuentes(list);
      setVpsOnline(Boolean(res.vps_online));
      setSelectedEnviadoKey((prev) => {
        if (prev && list.some((item) => item.enviado_key === prev)) return prev;
        return list[0]?.enviado_key || '';
      });
    } catch (err) {
      setVpsOnline(false);
      setError(err instanceof Error ? err.message : 'No se pudo leer las fuentes TIB disponibles.');
    } finally {
      setCargandoFuentes(false);
    }
  }, []);

  useEffect(() => {
    void cargarFuentes();
  }, [cargarFuentes]);

  const procesarArchivo = async (file: File | undefined | null) => {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.xlsx')) {
      setError(`"${file.name}" no es un archivo .xlsx válido.`);
      return;
    }
    try {
      setError('');
      setParseando(true);
      const buffer = await file.arrayBuffer();
      const parsed = await parseInstructivo(buffer, file.name);
      setInstructivo(parsed);
      setFase('idle');
      setFilas([]);
      setPesoDrafts({});
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo procesar el instructivo.');
    } finally {
      setParseando(false);
    }
  };

  const cruzar = async () => {
    if (!instructivo || instructivo.filas.length === 0) {
      setError('Sube primero el instructivo de embarque.');
      return;
    }
    if (!selectedEnviadoKey) {
      setError('No hay una fuente TIB activa (VPS ni respaldo R2). Usa "Sincronizar TIB Hoy" o "Actualizar".');
      return;
    }
    try {
      setError('');
      setFase('cruzando');
      const res = await fetch('/api/cobros/cruzar-planilla', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          filas: instructivo.filas,
          enviado_key: selectedEnviadoKey,
        }),
      }).then((r) => r.json());

      if (res.error) throw new Error(res.error);

      const instructivoByRow = new Map(instructivo.filas.map((f) => [f.filaOriginal, f]));
      const ordenadas: FilaResultadoCobro[] = (res.filas || [])
        .map((row: FilaResultadoCobro) => {
          const orig = instructivoByRow.get(row.filaOriginal);
          if (!orig || (row.wrsNormalizados && row.wrsNormalizados.length > 0)) {
            return row;
          }
          return {
            ...row,
            ...(orig.wrOriginal && !row.wrOriginal ? { wrOriginal: orig.wrOriginal } : {}),
            ...(orig.wrsNormalizados ? { wrsNormalizados: orig.wrsNormalizados } : {}),
          };
        })
        .sort(
          (a: FilaResultadoCobro, b: FilaResultadoCobro) =>
            (a.cliente || 'ZZZ').localeCompare(b.cliente || 'ZZZ', 'es') || a.wr.localeCompare(b.wr)
        );

      setFilas(ordenadas);
      setPesoDrafts({});
      setFase('listo');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al cruzar el instructivo.');
      setFase('idle');
    }
  };

  const actualizarFila = (filaOriginal: number, wr: string, patch: Partial<FilaResultadoCobro>) => {
    setFilas((prev) =>
      prev.map((f) => (f.filaOriginal === filaOriginal && f.wr === wr ? updateSimpleRow(f, patch) : f))
    );
  };

  const actualizarDetalleGrupo = (
    filaOriginal: number,
    wrGrupo: string,
    detalleIndex: number,
    patch: { cliente?: string; peso?: number | null; tracking?: string }
  ) => {
    setFilas((prev) =>
      prev.map((f) =>
        f.filaOriginal === filaOriginal && f.wr === wrGrupo
          ? updateMultiWrDetail(f, detalleIndex, patch)
          : f
      )
    );
  };

  const portalIndex = useMemo(() => createPortalCuentaIndex(portalCuentas), [portalCuentas]);

  const portalActivo = agruparPorPortal && portalIndex.totalCuentas > 0;

  const resolveBillingName = useMemo(
    () => (portalActivo ? (tibName: string) => portalIndex.resolve(tibName)?.nombreCuenta || null : undefined),
    [portalActivo, portalIndex]
  );

  const descargar = async () => {
    try {
      setError('');
      setDescargando(true);
      const base = (instructivo?.fileName || 'embarque').replace(/\.xlsx$/i, '');
      await exportarPlanillaCobros(filas, `PLANILLA COBROS ${base}.xlsx`, {
        getTarifaCliente,
        fechaReferencia: instructivo?.fileName,
        resolveCuentaPortal: portalIndex.totalCuentas > 0 ? portalIndex.resolve : undefined,
        agruparPorCuentaPortal: agruparPorPortal,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo generar la planilla Excel.');
    } finally {
      setDescargando(false);
    }
  };

  const limpiar = () => {
    setInstructivo(null);
    setFilas([]);
    setPesoDrafts({});
    setFase('idle');
    setBusqueda('');
    setFiltro('todos');
    setError('');
  };

  const sinMatch = useMemo(() => extractMissingWrCodes(filas), [filas]);

  const simplesClientKeys = useMemo(
    () => buildSimpleClientKeySet(filas.filter((f) => !isGroupedWrRow(f)), resolveBillingName),
    [filas, resolveBillingName]
  );

  const recurringGroupClientKeys = useMemo(
    () => buildRecurringHomogeneousGroupClientKeySet(filas.filter((f) => isGroupedWrRow(f)), resolveBillingName),
    [filas, resolveBillingName]
  );

  const isPortalMatchFn = useMemo(
    () => (portalActivo ? (tibName: string) => Boolean(portalIndex.resolve(tibName)) : undefined),
    [portalActivo, portalIndex]
  );

  const multiWrClassifyOptions = useMemo(
    () => ({
      recurringGroupClientKeys,
      isPortalMatch: isPortalMatchFn,
    }),
    [recurringGroupClientKeys, isPortalMatchFn]
  );

  const instructivoDuplicates = useMemo(
    () => (instructivo ? detectDuplicateWrs(instructivo.filas) : null),
    [instructivo]
  );

  const cruceDuplicates = useMemo(() => detectDuplicateWrs(filas), [filas]);

  const billingDedup = useMemo(() => {
    const simples = filas.filter((f) => !isGroupedWrRow(f));
    const grupos = filas.filter((f) => isGroupedWrRow(f));

    const simplesParaCobros: FilaResultadoCobro[] = simples.map((f) => {
      const consignatarioTib = normalizeClientNameKey(f.consignatarioTib || f.cliente) || 'SIN NOMBRE';
      const cuentaEfectiva =
        resolveEffectiveBillingClientKey(consignatarioTib, resolveBillingName) || consignatarioTib;
      return {
        ...f,
        cliente: cuentaEfectiva,
        consignatarioTib,
      };
    });

    const promovidas: FilaResultadoCobro[] = [];
    for (const g of grupos) {
      const cls = classifyMultiWrGroup(g, simplesClientKeys, resolveBillingName, multiWrClassifyOptions);
      if (cls.status === 'full-match' && cls.combinedBillingRow) {
        promovidas.push(cls.combinedBillingRow);
      } else if (cls.status === 'partial-match' && cls.extractedBillingRows.length > 0) {
        promovidas.push(...cls.extractedBillingRows);
      }
    }

    return deduplicateBillingRowsByWr([...simplesParaCobros, ...promovidas]);
  }, [filas, simplesClientKeys, resolveBillingName, multiWrClassifyOptions]);

  const getRowPortalMatches = useCallback(
    (f: FilaResultadoCobro): PortalCuentaMatch[] => {
      if (portalIndex.totalCuentas === 0) return [];
      if (isGroupedWrRow(f)) {
        const list = Array.isArray(f.detalles) && f.detalles.length > 0 ? f.detalles : [];
        return list
          .map((d) => portalIndex.resolve(d.cliente))
          .filter((m): m is PortalCuentaMatch => Boolean(m));
      }
      const single = portalIndex.resolve(f.cliente);
      return single ? [single] : [];
    },
    [portalIndex]
  );

  const stats = useMemo(() => {
    const ok = filas.filter((f) => f.encontrado);
    const clientes = new Set<string>();
    for (const f of ok) {
      if (isGroupedWrRow(f) && Array.isArray(f.detalles) && f.detalles.length > 0) {
        for (const d of f.detalles) {
          const eff = resolveEffectiveBillingClientKey(d.cliente, resolveBillingName) || 'SIN CLIENTE';
          clientes.add(eff);
        }
      } else {
        const eff = resolveEffectiveBillingClientKey(f.cliente, resolveBillingName) || 'SIN CLIENTE';
        clientes.add(eff);
      }
    }
    const pesoAcumulado = ok.reduce((s, f) => s + (f.pesoTotal || 0), 0);
    const grupos = filas.filter((f) => isGroupedWrRow(f));
    const multiCount = grupos.length;
    let gruposMovidosCompletos = 0;
    let gruposParciales = 0;
    for (const g of grupos) {
      const cls = classifyMultiWrGroup(g, simplesClientKeys, resolveBillingName, multiWrClassifyOptions);
      if (cls.status === 'full-match') gruposMovidosCompletos++;
      else if (cls.status === 'partial-match') gruposParciales++;
    }
    const totalWrs = filas.reduce((s, f) => s + (f.totalWrsFila || 1), 0);
    const conPortal = filas.filter((f) => getRowPortalMatches(f).length > 0).length;
    const repetidosCount = filas.filter((f) => cruceDuplicates.affectedFilasOriginales.has(f.filaOriginal)).length;

    return {
      totalFilas: filas.length,
      totalWrs,
      conMatch: ok.length,
      conPortal,
      multiCount,
      gruposMovidosCompletos,
      gruposParciales,
      repetidosCount,
      clientes: clientes.size,
      peso: Math.round(pesoAcumulado * 100) / 100,
    };
  }, [filas, simplesClientKeys, resolveBillingName, multiWrClassifyOptions, getRowPortalMatches, cruceDuplicates]);

  const filasFiltradas = useMemo(() => {
    return filas.filter((f) => {
      if (filtro === 'portal' && getRowPortalMatches(f).length === 0) return false;
      if (filtro === 'multi' && !f.esMultiWr) return false;
      if (filtro === 'sin-match' && f.encontrado) return false;
      if (filtro === 'repetidos' && !cruceDuplicates.affectedFilasOriginales.has(f.filaOriginal)) return false;

      if (!busqueda) return true;
      const q = busqueda.toLowerCase().trim();
      const portalNames = getRowPortalMatches(f).map((m) => m.nombreCuenta.toLowerCase());
      const detalleMatch =
        Array.isArray(f.detalles) &&
        f.detalles.some(
          (d) =>
            d.wr.toLowerCase().includes(q) ||
            d.cliente.toLowerCase().includes(q) ||
            d.tracking.toLowerCase().includes(q)
        );

      return (
        f.wr.toLowerCase().includes(q) ||
        f.cliente.toLowerCase().includes(q) ||
        f.tracking.toLowerCase().includes(q) ||
        f.observaciones.toLowerCase().includes(q) ||
        portalNames.some((name) => name.includes(q)) ||
        detalleMatch
      );
    });
  }, [filas, filtro, busqueda, getRowPortalMatches, cruceDuplicates]);

  const inputCell: React.CSSProperties = {
    width: '100%',
    border: '1px solid var(--amex-border-strong, #cbd5e1)',
    borderRadius: '6px',
    padding: '6px 8px',
    fontSize: '12.5px',
    boxSizing: 'border-box',
    background: 'var(--amex-surface, #ffffff)',
  };

  const tibDateMatch = fuentes[0]?.nombre?.match(/(\d{4}-\d{2}-\d{2})/);
  const tibDateLabel = tibDateMatch
    ? `${tibDateMatch[1].slice(8, 10)}/${tibDateMatch[1].slice(5, 7)}`
    : '';

  const tibStatusDotClass = cargandoFuentes
    ? ''
    : vpsOnline && fuentes.length > 0
      ? 'ap-status-dot--ok'
      : fuentes.length > 0
        ? 'ap-status-dot--amber'
        : 'ap-status-dot--danger';

  const tibStatusText = cargandoFuentes
    ? 'Consultando TIB…'
    : vpsOnline && fuentes.length > 0
      ? `TIB actualizado${tibDateLabel ? ` · ${tibDateLabel}` : ''}`
      : fuentes.length > 0
        ? `TIB · respaldo nube${tibDateLabel ? ` (${tibDateLabel})` : ''}`
        : 'TIB sin conexión';

  const handleDrop = (e: React.DragEvent<HTMLLabelElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void procesarArchivo(file);
  };

  return (
    <div className="ap-wrap">
      {/* Barra compacta de 1 línea: estado TIB + Agrupar por Portal + Sincronizar */}
      <div className="ap-status-bar">
        <div className="ap-status-bar__left">
          <span className="ap-status-indicator">
            <span className={`ap-status-dot ${tibStatusDotClass}`} aria-hidden="true" />
            <span>{tibStatusText}</span>
          </span>
          {!cargandoFuentes && portalAvailable === false && (
            <span
              className="amex-status-tag amex-status-tag--amber"
              title={portalWarning || 'Portal de Clientes no disponible'}
            >
              Sin Portal (solo nombres TIB)
            </span>
          )}
        </div>

        <div className="ap-status-bar__right">
          <label
            className={`ap-toggle ${portalActivo ? 'is-active' : ''} ${portalIndex.totalCuentas === 0 ? 'is-disabled' : ''}`}
            title="Agrupa las hojas de cobro por el nombre de cuenta del Portal, manteniendo el consignatario TIB en su columna."
          >
            <input
              type="checkbox"
              checked={agruparPorPortal}
              disabled={portalIndex.totalCuentas === 0}
              onChange={(e) => setAgruparPorPortal(e.target.checked)}
            />
            <span>Agrupar por Portal</span>
          </label>

          <button
            type="button"
            onClick={handleSyncTibApi}
            disabled={isSyncingTib}
            className="amex-btn amex-btn--primary"
            title="Actualizar base TIB con los últimos envíos"
          >
            <RefreshCw size={14} strokeWidth={1.85} className={isSyncingTib ? 'animate-spin' : ''} />
            <span>{isSyncingTib ? 'Sincronizando…' : 'Sincronizar TIB'}</span>
          </button>

          <button
            type="button"
            onClick={() => void cargarFuentes()}
            className="amex-btn amex-btn--icon"
            title="Refrescar estado"
            aria-label="Refrescar estado"
          >
            <RefreshCw size={14} strokeWidth={1.75} />
          </button>
        </div>
      </div>

      {syncSuccessMsg && (
        <div className="ap-alert ap-alert--ok">
          <div className="ap-alert__row">
            <CheckCircle2 size={15} strokeWidth={1.9} />
            <span>{syncSuccessMsg}</span>
          </div>
        </div>
      )}

      {error && (
        <div className="ap-alert ap-alert--danger">
          <div className="ap-alert__row">
            <AlertTriangle size={15} strokeWidth={1.9} />
            <span>{error}</span>
          </div>
        </div>
      )}

      {/* Carga de Instructivo (.xlsx) + acción horizontal directa */}
      <div className="ap-upload-card">
        {!instructivo ? (
          <label
            className={`ap-dropzone ${isDragOver ? 'is-dragover' : ''}`}
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragOver(true);
            }}
            onDragLeave={() => setIsDragOver(false)}
            onDrop={handleDrop}
          >
            <span className="ap-dropzone__icon" aria-hidden="true">
              <Upload size={18} strokeWidth={1.8} />
            </span>
            <span className="ap-dropzone__title">
              {parseando ? 'Leyendo archivo…' : 'Arrastra tu Instructivo de Embarque (.xlsx) o haz clic para elegirlo'}
            </span>
            <span className="ap-dropzone__hint">
              Los WRs agrupados (ej. WR0001-WR0002) se mantienen en su fila original
            </span>
            <input
              type="file"
              accept=".xlsx"
              style={{ display: 'none' }}
              onChange={(e) => void procesarArchivo(e.target.files?.[0])}
            />
          </label>
        ) : (
          <div className="ap-file-bar">
            <div className="ap-file-bar__info">
              <span className="ap-file-bar__icon" aria-hidden="true">
                <FileSpreadsheet size={18} strokeWidth={1.8} />
              </span>
              <div className="ap-file-bar__meta">
                <span className="ap-file-bar__name" title={instructivo.fileName}>
                  {instructivo.fileName}
                </span>
                <div className="ap-file-bar__stats">
                  <span className="amex-status-tag amex-mono">
                    {instructivo.totalFilas} filas
                  </span>
                  <span className="amex-status-tag amex-status-tag--info amex-mono">
                    {instructivo.totalWrsIndividuales} WRs
                  </span>
                  {instructivo.celdasMultiWR > 0 && (
                    <span className="amex-status-tag amex-status-tag--amber">
                      <Layers size={11} strokeWidth={1.8} />
                      {instructivo.celdasMultiWR} multi-WR
                    </span>
                  )}
                  {instructivoDuplicates && instructivoDuplicates.totalWrsUnicosRepetidos > 0 && (
                    <span className="amex-status-tag amex-status-tag--danger">
                      {instructivoDuplicates.totalWrsUnicosRepetidos} repetido{instructivoDuplicates.totalWrsUnicosRepetidos === 1 ? '' : 's'}
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="ap-file-bar__actions">
              <label className="amex-btn" style={{ cursor: 'pointer' }}>
                <Upload size={13} strokeWidth={1.8} />
                <span>Cambiar</span>
                <input
                  type="file"
                  accept=".xlsx"
                  style={{ display: 'none' }}
                  onChange={(e) => void procesarArchivo(e.target.files?.[0])}
                />
              </label>

              <button
                type="button"
                onClick={limpiar}
                className="amex-btn amex-btn--ghost"
              >
                <Eraser size={14} strokeWidth={1.75} />
                <span>Limpiar</span>
              </button>

              <button
                type="button"
                onClick={() => void cruzar()}
                disabled={fase === 'cruzando'}
                className="amex-btn amex-btn--primary"
              >
                {fase === 'cruzando' ? (
                  <>
                    <RefreshCw size={14} strokeWidth={1.9} className="animate-spin" />
                    <span>Cruzando…</span>
                  </>
                ) : (
                  <span>Cruzar con TIB</span>
                )}
              </button>
            </div>
          </div>
        )}

        {instructivo && instructivoDuplicates && instructivoDuplicates.totalWrsUnicosRepetidos > 0 && (
          <div className="ap-alert ap-alert--purple">
            <div className="ap-alert__row">
              <AlertTriangle size={14} strokeWidth={1.9} />
              <span>
                {instructivoDuplicates.totalWrsUnicosRepetidos} WR{instructivoDuplicates.totalWrsUnicosRepetidos === 1 ? '' : 's'} repetido{instructivoDuplicates.totalWrsUnicosRepetidos === 1 ? '' : 's'} ({instructivoDuplicates.totalOcurrenciasExtra} extra). En cobros solo pasa la 1ª ocurrencia elegible.
              </span>
            </div>
            <div className="ap-code-chips">
              {instructivoDuplicates.grupos.map((g) => (
                <span key={g.wr} className="ap-code-chip">
                  {g.wr} ({g.totalOcurrencias}x ·{' '}
                  {g.soloIntraCelda
                    ? `fila ${g.filasOriginales[0]}`
                    : `filas ${g.filasOriginales.join(', ')}`}
                  )
                </span>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Alerta de WRs sin match */}
      {fase === 'listo' && sinMatch.length > 0 && (
        <div className="ap-alert ap-alert--amber">
          <div className="ap-alert__row">
            <AlertTriangle size={14} strokeWidth={1.9} />
            <span>
              {sinMatch.length} {sinMatch.length === 1 ? 'WR sin coincidencia' : 'WRs sin coincidencia'} en TIB (editable en la tabla):
            </span>
          </div>
          <div className="ap-code-chips">
            {sinMatch.map((code) => (
              <span key={code} className="ap-code-chip">
                {code}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Alerta de WRs repetidos tras el cruce */}
      {fase === 'listo' && cruceDuplicates.totalWrsUnicosRepetidos > 0 && (
        <div className="ap-alert ap-alert--purple">
          <div className="ap-alert__row">
            <AlertTriangle size={14} strokeWidth={1.9} />
            <span>
              {cruceDuplicates.totalWrsUnicosRepetidos} WR{cruceDuplicates.totalWrsUnicosRepetidos === 1 ? '' : 's'} repetido{cruceDuplicates.totalWrsUnicosRepetidos === 1 ? '' : 's'} · {billingDedup.omittedWrCount} ocurrencia{billingDedup.omittedWrCount === 1 ? '' : 's'} omitida{billingDedup.omittedWrCount === 1 ? '' : 's'} en hojas de Cobro:
            </span>
          </div>
          <div className="ap-code-chips">
            {cruceDuplicates.grupos.map((g) => (
              <span key={g.wr} className="ap-code-chip">
                {g.wr} · {g.totalOcurrencias}x ·{' '}
                {g.soloIntraCelda
                  ? `fila ${g.filasOriginales[0]}`
                  : `filas ${g.filasOriginales.join(', ')}`}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Resultados, filtros y descarga */}
      {fase === 'listo' && filas.length > 0 && (
        <div className="ap-results-card">
          <div className="ap-results-head">
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <h2 className="ap-results-title">Resultado del cruce</h2>
              {stats.multiCount > 0 && (
                <span className="amex-status-tag amex-status-tag--amber">
                  {stats.multiCount} multi-WR
                  {stats.gruposMovidosCompletos > 0 ? ` · ${stats.gruposMovidosCompletos} a cobro` : ''}
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={() => void descargar()}
              disabled={descargando}
              className="amex-btn amex-btn--primary"
              title="Genera el Excel con 3 hojas: Cruce Planilla, COBRO DD.MM y COBRO CONSOLIDADO"
            >
              <Download size={14} strokeWidth={1.85} />
              <span>{descargando ? 'Generando Excel…' : 'Descargar Excel'}</span>
            </button>
          </div>

          <div className="ap-kpi-strip" aria-label="Resumen de la planilla">
            <div className="ap-kpi-cell">
              <span className="ap-kpi-label">Filas</span>
              <span className="ap-kpi-value">{stats.totalFilas}</span>
            </div>
            <div className="ap-kpi-cell">
              <span className="ap-kpi-label">WRs totales</span>
              <span className="ap-kpi-value">{stats.totalWrs}</span>
            </div>
            <div className="ap-kpi-cell">
              <span className="ap-kpi-label">Clientes</span>
              <span className="ap-kpi-value">{stats.clientes}</span>
            </div>
            <div className="ap-kpi-cell">
              <span className="ap-kpi-label">Peso total</span>
              <span className="ap-kpi-value">{stats.peso} kg</span>
            </div>
          </div>

          {/* Barra de herramientas: Búsqueda y Filtros */}
          <div className="ap-toolbar">
            <div className="ap-search-wrap">
              <Search size={14} strokeWidth={1.8} className="ap-search-icon" aria-hidden="true" />
              <input
                type="text"
                placeholder="Buscar cuenta, consignatario, WR o tracking…"
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
                className="ap-search-input"
              />
            </div>

            <div className="amex-segmented" role="tablist" aria-label="Filtrar resultados" style={{ flexWrap: 'wrap' }}>
              {(
                [
                  { key: 'todos', label: `Todos (${filas.length})` },
                  { key: 'portal', label: `Portal (${stats.conPortal})` },
                  { key: 'multi', label: `Multi-WR (${stats.multiCount})` },
                  { key: 'sin-match', label: `Sin match (${Math.max(0, stats.totalFilas - stats.conMatch)})` },
                  { key: 'repetidos', label: `Repetidos (${stats.repetidosCount})` },
                ] as Array<{ key: FiltroEstado; label: string }>
              ).map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={filtro === tab.key}
                  onClick={() => setFiltro(tab.key)}
                  className={`amex-segmented-btn ${filtro === tab.key ? 'is-active' : ''}`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {/* Tabla de Resultados */}
          <div className="ap-table-wrap">
            <table className="ap-table">
              <thead>
                <tr>
                  <th style={{ width: '44px', textAlign: 'center' }}>#</th>
                  <th style={{ minWidth: '180px' }}>Cuenta Portal</th>
                  <th style={{ minWidth: '215px' }}>Consignatario TIB</th>
                  <th style={{ minWidth: '130px' }}>Peso (kg)</th>
                  <th style={{ minWidth: '200px' }}>WR</th>
                  <th style={{ minWidth: '210px' }}>Tracking USA</th>
                  <th style={{ minWidth: '100px', textAlign: 'center' }}>Tarifa ($/kg)</th>
                  <th style={{ minWidth: '100px', textAlign: 'right' }}>Precio $</th>
                  <th style={{ width: '100px' }}>Tipo</th>
                  <th style={{ minWidth: '140px' }}>Casillero / Obs</th>
                </tr>
              </thead>
              <tbody>
                {filasFiltradas.length === 0 ? (
                  <tr>
                    <td colSpan={10} style={{ textAlign: 'center', padding: '24px', color: 'var(--amex-ink-faint, #94a3b8)' }}>
                      No hay registros que coincidan con el filtro aplicado.
                    </td>
                  </tr>
                ) : (
                  filasFiltradas.map((f, idx) => {
                    const rowPortalMatch = portalIndex.totalCuentas > 0 ? portalIndex.resolve(f.cliente) : null;
                    const effectiveClientName =
                      portalActivo && rowPortalMatch ? rowPortalMatch.nombreCuenta : f.cliente;
                    const tarifaInfo = getTarifaCliente ? getTarifaCliente(effectiveClientName) : null;
                    const tieneTarifa = Boolean(tarifaInfo && tarifaInfo.personalizada && tarifaInfo.tarifa > 0);
                    const tarifaVal = tieneTarifa ? tarifaInfo!.tarifa : null;
                    const pesoNum = typeof f.pesoTotal === 'number' && f.pesoTotal > 0
                      ? f.pesoTotal
                      : (parseFloat(f.pesoFormateado || '0') || 0);
                    const precioCalculado = tieneTarifa && pesoNum > 0
                      ? Math.round(pesoNum * tarifaVal! * 100) / 100
                      : null;

                    const renderPortalBadge = (match: PortalCuentaMatch | null) => {
                      if (!match) {
                        return (
                          <span style={{ color: 'var(--amex-ink-faint, #94a3b8)', fontSize: '11px' }} title="Sin coincidencia en clientes_portal (se agrupa por Consignatario TIB)">
                            —
                          </span>
                        );
                      }
                      const ruleHint =
                        match.matchType === 'exacto'
                          ? `Alias exacto: ${match.matchedRule}`
                          : `Sigla agencia: ${match.matchedRule}`;
                      const conflictHint = match.conflictoCon?.length
                        ? ` · ⚠ Conflicto con: ${match.conflictoCon.join(', ')}`
                        : '';
                      return (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', alignItems: 'flex-start' }}>
                          <span
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px',
                              padding: '2px 7px',
                              borderRadius: '6px',
                              fontSize: '11px',
                              fontWeight: 800,
                              background: portalActivo ? 'var(--amex-amber-bg, #fff7ed)' : 'var(--amex-surface-subtle, #f1f5f9)',
                              color: portalActivo ? '#c2410c' : 'var(--amex-ink-muted, #64748b)',
                              border: portalActivo ? '1px solid var(--amex-amber-border, #fed7aa)' : '1px solid var(--amex-border-strong, #cbd5e1)',
                              textDecoration: portalActivo ? 'none' : 'line-through',
                              maxWidth: '100%',
                            }}
                            title={`${match.nombreCuenta} (${ruleHint})${conflictHint}${portalActivo ? '' : ' — Agrupación por Portal desactivada'}`}
                          >
                            <Users style={{ width: '11px', height: '11px', flexShrink: 0 }} />
                            <span>{match.nombreCuenta}</span>
                          </span>
                          <span style={{ fontSize: '10px', color: match.conflictoCon?.length ? 'var(--amex-amber, #b45309)' : 'var(--amex-ink-muted, #64748b)', fontWeight: 600 }}>
                            {match.matchType === 'exacto' ? 'Exacto' : `Grupo: ${match.matchedRule}`}
                            {match.conflictoCon?.length ? ' · ⚠ Compartida' : ''}
                          </span>
                        </div>
                      );
                    };

                    // Si es una fila con múltiples WRs agrupados, renderizar el recuadro visual completo según su estado frente a WRs simples
                    if (isGroupedWrRow(f)) {
                      const cls = classifyMultiWrGroup(f, simplesClientKeys, resolveBillingName, multiWrClassifyOptions);
                      const detallesList = cls.detalles;
                      const cantPaquetes = detallesList.length;
                      const groupDupCount = detallesList.filter((d, i) =>
                        cruceDuplicates.byOccurrenceKey.has(makeWrOccurrenceKey(f.filaOriginal, d.origDetalleIndex ?? i))
                      ).length;
                      const fullMatchUiStatus =
                        cls.promotionReason === 'portal-account'
                          ? '✓ Pasado a Cobro · Cuenta Portal (1 fila combinada)'
                          : cls.promotionReason === 'multi-group'
                            ? '✓ Pasado a Cobro · 2+ WRs mismo cliente (1 fila combinada)'
                            : '✓ Pasado completo a Cobro (1 fila combinada)';
                      const fullMatchUiFooter =
                        cls.promotionReason === 'portal-account'
                          ? 'Todos los paquetes pertenecen a la misma Cuenta activa del Portal: pasan agrupados en 1 fila a COBRO DD.MM y COBRO CONSOLIDADO.'
                          : cls.promotionReason === 'multi-group'
                            ? 'Todos los paquetes pertenecen al mismo cliente con 2 o más WRs en Multi-WR: pasan agrupados en 1 fila a COBRO DD.MM y COBRO CONSOLIDADO.'
                            : 'Todos los paquetes pertenecen al mismo cliente con WR simple: pasan agrupados en 1 fila a COBRO DD.MM y COBRO CONSOLIDADO.';
                      const groupUiPalette =
                        cls.status === 'full-match'
                          ? {
                              borderColor: 'var(--amex-ok-border)',
                              headerBg: 'var(--amex-ok-bg)',
                              badgeBg: 'var(--amex-ok)',
                              titleColor: 'var(--amex-ok)',
                              pillBg: 'var(--amex-surface)',
                              pillText: 'var(--amex-ok)',
                              pillBorder: 'var(--amex-ok-border)',
                              statusLabel: fullMatchUiStatus,
                              statusColor: 'var(--amex-ok)',
                              footerNote: fullMatchUiFooter,
                            }
                          : cls.status === 'partial-match'
                            ? {
                                borderColor: 'var(--amex-amber-border)',
                                headerBg: 'var(--amex-amber-bg)',
                                badgeBg: 'var(--amex-amber)',
                                titleColor: 'var(--amex-amber)',
                                pillBg: 'var(--amex-surface)',
                                pillText: 'var(--amex-amber)',
                                pillBorder: 'var(--amex-amber-border)',
                                statusLabel: `Parcial: ${cls.matchedCount} a Cobro · ${cls.pendingCount} pendiente(s)`,
                                statusColor: 'var(--amex-amber)',
                                footerNote:
                                  'En verde: WRs que pasan a Cobro. En rojo: WRs pendientes sin WR simple.',
                              }
                            : {
                                borderColor: 'var(--amex-amber-border)',
                                headerBg: 'var(--amex-amber-bg)',
                                badgeBg: 'var(--amex-amber)',
                                titleColor: 'var(--amex-amber)',
                                pillBg: 'var(--amex-surface)',
                                pillText: 'var(--amex-amber)',
                                pillBorder: 'var(--amex-amber-border)',
                                statusLabel: f.encontrado
                                  ? 'Solo en Cruce Planilla'
                                  : 'Verificación parcial',
                                statusColor: 'var(--amex-amber)',
                                footerNote:
                                  'Guías cruzadas individualmente. Quedan solo en Cruce Planilla por no coincidir con ningún WR simple.',
                              };

                      return (
                        <React.Fragment key={`${f.filaOriginal ?? idx}-${f.wr}`}>
                          {/* Fila 1: Encabezado del Recuadro de Grupo */}
                          <tr
                            style={{
                              background: groupUiPalette.headerBg,
                              borderTop: `2px solid ${groupUiPalette.borderColor}`,
                              borderLeft: `2px solid ${groupUiPalette.borderColor}`,
                              borderRight: `2px solid ${groupUiPalette.borderColor}`,
                            }}
                          >
                            <td colSpan={10} style={{ padding: '8px 12px' }}>
                              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                  <span
                                    style={{
                                      background: groupUiPalette.badgeBg,
                                      color: '#ffffff',
                                      padding: '2px 8px',
                                      borderRadius: '6px',
                                      fontSize: '11px',
                                      fontWeight: 800,
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      gap: '4px',
                                    }}
                                  >
                                    <Layers style={{ width: '12px', height: '12px' }} />
                                    GRUPO — FILA INSTRUCTIVO {f.filaOriginal ?? (idx + 1)}
                                  </span>
                                  <span style={{ fontSize: '12px', fontWeight: 700, color: groupUiPalette.titleColor, fontFamily: 'monospace' }}>
                                    Celda Original: {f.wr}
                                  </span>
                                  <span
                                    style={{
                                      background: groupUiPalette.pillBg,
                                      color: groupUiPalette.pillText,
                                      border: `1px solid ${groupUiPalette.pillBorder}`,
                                      borderRadius: '12px',
                                      padding: '1px 8px',
                                      fontSize: '11px',
                                      fontWeight: 700,
                                    }}
                                  >
                                    {cantPaquetes} paquetes agrupados
                                  </span>
                                  {groupDupCount > 0 && (
                                    <span
                                      style={{
                                        background: 'var(--amex-purple-bg, #f3e8ff)',
                                        color: 'var(--amex-purple, #6b21a8)',
                                        border: '1px solid #c4b5fd',
                                        borderRadius: '12px',
                                        padding: '1px 8px',
                                        fontSize: '11px',
                                        fontWeight: 800,
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: '4px',
                                      }}
                                    >
                                      <AlertTriangle style={{ width: '11px', height: '11px' }} />
                                      {groupDupCount} {groupDupCount === 1 ? 'WR repetido' : 'WRs repetidos'}
                                    </span>
                                  )}
                                </div>
                                <div>
                                  <span style={{ fontSize: '11.5px', color: groupUiPalette.statusColor, fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                                    {cls.status === 'full-match' ? (
                                      <CheckCircle2 style={{ width: '13px', height: '13px' }} />
                                    ) : (
                                      <AlertTriangle style={{ width: '13px', height: '13px' }} />
                                    )}{' '}
                                    {groupUiPalette.statusLabel}
                                  </span>
                                </div>
                              </div>
                            </td>
                          </tr>

                          {/* Filas Hijas: Desglose individual editable de cada WR */}
                          {detallesList.map((d, dIdx) => {
                            const dPortalMatch = portalIndex.totalCuentas > 0 ? portalIndex.resolve(d.cliente) : null;
                            const dEffectiveClient =
                              portalActivo && dPortalMatch ? dPortalMatch.nombreCuenta : d.cliente;
                            const dTarifaInfo = getTarifaCliente ? getTarifaCliente(dEffectiveClient) : null;
                            const dTieneTarifa = Boolean(dTarifaInfo && dTarifaInfo.personalizada && dTarifaInfo.tarifa > 0);
                            const dTarifaVal = dTieneTarifa ? dTarifaInfo!.tarifa : null;
                            const dPesoNum = typeof d.peso === 'number' && d.peso > 0 ? d.peso : null;
                            const dPrecio = dTieneTarifa && dPesoNum !== null ? Math.round(dPesoNum * dTarifaVal! * 100) / 100 : null;
                            const draftKey = `${f.filaOriginal ?? idx}-${f.wr}-${d.wr}-${dIdx}`;
                            const pesoInputVal =
                              pesoDrafts[draftKey] !== undefined
                                ? pesoDrafts[draftKey]
                                : dPesoNum !== null
                                  ? dPesoNum.toFixed(2)
                                  : '';
                            const trackingInputVal = d.tracking === '-' ? '' : (d.tracking || '');

                            const childOccKey = makeWrOccurrenceKey(f.filaOriginal, d.origDetalleIndex ?? dIdx);
                            const childDupOcc = cruceDuplicates.byOccurrenceKey.get(childOccKey);
                            const isChildDup = Boolean(childDupOcc);
                            const childDupCobroStatus: 'kept' | 'omitted' | 'ineligible' =
                              billingDedup.keptOccurrenceKeys.has(childOccKey)
                                ? 'kept'
                                : billingDedup.omittedOccurrenceKeys.has(childOccKey)
                                  ? 'omitted'
                                  : 'ineligible';
                            const childDupTitle = childDupOcc
                              ? formatDuplicateWrNote(childDupOcc, childDupCobroStatus)
                              : '';

                            const rowBg = isChildDup
                              ? 'var(--amex-purple-bg, #faf5ff)'
                              : cls.status === 'full-match'
                                ? 'var(--amex-ok-bg, #f0fdf4)'
                                : cls.status === 'partial-match'
                                  ? (d.matchesSimple ? 'var(--amex-ok-bg, #dcfce7)' : 'var(--amex-danger-bg, #fee2e2)')
                                  : 'var(--amex-amber-bg, #fffdf5)';
                            const wrChipStyle = isChildDup
                              ? { background: 'var(--amex-purple-bg, #f3e8ff)', border: '1px solid var(--amex-purple-border, #a855f7)', color: 'var(--amex-purple, #581c87)' }
                              : cls.status === 'full-match' || (cls.status === 'partial-match' && d.matchesSimple)
                                ? { background: 'var(--amex-ok-bg, #bbf7d0)', border: '1px solid var(--amex-ok-border, #86efac)', color: 'var(--amex-ok, #14532d)' }
                                : cls.status === 'partial-match'
                                  ? { background: 'var(--amex-danger-bg, #fecaca)', border: '1px solid var(--amex-danger-border, #fca5a5)', color: 'var(--amex-danger, #7f1d1d)' }
                                  : { background: 'var(--amex-amber-bg, #fef3c7)', border: '1px solid var(--amex-amber-border, #fde68a)', color: 'var(--amex-ink, #1e293b)' };

                            return (
                              <tr
                                key={draftKey}
                                style={{
                                  background: rowBg,
                                  borderLeft: `2px solid ${groupUiPalette.borderColor}`,
                                  borderRight: `2px solid ${groupUiPalette.borderColor}`,
                                  borderBottom: `1px dashed ${groupUiPalette.pillBorder}`,
                                }}
                              >
                                <td style={{ padding: '6px 10px', color: groupUiPalette.titleColor, fontSize: '11px', textAlign: 'center', fontWeight: 700 }}>
                                  {idx + 1}.{dIdx + 1}
                                </td>
                                <td style={{ padding: '5px 8px' }}>
                                  {renderPortalBadge(dPortalMatch)}
                                </td>
                                <td style={{ padding: '5px 8px' }}>
                                  <input
                                    value={d.cliente || ''}
                                    onChange={(e) =>
                                      actualizarDetalleGrupo(f.filaOriginal, f.wr, dIdx, {
                                        cliente: e.target.value.toUpperCase(),
                                      })
                                    }
                                    style={{
                                      ...inputCell,
                                      padding: '4px 7px',
                                      fontSize: '12px',
                                      fontWeight: 700,
                                      color: 'var(--amex-ink, #0f172a)',
                                      background: 'var(--amex-surface, rgba(255,255,255,0.85))',
                                    }}
                                    placeholder="Nombre del cliente…"
                                  />
                                </td>
                                <td style={{ padding: '5px 8px' }}>
                                  <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                    <input
                                      value={pesoInputVal}
                                      onChange={(e) => {
                                        const val = e.target.value;
                                        setPesoDrafts((prev) => ({ ...prev, [draftKey]: val }));
                                        const parsed = parseFloat(val.replace(',', '.'));
                                        actualizarDetalleGrupo(f.filaOriginal, f.wr, dIdx, {
                                          peso: Number.isFinite(parsed) && parsed > 0 ? parsed : null,
                                        });
                                      }}
                                      onBlur={() => {
                                        setPesoDrafts((prev) => {
                                          if (!(draftKey in prev)) return prev;
                                          const next = { ...prev };
                                          delete next[draftKey];
                                          return next;
                                        });
                                      }}
                                      style={{
                                        ...inputCell,
                                        padding: '4px 7px',
                                        fontSize: '12px',
                                        fontFamily: 'monospace',
                                        fontWeight: 700,
                                        color: 'var(--amex-ok, #047857)',
                                        background: 'var(--amex-surface, rgba(255,255,255,0.85))',
                                      }}
                                      placeholder="0.00"
                                    />
                                    <span style={{ fontSize: '11px', fontWeight: 700, color: 'var(--amex-ink-muted, #64748b)' }}>kg</span>
                                  </div>
                                </td>
                                <td style={{ padding: '6px 10px', fontFamily: 'monospace', fontWeight: 800 }}>
                                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: '3px' }}>
                                    <span style={{ ...wrChipStyle, padding: '2px 6px', borderRadius: '4px' }}>
                                      {d.wr}
                                    </span>
                                    {childDupOcc && (
                                      <span
                                        title={childDupTitle}
                                        style={{
                                          fontFamily: 'inherit',
                                          fontSize: '10px',
                                          fontWeight: 800,
                                          color: 'var(--amex-purple, #6b21a8)',
                                          background: 'var(--amex-purple-bg, #e9d5ff)',
                                          border: '1px solid #c4b5fd',
                                          borderRadius: '4px',
                                          padding: '1px 5px',
                                        }}
                                      >
                                        {childDupCobroStatus === 'kept'
                                          ? childDupOcc.occurrenceNumber === 1
                                            ? `1ª de ${childDupOcc.totalOccurrences} · Pasa a Cobro`
                                            : `#${childDupOcc.occurrenceNumber} de ${childDupOcc.totalOccurrences} · 1ª elegible`
                                          : childDupCobroStatus === 'ineligible'
                                            ? `#${childDupOcc.occurrenceNumber} de ${childDupOcc.totalOccurrences} · Pendiente`
                                            : `#${childDupOcc.occurrenceNumber} de ${childDupOcc.totalOccurrences} · Omitido en Cobro`}
                                      </span>
                                    )}
                                  </div>
                                </td>
                                <td style={{ padding: '5px 8px' }}>
                                  <input
                                    value={trackingInputVal}
                                    onChange={(e) =>
                                      actualizarDetalleGrupo(f.filaOriginal, f.wr, dIdx, {
                                        tracking: e.target.value,
                                      })
                                    }
                                    style={{
                                      ...inputCell,
                                      padding: '4px 7px',
                                      fontFamily: 'monospace',
                                      fontSize: '11.5px',
                                      color: 'var(--amex-ink-secondary, #334155)',
                                      background: 'var(--amex-surface, rgba(255,255,255,0.85))',
                                    }}
                                    placeholder="Tracking…"
                                  />
                                </td>
                                <td style={{ padding: '6px 10px', textAlign: 'center' }}>
                                  {dTieneTarifa ? (
                                    <span style={{ background: 'var(--amex-brand-subtle, #eff6ff)', color: 'var(--amex-brand, #1d4ed8)', border: '1px solid var(--amex-brand-border, #bfdbfe)', borderRadius: '6px', padding: '1px 6px', fontWeight: 700, fontSize: '11px' }}>
                                      ${dTarifaVal!.toFixed(2)}
                                    </span>
                                  ) : (
                                    <span style={{ color: 'var(--amex-ink-faint, #94a3b8)', fontSize: '11px' }}>—</span>
                                  )}
                                </td>
                                <td style={{ padding: '6px 10px', textAlign: 'right', fontWeight: 700, color: dPrecio !== null ? 'var(--amex-ok, #047857)' : 'var(--amex-ink-faint, #94a3b8)' }}>
                                  {dPrecio !== null ? `$${dPrecio.toFixed(2)}` : '—'}
                                </td>
                                <td style={{ padding: '6px 10px' }}>
                                  <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--amex-ink-secondary, #475569)', background: 'var(--amex-surface-subtle, #f1f5f9)', padding: '2px 6px', borderRadius: '4px' }}>
                                    {d.tipo || 'CAJA'}
                                  </span>
                                </td>
                                <td style={{ padding: '6px 10px', fontSize: '11px', fontWeight: 700, color: isChildDup ? '#6b21a8' : d.matchesSimple ? 'var(--amex-ok, #166534)' : cls.status === 'partial-match' ? 'var(--amex-danger, #991b1b)' : 'var(--amex-ink-muted, #64748b)' }}>
                                  {isChildDup
                                    ? childDupCobroStatus === 'omitted'
                                      ? '⚠ Omitido en Cobro (repetido)'
                                      : childDupCobroStatus === 'kept'
                                        ? '✓ Pasa a Cobro (1ª elegible)'
                                        : '⚠ Repetido (pendiente)'
                                    : cls.status === 'full-match' || (cls.status === 'partial-match' && d.matchesSimple)
                                      ? '✓ Pasado a Cobro'
                                      : cls.status === 'partial-match'
                                        ? '⚠ Pendiente'
                                        : (f.observaciones || '—')}
                                </td>
                              </tr>
                            );
                          })}

                          {/* Fila Subtotal de Cierre del Recuadro */}
                          <tr
                            style={{
                              background: groupUiPalette.headerBg,
                              borderBottom: `2px solid ${groupUiPalette.borderColor}`,
                              borderLeft: `2px solid ${groupUiPalette.borderColor}`,
                              borderRight: `2px solid ${groupUiPalette.borderColor}`,
                            }}
                          >
                            <td colSpan={3} style={{ padding: '6px 12px', textAlign: 'right', fontWeight: 800, fontSize: '11.5px', color: groupUiPalette.titleColor }}>
                              SUBTOTAL GRUPO ({cantPaquetes} PAQUETES):
                            </td>
                            <td style={{ padding: '6px 10px', fontFamily: 'monospace', fontWeight: 800, fontSize: '12.5px', color: 'var(--amex-ok, #047857)' }}>
                              {f.pesoTotal !== null ? `${f.pesoTotal.toFixed(2)} kg` : (f.pesoFormateado || '—')}
                            </td>
                            <td colSpan={6} style={{ padding: '6px 10px', fontSize: '11px', color: groupUiPalette.titleColor, fontWeight: 600 }}>
                              {groupUiPalette.footerNote}
                            </td>
                          </tr>
                        </React.Fragment>
                      );
                    }

                    const simpleOccKey = makeWrOccurrenceKey(f.filaOriginal, 0);
                    const simpleDupOcc = cruceDuplicates.byOccurrenceKey.get(simpleOccKey);
                    const isSimpleDup = Boolean(simpleDupOcc);
                    const simpleDupCobroStatus: 'kept' | 'omitted' | 'ineligible' =
                      billingDedup.keptOccurrenceKeys.has(simpleOccKey)
                        ? 'kept'
                        : billingDedup.omittedOccurrenceKeys.has(simpleOccKey)
                          ? 'omitted'
                          : 'ineligible';
                    const simpleDupTitle = simpleDupOcc
                      ? formatDuplicateWrNote(simpleDupOcc, simpleDupCobroStatus)
                      : '';

                    return (
                      <tr
                        key={`${f.filaOriginal ?? idx}-${f.wr}`}
                        style={{
                          background: isSimpleDup
                            ? 'var(--amex-purple-bg, #faf5ff)'
                            : f.encontrado
                              ? idx % 2 === 0
                                ? 'var(--amex-surface, #ffffff)'
                                : 'var(--amex-canvas, #f8fafc)'
                              : 'var(--amex-danger-bg, #fef2f2)',
                          borderBottom: '1px solid var(--amex-border-subtle, #f1f5f9)',
                          borderLeft: isSimpleDup ? '3px solid #7c3aed' : undefined,
                        }}
                      >
                        <td style={{ padding: '8px 10px', color: 'var(--amex-ink-faint, #94a3b8)', fontSize: '11px', textAlign: 'center' }}>
                          {idx + 1}
                        </td>

                        {/* Cuenta Titular del Portal */}
                        <td style={{ padding: '6px 8px' }}>
                          {renderPortalBadge(rowPortalMatch)}
                        </td>

                        {/* Consignatario TIB */}
                        <td style={{ padding: '6px 8px' }}>
                          <input
                            value={f.cliente}
                            onChange={(e) =>
                              actualizarFila(f.filaOriginal, f.wr, { cliente: e.target.value.toUpperCase() })
                            }
                            style={{
                              ...inputCell,
                              fontWeight: 700,
                              color: 'var(--amex-ink, #0f172a)',
                            }}
                            placeholder="Nombre del cliente…"
                          />
                        </td>

                        {/* Peso (unificado o individual) */}
                        <td style={{ padding: '6px 8px' }}>
                          <input
                            value={f.pesoFormateado}
                            onChange={(e) => {
                              const val = e.target.value;
                              const parsed = parseFloat(val.replace(',', '.'));
                              actualizarFila(f.filaOriginal, f.wr, {
                                pesoFormateado: val,
                                pesoTotal: Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed * 100) / 100 : null,
                              });
                            }}
                            style={{
                              ...inputCell,
                              fontWeight: 700,
                              fontFamily: 'monospace',
                              color: 'var(--amex-ok, #047857)',
                            }}
                          />
                        </td>

                        {/* Celda WR (Exacta del instructivo, sin desglosar) */}
                        <td style={{ padding: '8px 10px', fontFamily: 'monospace', whiteSpace: 'nowrap' }}>
                          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: '3px' }}>
                            <span style={{ fontWeight: 800, color: isSimpleDup ? '#6b21a8' : 'var(--amex-ink, #1e293b)' }}>{f.wr}</span>
                            {simpleDupOcc && (
                              <span
                                title={simpleDupTitle}
                                style={{
                                  fontFamily: 'inherit',
                                  fontSize: '10px',
                                  fontWeight: 800,
                                  color: 'var(--amex-purple, #6b21a8)',
                                  background: 'var(--amex-purple-bg, #e9d5ff)',
                                  border: '1px solid #c4b5fd',
                                  borderRadius: '4px',
                                  padding: '1px 6px',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '3px',
                                }}
                              >
                                <AlertTriangle style={{ width: '10px', height: '10px' }} />
                                {simpleDupCobroStatus === 'kept'
                                  ? simpleDupOcc.occurrenceNumber === 1
                                    ? `1ª de ${simpleDupOcc.totalOccurrences} · Pasa a Cobro`
                                    : `#${simpleDupOcc.occurrenceNumber} de ${simpleDupOcc.totalOccurrences} · 1ª elegible`
                                  : `#${simpleDupOcc.occurrenceNumber} de ${simpleDupOcc.totalOccurrences} · Omitido en Cobro`}
                              </span>
                            )}
                          </div>
                        </td>

                        {/* Tracking USA */}
                        <td style={{ padding: '6px 8px' }}>
                          <input
                            value={f.tracking}
                            onChange={(e) => actualizarFila(f.filaOriginal, f.wr, { tracking: e.target.value })}
                            style={{
                              ...inputCell,
                              fontFamily: 'monospace',
                              fontSize: '11.5px',
                            }}
                            placeholder="Tracking…"
                          />
                        </td>

                        {/* Tarifa cruzada desde Directorio */}
                        <td style={{ padding: '8px 10px', textAlign: 'center' }}>
                          {tieneTarifa ? (
                            <span
                              style={{
                                background: 'var(--amex-brand-subtle, #eff6ff)',
                                color: 'var(--amex-brand, #1d4ed8)',
                                border: '1px solid var(--amex-brand-border, #bfdbfe)',
                                borderRadius: '6px',
                                padding: '2px 7px',
                                fontWeight: 800,
                                fontSize: '11px',
                                fontFamily: 'monospace'
                              }}
                              title="Tarifa configurada en Directorio de Clientes"
                            >
                              ${tarifaVal!.toFixed(2)}
                            </span>
                          ) : (
                            <span style={{ color: 'var(--amex-ink-faint, #94a3b8)', fontSize: '11px' }} title="Sin tarifa personalizada (manual)">
                              —
                            </span>
                          )}
                        </td>

                        {/* PRECIO $ Calculado o pendiente */}
                        <td style={{ padding: '8px 10px', textAlign: 'right', fontFamily: 'monospace' }}>
                          {precioCalculado !== null ? (
                            <span style={{ color: 'var(--amex-ok, #047857)', fontWeight: 800, fontSize: '12.5px' }}>
                              ${precioCalculado.toFixed(2)}
                            </span>
                          ) : (
                            <span style={{ color: 'var(--amex-ink-faint, #94a3b8)', fontSize: '11px' }} title="Pendiente de cálculo manual">
                              —
                            </span>
                          )}
                        </td>

                        {/* Tipo de paquete */}
                        <td style={{ padding: '8px 10px', color: 'var(--amex-ink-secondary, #475569)', fontWeight: 600, fontSize: '11.5px' }}>
                          <span
                            style={{
                              background: 'var(--amex-info-bg, #e0f2fe)',
                              color: 'var(--amex-info, #0369a1)',
                              padding: '3px 8px',
                              borderRadius: '4px',
                              fontWeight: 700,
                            }}
                          >
                            {f.tipo || 'CAJA'}
                          </span>
                        </td>

                        {/* Casillero / Observaciones */}
                        <td style={{ padding: '6px 8px' }}>
                          <input
                            value={f.observaciones}
                            onChange={(e) => actualizarFila(f.filaOriginal, f.wr, { observaciones: e.target.value })}
                            style={{ ...inputCell, color: 'var(--amex-ink-secondary, #475569)' }}
                            placeholder="Casillero…"
                          />
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
