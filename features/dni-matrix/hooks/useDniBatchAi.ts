import { useState, useRef, useMemo, useCallback } from 'react';
import { DniSlotData } from '@/lib/dni-matrix/db';
import { isUsableSlotImage } from '@/lib/dni-matrix/export-utils';
import { compressImageForAi } from '@/lib/utils/imageCompressor';
import { BatchAiProgress } from '../types';

interface UseDniBatchAiProps {
  totalSlots: number;
  slotsData: Record<number, DniSlotData>;
  slotsDataRef: React.MutableRefObject<Record<number, DniSlotData>>;
  updateSlot: (slot: DniSlotData) => Promise<void>;
  showToast: (text: string, type?: 'info' | 'success' | 'error') => void;
  playSound: (type: 'complete' | 'paste' | 'click' | 'error') => void;
}

const BATCH_CONCURRENCY = 3;

async function extractSingleSlotWithRetry(
  imageDataUrl: string,
  rotation: number,
  signal: AbortSignal
): Promise<{ nombre_completo: string; dni: string }> {
  const optimizedImage = await compressImageForAi(imageDataUrl, 1024, 0.8, rotation);

  let attempt = 0;
  while (attempt < 2) {
    if (signal.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }

    attempt++;
    const reqController = new AbortController();
    const onParentAbort = () => reqController.abort();
    signal.addEventListener('abort', onParentAbort, { once: true });
    const timeoutId = setTimeout(() => reqController.abort(), 25000);

    try {
      const res = await fetch('/api/ai/extract-dni-name', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ imageBase64: optimizedImage }),
        signal: reqController.signal,
      });

      clearTimeout(timeoutId);
      signal.removeEventListener('abort', onParentAbort);

      if ((res.status === 429 || res.status >= 500) && attempt < 2 && !signal.aborted) {
        await new Promise((r) => setTimeout(r, 1200));
        continue;
      }

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success || (!data.nombre_completo && !data.dni)) {
        throw new Error(data?.error || 'Sin datos legibles');
      }

      return {
        nombre_completo: String(data.nombre_completo || '').toUpperCase().trim(),
        dni: String(data.dni || '').trim(),
      };
    } catch (err) {
      clearTimeout(timeoutId);
      signal.removeEventListener('abort', onParentAbort);
      if (signal.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }
      if (attempt < 2) {
        await new Promise((r) => setTimeout(r, 1000));
        continue;
      }
      throw err;
    }
  }

  throw new Error('No se pudo extraer');
}

export function useDniBatchAi({
  totalSlots,
  slotsData,
  slotsDataRef,
  updateSlot,
  showToast,
  playSound,
}: UseDniBatchAiProps) {
  const [isBatchRunning, setIsBatchRunning] = useState<boolean>(false);
  const [batchProgress, setBatchProgress] = useState<BatchAiProgress>({
    completed: 0,
    total: 0,
    succeeded: 0,
    failed: 0,
  });

  const abortControllerRef = useRef<AbortController | null>(null);

  const pendingSlotIds = useMemo(() => {
    const ids: number[] = [];
    for (let id = 1; id <= totalSlots; id++) {
      const s = slotsData[id];
      if (!s || !isUsableSlotImage(s.anverso)) continue;
      const missingLabel = !s.label || !s.label.trim();
      const missingDni = !s.dni || !s.dni.trim();
      if (missingLabel || missingDni) {
        ids.push(id);
      }
    }
    return ids;
  }, [slotsData, totalSlots]);

  const cancelBatchExtract = useCallback(() => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      showToast('Cancelando extracción en lote...', 'info');
    }
  }, [showToast]);

  const startBatchExtract = useCallback(async () => {
    if (isBatchRunning) return;

    const queue = [...pendingSlotIds];
    if (queue.length === 0) {
      showToast('Todos los cupos con anverso ya tienen Nombre y DNI registrados.', 'info');
      return;
    }

    const controller = new AbortController();
    abortControllerRef.current = controller;

    if (typeof window !== 'undefined') {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (window as any).__AMEX_AI_EXTRACTION_ACTIVE__ = true;
    }

    setIsBatchRunning(true);
    setBatchProgress({ completed: 0, total: queue.length, succeeded: 0, failed: 0 });
    playSound('click');
    showToast(`🤖 Iniciando extracción masiva en ${queue.length} expediente(s)...`, 'info');

    let cursor = 0;
    let completed = 0;
    let succeeded = 0;
    let failed = 0;

    const runWorker = async () => {
      while (cursor < queue.length && !controller.signal.aborted) {
        const slotId = queue[cursor++];
        const currentAtStart = slotsDataRef.current[slotId];

        if (!currentAtStart || !isUsableSlotImage(currentAtStart.anverso)) {
          completed++;
          setBatchProgress({ completed, total: queue.length, succeeded, failed });
          continue;
        }

        try {
          const result = await extractSingleSlotWithRetry(
            currentAtStart.anverso,
            currentAtStart.anversoRotation || 0,
            controller.signal
          );

          if (!controller.signal.aborted) {
            const latest = slotsDataRef.current[slotId] || currentAtStart;
            const nextLabel = latest.label?.trim() ? latest.label : result.nombre_completo;
            const nextDni = latest.dni?.trim() ? latest.dni : result.dni;

            await updateSlot({
              ...latest,
              label: nextLabel,
              dni: nextDni,
            });
            succeeded++;
          }
        } catch (err) {
          if (err instanceof Error && err.name === 'AbortError') {
            break;
          }
          failed++;
        } finally {
          if (!controller.signal.aborted) {
            completed++;
            setBatchProgress({ completed, total: queue.length, succeeded, failed });
          }
        }
      }
    };

    try {
      const workers = Array.from(
        { length: Math.min(BATCH_CONCURRENCY, queue.length) },
        () => runWorker()
      );
      await Promise.all(workers);

      if (controller.signal.aborted) {
        showToast(
          `Extracción cancelada (${succeeded} completados de ${queue.length}).`,
          'info'
        );
      } else if (failed === 0) {
        playSound('complete');
        showToast(`🤖 ¡Lote completado! ${succeeded} expediente(s) extraídos con éxito.`, 'success');
      } else {
        playSound(succeeded > 0 ? 'complete' : 'error');
        showToast(
          `Extracción finalizada: ${succeeded} con éxito, ${failed} sin datos legibles.`,
          succeeded > 0 ? 'info' : 'error'
        );
      }
    } finally {
      abortControllerRef.current = null;
      setIsBatchRunning(false);
      if (typeof window !== 'undefined') {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (window as any).__AMEX_AI_EXTRACTION_ACTIVE__ = false;
      }
    }
  }, [isBatchRunning, pendingSlotIds, slotsDataRef, updateSlot, showToast, playSound]);

  return {
    isBatchRunning,
    batchProgress,
    pendingCount: pendingSlotIds.length,
    startBatchExtract,
    cancelBatchExtract,
  };
}
