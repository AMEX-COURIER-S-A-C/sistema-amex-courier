'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase/client';
import type { ItemCotejo } from '@/types';
import type { SheetTemplateMode } from '../types';
import { sheetsService } from '../services/sheets.service';
import {
  enqueueOfflineExtraMeta,
  enqueueOfflineRowOps,
  getOfflinePendingCount,
  getQueueRowKey,
  loadOfflineQueue,
  markOfflineExtraMetaSynced,
  markOfflineRowsSynced,
  reconcileOfflineTempIds,
  type PendingRowSyncOp
} from '../utils/sheetOfflineQueue';

interface UseSheetOfflineSyncProps {
  activeHojaId: string | null;
  templateMode: SheetTemplateMode;
  items: ItemCotejo[];
  setItems: React.Dispatch<React.SetStateAction<ItemCotejo[]>>;
}

let zxingWasmPrecached = false;

function isLikelyNetworkError(err: unknown): boolean {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return true;
  const msg =
    err && typeof err === 'object' && 'message' in err && typeof err.message === 'string'
      ? err.message.toLowerCase()
      : String(err || '').toLowerCase();
  return (
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('network request failed') ||
    msg.includes('load failed') ||
    msg.includes('err_internet_disconnected') ||
    msg.includes('fetch failed')
  );
}

export function useSheetOfflineSync({
  activeHojaId,
  templateMode,
  items,
  setItems
}: UseSheetOfflineSyncProps) {
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [pendingCount, setPendingCount] = useState<number>(0);
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [lastSyncError, setLastSyncError] = useState<string | null>(null);
  const [syncCompletedTick, setSyncCompletedTick] = useState<number>(0);

  const itemsRef = useRef<ItemCotejo[]>(items);
  itemsRef.current = items;

  const activeHojaIdRef = useRef<string | null>(activeHojaId);
  activeHojaIdRef.current = activeHojaId;

  const flushInFlightRef = useRef<boolean>(false);
  const needsReflushRef = useRef<boolean>(false);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const retryAttemptRef = useRef<number>(0);
  const inFlightOpsRef = useRef<number>(0);

  const clearRetryTimer = useCallback(() => {
    if (retryTimerRef.current) {
      clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
  }, []);

  const refreshPendingCount = useCallback((hojaId: string | null) => {
    if (!hojaId) {
      setPendingCount(0);
      return 0;
    }
    const count = getOfflinePendingCount(loadOfflineQueue(hojaId));
    setPendingCount(count);
    return count;
  }, []);

  const flushQueue = useCallback(
    async (explicitHojaId?: string) => {
      const targetHojaId = explicitHojaId || activeHojaIdRef.current;
      if (!targetHojaId) return;

      const currentQueue = loadOfflineQueue(targetHojaId);
      const totalPending = getOfflinePendingCount(currentQueue);
      setPendingCount(totalPending);
      if (totalPending === 0) {
        setLastSyncError(null);
        retryAttemptRef.current = 0;
        clearRetryTimer();
        return;
      }

      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setIsOnline(false);
        return;
      }

      if (flushInFlightRef.current) {
        needsReflushRef.current = true;
        return;
      }

      clearRetryTimer();
      flushInFlightRef.current = true;
      inFlightOpsRef.current += 1;
      setIsSyncing(true);

      try {
        const snapshotQueue = loadOfflineQueue(targetHojaId);
        const rowEntries = Object.entries(snapshotQueue.pendingRows);

        if (rowEntries.length > 0) {
          const upsertBatch: Array<Record<string, unknown>> = [];
          const upsertSnapshots: Array<{ key: string; actualizadoEn: string }> = [];

          const insertPayloads: Array<Record<string, unknown>> = [];
          const insertSnapshots: Array<{ key: string; actualizadoEn: string; orden: number }> = [];

          for (const [key, op] of rowEntries) {
            const latestItemAtIdx = itemsRef.current[op.itemIdx];
            const resolvedId =
              latestItemAtIdx &&
              latestItemAtIdx.hojaId === targetHojaId &&
              !latestItemAtIdx.id.startsWith('temp-') &&
              latestItemAtIdx.orden === op.orden
                ? latestItemAtIdx.id
                : !op.tempOrRealId.startsWith('temp-')
                ? op.tempOrRealId
                : null;

            if (resolvedId) {
              upsertBatch.push({
                id: resolvedId,
                hoja_id: targetHojaId,
                consignatario: op.consignatario,
                codigo_wr: op.codigoWr,
                casillero: op.casillero,
                tracking: op.tracking || null,
                peso_kg: op.pesoKg || 0,
                posicion_estante: op.posicionEstante || 'REC',
                notas: op.notas || null,
                estado: op.estado,
                veces_escaneado: op.vecesEscaneado,
                escaneado_en: op.escaneadoEn,
                escaneado_por: op.escaneadoPor,
                orden: op.orden,
                actualizado_en: op.actualizadoEn
              });
              upsertSnapshots.push({ key, actualizadoEn: op.actualizadoEn });
            } else {
              insertPayloads.push({
                hoja_id: targetHojaId,
                consignatario: op.consignatario,
                codigo_wr: op.codigoWr,
                casillero: op.casillero,
                tracking: op.tracking || null,
                peso_kg: op.pesoKg || 0,
                posicion_estante: op.posicionEstante || 'REC',
                notas: op.notas || null,
                estado: op.estado,
                veces_escaneado: op.vecesEscaneado,
                escaneado_en: op.escaneadoEn,
                escaneado_por: op.escaneadoPor,
                orden: op.orden
              });
              insertSnapshots.push({ key, actualizadoEn: op.actualizadoEn, orden: op.orden });
            }
          }

          if (upsertBatch.length > 0) {
            const { error } = await supabase
              .from('hojas_cotejo_items')
              .upsert(upsertBatch, { onConflict: 'id' });
            if (error) throw error;
            markOfflineRowsSynced(targetHojaId, upsertSnapshots);
          }

          if (insertPayloads.length > 0) {
            const { data: inserted, error } = await supabase
              .from('hojas_cotejo_items')
              .insert(insertPayloads)
              .select();
            if (error) throw error;

            const orderToRealId = new Map<number, string>();
            const insertedByOrder = new Map<
              number,
              { id: string; orden?: number; creado_en?: string; actualizado_en?: string }
            >();

            if (inserted && inserted.length > 0) {
              for (const row of inserted as Array<{
                id: string;
                orden?: number;
                creado_en?: string;
                actualizado_en?: string;
              }>) {
                if (typeof row.orden === 'number') {
                  orderToRealId.set(row.orden, row.id);
                  insertedByOrder.set(row.orden, row);
                }
              }

              if (activeHojaIdRef.current === targetHojaId) {
                setItems((prev) => {
                  const next = prev.map((it, idx) => {
                    const orderNum = it.orden || idx + 1;
                    const dbRow = insertedByOrder.get(orderNum);
                    if (dbRow && it.id.startsWith('temp-')) {
                      return {
                        ...it,
                        id: dbRow.id,
                        creadoEn: dbRow.creado_en || it.creadoEn,
                        actualizadoEn: dbRow.actualizado_en || it.actualizadoEn
                      };
                    }
                    return it;
                  });
                  itemsRef.current = next;
                  return next;
                });
              }
            }

            markOfflineRowsSynced(
              targetHojaId,
              insertSnapshots.map(({ key, actualizadoEn }) => ({ key, actualizadoEn }))
            );
            reconcileOfflineTempIds(targetHojaId, orderToRealId);
          }
        }

        // Sincronizar celdas extra G..Z / modo BLANK pendientes
        const latestBeforeMeta = loadOfflineQueue(targetHojaId);
        if (latestBeforeMeta.pendingExtraMeta) {
          const metaSnap = latestBeforeMeta.pendingExtraMeta;
          await sheetsService.saveSheetExtraMeta(
            targetHojaId,
            metaSnap.descripcion,
            metaSnap.extraCells,
            undefined,
            metaSnap.templateMode
          );
          markOfflineExtraMetaSynced(targetHojaId, metaSnap.updatedAt);
        }

        setLastSyncError(null);
        setIsOnline(true);
        retryAttemptRef.current = 0;
        const remaining = refreshPendingCount(targetHojaId);
        if (remaining > 0) {
          needsReflushRef.current = true;
        } else {
          setSyncCompletedTick((t) => t + 1);
        }
      } catch (err) {
        const netErr = isLikelyNetworkError(err);
        if (netErr) {
          if (typeof navigator !== 'undefined' && !navigator.onLine) {
            setIsOnline(false);
          }
          setLastSyncError(
            'Sin conexión estable: cambios guardados en este dispositivo, se subirán automáticamente.'
          );
        } else {
          const rawMsg =
            err && typeof err === 'object' && 'message' in err && typeof err.message === 'string'
              ? err.message
              : String(err || 'Error al sincronizar');
          setLastSyncError(rawMsg.slice(0, 150));
        }

        refreshPendingCount(targetHojaId);

        // Reintento automático con backoff exponencial si el navegador reporta red activa
        if (typeof navigator === 'undefined' || navigator.onLine) {
          const attempt = retryAttemptRef.current;
          retryAttemptRef.current = Math.min(attempt + 1, 5);
          const delayMs = Math.min(30_000, 3000 * Math.pow(2, attempt));
          clearRetryTimer();
          retryTimerRef.current = setTimeout(() => {
            retryTimerRef.current = null;
            void flushQueue(targetHojaId);
          }, delayMs);
        }
      } finally {
        flushInFlightRef.current = false;
        inFlightOpsRef.current = Math.max(0, inFlightOpsRef.current - 1);
        if (inFlightOpsRef.current === 0) {
          setIsSyncing(false);
        }

        if (needsReflushRef.current) {
          needsReflushRef.current = false;
          if (typeof navigator === 'undefined' || navigator.onLine) {
            void flushQueue(targetHojaId);
          }
        }
      }
    },
    [clearRetryTimer, refreshPendingCount, setItems]
  );

  // Encolar filas (persistencia inmediata en localStorage + intento de subida si hay red)
  const enqueueRows = useCallback(
    (ops: PendingRowSyncOp[], explicitHojaId?: string) => {
      const targetHojaId = explicitHojaId || activeHojaIdRef.current;
      if (!targetHojaId || ops.length === 0) return;

      const updated = enqueueOfflineRowOps(targetHojaId, ops);
      setPendingCount(getOfflinePendingCount(updated));

      if (typeof navigator === 'undefined' || navigator.onLine) {
        void flushQueue(targetHojaId);
      } else {
        setIsOnline(false);
      }
    },
    [flushQueue]
  );

  // Encolar extraCells (G..Z o modo BLANK) con respaldo offline
  const enqueueExtraCells = useCallback(
    (
      descripcion: string,
      extraCells: Record<string, string>,
      mode?: SheetTemplateMode,
      explicitHojaId?: string
    ) => {
      const targetHojaId = explicitHojaId || activeHojaIdRef.current;
      if (!targetHojaId) return;

      const updated = enqueueOfflineExtraMeta(targetHojaId, {
        descripcion,
        extraCells,
        templateMode: mode,
        updatedAt: new Date().toISOString()
      });
      setPendingCount(getOfflinePendingCount(updated));

      if (typeof navigator === 'undefined' || navigator.onLine) {
        void flushQueue(targetHojaId);
      } else {
        setIsOnline(false);
      }
    },
    [flushQueue]
  );

  // Al cambiar de hoja: revisar si ya tenía cambios pendientes guardados localmente e intentar subirlos
  useEffect(() => {
    clearRetryTimer();
    retryAttemptRef.current = 0;
    setLastSyncError(null);
    if (!activeHojaId) {
      setPendingCount(0);
      return;
    }
    const count = refreshPendingCount(activeHojaId);
    if (count > 0 && (typeof navigator === 'undefined' || navigator.onLine)) {
      void flushQueue(activeHojaId);
    }
  }, [activeHojaId, clearRetryTimer, flushQueue, refreshPendingCount]);

  // Listeners de conectividad online/offline -> auto-sincronización inmediata al reconectar
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const handleOnline = () => {
      setIsOnline(true);
      retryAttemptRef.current = 0;
      clearRetryTimer();
      const targetHojaId = activeHojaIdRef.current;
      if (targetHojaId && getOfflinePendingCount(loadOfflineQueue(targetHojaId)) > 0) {
        void flushQueue(targetHojaId);
      }
    };

    const handleOffline = () => {
      setIsOnline(false);
      clearRetryTimer();
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [clearRetryTimer, flushQueue]);

  // Protección beforeunload si hay cambios locales aún sin subir a Supabase
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (pendingCount <= 0 && !isSyncing) return;

    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [pendingCount, isSyncing]);

  // Precache silencioso del binario WASM de cámara (/wasm/zxing_reader.wasm)
  // para que en iOS/Android funcione el escáner con cámara aunque se corte la red antes de abrirla
  useEffect(() => {
    if (zxingWasmPrecached) return;
    if (!activeHojaId || templateMode === 'BLANK') return;
    if (typeof window === 'undefined' || typeof fetch !== 'function') return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;

    zxingWasmPrecached = true;
    void fetch('/wasm/zxing_reader.wasm', { cache: 'force-cache' }).catch(() => {
      zxingWasmPrecached = false;
    });
  }, [activeHojaId, templateMode]);

  // Helper de compatibilidad: limpia error visible al cerrarlo manualmente
  const clearSyncError = useCallback(() => {
    setLastSyncError(null);
  }, []);

  // Expone si la cola tiene una llave en vuelo (utilidad de depuración)
  const retryNow = useCallback(() => {
    retryAttemptRef.current = 0;
    clearRetryTimer();
    void flushQueue();
  }, [clearRetryTimer, flushQueue]);

  return {
    isOnline,
    pendingCount,
    isSyncing,
    lastSyncError,
    clearSyncError,
    syncCompletedTick,
    inFlightOpsRef,
    enqueueRows,
    enqueueExtraCells,
    flushQueue,
    retryNow,
    getQueueRowKey
  };
}
