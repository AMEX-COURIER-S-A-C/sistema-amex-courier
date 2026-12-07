'use client';

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  GitCompareArrows,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import Modal from '@/components/ui/Modal';
import type {
  TibDiffFieldKey,
  TibPackageDiffItem,
  TibSyncFieldsSelection,
} from '@/lib/tib/tibDiff';

export interface DetectTibChangesModalProps {
  isOpen: boolean;
  onClose: () => void;
  onRefreshData?: () => Promise<void> | void;
}

interface ScanSummary {
  totalEvaluados: number;
  totalEncontradosEnTib: number;
  consultadosUnitario: number;
  totalConCambios: number;
  fuentes: { tibV1: number; tibV2: number };
  durationMs: number;
}

const FIELD_META: Array<{ key: TibDiffFieldKey; label: string }> = [
  { key: 'cliente', label: 'Consignatario' },
  { key: 'tracking', label: 'Tracking' },
  { key: 'peso', label: 'Peso (kg)' },
  { key: 'empaque', label: 'Empaque' },
  { key: 'estadoTib', label: 'Estado TIB' },
  { key: 'imagenes', label: 'Foto / Ticket' },
];

export default function DetectTibChangesModal({
  isOpen,
  onClose,
  onRefreshData,
}: DetectTibChangesModalProps) {
  const [step, setStep] = useState<'ready' | 'scanning' | 'review' | 'applying' | 'done'>('ready');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [scanSummary, setScanSummary] = useState<ScanSummary | null>(null);
  const [allChanges, setAllChanges] = useState<TibPackageDiffItem[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [applyResult, setApplyResult] = useState<{
    totalActualizados: number;
    kardexRegistrados: number;
  } | null>(null);

  const [selectedFields, setSelectedFields] = useState<TibSyncFieldsSelection>({
    cliente: true,
    tracking: true,
    peso: false,
    empaque: false,
    estadoTib: false,
    imagenes: false,
  });

  const handleClose = () => {
    setStep('ready');
    setErrorMsg(null);
    setScanSummary(null);
    setAllChanges([]);
    setSelectedIds(new Set());
    setApplyResult(null);
    onClose();
  };

  const fieldDiffCounts = useMemo(() => {
    const counts: Record<TibDiffFieldKey, number> = {
      cliente: 0,
      tracking: 0,
      peso: 0,
      empaque: 0,
      estadoTib: 0,
      imagenes: 0,
    };
    for (const item of allChanges) {
      for (const f of item.changedFields) {
        counts[f]++;
      }
    }
    return counts;
  }, [allChanges]);

  // Filtrar paquetes que tienen al menos un cambio dentro de los checkboxes activos
  const visibleChanges = useMemo(() => {
    return allChanges
      .map((item) => {
        const activeDiffs = item.diffs.filter((d) => selectedFields[d.field]);
        return { item, activeDiffs };
      })
      .filter((entry) => entry.activeDiffs.length > 0);
  }, [allChanges, selectedFields]);

  const selectedVisibleItems = useMemo(() => {
    return visibleChanges
      .filter((entry) => selectedIds.has(entry.item.id))
      .map((entry) => entry.item);
  }, [visibleChanges, selectedIds]);

  const anyFieldChecked = Object.values(selectedFields).some(Boolean);

  const handleScan = async () => {
    setErrorMsg(null);
    setStep('scanning');
    try {
      const res = await fetch('/api/tib/detectar-cambios', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'scan' }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'No se pudo consultar cambios en TIB.');
      }

      const items: TibPackageDiffItem[] = Array.isArray(data.changes) ? data.changes : [];
      setAllChanges(items);
      setSelectedIds(new Set(items.map((it) => it.id)));
      setScanSummary({
        totalEvaluados: data.totalEvaluados || 0,
        totalEncontradosEnTib: data.totalEncontradosEnTib || 0,
        consultadosUnitario: data.consultadosUnitario || 0,
        totalConCambios: data.totalConCambios || 0,
        fuentes: data.fuentes || { tibV1: 0, tibV2: 0 },
        durationMs: data.durationMs || 0,
      });
      setStep('review');
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Error consultando TIB');
      setStep('ready');
    }
  };

  const handleApply = async () => {
    if (selectedVisibleItems.length === 0 || !anyFieldChecked) return;
    setErrorMsg(null);
    setStep('applying');
    try {
      const res = await fetch('/api/tib/detectar-cambios', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'apply',
          selectedFields,
          items: selectedVisibleItems,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Error aplicando cambios en Módulo 3.');
      }

      setApplyResult({
        totalActualizados: data.totalActualizados || 0,
        kardexRegistrados: data.kardexRegistrados || 0,
      });
      setStep('done');
      if (onRefreshData) {
        await onRefreshData();
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Error aplicando cambios');
      setStep('review');
    }
  };

  const toggleRow = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleAllVisible = () => {
    if (selectedVisibleItems.length === visibleChanges.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(visibleChanges.map((v) => v.item.id)));
    }
  };

  const renderFooter = () => {
    if (step === 'ready') {
      return (
        <div className="flex w-full items-center justify-end gap-2">
          <button
            type="button"
            onClick={handleClose}
            className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={handleScan}
            disabled={!anyFieldChecked}
            className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-bold text-white hover:bg-blue-700 disabled:opacity-50"
          >
            <GitCompareArrows className="h-4 w-4" />
            <span>Buscar cambios en TIB (v1 + v2)</span>
          </button>
        </div>
      );
    }

    if (step === 'review') {
      return (
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={handleScan}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Volver a escanear</span>
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleClose}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
            >
              Cerrar
            </button>
            <button
              type="button"
              onClick={handleApply}
              disabled={selectedVisibleItems.length === 0 || !anyFieldChecked}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              <CheckCircle2 className="h-4 w-4" />
              <span>Aplicar cambios seleccionados ({selectedVisibleItems.length})</span>
            </button>
          </div>
        </div>
      );
    }

    if (step === 'done') {
      return (
        <div className="flex w-full items-center justify-end gap-2">
          <button
            type="button"
            onClick={handleScan}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Escanear nuevamente</span>
          </button>
          <button
            type="button"
            onClick={handleClose}
            className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800"
          >
            Listo
          </button>
        </div>
      );
    }

    return null;
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleClose}
      title="Detectar Cambios en TIB (v1 + v2)"
      subtitle="Compara tu inventario activo de Módulo 3 contra TIB usando la fecha de modificación más reciente."
      icon={<GitCompareArrows className="h-5 w-5" />}
      iconTone="info"
      maxWidth="4xl"
      preventBackdropClose={step === 'scanning' || step === 'applying'}
      showCloseButton={step !== 'scanning' && step !== 'applying'}
      footer={renderFooter()}
    >
      <div className="flex flex-col gap-4">
        {errorMsg && (
          <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Checkboxes de campos a comparar / actualizar */}
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-extrabold text-slate-800">
              Campos a detectar y actualizar (sin tocar tu Estado AMEX ni Ubicación WMS):
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            {FIELD_META.map(({ key, label }) => {
              const checked = selectedFields[key];
              const diffCount = fieldDiffCounts[key];
              return (
                <label
                  key={key}
                  className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-bold transition ${
                    checked
                      ? 'border-blue-300 bg-blue-50 text-blue-800'
                      : 'border-slate-200 bg-white text-slate-600'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={step === 'scanning' || step === 'applying'}
                    onChange={(e) =>
                      setSelectedFields((prev) => ({ ...prev, [key]: e.target.checked }))
                    }
                    className="h-3.5 w-3.5 accent-blue-600"
                  />
                  <span>{label}</span>
                  {scanSummary && diffCount > 0 && (
                    <span className="rounded-full bg-blue-600 px-1.5 py-0.5 text-[10px] font-extrabold text-white">
                      {diffCount}
                    </span>
                  )}
                </label>
              );
            })}
          </div>
        </div>

        {step === 'ready' && (
          <div className="rounded-xl border border-blue-100 bg-blue-50/60 p-4 text-xs leading-relaxed text-slate-700">
            <p className="m-0 font-bold text-slate-900">¿Qué hace esta herramienta?</p>
            <ul className="mt-2 list-disc space-y-1 pl-5">
              <li>
                Consulta en vivo <strong>TIB v2 + TIB v1</strong> (incluyendo búsqueda unitaria para
                paquetes históricos como <code>WR000455753</code>) y elige siempre el registro con{' '}
                <strong>fecModify más reciente</strong>.
              </li>
              <li>
                Muestra una vista previa <strong>Antes → Después</strong> antes de escribir en base
                de datos.
              </li>
              <li>
                Actualiza únicamente los campos marcados arriba en <code>paquetes</code> y registra
                el movimiento <code>ACTUALIZACION_TIB</code> en <code>movimientos_kardex</code> (sin
                modificar <code>estado_amex</code>, ubicación física ni el Portal de Clientes).
              </li>
            </ul>
          </div>
        )}

        {(step === 'scanning' || step === 'applying') && (
          <div className="flex flex-col items-center justify-center gap-3 py-10 text-center">
            <Loader2 className="h-8 w-8 animate-spin text-blue-600" />
            <div className="text-sm font-extrabold text-slate-800">
              {step === 'scanning'
                ? 'Escaneando inventario activo contra TIB v1 + TIB v2...'
                : 'Aplicando cambios seleccionados en Módulo 3 y Kardex...'}
            </div>
            <div className="text-xs text-slate-500">
              {step === 'scanning'
                ? 'Verificando listas oficiales y consultando guías históricas por fecModify más reciente.'
                : 'Guardando cambios en paquetes y movimientos_kardex.'}
            </div>
          </div>
        )}

        {step === 'review' && scanSummary && (
          <div className="flex flex-col gap-3">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <div className="rounded-lg border border-slate-200 bg-white p-2.5">
                <div className="text-[11px] font-semibold text-slate-500">Activos evaluados</div>
                <div className="text-lg font-black text-slate-900">{scanSummary.totalEvaluados}</div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-white p-2.5">
                <div className="text-[11px] font-semibold text-slate-500">Con cambios en TIB</div>
                <div className="text-lg font-black text-amber-600">{visibleChanges.length}</div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-white p-2.5">
                <div className="text-[11px] font-semibold text-slate-500">Seleccionados</div>
                <div className="text-lg font-black text-blue-600">{selectedVisibleItems.length}</div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-white p-2.5">
                <div className="text-[11px] font-semibold text-slate-500">Consultados unitarios</div>
                <div className="text-lg font-black text-slate-700">
                  {scanSummary.consultadosUnitario}{' '}
                  <span className="text-[10px] font-semibold text-slate-400">
                    ({Math.round(scanSummary.durationMs / 100) / 10}s)
                  </span>
                </div>
              </div>
            </div>

            {visibleChanges.length === 0 ? (
              <div className="flex flex-col items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-6 text-center">
                <CheckCircle2 className="h-7 w-7 text-emerald-600" />
                <div className="text-sm font-extrabold text-emerald-900">
                  ¡Todo sincronizado en los campos seleccionados!
                </div>
                <div className="text-xs text-emerald-700">
                  No se detectaron diferencias entre Módulo 3 y TIB para los campos marcados.
                </div>
              </div>
            ) : (
              <div className="max-h-[380px] overflow-auto rounded-xl border border-slate-200">
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="sticky top-0 z-10 bg-slate-100 text-[11px] font-extrabold text-slate-700">
                    <tr>
                      <th className="w-9 border-b border-slate-200 p-2.5 text-center">
                        <input
                          type="checkbox"
                          checked={
                            visibleChanges.length > 0 &&
                            selectedVisibleItems.length === visibleChanges.length
                          }
                          onChange={toggleAllVisible}
                          className="h-3.5 w-3.5 accent-blue-600"
                          title="Seleccionar todos"
                        />
                      </th>
                      <th className="border-b border-slate-200 p-2.5">WR / Ubicación</th>
                      <th className="border-b border-slate-200 p-2.5">Diferencias (Antes → Después)</th>
                      <th className="border-b border-slate-200 p-2.5">Fuente TIB</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {visibleChanges.map(({ item, activeDiffs }) => {
                      const checked = selectedIds.has(item.id);
                      return (
                        <tr
                          key={item.id}
                          className={checked ? 'bg-blue-50/30 hover:bg-blue-50/60' : 'hover:bg-slate-50'}
                        >
                          <td className="p-2.5 text-center align-top">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleRow(item.id)}
                              className="mt-0.5 h-3.5 w-3.5 accent-blue-600"
                            />
                          </td>
                          <td className="p-2.5 align-top whitespace-nowrap">
                            <div className="font-mono font-extrabold text-slate-900">{item.wr}</div>
                            <span className="mt-1 inline-block rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-600">
                              {item.posicionEstante}
                            </span>
                          </td>
                          <td className="p-2.5 align-top">
                            <div className="flex flex-col gap-1.5">
                              {activeDiffs.map((d) => (
                                <div key={d.field} className="flex flex-wrap items-center gap-1.5">
                                  <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-extrabold text-slate-700">
                                    {d.label}:
                                  </span>
                                  <span className="rounded bg-red-50 px-1.5 py-0.5 text-red-700 line-through">
                                    {d.before}
                                  </span>
                                  <ArrowRight className="h-3 w-3 text-slate-400" />
                                  <span className="rounded bg-emerald-50 px-1.5 py-0.5 font-bold text-emerald-800">
                                    {d.after}
                                  </span>
                                </div>
                              ))}
                            </div>
                          </td>
                          <td className="p-2.5 align-top whitespace-nowrap">
                            <span
                              className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-extrabold ${
                                item.tibSource === 'tib_v1'
                                  ? 'bg-amber-100 text-amber-800'
                                  : 'bg-indigo-100 text-indigo-800'
                              }`}
                            >
                              {item.tibSource === 'tib_v1' ? 'TIB v1' : 'TIB v2'}
                            </span>
                            {item.fecModify && (
                              <div className="mt-1 text-[10px] text-slate-500">{item.fecModify}</div>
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
        )}

        {step === 'done' && applyResult && (
          <div className="flex flex-col items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-6 text-center">
            <CheckCircle2 className="h-8 w-8 text-emerald-600" />
            <div className="text-base font-black text-emerald-950">
              Cambios aplicados en Módulo 3
            </div>
            <div className="text-xs text-emerald-800">
              Se actualizaron <strong>{applyResult.totalActualizados}</strong> paquete(s) y se
              registraron <strong>{applyResult.kardexRegistrados}</strong> movimiento(s){' '}
              <code>ACTUALIZACION_TIB</code> en Kardex.
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
