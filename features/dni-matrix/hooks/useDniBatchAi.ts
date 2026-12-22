import { useState, useRef, useMemo, useCallback } from 'react';
import { dniDb, DniSlotData } from '@/lib/dni-matrix/db';
import { isUsableSlotImage, slotHasSideImage } from '@/lib/dni-matrix/export-utils';
import { sanitizeLocalSlot } from '@/lib/dni-matrix/validators';
import { compressImageForAi } from '@/lib/utils/imageCompressor';
import { BatchAiProgress } from '../types';

export interface SingleDniExtractOutcome {
  nombre_completo: string;
  dni: string;
  mrz_verified: boolean;
  needs_review: boolean;
  review_reason?: string;
}

interface BatchApiItemResponse {
  slotId: number;
  nombre_completo?: string;
  dni?: string;
  mrz_verified?: boolean;
  needs_review?: boolean;
  review_reason?: string;
}

interface UseDniBatchAiProps {
  totalSlots: number;
  slotsData: Record<number, DniSlotData>;
  slotsDataRef: React.MutableRefObject<Record<number, DniSlotData>>;
  updateSlotsBatch: (slots: DniSlotData[]) => Promise<void>;
  showToast: (text: string, type?: 'info' | 'success' | 'error') => void;
  playSound: (type: 'complete' | 'paste' | 'click' | 'error') => void;
}

const PARALLEL_CHUNKS = 3;
const MAX_BATCH_CHUNK_SIZE = 4;

export function buildBalancedChunks(queue: number[], isRetryMode = false): number[][] {
  if (queue.length === 0) return [];
  if (isRetryMode) {
    return queue.map((id) => [id]);
  }
  const numChunks = Math.ceil(queue.length / MAX_BATCH_CHUNK_SIZE);
  const baseSize = Math.floor(queue.length / numChunks);
  const remainder = queue.length % numChunks;
  const chunks: number[][] = [];
  let offset = 0;
  for (let i = 0; i < numChunks; i++) {
    const size = baseSize + (i < remainder ? 1 : 0);
    chunks.push(queue.slice(offset, offset + size));
    offset += size;
  }
  return chunks;
}

export function scoreDniOutcome(outcome: SingleDniExtractOutcome | null): number {
  if (!outcome) return -1;
  let score = 0;
  if (outcome.mrz_verified) score += 100;
  if (/^\d{8}$/.test(outcome.dni) || /^\d{9}$/.test(outcome.dni)) {
    score += 40;
  } else if (outcome.dni) {
    score += 10;
  }
  if (outcome.nombre_completo) {
    score += 30 + Math.min(20, outcome.nombre_completo.split(/\s+/).length * 5);
  }
  if (!outcome.needs_review) score += 25;
  return score;
}

export async function fetchWithLinkedTimeout(
  url: string,
  body: unknown,
  parentSignal: AbortSignal | undefined,
  timeoutMs: number
): Promise<Response> {
  const reqController = new AbortController();
  let timedOut = false;
  const onParentAbort = () => reqController.abort();

  if (parentSignal) {
    if (parentSignal.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    parentSignal.addEventListener('abort', onParentAbort, { once: true });
  }

  const timeoutId = setTimeout(() => {
    timedOut = true;
    reqController.abort();
  }, timeoutMs);

  try {
    return await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: reqController.signal,
    });
  } catch (err) {
    // Distinguir explícitamente timeout de red vs cancelación manual del usuario
    if (timedOut && !parentSignal?.aborted) {
      throw new DOMException('La solicitud tardó más de lo esperado.', 'TimeoutError');
    }
    throw err;
  } finally {
    clearTimeout(timeoutId);
    if (parentSignal) {
      parentSignal.removeEventListener('abort', onParentAbort);
    }
  }
}

async function callSingleExtractEndpoint(
  imageBase64: string,
  detail: 'auto' | 'high',
  parentSignal?: AbortSignal
): Promise<SingleDniExtractOutcome> {
  let attempt = 0;
  while (attempt < 2) {
    attempt++;
    const res = await fetchWithLinkedTimeout(
      '/api/ai/extract-dni-name',
      { imageBase64, detail },
      parentSignal,
      35_000
    );

    if (res.status === 401) {
      const err = new Error('Sesión no autorizada o expirada. Recarga la página e intenta de nuevo.');
      err.name = 'AuthError';
      throw err;
    }

    if ((res.status === 429 || res.status >= 500) && attempt < 2 && !parentSignal?.aborted) {
      await new Promise((r) => setTimeout(r, 700));
      continue;
    }

    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.success || (!data.nombre_completo && !data.dni)) {
      throw new Error(data?.error || 'AMEXito no detectó nombres ni DNI legibles en la imagen.');
    }

    return {
      nombre_completo: String(data.nombre_completo || '').toUpperCase().trim(),
      dni: String(data.dni || '').trim(),
      mrz_verified: Boolean(data.mrz_verified),
      needs_review: Boolean(data.needs_review),
      review_reason: data.review_reason ? String(data.review_reason) : undefined,
    };
  }

  throw new Error('No se pudo extraer datos del DNI.');
}

/**
 * Extrae un DNI individual directamente en alta nitidez (1280px, q=0.88, detail='high')
 * para máxima precisión en apellidos pequeños o fotos con reflejo, con 1 reintento automático
 * a mayor resolución (1500px, q=0.92) SOLO cuando falla la verificación MRZ o el documento queda dudoso.
 */
export async function extractSingleDniWithSmartRetry(
  imageDataUrl: string,
  rotation: number,
  options?: {
    signal?: AbortSignal;
    highResOnly?: boolean;
  }
): Promise<SingleDniExtractOutcome> {
  const signal = options?.signal;

  if (options?.highResOnly) {
    const hiResImg = await compressImageForAi(imageDataUrl, 1280, 0.9, rotation);
    return callSingleExtractEndpoint(hiResImg, 'high', signal);
  }

  const sharpImg = await compressImageForAi(imageDataUrl, 1280, 0.88, rotation);
  let firstOutcome: SingleDniExtractOutcome | null = null;
  let firstError: unknown = null;

  try {
    firstOutcome = await callSingleExtractEndpoint(sharpImg, 'high', signal);
  } catch (err) {
    if (err instanceof Error && (err.name === 'AuthError' || (err.name === 'AbortError' && signal?.aborted))) {
      throw err;
    }
    firstError = err;
  }

  // Si salió claro y verificado (sin necesidad de revisión), terminamos en 1 sola llamada
  if (firstOutcome && !firstOutcome.needs_review && firstOutcome.nombre_completo && firstOutcome.dni) {
    return firstOutcome;
  }

  if (signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }

  // Reintento único en máxima nitidez para casos dudosos / reflejo / segundo apellido borroso
  try {
    const ultraResImg = await compressImageForAi(imageDataUrl, 1500, 0.92, rotation);
    const secondOutcome = await callSingleExtractEndpoint(ultraResImg, 'high', signal);
    return scoreDniOutcome(secondOutcome) >= scoreDniOutcome(firstOutcome)
      ? secondOutcome
      : (firstOutcome as SingleDniExtractOutcome);
  } catch (secondErr) {
    if (firstOutcome) return firstOutcome;
    throw firstError || secondErr;
  }
}

async function callBatchExtractEndpoint(
  items: Array<{ slotId: number; imageBase64: string }>,
  parentSignal: AbortSignal
): Promise<Map<number, SingleDniExtractOutcome>> {
  let attempt = 0;
  while (attempt < 2) {
    attempt++;
    const res = await fetchWithLinkedTimeout(
      '/api/ai/extract-dni-batch',
      { items, detail: 'high' },
      parentSignal,
      65_000
    );

    if (res.status === 401) {
      const err = new Error('Sesión no autorizada o expirada. Recarga la página e intenta de nuevo.');
      err.name = 'AuthError';
      throw err;
    }

    if ((res.status === 429 || res.status >= 500) && attempt < 2 && !parentSignal.aborted) {
      await new Promise((r) => setTimeout(r, 900));
      continue;
    }

    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.success || !Array.isArray(data.items)) {
      throw new Error(data?.error || 'Error al procesar paquete de DNIs.');
    }

    const map = new Map<number, SingleDniExtractOutcome>();
    for (const raw of data.items as BatchApiItemResponse[]) {
      map.set(Number(raw.slotId), {
        nombre_completo: String(raw.nombre_completo || '').toUpperCase().trim(),
        dni: String(raw.dni || '').trim(),
        mrz_verified: Boolean(raw.mrz_verified),
        needs_review: Boolean(raw.needs_review),
        review_reason: raw.review_reason ? String(raw.review_reason) : undefined,
      });
    }
    return map;
  }

  throw new Error('No se pudo procesar el paquete de DNIs.');
}

export function useDniBatchAi({
  totalSlots,
  slotsData,
  slotsDataRef,
  updateSlotsBatch,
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
  const [rawFailedSlotIds, setRawFailedSlotIds] = useState<number[]>([]);
  const [rawReviewSlotIds, setRawReviewSlotIds] = useState<number[]>([]);

  const abortControllerRef = useRef<AbortController | null>(null);

  const pendingSlotIds = useMemo(() => {
    const ids: number[] = [];
    for (let id = 1; id <= totalSlots; id++) {
      const s = slotsData[id];
      if (!s || !slotHasSideImage(s, 'anverso')) continue;
      const missingLabel = !s.label || !s.label.trim();
      const missingDni = !s.dni || !s.dni.trim();
      if (missingLabel || missingDni) {
        ids.push(id);
      }
    }
    return ids;
  }, [slotsData, totalSlots]);

  // Limpiar automáticamente chips de fallidos si el usuario borró la foto o completó el cupo manualmente
  const failedSlotIds = useMemo(() => {
    return rawFailedSlotIds.filter((id) => {
      if (id > totalSlots) return false;
      const s = slotsData[id];
      if (!s || !slotHasSideImage(s, 'anverso')) return false;
      return !s.label?.trim() || !s.dni?.trim();
    });
  }, [rawFailedSlotIds, slotsData, totalSlots]);

  const reviewSlotIds = useMemo(() => {
    const failedSet = new Set(failedSlotIds);
    return rawReviewSlotIds.filter((id) => {
      if (id > totalSlots || failedSet.has(id)) return false;
      const s = slotsData[id];
      return Boolean(s && slotHasSideImage(s, 'anverso'));
    });
  }, [rawReviewSlotIds, failedSlotIds, slotsData, totalSlots]);

  const dismissBatchIssues = useCallback(() => {
    setRawFailedSlotIds([]);
    setRawReviewSlotIds([]);
  }, []);

  const cancelBatchExtract = useCallback(() => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      showToast('Cancelando extracción en lote...', 'info');
    }
  }, [showToast]);

  const executeBatchQueue = useCallback(
    async (queue: number[], isRetryMode = false) => {
      if (isBatchRunning) return;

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

      const startedAt = performance.now();
      setIsBatchRunning(true);
      setBatchProgress({ completed: 0, total: queue.length, succeeded: 0, failed: 0 });
      if (!isRetryMode) {
        setRawFailedSlotIds([]);
        setRawReviewSlotIds([]);
      }
      playSound('click');
      showToast(
        isRetryMode
          ? `🔁 Reintentando ${queue.length} expediente(s) en alta nitidez...`
          : `⚡ Extrayendo ${queue.length} expediente(s) en paquetes rápidos con AMEXito IA...`,
        'info'
      );

      // En modo reintento vamos directo en alta nitidez (1 por llamada, hasta 3 en paralelo);
      // en lote normal, paquetes balanceados de hasta 4 DNIs (hasta 3 paquetes en paralelo)
      const chunks = buildBalancedChunks(queue, isRetryMode);

      let chunkCursor = 0;
      let completed = 0;
      let succeeded = 0;
      let failed = 0;
      const runFailedIds = new Set<number>();
      const runReviewIds = new Set<number>();
      const runFixedIds = new Set<number>();

      const processChunk = async (slotIds: number[]) => {
        if (controller.signal.aborted) return;

        const validSlots: Array<{ slotId: number; anverso: string; rotation: number }> = [];
        for (const id of slotIds) {
          const s = slotsDataRef.current[id];
          let anversoSrc = s && isUsableSlotImage(s.anverso) ? s.anverso : null;
          if (!anversoSrc && s?.hasAnverso) {
            const loaded = await dniDb.loadSlot(id);
            if (loaded) {
              const clean = sanitizeLocalSlot(loaded);
              if (isUsableSlotImage(clean.anverso)) {
                anversoSrc = clean.anverso;
              }
            }
          }
          if (s && anversoSrc) {
            validSlots.push({ slotId: id, anverso: anversoSrc, rotation: s.anversoRotation || 0 });
          } else {
            completed++;
          }
        }

        if (validSlots.length === 0) {
          setBatchProgress({ completed, total: queue.length, succeeded, failed });
          return;
        }

        const outcomes = new Map<number, SingleDniExtractOutcome | null>();

        const rescueSlotsInParallel = async (
          entries: Array<{ slotId: number; anverso: string; rotation: number }>,
          existingMap?: Map<number, SingleDniExtractOutcome | null>
        ) => {
          await Promise.all(
            entries.map(async (entry) => {
              if (controller.signal.aborted) return;
              const initial = existingMap?.get(entry.slotId) || null;
              const isUsable = Boolean(initial && (initial.nombre_completo || initial.dni));
              try {
                const hiRes = await extractSingleDniWithSmartRetry(entry.anverso, entry.rotation, {
                  signal: controller.signal,
                  highResOnly: true,
                });
                const winner =
                  scoreDniOutcome(hiRes) >= scoreDniOutcome(initial) ? hiRes : initial;
                outcomes.set(entry.slotId, winner);
              } catch (fbErr) {
                if (controller.signal.aborted) return;
                if (fbErr instanceof Error && fbErr.name === 'AuthError') {
                  controller.abort();
                  showToast(`⚠️ ${fbErr.message}`, 'error');
                  return;
                }
                outcomes.set(entry.slotId, isUsable ? initial : null);
              }
            })
          );
        };

        if (isRetryMode || validSlots.length === 1) {
          // Alta nitidez directa para 1 solo DNI o reintento de fallidos
          for (const entry of validSlots) {
            if (controller.signal.aborted) return;
            try {
              const res = await extractSingleDniWithSmartRetry(entry.anverso, entry.rotation, {
                signal: controller.signal,
                highResOnly: isRetryMode,
              });
              outcomes.set(entry.slotId, res);
            } catch (err) {
              if (controller.signal.aborted) return;
              if (err instanceof Error && err.name === 'AuthError') {
                controller.abort();
                showToast(`⚠️ ${err.message}`, 'error');
                return;
              }
              outcomes.set(entry.slotId, null);
            }
          }
        } else {
          // Paquete multi-imagen (hasta 4 DNIs en 1 sola llamada API)
          try {
            const preparedItems = await Promise.all(
              validSlots.map(async (entry) => ({
                slotId: entry.slotId,
                imageBase64: await compressImageForAi(entry.anverso, 896, 0.78, entry.rotation),
              }))
            );

            if (controller.signal.aborted) return;

            const batchMap = await callBatchExtractEndpoint(preparedItems, controller.signal);

            // Fallback individual automático en alta nitidez en PARALELO solo para ítems vacíos o por revisar
            const needsFallback: Array<{ slotId: number; anverso: string; rotation: number }> = [];
            for (const entry of validSlots) {
              const initial = batchMap.get(entry.slotId) || null;
              const isUsable = Boolean(initial && (initial.nombre_completo || initial.dni));

              if (isUsable && initial && !initial.needs_review) {
                outcomes.set(entry.slotId, initial);
              } else {
                needsFallback.push(entry);
              }
            }

            if (needsFallback.length > 0 && !controller.signal.aborted) {
              await rescueSlotsInParallel(needsFallback, batchMap);
            }
          } catch (chunkErr) {
            if (controller.signal.aborted) return;
            if (chunkErr instanceof Error && chunkErr.name === 'AuthError') {
              controller.abort();
              showToast(`⚠️ ${chunkErr.message}`, 'error');
              return;
            }
            // Si falló o expiró el paquete completo, rescatar individualmente cada cupo en paralelo
            await rescueSlotsInParallel(validSlots);
          }
        }

        if (controller.signal.aborted) return;

        // Guardar todo el paquete en una única transacción IndexedDB y 1 solo render React
        const slotsToSave: DniSlotData[] = [];
        for (const entry of validSlots) {
          const outcome = outcomes.get(entry.slotId) || null;
          if (outcome && (outcome.nombre_completo || outcome.dni)) {
            const latest = slotsDataRef.current[entry.slotId] || { id: entry.slotId };
            const nextLabel = latest.label?.trim() ? latest.label : outcome.nombre_completo;
            const nextDni = latest.dni?.trim() ? latest.dni : outcome.dni;

            slotsToSave.push({
              ...latest,
              label: nextLabel,
              dni: nextDni,
            });
            succeeded++;
            runFixedIds.add(entry.slotId);
            if (outcome.needs_review) {
              runReviewIds.add(entry.slotId);
            }
          } else {
            failed++;
            runFailedIds.add(entry.slotId);
          }
          completed++;
        }

        if (slotsToSave.length > 0) {
          await updateSlotsBatch(slotsToSave);
        }

        setBatchProgress({ completed, total: queue.length, succeeded, failed });
      };

      const runWorker = async () => {
        while (chunkCursor < chunks.length && !controller.signal.aborted) {
          const nextChunk = chunks[chunkCursor++];
          await processChunk(nextChunk);
        }
      };

      try {
        const workers = Array.from(
          { length: Math.min(PARALLEL_CHUNKS, chunks.length) },
          () => runWorker()
        );
        await Promise.all(workers);

        const elapsedSec = ((performance.now() - startedAt) / 1000).toFixed(1);

        if (isRetryMode) {
          setRawFailedSlotIds((prev) =>
            Array.from(new Set([...prev.filter((id) => !runFixedIds.has(id)), ...runFailedIds])).sort(
              (a, b) => a - b
            )
          );
          setRawReviewSlotIds((prev) =>
            Array.from(new Set([...prev.filter((id) => !runFixedIds.has(id)), ...runReviewIds])).sort(
              (a, b) => a - b
            )
          );
        } else {
          setRawFailedSlotIds(Array.from(runFailedIds).sort((a, b) => a - b));
          setRawReviewSlotIds(Array.from(runReviewIds).sort((a, b) => a - b));
        }

        if (controller.signal.aborted) {
          showToast(
            `Extracción cancelada (${succeeded} completados de ${queue.length} en ${elapsedSec}s).`,
            'info'
          );
        } else if (failed === 0 && runReviewIds.size === 0) {
          playSound('complete');
          showToast(
            `🤖 ¡Lote completado en ${elapsedSec}s! ${succeeded} expediente(s) extraídos con éxito.`,
            'success'
          );
        } else if (failed === 0 && runReviewIds.size > 0) {
          playSound('complete');
          showToast(
            `🤖 Lote en ${elapsedSec}s: ${succeeded} extraídos (${runReviewIds.size} sugeridos para revisión rápida).`,
            'info'
          );
        } else {
          playSound(succeeded > 0 ? 'complete' : 'error');
          showToast(
            `Extracción finalizada (${elapsedSec}s): ${succeeded} OK, ${failed} fallido(s). Revisa los cupos marcados.`,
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
    },
    [isBatchRunning, slotsDataRef, updateSlotsBatch, showToast, playSound]
  );

  const startBatchExtract = useCallback(async () => {
    await executeBatchQueue([...pendingSlotIds], false);
  }, [executeBatchQueue, pendingSlotIds]);

  const retryFailedExtract = useCallback(async () => {
    const targets = Array.from(new Set([...failedSlotIds, ...reviewSlotIds])).sort((a, b) => a - b);
    await executeBatchQueue(targets, true);
  }, [executeBatchQueue, failedSlotIds, reviewSlotIds]);

  return {
    isBatchRunning,
    batchProgress,
    pendingCount: pendingSlotIds.length,
    failedSlotIds,
    reviewSlotIds,
    startBatchExtract,
    retryFailedExtract,
    dismissBatchIssues,
    cancelBatchExtract,
  };
}
