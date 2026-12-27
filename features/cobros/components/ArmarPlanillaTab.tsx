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
  Box,
  Users,
} from 'lucide-react';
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

interface UltimoCruceMeta {
  vpsProcesado: boolean;
  duracionMs?: number;
  indiceCacheado?: boolean | null;
}

interface ArmarPlanillaTabProps {
  getTarifaCliente?: (clienteNombre: string) => { tarifa: number; personalizada: boolean };
}

export default function ArmarPlanillaTab({ getTarifaCliente }: ArmarPlanillaTabProps = {}) {
  const [fuentes, setFuentes] = useState<FuenteTibOpcion[]>([]);
  const [selectedEnviadoKey, setSelectedEnviadoKey] = useState<string>('');
  const [vpsOnline, setVpsOnline] = useState<boolean | null>(null);
  const [vpsRamWarm, setVpsRamWarm] = useState<boolean | null>(null);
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
  const [ultimoCruceMeta, setUltimoCruceMeta] = useState<UltimoCruceMeta | null>(null);
  const [descargando, setDescargando] = useState(false);
  const [busqueda, setBusqueda] = useState('');
  const [filtro, setFiltro] = useState<FiltroEstado>('todos');
  const [error, setError] = useState('');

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
        `✓ TIB Sincronizado en vivo en VPS Hostinger: ${enviadas.toLocaleString()} Enviados, ${recibidas.toLocaleString()} Recibidos, ${entregadas.toLocaleString()} Entregados. Cruce 100% actualizado.`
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
      setVpsRamWarm(typeof res.vps_ram_warm === 'boolean' ? res.vps_ram_warm : null);
      setSelectedEnviadoKey((prev) => {
        if (prev && list.some((item) => item.enviado_key === prev)) return prev;
        return list[0]?.enviado_key || '';
      });
    } catch (err) {
      setVpsOnline(false);
      setVpsRamWarm(null);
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
      setUltimoCruceMeta(null);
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
      setUltimoCruceMeta({
        vpsProcesado: Boolean(res.vps_procesado),
        duracionMs: typeof res.duracion_ms === 'number' ? res.duracion_ms : undefined,
        indiceCacheado: res.indice_cacheado ?? null,
      });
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
    setUltimoCruceMeta(null);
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

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {/* Banner: Selector de Fuente TIB */}
      <div
        style={{
          background: 'var(--amex-surface, #ffffff)',
          border: '1px solid var(--amex-border, #e2e8f0)',
          borderRadius: '12px',
          padding: '14px 18px',
          display: 'flex',
          alignItems: 'center',
          gap: '14px',
          flexWrap: 'wrap',
          boxShadow: '0 1px 3px rgba(0,0,0,0.05)',
        }}
      >
        <FileSpreadsheet style={{ width: '22px', height: '22px', color: '#16a34a', flexShrink: 0 }} />
        <div style={{ flex: 1, minWidth: '260px' }}>
          <div style={{ fontSize: '13px', fontWeight: 800, color: 'var(--amex-ink, #0f172a)', display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <span>Motor de Procesamiento VPS Hostinger:</span>
            {cargandoFuentes ? (
              <span style={{ fontSize: '11.5px', color: 'var(--amex-ink-muted, #64748b)', fontWeight: 600 }}>Conectando…</span>
            ) : vpsOnline && fuentes.length > 0 ? (
              <span
                style={{
                  fontSize: '11px',
                  fontWeight: 700,
                  color: 'var(--amex-ok, #15803d)',
                  background: 'var(--amex-ok-bg, #dcfce7)',
                  border: '1px solid var(--amex-ok-border, #86efac)',
                  padding: '2px 8px',
                  borderRadius: '12px',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                }}
              >
                <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: '#16a34a' }} />
                {vpsRamWarm === true
                  ? 'En Línea (RAM lista)'
                  : vpsRamWarm === false
                    ? 'En Línea (precalentando RAM…)'
                    : 'En Línea'}
              </span>
            ) : fuentes.length > 0 ? (
              <span
                style={{
                  fontSize: '11px',
                  fontWeight: 700,
                  color: 'var(--amex-amber, #92400e)',
                  background: 'var(--amex-amber-bg, #fef3c7)',
                  border: '1px solid var(--amex-amber-border, #fcd34d)',
                  padding: '2px 8px',
                  borderRadius: '12px',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                }}
              >
                <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: '#d97706' }} />
                Modo Respaldo R2
              </span>
            ) : (
              <span
                style={{
                  fontSize: '11px',
                  fontWeight: 700,
                  color: 'var(--amex-danger, #b91c1c)',
                  background: 'var(--amex-danger-bg, #fee2e2)',
                  padding: '2px 8px',
                  borderRadius: '12px',
                }}
              >
                Desconectado
              </span>
            )}
          </div>

          {cargandoFuentes ? (
            <span style={{ fontSize: '12px', color: 'var(--amex-ink-muted, #64748b)', display: 'block', marginTop: '3px' }}>
              Consultando archivo activo en el VPS…
            </span>
          ) : vpsOnline && fuentes.length > 0 ? (
            <div style={{ marginTop: '3px', fontSize: '12.5px', color: 'var(--amex-ink-secondary, #334155)' }}>
              Archivo activo en disco local SSD: <strong style={{ color: 'var(--amex-info, #0369a1)' }}>{fuentes[0].nombre.replace(/^⚡\s*/, '')}</strong>
            </div>
          ) : fuentes.length > 0 ? (
            <div style={{ marginTop: '3px', fontSize: '12.5px', color: 'var(--amex-amber, #92400e)' }}>
              VPS Hostinger no disponible. Usando respaldo en la nube: <strong style={{ color: 'var(--amex-amber, #b45309)' }}>{fuentes[0].nombre}</strong>
            </div>
          ) : (
            <span style={{ color: 'var(--amex-danger, #b91c1c)', fontSize: '12px', fontWeight: 600, display: 'block', marginTop: '3px' }}>
              No se pudo conectar al VPS ni se encontró respaldo en R2. Usa &quot;Sincronizar TIB Hoy&quot; o verifica el worker en el puerto 10000.
            </span>
          )}
        </div>

        <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={handleSyncTibApi}
            disabled={isSyncingTib}
            style={{
              background: isSyncingTib ? '#94a3b8' : 'linear-gradient(135deg, #2563eb 0%, #1d4ed8 100%)',
              color: '#ffffff',
              border: 'none',
              borderRadius: '8px',
              padding: '7px 14px',
              fontSize: '12px',
              fontWeight: 800,
              cursor: isSyncingTib ? 'not-allowed' : 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              boxShadow: '0 2px 4px rgba(37,99,235,0.25)',
              transition: 'all 0.15s ease',
            }}
            title="Sincronizar directamente desde la API oficial de TIB (RECIBIDO, ENVIADO y ENTREGADO)"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isSyncingTib ? 'animate-spin' : ''}`} />
            <span>{isSyncingTib ? 'Sincronizando 3 Estados...' : '⚡ Sincronizar TIB Hoy (3 Estados)'}</span>
          </button>

          <button
            type="button"
            onClick={() => void cargarFuentes()}
            style={{
              background: 'var(--amex-canvas, #f8fafc)',
              border: '1px solid var(--amex-border-strong, #cbd5e1)',
              borderRadius: '8px',
              padding: '7px 12px',
              fontSize: '12px',
              fontWeight: 800,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              color: 'var(--amex-ink-secondary, #334155)',
            }}
          >
            <RefreshCw style={{ width: '13px', height: '13px' }} /> Actualizar
          </button>
        </div>

        {/* Sub-barra informativa de Cruce Multi-Estado y Cuentas Portal */}
        <div style={{ width: '100%', borderTop: '1px solid var(--amex-border-subtle, #f1f5f9)', paddingTop: '10px', marginTop: '2px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <span
              style={{
                fontSize: '11px',
                fontWeight: 800,
                color: 'var(--amex-ok, #065f46)',
                background: 'var(--amex-ok-bg, #d1fae5)',
                border: '1px solid var(--amex-ok-border, #a7f3d0)',
                padding: '2px 8px',
                borderRadius: '6px',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
              }}
            >
              <CheckCircle2 style={{ width: '12px', height: '12px' }} /> Cruce Multi-Estado Profesional
            </span>

            {cargandoFuentes && portalAvailable === null ? (
              <span
                style={{
                  fontSize: '11px',
                  fontWeight: 700,
                  color: 'var(--amex-ink-muted, #64748b)',
                  background: 'var(--amex-surface-subtle, #f1f5f9)',
                  border: '1px solid var(--amex-border, #e2e8f0)',
                  padding: '2px 8px',
                  borderRadius: '6px',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                }}
              >
                <Users style={{ width: '12px', height: '12px' }} /> Cargando cuentas Portal…
              </span>
            ) : portalAvailable && portalIndex.totalCuentas > 0 ? (
              <span
                style={{
                  fontSize: '11px',
                  fontWeight: 800,
                  color: '#c2410c',
                  background: 'var(--amex-amber-bg, #fff7ed)',
                  border: '1px solid var(--amex-amber-border, #fed7aa)',
                  padding: '2px 8px',
                  borderRadius: '6px',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                }}
                title={`${portalIndex.totalReglasExactas} alias exactos y ${portalIndex.totalReglasGrupo} siglas de agencia activos en clientes_portal`}
              >
                <Users style={{ width: '12px', height: '12px' }} />
                Portal Clientes: {portalIndex.totalCuentas} cuentas activas · {portalIndex.totalReglasExactas + portalIndex.totalReglasGrupo} reglas
              </span>
            ) : (
              <span
                style={{
                  fontSize: '11px',
                  fontWeight: 700,
                  color: 'var(--amex-amber, #92400e)',
                  background: 'var(--amex-amber-bg, #fef3c7)',
                  border: '1px solid var(--amex-amber-border, #fcd34d)',
                  padding: '2px 8px',
                  borderRadius: '6px',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                }}
                title={portalWarning || 'Solo lectura de clientes_portal no disponible'}
              >
                <AlertTriangle style={{ width: '12px', height: '12px' }} />
                Portal Clientes: sin conexión (usando solo nombres TIB)
              </span>
            )}
          </div>

          {/* Toggle de agrupación por Cuenta del Portal */}
          <label
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '8px',
              padding: '4px 10px',
              borderRadius: '999px',
              background: portalActivo ? 'var(--amex-amber-bg, #fff7ed)' : 'var(--amex-canvas, #f8fafc)',
              border: portalActivo ? '1px solid #fdba74' : '1px solid var(--amex-border-strong, #cbd5e1)',
              cursor: portalIndex.totalCuentas > 0 ? 'pointer' : 'not-allowed',
              opacity: portalIndex.totalCuentas > 0 ? 1 : 0.6,
              fontSize: '11.5px',
              fontWeight: 800,
              color: portalActivo ? '#9a3412' : 'var(--amex-ink-secondary, #475569)',
              userSelect: 'none',
            }}
            title="Al activarlo, las hojas COBRO DD.MM y COBRO CONSOLIDADO agrupan por el nombre de la Cuenta del Portal conservando el Consignatario oficial de TIB en su columna dedicada."
          >
            <input
              type="checkbox"
              checked={agruparPorPortal}
              disabled={portalIndex.totalCuentas === 0}
              onChange={(e) => setAgruparPorPortal(e.target.checked)}
              style={{ accentColor: '#ea580c', cursor: portalIndex.totalCuentas > 0 ? 'pointer' : 'not-allowed' }}
            />
            <span>Agrupar por Cuenta del Portal</span>
          </label>
        </div>
      </div>

      {syncSuccessMsg && (
        <div
          style={{
            background: 'var(--amex-ok-bg, #f0fdf4)',
            border: '1px solid var(--amex-ok-border, #bbf7d0)',
            color: 'var(--amex-ok, #15803d)',
            borderRadius: '10px',
            padding: '12px 16px',
            fontSize: '13px',
            fontWeight: 700,
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
          }}
        >
          <CheckCircle2 style={{ width: '16px', height: '16px', flexShrink: 0 }} /> {syncSuccessMsg}
        </div>
      )}

      {error && (
        <div
          style={{
            background: 'var(--amex-danger-bg, #fef2f2)',
            border: '1px solid var(--amex-danger-border, #fecaca)',
            color: 'var(--amex-danger, #b91c1c)',
            borderRadius: '10px',
            padding: '12px 16px',
            fontSize: '13px',
            fontWeight: 700,
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
          }}
        >
          <AlertTriangle style={{ width: '16px', height: '16px', flexShrink: 0 }} /> {error}
        </div>
      )}

      {/* Paso 1: Subida de Instructivo */}
      <div
        style={{
          background: 'var(--amex-surface, #ffffff)',
          border: '1px solid var(--amex-border, #e2e8f0)',
          borderRadius: '12px',
          padding: '20px',
          display: 'flex',
          flexDirection: 'column',
          gap: '14px',
          boxShadow: '0 1px 3px rgba(0,0,0,0.05)',
        }}
      >
        <div>
          <strong style={{ fontSize: '15px', color: 'var(--amex-ink, #0f172a)' }}>1. Sube el Instructivo de Embarque (.xlsx)</strong>
          <p style={{ margin: '3px 0 0 0', fontSize: '12.5px', color: 'var(--amex-ink-muted, #64748b)' }}>
            Se mantendrán en la misma fila las celdas con WRs agrupados con guiones o barras (ej: <code>WR0001-WR0002</code>), cruzando automáticamente sus pesos y trackings.
          </p>
        </div>

        <label
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '12px',
            border: '2px dashed var(--amex-border-strong, #cbd5e1)',
            borderRadius: '10px',
            padding: '16px',
            fontSize: '13.5px',
            cursor: 'pointer',
            background: instructivo ? 'var(--amex-ok-bg, #f0fdf4)' : 'var(--amex-canvas, #f8fafc)',
            borderColor: instructivo ? 'var(--amex-ok-border, #86efac)' : 'var(--amex-border-strong, #cbd5e1)',
            transition: 'all 0.2s ease',
          }}
        >
          <Upload style={{ width: '20px', height: '20px', color: instructivo ? '#16a34a' : 'var(--amex-ink-muted, #64748b)' }} />
          <span style={{ flex: 1, color: instructivo ? 'var(--amex-ok, #166534)' : 'var(--amex-ink-secondary, #475569)', fontWeight: instructivo ? 700 : 500 }}>
            {parseando
              ? 'Leyendo y analizando instructivo…'
              : instructivo
              ? `${instructivo.fileName} — Listo para armar planilla`
              : 'Seleccionar archivo INSTRUCTIVO DE EMBARQUE (.xlsx)…'}
          </span>
          <input
            type="file"
            accept=".xlsx"
            style={{ display: 'none' }}
            onChange={(e) => void procesarArchivo(e.target.files?.[0])}
          />
        </label>

        {instructivo && (
          <div
            style={{
              display: 'flex',
              gap: '14px',
              flexWrap: 'wrap',
              fontSize: '12.5px',
              padding: '10px 14px',
              background: 'var(--amex-canvas, #f8fafc)',
              borderRadius: '8px',
              border: '1px solid var(--amex-border, #e2e8f0)',
            }}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', color: 'var(--amex-ink, #0f172a)' }}>
              <CheckCircle2 style={{ width: '15px', height: '15px', color: '#16a34a' }} />
              <strong>{instructivo.totalFilas}</strong> filas detectadas
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', color: 'var(--amex-brand, #2563eb)' }}>
              <Box style={{ width: '15px', height: '15px' }} />
              <strong>{instructivo.totalWrsIndividuales}</strong> paquetes WR totales
            </span>
            {instructivo.celdasMultiWR > 0 && (
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  background: 'var(--amex-amber-bg, #fef3c7)',
                  color: 'var(--amex-amber, #92400e)',
                  padding: '2px 8px',
                  borderRadius: '6px',
                  fontWeight: 800,
                }}
              >
                <Layers style={{ width: '14px', height: '14px' }} />
                {instructivo.celdasMultiWR} celdas agrupadas (multi-WR sin separar)
              </span>
            )}
            {instructivoDuplicates && instructivoDuplicates.totalWrsUnicosRepetidos > 0 && (
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  background: 'var(--amex-purple-bg, #f3e8ff)',
                  color: 'var(--amex-purple, #6b21a8)',
                  border: '1px solid var(--amex-purple-border, #d8b4fe)',
                  padding: '2px 8px',
                  borderRadius: '6px',
                  fontWeight: 800,
                }}
              >
                <AlertTriangle style={{ width: '14px', height: '14px' }} />
                {instructivoDuplicates.totalWrsUnicosRepetidos}{' '}
                {instructivoDuplicates.totalWrsUnicosRepetidos === 1 ? 'WR repetido' : 'WRs repetidos'} (
                {instructivoDuplicates.totalOcurrenciasExtra} extra)
              </span>
            )}
          </div>
        )}

        {instructivo && instructivoDuplicates && instructivoDuplicates.totalWrsUnicosRepetidos > 0 && (
          <div
            style={{
              background: 'var(--amex-purple-bg, #faf5ff)',
              border: '1px solid var(--amex-purple-border, #d8b4fe)',
              borderRadius: '10px',
              padding: '12px 14px',
              fontSize: '12.5px',
              color: '#581c87',
            }}
          >
            <div style={{ fontWeight: 800, display: 'flex', alignItems: 'center', gap: '6px' }}>
              <AlertTriangle style={{ width: '15px', height: '15px', color: 'var(--amex-purple, #7c3aed)', flexShrink: 0 }} />
              <span>
                Se detectaron {instructivoDuplicates.totalWrsUnicosRepetidos}{' '}
                {instructivoDuplicates.totalWrsUnicosRepetidos === 1 ? 'código WR repetido' : 'códigos WR repetidos'} en el archivo (
                {instructivoDuplicates.totalOcurrenciasExtra}{' '}
                {instructivoDuplicates.totalOcurrenciasExtra === 1 ? 'repetición extra' : 'repeticiones extras'})
              </span>
            </div>
            <div style={{ marginTop: '4px', fontSize: '12px', color: 'var(--amex-purple, #6b21a8)' }}>
              El cruce y la hoja <strong>Cruce Planilla</strong> conservarán todas las filas sin eliminar ninguna. En{' '}
              <strong>COBRO DD.MM</strong> y <strong>COBRO CONSOLIDADO</strong> solo pasará la 1ª ocurrencia elegible de cada WR.
            </div>
            <div
              style={{
                marginTop: '8px',
                display: 'flex',
                flexWrap: 'wrap',
                gap: '6px',
              }}
            >
              {instructivoDuplicates.grupos.map((g) => (
                <span
                  key={g.wr}
                  style={{
                    fontFamily: 'monospace',
                    fontSize: '11.5px',
                    fontWeight: 700,
                    background: 'var(--amex-purple-bg, #f3e8ff)',
                    border: '1px solid #c4b5fd',
                    color: '#581c87',
                    padding: '3px 8px',
                    borderRadius: '6px',
                  }}
                >
                  {g.wr} ({g.totalOcurrencias}x ·{' '}
                  {g.soloIntraCelda
                    ? `fila ${g.filasOriginales[0]} intra-celda`
                    : `filas ${g.filasOriginales.join(', ')}${g.tieneRepetidoIntraCelda ? ' + intra-celda' : ''}`}
                  )
                </span>
              ))}
            </div>
          </div>
        )}

        {/* Paso 2: Botón de cruce */}
        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', marginTop: '4px' }}>
          <button
            type="button"
            onClick={() => void cruzar()}
            disabled={!instructivo || fase === 'cruzando'}
            style={{
              background: 'linear-gradient(135deg, #059669, #047857)',
              color: '#ffffff',
              border: 'none',
              borderRadius: '10px',
              padding: '12px 24px',
              fontSize: '14px',
              fontWeight: 900,
              cursor: !instructivo || fase === 'cruzando' ? 'not-allowed' : 'pointer',
              opacity: !instructivo || fase === 'cruzando' ? 0.6 : 1,
              boxShadow: '0 2px 6px rgba(5, 150, 105, 0.25)',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '8px',
            }}
          >
            {fase === 'cruzando' ? (
              <>
                <RefreshCw style={{ width: '16px', height: '16px', animation: 'spin 1s linear infinite' }} />
                Cruzando datos con el TIB…
              </>
            ) : (
              '2. Armar tabla y cruzar con TIB'
            )}
          </button>

          {(instructivo || filas.length > 0) && (
            <button
              type="button"
              onClick={limpiar}
              style={{
                background: 'var(--amex-surface, #ffffff)',
                border: '1px solid var(--amex-border-strong, #cbd5e1)',
                borderRadius: '10px',
                padding: '12px 18px',
                fontSize: '13px',
                fontWeight: 800,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                color: 'var(--amex-ink-secondary, #475569)',
              }}
            >
              <Eraser style={{ width: '15px', height: '15px' }} /> Limpiar
            </button>
          )}
        </div>
      </div>

      {/* Alerta de WRs sin match */}
      {fase === 'listo' && sinMatch.length > 0 && (
        <div
          style={{
            background: 'var(--amex-amber-bg, #fffbeb)',
            border: '1px solid var(--amex-amber-border, #fde68a)',
            borderRadius: '12px',
            padding: '14px 18px',
            fontSize: '13px',
            color: 'var(--amex-amber, #92400e)',
          }}
        >
          <strong>
            <AlertTriangle style={{ width: '15px', height: '15px', display: 'inline', verticalAlign: '-2px' }} />{' '}
            {sinMatch.length} {sinMatch.length === 1 ? 'WR no encontrado' : 'WRs no encontrados'} en TIB
          </strong>{' '}
          (puedes completar sus datos o pesos manualmente en la tabla):
          <div
            style={{
              marginTop: '6px',
              fontFamily: 'monospace',
              fontSize: '12px',
              background: 'var(--amex-amber-bg, #fef3c7)',
              padding: '6px 10px',
              borderRadius: '6px',
            }}
          >
            {sinMatch.join(' · ')}
          </div>
        </div>
      )}

      {/* Alerta de WRs repetidos tras el cruce */}
      {fase === 'listo' && cruceDuplicates.totalWrsUnicosRepetidos > 0 && (
        <div
          style={{
            background: 'var(--amex-purple-bg, #faf5ff)',
            border: '1px solid #c4b5fd',
            borderRadius: '12px',
            padding: '14px 18px',
            fontSize: '13px',
            color: '#581c87',
          }}
        >
          <strong>
            <AlertTriangle style={{ width: '15px', height: '15px', display: 'inline', verticalAlign: '-2px', color: 'var(--amex-purple, #7c3aed)' }} />{' '}
            {cruceDuplicates.totalWrsUnicosRepetidos}{' '}
            {cruceDuplicates.totalWrsUnicosRepetidos === 1 ? 'WR repetido detectado' : 'WRs repetidos detectados'} (
            {cruceDuplicates.totalOcurrenciasExtra}{' '}
            {cruceDuplicates.totalOcurrenciasExtra === 1 ? 'ocurrencia extra' : 'ocurrencias extras'})
          </strong>{' '}
          — Todas las filas se mantienen en <strong>Cruce Planilla</strong> resaltadas en lila. En{' '}
          <strong>COBRO DD.MM</strong> y <strong>COBRO CONSOLIDADO</strong> solo pasa la 1ª ocurrencia elegible (
          {billingDedup.omittedWrCount} omitida{billingDedup.omittedWrCount === 1 ? '' : 's'}):
          <div
            style={{
              marginTop: '8px',
              display: 'flex',
              flexWrap: 'wrap',
              gap: '6px',
            }}
          >
            {cruceDuplicates.grupos.map((g) => (
              <span
                key={g.wr}
                style={{
                  fontFamily: 'monospace',
                  fontSize: '12px',
                  fontWeight: 700,
                  background: 'var(--amex-purple-bg, #f3e8ff)',
                  border: '1px solid var(--amex-purple-border, #d8b4fe)',
                  color: '#581c87',
                  padding: '4px 9px',
                  borderRadius: '6px',
                }}
              >
                {g.wr} · {g.totalOcurrencias}x ·{' '}
                {g.soloIntraCelda
                  ? `fila ${g.filasOriginales[0]} (intra-celda)`
                  : `filas ${g.filasOriginales.join(', ')}${g.tieneRepetidoIntraCelda ? ' + intra-celda' : ''}`}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Paso 3: Previsualización, Filtros y Descarga */}
      {fase === 'listo' && filas.length > 0 && (
        <div
          style={{
            background: 'var(--amex-surface, #ffffff)',
            border: '1px solid var(--amex-border, #e2e8f0)',
            borderRadius: '12px',
            padding: '20px',
            display: 'flex',
            flexDirection: 'column',
            gap: '14px',
            boxShadow: '0 1px 3px rgba(0,0,0,0.05)',
          }}
        >
          {/* Cabecera de estadísticas y descarga */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '14px',
              flexWrap: 'wrap',
              borderBottom: '1px solid var(--amex-border-subtle, #f1f5f9)',
              paddingBottom: '14px',
            }}
          >
            <div>
              <strong style={{ fontSize: '15px', color: 'var(--amex-ink, #0f172a)' }}>
                3. Planilla Armada — {stats.totalFilas} Filas ({stats.totalWrs} WRs Totales)
              </strong>
              <div style={{ display: 'flex', gap: '12px', marginTop: '4px', fontSize: '12.5px', color: 'var(--amex-ink-muted, #64748b)', flexWrap: 'wrap', alignItems: 'center' }}>
                <span>
                  Clientes: <strong>{stats.clientes}</strong>
                </span>
                <span>·</span>
                <span>
                  Peso Total Acumulado: <strong>{stats.peso} kg</strong>
                </span>
                <span>·</span>
                <span>
                  Agrupados Multi-WR: <strong style={{ color: 'var(--amex-amber, #d97706)' }}>{stats.multiCount}</strong>
                  {stats.gruposMovidosCompletos > 0 && (
                    <span style={{ color: 'var(--amex-ok, #15803d)', fontWeight: 700, marginLeft: '6px' }}>
                      ({stats.gruposMovidosCompletos} completo(s) a Cobro
                      {stats.gruposParciales > 0 ? `, ${stats.gruposParciales} parcial(es)` : ''})
                    </span>
                  )}
                </span>
                {ultimoCruceMeta && (
                  <>
                    <span>·</span>
                    <span
                      style={{
                        fontSize: '11px',
                        fontWeight: 700,
                        padding: '1px 8px',
                        borderRadius: '999px',
                        background: ultimoCruceMeta.vpsProcesado ? 'var(--amex-ok-bg, #dcfce7)' : 'var(--amex-amber-bg, #fef3c7)',
                        color: ultimoCruceMeta.vpsProcesado ? 'var(--amex-ok, #166534)' : 'var(--amex-amber, #92400e)',
                        border: ultimoCruceMeta.vpsProcesado ? '1px solid var(--amex-ok-border, #86efac)' : '1px solid var(--amex-amber-border, #fcd34d)',
                      }}
                    >
                      {ultimoCruceMeta.vpsProcesado
                        ? `VPS Hostinger${typeof ultimoCruceMeta.duracionMs === 'number' ? ` · ${ultimoCruceMeta.duracionMs}ms` : ''}`
                        : `Respaldo R2${ultimoCruceMeta.indiceCacheado ? ' (caché)' : ''}`}
                    </span>
                  </>
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={() => void descargar()}
              disabled={descargando}
              style={{
                background: '#16a34a',
                color: '#ffffff',
                border: 'none',
                borderRadius: '999px',
                padding: '11px 24px',
                fontSize: '13.5px',
                fontWeight: 900,
                cursor: descargando ? 'not-allowed' : 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '8px',
                opacity: descargando ? 0.6 : 1,
                boxShadow: '0 2px 8px rgba(22, 163, 74, 0.3)',
              }}
              title="Genera un libro con 3 hojas: 1. Cruce Planilla, 2. COBRO DD.MM (NOMBRE Cuenta Portal + CONSIGNATARIO) y 3. COBRO CONSOLIDADO (NOMBRE + CONSIGNATARIO con fila TOTAL)"
            >
              <Download style={{ width: '16px', height: '16px' }} />
              {descargando ? 'Generando Excel (3 Hojas)…' : 'Descargar Planilla Excel (3 Hojas)'}
            </button>
          </div>

          {/* Barra de herramientas: Búsqueda y Filtros */}
          <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
            <div style={{ position: 'relative', flex: '1', minWidth: '220px' }}>
              <Search
                style={{
                  width: '15px',
                  height: '15px',
                  position: 'absolute',
                  left: '10px',
                  top: '50%',
                  transform: 'translateY(-50%)',
                  color: 'var(--amex-ink-faint, #94a3b8)',
                }}
              />
              <input
                type="text"
                placeholder="Buscar por Cuenta Portal, consignatario TIB, WR, tracking o casillero…"
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
                style={{ ...inputCell, paddingLeft: '32px' }}
              />
            </div>

            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
              {(
                [
                  { key: 'todos', label: `Todos (${filas.length})` },
                  { key: 'portal', label: `Con Cuenta Portal (${stats.conPortal})` },
                  { key: 'multi', label: `Agrupados Multi-WR (${stats.multiCount})` },
                  { key: 'sin-match', label: `Sin Match (${Math.max(0, stats.totalFilas - stats.conMatch)})` },
                  { key: 'repetidos', label: `Repetidos (${stats.repetidosCount})` },
                ] as Array<{ key: FiltroEstado; label: string }>
              ).map((tab) => {
                const isActive = filtro === tab.key;
                const isDupTab = tab.key === 'repetidos';
                const hasDup = stats.repetidosCount > 0;
                return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setFiltro(tab.key)}
                  style={{
                    padding: '6px 12px',
                    borderRadius: '8px',
                    fontSize: '12px',
                    fontWeight: 700,
                    cursor: 'pointer',
                    border: isActive
                      ? isDupTab
                        ? '1px solid var(--amex-purple-border, #7c3aed)'
                        : '1px solid var(--amex-ok-border, #059669)'
                      : isDupTab && hasDup
                        ? '1px solid var(--amex-purple-border, #d8b4fe)'
                        : '1px solid var(--amex-border, #e2e8f0)',
                    background: isActive
                      ? isDupTab
                        ? 'var(--amex-purple-bg, #f3e8ff)'
                        : 'var(--amex-ok-bg, #ecfdf5)'
                      : isDupTab && hasDup
                        ? 'var(--amex-purple-bg, #faf5ff)'
                        : 'var(--amex-surface, #ffffff)',
                    color: isActive
                      ? isDupTab
                        ? 'var(--amex-purple, #6b21a8)'
                        : 'var(--amex-ok, #047857)'
                      : isDupTab && hasDup
                        ? 'var(--amex-purple, #7e22ce)'
                        : 'var(--amex-ink-muted, #64748b)',
                  }}
                >
                  {tab.label}
                </button>
                );
              })}
            </div>
          </div>

          {/* Tabla de Resultados */}
          <div style={{ overflowX: 'auto', border: '1px solid var(--amex-border, #e2e8f0)', borderRadius: '10px' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12.5px' }}>
              <thead>
                <tr style={{ background: 'var(--amex-canvas, #f8fafc)', textAlign: 'left', borderBottom: '1.5px solid var(--amex-border, #e2e8f0)' }}>
                  <th style={{ padding: '10px 12px', color: 'var(--amex-ink-secondary, #475569)', fontSize: '11.5px', textTransform: 'uppercase', width: '40px' }}>#</th>
                  <th style={{ padding: '10px 12px', color: '#c2410c', fontSize: '11.5px', textTransform: 'uppercase', minWidth: '185px' }}>CUENTA PORTAL</th>
                  <th style={{ padding: '10px 12px', color: 'var(--amex-ink-secondary, #475569)', fontSize: '11.5px', textTransform: 'uppercase', minWidth: '220px' }}>CONSIGNATARIO TIB</th>
                  <th style={{ padding: '10px 12px', color: 'var(--amex-ink-secondary, #475569)', fontSize: '11.5px', textTransform: 'uppercase', minWidth: '150px' }}>PESO (kg)</th>
                  <th style={{ padding: '10px 12px', color: 'var(--amex-ink-secondary, #475569)', fontSize: '11.5px', textTransform: 'uppercase', minWidth: '220px' }}>CODIGO WAREHOUSE (WR)</th>
                  <th style={{ padding: '10px 12px', color: 'var(--amex-ink-secondary, #475569)', fontSize: '11.5px', textTransform: 'uppercase', minWidth: '220px' }}>TRACKING USA</th>
                  <th style={{ padding: '10px 12px', color: 'var(--amex-ink-secondary, #475569)', fontSize: '11.5px', textTransform: 'uppercase', minWidth: '110px', textAlign: 'center' }}>TARIFA ($/kg)</th>
                  <th style={{ padding: '10px 12px', color: 'var(--amex-ink-secondary, #475569)', fontSize: '11.5px', textTransform: 'uppercase', minWidth: '110px', textAlign: 'right' }}>PRECIO $</th>
                  <th style={{ padding: '10px 12px', color: 'var(--amex-ink-secondary, #475569)', fontSize: '11.5px', textTransform: 'uppercase', width: '110px' }}>TIPO</th>
                  <th style={{ padding: '10px 12px', color: 'var(--amex-ink-secondary, #475569)', fontSize: '11.5px', textTransform: 'uppercase', minWidth: '140px' }}>CASILLERO / OBS</th>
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
                              borderColor: '#16a34a',
                              headerBg: 'linear-gradient(90deg, #dcfce7 0%, #f0fdf4 100%)',
                              badgeBg: '#16a34a',
                              titleColor: '#166534',
                              pillBg: 'var(--amex-ok-bg, #bbf7d0)',
                              pillText: 'var(--amex-ok, #14532d)',
                              pillBorder: 'var(--amex-ok-border, #86efac)',
                              statusLabel: fullMatchUiStatus,
                              statusColor: 'var(--amex-ok, #15803d)',
                              footerNote: fullMatchUiFooter,
                            }
                          : cls.status === 'partial-match'
                            ? {
                                borderColor: '#ea580c',
                                headerBg: 'var(--amex-amber-bg, linear-gradient(90deg, #ffedd5 0%, #fff7ed 100%))',
                                badgeBg: '#ea580c',
                                titleColor: 'var(--amex-amber, #9a3412)',
                                pillBg: 'var(--amex-amber-bg, #fed7aa)',
                                pillText: 'var(--amex-amber, #7c2d12)',
                                pillBorder: 'var(--amex-amber-border, #fdba74)',
                                statusLabel: `⚡ Parcial: ${cls.matchedCount} pasado(s) a Cobro · ${cls.pendingCount} pendiente(s)`,
                                statusColor: 'var(--amex-amber, #c2410c)',
                                footerNote:
                                  'En verde: WRs extraídos a las hojas de Cobro por coincidir con WR simple. En rojo: WRs pendientes sin WR simple.',
                              }
                            : {
                                borderColor: '#d97706',
                                headerBg: 'var(--amex-amber-bg, linear-gradient(90deg, #fef3c7 0%, #fffbeb 100%))',
                                badgeBg: '#d97706',
                                titleColor: 'var(--amex-amber, #92400e)',
                                pillBg: 'var(--amex-amber-bg, #fde68a)',
                                pillText: 'var(--amex-amber, #78350f)',
                                pillBorder: 'var(--amex-amber-border, #fcd34d)',
                                statusLabel: f.encontrado
                                  ? '⚠ Sin coincidencia en WRs simples (solo en Cruce Planilla)'
                                  : '⚠ Verificación parcial',
                                statusColor: 'var(--amex-amber, #b45309)',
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
