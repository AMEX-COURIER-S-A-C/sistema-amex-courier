import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { saveAs } from 'file-saver';
import { dniDb, DniSlotData } from '@/lib/dni-matrix/db';
import { DniPrintSize } from '@/lib/dni-matrix/docx-exporter';
import { getLimaDateString, isUsableSlotImage, slotHasSideImage } from '@/lib/dni-matrix/export-utils';
import {
  DEFAULT_PREVIEW_ZOOM,
  DNI_RAM_IMAGE_CACHE_LIMIT,
  PREVIEW_ZOOM_MIGRATION_KEY,
  evictExcessSlotImagesFromState,
  findDuplicateDnis,
  matchesSlotSearch,
  normalizePreviewZoomSetting,
  normalizePrintSizeSetting,
  parseLocalBackup,
  sanitizeLocalSlot,
  serializeLocalBackup,
} from '@/lib/dni-matrix/validators';
import {
  ToastMessage,
  DniFilterType,
  ZoomImageState,
  CropTargetState,
  DniStats,
  LocalSaveStatus,
} from '../types';
import { compressImageForAi } from '@/lib/utils/imageCompressor';
import { extractSingleDniWithSmartRetry } from './useDniBatchAi';

/** Umbral de compresión al pegar (~250 KB binarios ≈ 340,000 caracteres Base64). */
export const DNI_PASTE_COMPRESS_THRESHOLD_CHARS = 340_000;
export const DNI_PASTE_MAX_WIDTH = 1280;
export const DNI_PASTE_JPEG_QUALITY = 0.84;

function fetchBlobUrlAsBase64(url: string): Promise<string> {
  return fetch(url)
    .then((res) => res.blob())
    .then(
      (blob) =>
        new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result as string);
          reader.onerror = reject;
          reader.readAsDataURL(blob);
        })
    );
}

function convertImageUrlToBase64(url: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (/^https?:\/\//i.test(url)) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => {
      let canvas: HTMLCanvasElement | null = null;
      try {
        canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth || img.width;
        canvas.height = img.naturalHeight || img.height;
        const ctx = canvas.getContext('2d');
        if (!ctx) return reject('No canvas context');
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.9);
        resolve(dataUrl);
      } catch {
        fetchBlobUrlAsBase64(url).then(resolve).catch(reject);
      } finally {
        if (canvas) {
          canvas.width = 0;
          canvas.height = 0;
        }
      }
    };
    img.onerror = () => {
      fetchBlobUrlAsBase64(url).then(resolve).catch(reject);
    };
    img.src = url;
  });
}

export function useDniMatrixState(
  _currentUser?: { nombre?: string; email?: string; rol?: string; id?: string } | null
) {
  void _currentUser;

  const [totalSlots, setTotalSlots] = useState<number>(100);
  const [printSize, setPrintSize] = useState<DniPrintSize>('xlarge');
  const [activeSlotId, setActiveSlotIdState] = useState<number>(1);
  const [focusedSide, setFocusedSide] = useState<'anverso' | 'reverso' | null>(null);
  const [localSaveStatus, setLocalSaveStatus] = useState<LocalSaveStatus>('saved');

  const textSaveTimersRef = useRef<Map<number, ReturnType<typeof setTimeout>>>(new Map());
  const pendingTextSlotsRef = useRef<Map<number, DniSlotData>>(new Map());
  const audioCtxRef = useRef<AudioContext | null>(null);

  const [slotsData, setSlotsData] = useState<Record<number, DniSlotData>>({});
  const slotsDataRef = useRef<Record<number, DniSlotData>>(slotsData);
  const activeSlotRef = useRef<number>(activeSlotId);

  useEffect(() => {
    slotsDataRef.current = slotsData;
  }, [slotsData]);

  useEffect(() => {
    activeSlotRef.current = activeSlotId;
  }, [activeSlotId]);

  const flushPendingTextSaves = useCallback(() => {
    textSaveTimersRef.current.forEach((timer) => clearTimeout(timer));
    textSaveTimersRef.current.clear();

    const pendingList = Array.from(pendingTextSlotsRef.current.values());
    pendingTextSlotsRef.current.clear();

    if (pendingList.length === 0) return;

    setLocalSaveStatus('saving');
    void dniDb.saveSlotsBatch(pendingList).then((ok) => {
      setLocalSaveStatus(ok ? 'saved' : 'error');
    });
  }, []);

  const setActiveSlotId = useCallback(
    (idOrFn: number | ((prev: number) => number)) => {
      flushPendingTextSaves();
      setActiveSlotIdState((prev) => {
        const nextId = typeof idOrFn === 'function' ? idOrFn(prev) : idOrFn;
        dniDb.saveSetting('activeSlotId', nextId).catch(() => {});
        return nextId;
      });
    },
    [flushPendingTextSaves]
  );

  const [currentFilter, setCurrentFilter] = useState<DniFilterType>('all');
  const [soundEnabled, setSoundEnabled] = useState<boolean>(true);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [isExtractingName, setIsExtractingName] = useState<boolean>(false);

  // Modals state
  const [showConfigModal, setShowConfigModal] = useState<boolean>(false);
  const [showPreviewModal, setShowPreviewModal] = useState<boolean>(false);
  const [showPdfModal, setShowPdfModal] = useState<boolean>(false);
  const [showAmexLinkModal, setShowAmexLinkModal] = useState<boolean>(false);
  const [showDeleteConfirmModal, setShowDeleteConfirmModal] = useState<boolean>(false);

  const [zoomImage, setZoomImage] = useState<ZoomImageState | null>(null);
  const [cropTarget, setCropTarget] = useState<CropTargetState | null>(null);
  const [previewZoom, setPreviewZoomState] = useState<number>(DEFAULT_PREVIEW_ZOOM);
  const [dragHoverSide, setDragHoverSide] = useState<'anverso' | 'reverso' | 'surface' | null>(null);

  const setPreviewZoom = useCallback((zoomOrFn: number | ((prev: number) => number)) => {
    setPreviewZoomState((prev) => {
      const nextZoom = typeof zoomOrFn === 'function' ? zoomOrFn(prev) : zoomOrFn;
      dniDb.saveSetting('previewZoom', nextZoom).catch(() => {});
      dniDb.saveSetting(PREVIEW_ZOOM_MIGRATION_KEY, true).catch(() => {});
      return nextZoom;
    });
  }, []);

  // Flush debounced text saves on unmount
  useEffect(() => {
    return () => {
      flushPendingTextSaves();
      if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
        audioCtxRef.current.close().catch(() => {});
        audioCtxRef.current = null;
      }
    };
  }, [flushPendingTextSaves]);

  // Toast helper
  const showToast = useCallback((text: string, type: 'info' | 'success' | 'error' = 'info') => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev, { id, text, type }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3200);
  }, []);

  // Web Audio API feedback (singleton AudioContext + tono para errores)
  const playSound = useCallback(
    (type: 'complete' | 'paste' | 'click' | 'error') => {
      if (!soundEnabled || typeof window === 'undefined') return;
      try {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
        if (!AudioCtx) return;

        if (!audioCtxRef.current || audioCtxRef.current.state === 'closed') {
          audioCtxRef.current = new AudioCtx();
        }
        const ctx = audioCtxRef.current;
        if (ctx.state === 'suspended') {
          ctx.resume().catch(() => {});
        }

        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.connect(gain);
        gain.connect(ctx.destination);

        if (type === 'complete') {
          osc.type = 'sine';
          osc.frequency.setValueAtTime(587.33, ctx.currentTime);
          osc.frequency.setValueAtTime(880.0, ctx.currentTime + 0.1);
          gain.gain.setValueAtTime(0.2, ctx.currentTime);
          gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.4);
          osc.start(ctx.currentTime);
          osc.stop(ctx.currentTime + 0.4);
        } else if (type === 'paste') {
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(440, ctx.currentTime);
          gain.gain.setValueAtTime(0.12, ctx.currentTime);
          gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.16);
          osc.start(ctx.currentTime);
          osc.stop(ctx.currentTime + 0.16);
        } else if (type === 'click') {
          osc.type = 'sine';
          osc.frequency.setValueAtTime(320, ctx.currentTime);
          gain.gain.setValueAtTime(0.05, ctx.currentTime);
          gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.08);
          osc.start(ctx.currentTime);
          osc.stop(ctx.currentTime + 0.08);
        } else if (type === 'error') {
          osc.type = 'sawtooth';
          osc.frequency.setValueAtTime(220, ctx.currentTime);
          osc.frequency.setValueAtTime(165, ctx.currentTime + 0.12);
          gain.gain.setValueAtTime(0.12, ctx.currentTime);
          gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.28);
          osc.start(ctx.currentTime);
          osc.stop(ctx.currentTime + 0.28);
        }
      } catch {
        // Silencioso
      }
    },
    [soundEnabled]
  );

  // Carga inicial 100 % local en paralelo desde IndexedDB (sin latencia ni llamadas a la nube)
  useEffect(() => {
    let isMounted = true;
    async function initData() {
      try {
        const [
          savedSlots,
          savedTotal,
          savedSound,
          savedPrintSize,
          savedZoom,
          hasMigratedZoom,
          savedActiveSlot,
        ] = await Promise.all([
          dniDb.loadAllSlots(),
          dniDb.getSetting<number>('totalSlots', 100),
          dniDb.getSetting<boolean>('soundEnabled', true),
          dniDb.getSetting<string | null>('dniPrintSize', null),
          dniDb.getSetting<number | null>('previewZoom', null),
          dniDb.getSetting<boolean>(PREVIEW_ZOOM_MIGRATION_KEY, false),
          dniDb.getSetting<number>('activeSlotId', 1),
        ]);

        if (!isMounted) return;

        const effectiveTotal = savedTotal || 100;
        const initialActiveSlot =
          savedActiveSlot && savedActiveSlot >= 1 && savedActiveSlot <= effectiveTotal
            ? savedActiveSlot
            : 1;

        const localMap: Record<number, DniSlotData> = {};
        for (const rawSlot of savedSlots) {
          const clean = sanitizeLocalSlot(rawSlot);
          if (clean.anverso || clean.reverso || clean.label || clean.dni) {
            localMap[clean.id] = clean;
          }
        }

        if (Object.keys(localMap).length > 0) {
          // Liberar Base64 de cupos fuera de la ventana LRU para evitar picos de RAM al abrir lotes grandes
          setSlotsData(
            evictExcessSlotImagesFromState(localMap, [initialActiveSlot], DNI_RAM_IMAGE_CACHE_LIMIT)
          );
        }

        setTotalSlots(effectiveTotal);
        setSoundEnabled(savedSound);

        const effectivePrintSize = normalizePrintSizeSetting(savedPrintSize);
        setPrintSize(effectivePrintSize);
        if (savedPrintSize !== effectivePrintSize) {
          dniDb.saveSetting('dniPrintSize', effectivePrintSize).catch(() => {});
        }

        const effectiveZoom = normalizePreviewZoomSetting(savedZoom, hasMigratedZoom);
        setPreviewZoomState(effectiveZoom);
        if (savedZoom !== effectiveZoom) {
          dniDb.saveSetting('previewZoom', effectiveZoom).catch(() => {});
        }
        if (!hasMigratedZoom) {
          dniDb.saveSetting(PREVIEW_ZOOM_MIGRATION_KEY, true).catch(() => {});
        }

        if (initialActiveSlot !== 1) {
          setActiveSlotIdState(initialActiveSlot);
        }

        setLocalSaveStatus('saved');
      } catch (err) {
        console.error('[DNI Matrix] Error cargando almacenamiento local:', err);
        if (isMounted) setLocalSaveStatus('error');
      }
    }
    void initData();
    return () => {
      isMounted = false;
    };
  }, []);

  // Rehidratar bajo demanda desde IndexedDB cuando el usuario navega a un cupo cuyas imágenes
  // fueron liberadas de la caché LRU en RAM (toma ~1-3ms locales)
  const activeNeedsHydration = Boolean(
    slotsData[activeSlotId] &&
      ((slotsData[activeSlotId].hasAnverso && !isUsableSlotImage(slotsData[activeSlotId].anverso)) ||
        (slotsData[activeSlotId].hasReverso && !isUsableSlotImage(slotsData[activeSlotId].reverso)))
  );

  useEffect(() => {
    if (!activeNeedsHydration) return;
    let cancelled = false;
    const targetId = activeSlotId;

    void dniDb.loadSlot(targetId).then((loaded) => {
      if (cancelled || !loaded) return;
      const clean = sanitizeLocalSlot(loaded);
      setSlotsData((prev) => {
        const current = prev[targetId];
        if (!current) return prev;
        const merged: DniSlotData = {
          ...current,
          anverso: current.anverso !== undefined ? current.anverso : clean.anverso,
          reverso: current.reverso !== undefined ? current.reverso : clean.reverso,
          hasAnverso: Boolean(
            current.anverso !== undefined ? isUsableSlotImage(current.anverso) : clean.hasAnverso
          ),
          hasReverso: Boolean(
            current.reverso !== undefined ? isUsableSlotImage(current.reverso) : clean.hasReverso
          ),
        };
        return evictExcessSlotImagesFromState(
          { ...prev, [targetId]: merged },
          [targetId],
          DNI_RAM_IMAGE_CACHE_LIMIT
        );
      });
    });

    return () => {
      cancelled = true;
    };
  }, [activeSlotId, activeNeedsHydration]);

  const clearLocalDraft = useCallback(() => {
    textSaveTimersRef.current.forEach((timer) => clearTimeout(timer));
    textSaveTimersRef.current.clear();
    pendingTextSlotsRef.current.clear();
    setLocalSaveStatus('saved');
  }, []);

  const exportLocalBackup = useCallback(async () => {
    flushPendingTextSaves();
    const activeCount = Object.values(slotsDataRef.current).filter(
      (s) =>
        s &&
        (slotHasSideImage(s, 'anverso') ||
          slotHasSideImage(s, 'reverso') ||
          s.label?.trim() ||
          s.dni?.trim())
    ).length;

    if (activeCount === 0) {
      playSound('error');
      showToast('No hay expedientes cargados en este lote para respaldar.', 'error');
      return;
    }

    try {
      // Leer todos los cupos completos desde IndexedDB para incluir imágenes liberadas de RAM
      const allStored = await dniDb.loadAllSlots();
      const fullMap: Record<number, DniSlotData> = {};
      for (const raw of allStored) {
        const clean = sanitizeLocalSlot(raw);
        if (clean.anverso || clean.reverso || clean.label || clean.dni) {
          fullMap[clean.id] = clean;
        }
      }
      // Fusionar cambios de texto recientes en memoria
      for (const s of Object.values(slotsDataRef.current)) {
        if (!s) continue;
        const base = fullMap[s.id] || { id: s.id };
        fullMap[s.id] = {
          ...base,
          ...s,
          anverso: s.anverso !== undefined ? s.anverso : base.anverso,
          reverso: s.reverso !== undefined ? s.reverso : base.reverso,
        };
      }

      const jsonString = serializeLocalBackup({
        slots: fullMap,
        totalSlots,
        printSize,
      });
      const blob = new Blob([jsonString], { type: 'application/json;charset=utf-8' });
      const filename = `Respaldo_Matriz_DNI_${getLimaDateString()}.json`;
      saveAs(blob, filename);
      playSound('complete');
      showToast(`Respaldo local exportado (${activeCount} expedientes): ${filename}`, 'success');
    } catch (err) {
      console.error('[DNI Matrix] Error exportando respaldo local:', err);
      playSound('error');
      showToast('No se pudo generar el archivo de respaldo local.', 'error');
    }
  }, [flushPendingTextSaves, playSound, printSize, showToast, totalSlots]);

  const importLocalBackup = useCallback(
    async (file: File): Promise<boolean> => {
      const MAX_BACKUP_BYTES = 150 * 1024 * 1024;
      if (file.size > MAX_BACKUP_BYTES) {
        playSound('error');
        showToast('El archivo de respaldo supera el límite permitido (150 MB).', 'error');
        return false;
      }

      try {
        setLocalSaveStatus('saving');
        const rawText = await file.text();
        const parsed = parseLocalBackup(rawText);
        if (!parsed.ok) {
          setLocalSaveStatus('saved');
          playSound('error');
          showToast(parsed.error, 'error');
          return false;
        }

        clearLocalDraft();
        const savedOk = await dniDb.replaceAllSlots(parsed.data.slots);
        if (!savedOk) {
          setLocalSaveStatus('error');
          playSound('error');
          showToast('No se pudo guardar el respaldo en el navegador (IndexedDB).', 'error');
          return false;
        }

        await Promise.all([
          dniDb.saveSetting('totalSlots', parsed.data.totalSlots),
          dniDb.saveSetting('dniPrintSize', parsed.data.printSize),
          dniDb.saveSetting('activeSlotId', 1),
        ]);

        const restoredMap: Record<number, DniSlotData> = {};
        for (const slot of parsed.data.slots) {
          restoredMap[slot.id] = sanitizeLocalSlot(slot);
        }

        setSlotsData(
          evictExcessSlotImagesFromState(restoredMap, [1], DNI_RAM_IMAGE_CACHE_LIMIT)
        );
        setTotalSlots(parsed.data.totalSlots);
        setPrintSize(parsed.data.printSize);
        setActiveSlotIdState(1);
        setFocusedSide(null);
        setSearchQuery('');
        setCurrentFilter('all');
        setLocalSaveStatus('saved');

        playSound('complete');
        showToast(
          `Respaldo restaurado en esta PC (${parsed.data.slots.length} expedientes cargados).`,
          'success'
        );
        return true;
      } catch (err) {
        console.error('[DNI Matrix] Error importando respaldo local:', err);
        setLocalSaveStatus('error');
        playSound('error');
        showToast('Ocurrió un error al leer el archivo de respaldo.', 'error');
        return false;
      }
    },
    [clearLocalDraft, playSound, showToast]
  );

  const padNum = (num: number): string => String(num).padStart(3, '0');

  const getSlot = useCallback((id: number): DniSlotData => {
    return slotsDataRef.current[id] || { id };
  }, []);

  const updateSlot = useCallback(async (slot: DniSlotData) => {
    const withTimestamp: DniSlotData = {
      ...slot,
      hasAnverso: slot.anverso !== undefined ? isUsableSlotImage(slot.anverso) : Boolean(slot.hasAnverso),
      hasReverso: slot.reverso !== undefined ? isUsableSlotImage(slot.reverso) : Boolean(slot.hasReverso),
      updatedAt: Date.now(),
    };
    setSlotsData((prev) =>
      evictExcessSlotImagesFromState(
        { ...prev, [slot.id]: withTimestamp },
        [activeSlotRef.current, slot.id],
        DNI_RAM_IMAGE_CACHE_LIMIT
      )
    );
    // Cancelar cualquier debounce de texto pendiente para este cupo
    const pendingTimer = textSaveTimersRef.current.get(slot.id);
    if (pendingTimer) {
      clearTimeout(pendingTimer);
      textSaveTimersRef.current.delete(slot.id);
      pendingTextSlotsRef.current.delete(slot.id);
    }
    setLocalSaveStatus('saving');
    const ok = await dniDb.saveSlot(withTimestamp);
    setLocalSaveStatus(ok ? 'saved' : 'error');
  }, []);

  /**
   * Actualiza múltiples cupos en un solo render de React y una sola transacción IndexedDB.
   */
  const updateSlotsBatch = useCallback(async (slots: DniSlotData[]) => {
    if (slots.length === 0) return;
    const now = Date.now();
    const stamped = slots.map((slot) => ({
      ...slot,
      hasAnverso: slot.anverso !== undefined ? isUsableSlotImage(slot.anverso) : Boolean(slot.hasAnverso),
      hasReverso: slot.reverso !== undefined ? isUsableSlotImage(slot.reverso) : Boolean(slot.hasReverso),
      updatedAt: now,
    }));

    setSlotsData((prev) => {
      const next = { ...prev };
      for (const s of stamped) {
        next[s.id] = s;
      }
      return evictExcessSlotImagesFromState(
        next,
        [activeSlotRef.current],
        DNI_RAM_IMAGE_CACHE_LIMIT
      );
    });

    for (const s of stamped) {
      const pendingTimer = textSaveTimersRef.current.get(s.id);
      if (pendingTimer) {
        clearTimeout(pendingTimer);
        textSaveTimersRef.current.delete(s.id);
        pendingTextSlotsRef.current.delete(s.id);
      }
    }

    setLocalSaveStatus('saving');
    const ok = await dniDb.saveSlotsBatch(stamped);
    setLocalSaveStatus(ok ? 'saved' : 'error');
  }, []);

  /**
   * Actualización optimizada para inputs de texto (`label`, `dni`):
   * refresca React inmediatamente y agrupa escrituras a IndexedDB cada 300ms.
   */
  const updateSlotText = useCallback((slot: DniSlotData) => {
    const withTimestamp: DniSlotData = { ...slot, updatedAt: Date.now() };
    setSlotsData((prev) => ({ ...prev, [slot.id]: withTimestamp }));
    pendingTextSlotsRef.current.set(slot.id, withTimestamp);
    setLocalSaveStatus('saving');

    const existingTimer = textSaveTimersRef.current.get(slot.id);
    if (existingTimer) clearTimeout(existingTimer);

    const timer = setTimeout(() => {
      const latest = pendingTextSlotsRef.current.get(slot.id);
      textSaveTimersRef.current.delete(slot.id);
      pendingTextSlotsRef.current.delete(slot.id);
      if (latest) {
        void dniDb.saveSlot(latest).then((ok) => {
          if (pendingTextSlotsRef.current.size === 0) {
            setLocalSaveStatus(ok ? 'saved' : 'error');
          }
        });
      } else if (pendingTextSlotsRef.current.size === 0) {
        setLocalSaveStatus('saved');
      }
    }, 300);

    textSaveTimersRef.current.set(slot.id, timer);
  }, []);

  const getSlotStatus = useCallback((slot?: DniSlotData): 'ready' | 'partial' | 'empty' => {
    if (!slot) return 'empty';
    const hasAnverso = slotHasSideImage(slot, 'anverso');
    const hasReverso = slotHasSideImage(slot, 'reverso');
    if (hasAnverso && hasReverso) return 'ready';
    if (hasAnverso || hasReverso) return 'partial';
    return 'empty';
  }, []);

  const jumpToNextIncompleteSlot = useCallback(() => {
    const currentMap = slotsDataRef.current;
    let nextId: number | null = null;
    for (let id = activeSlotRef.current + 1; id <= totalSlots; id++) {
      if (getSlotStatus(currentMap[id]) !== 'ready') {
        nextId = id;
        break;
      }
    }
    if (!nextId) {
      for (let id = 1; id < activeSlotRef.current; id++) {
        if (getSlotStatus(currentMap[id]) !== 'ready') {
          nextId = id;
          break;
        }
      }
    }

    if (nextId) {
      playSound('click');
      setActiveSlotId(nextId);
      setFocusedSide(null);
      showToast(`Avanzando a cupo pendiente #${padNum(nextId)}`, 'info');
    } else {
      if (activeSlotRef.current < totalSlots) {
        playSound('click');
        setActiveSlotId(activeSlotRef.current + 1);
        setFocusedSide(null);
        showToast(`Avanzando a cupo #${padNum(activeSlotRef.current + 1)}`, 'info');
      } else {
        showToast('¡Felicidades! Todos los cupos están 100% completos.', 'success');
        playSound('complete');
      }
    }
  }, [totalSlots, getSlotStatus, playSound, showToast, setActiveSlotId]);

  const handleExtractNameWithAi = async () => {
    let slot = getSlot(activeSlotId);
    if (!isUsableSlotImage(slot.anverso) && slot.hasAnverso) {
      const loaded = await dniDb.loadSlot(activeSlotId);
      if (loaded) {
        slot = { ...slot, anverso: sanitizeLocalSlot(loaded).anverso };
      }
    }
    if (!isUsableSlotImage(slot.anverso)) {
      playSound('error');
      showToast('⚠️ Primero pega o carga la imagen del ANVERSO (frente) para que AMEXito lea el nombre.', 'error');
      return;
    }

    if (typeof window !== 'undefined') {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (window as any).__AMEX_AI_EXTRACTION_ACTIVE__ = true;
    }

    try {
      setIsExtractingName(true);
      playSound('click');
      showToast('🤖 AMEXito está leyendo el DNI...', 'info');

      const result = await extractSingleDniWithSmartRetry(
        slot.anverso,
        slot.anversoRotation || 0
      );

      const latestSlot = getSlot(slot.id);
      const updatedSlot: DniSlotData = { ...latestSlot };
      if (result.nombre_completo) updatedSlot.label = result.nombre_completo;
      if (result.dni) updatedSlot.dni = result.dni;

      await updateSlot(updatedSlot);
      playSound('complete');

      const toastDetails: string[] = [];
      if (result.nombre_completo) toastDetails.push(result.nombre_completo);
      if (result.dni) {
        toastDetails.push(`DNI: ${result.dni}${result.mrz_verified ? ' ✓ MRZ' : ''}`);
      }

      if (result.needs_review) {
        showToast(
          `🤖 Extraído: ${toastDetails.join(' • ')} — ⚠ Verifica visualmente el documento.`,
          'info'
        );
      } else {
        showToast(`🤖 AMEXito extrajo: ${toastDetails.join(' • ')}`, 'success');
      }
    } catch (err: unknown) {
      const isTimeoutOrAbort =
        err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
      const msg = isTimeoutOrAbort
        ? 'AMEXito tardó más de lo esperado. Por favor reintenta o ingresa el nombre manualmente.'
        : err instanceof Error
        ? err.message
        : 'Error al conectar con AMEXito IA.';
      playSound('error');
      showToast(`❌ ${msg}`, 'error');
    } finally {
      if (typeof window !== 'undefined') {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (window as any).__AMEX_AI_EXTRACTION_ACTIVE__ = false;
      }
      setIsExtractingName(false);
    }
  };

  const rotateSide = useCallback(
    async (side: 'anverso' | 'reverso', degrees: number) => {
      const slot = getSlot(activeSlotRef.current);
      if (!isUsableSlotImage(slot[side])) return;
      playSound('click');

      const rotKey = side === 'anverso' ? 'anversoRotation' : 'reversoRotation';
      const currentRot = slot[rotKey] || 0;
      const rawRot = (currentRot + degrees) % 360;
      const newRot = Math.round(((rawRot + 360) % 360) * 10) / 10;

      showToast(`Rotación ${side === 'anverso' ? 'Anverso' : 'Reverso'}: ${newRot}°`);
      await updateSlot({ ...slot, [rotKey]: newRot });
    },
    [getSlot, playSound, showToast, updateSlot]
  );

  const setSideRotation = useCallback(
    async (side: 'anverso' | 'reverso', targetRotation: number) => {
      const slot = getSlot(activeSlotRef.current);
      if (!isUsableSlotImage(slot[side])) return;

      const rotKey = side === 'anverso' ? 'anversoRotation' : 'reversoRotation';
      const rawRot = targetRotation % 360;
      const normalizedRot = Math.round(((rawRot + 360) % 360) * 10) / 10;

      await updateSlot({ ...slot, [rotKey]: normalizedRot });
    },
    [getSlot, updateSlot]
  );

  const clearSide = useCallback(
    async (side: 'anverso' | 'reverso') => {
      const slot = getSlot(activeSlotRef.current);
      if (!slotHasSideImage(slot, side)) return;
      playSound('click');

      const rotKey = side === 'anverso' ? 'anversoRotation' : 'reversoRotation';
      const r2KeyField = side === 'anverso' ? 'anversoKey' : 'reversoKey';
      const hasFlag = side === 'anverso' ? 'hasAnverso' : 'hasReverso';

      await updateSlot({ ...slot, [side]: null, [hasFlag]: false, [r2KeyField]: null, [rotKey]: 0 });

      showToast(`${side === 'anverso' ? 'Anverso' : 'Reverso'} eliminado`);
    },
    [getSlot, playSound, showToast, updateSlot]
  );

  const swapSides = useCallback(async () => {
    let slot = getSlot(activeSlotRef.current);
    if (
      (slot.hasAnverso && !isUsableSlotImage(slot.anverso)) ||
      (slot.hasReverso && !isUsableSlotImage(slot.reverso))
    ) {
      const loaded = await dniDb.loadSlot(slot.id);
      if (loaded) {
        const clean = sanitizeLocalSlot(loaded);
        slot = { ...slot, anverso: clean.anverso, reverso: clean.reverso };
      }
    }
    if (!isUsableSlotImage(slot.anverso) && !isUsableSlotImage(slot.reverso)) return;
    playSound('click');
    await updateSlot({
      ...slot,
      anverso: slot.reverso || null,
      reverso: slot.anverso || null,
      hasAnverso: isUsableSlotImage(slot.reverso),
      hasReverso: isUsableSlotImage(slot.anverso),
      anversoKey: slot.reversoKey || null,
      reversoKey: slot.anversoKey || null,
      anversoRotation: slot.reversoRotation || 0,
      reversoRotation: slot.anversoRotation || 0,
    });
    showToast('Caras intercambiadas exitosamente', 'success');
  }, [getSlot, playSound, showToast, updateSlot]);

  const applyCroppedImage = useCallback(
    async (side: 'anverso' | 'reverso', croppedDataUrl: string) => {
      const slot = getSlot(activeSlotRef.current);
      const rotKey = side === 'anverso' ? 'anversoRotation' : 'reversoRotation';
      const r2KeyField = side === 'anverso' ? 'anversoKey' : 'reversoKey';

      await updateSlot({
        ...slot,
        [side]: croppedDataUrl,
        [r2KeyField]: null,
        [rotKey]: 0, // La rotación ya fue horneada en el recorte
      });

      playSound('complete');
      showToast(`${side === 'anverso' ? 'Anverso' : 'Reverso'} recortado y encuadrado con éxito`, 'success');
    },
    [getSlot, playSound, showToast, updateSlot]
  );

  const processImagePayload = useCallback(
    async (base64Data: string, explicitSide?: 'anverso' | 'reverso' | null) => {
      const currentId = activeSlotRef.current;
      const currentSlot = getSlot(currentId);

      let sideToAssign = explicitSide || focusedSide;
      if (!sideToAssign) {
        if (!slotHasSideImage(currentSlot, 'anverso')) {
          sideToAssign = 'anverso';
        } else if (!slotHasSideImage(currentSlot, 'reverso')) {
          sideToAssign = 'reverso';
        } else {
          sideToAssign = 'anverso';
        }
      }

      // Compresión local inteligente (>250 KB binarios -> max 1280px JPEG 0.84)
      // Mantiene alta nitidez para Word/PDF A4 y AMEXito IA reduciendo ~65% RAM e IndexedDB
      let finalBase64 = base64Data;
      try {
        if (base64Data && base64Data.length > DNI_PASTE_COMPRESS_THRESHOLD_CHARS) {
          const compressed = await compressImageForAi(
            base64Data,
            DNI_PASTE_MAX_WIDTH,
            DNI_PASTE_JPEG_QUALITY,
            0
          );
          if (compressed && compressed.length < base64Data.length) {
            finalBase64 = compressed;
          }
        }
      } catch {
        finalBase64 = base64Data;
      }

      const rotKey = sideToAssign === 'anverso' ? 'anversoRotation' : 'reversoRotation';
      const r2KeyField = sideToAssign === 'anverso' ? 'anversoKey' : 'reversoKey';
      const hasFlag = sideToAssign === 'anverso' ? 'hasAnverso' : 'hasReverso';

      const updatedSlot: DniSlotData = {
        ...currentSlot,
        [sideToAssign]: finalBase64,
        [hasFlag]: isUsableSlotImage(finalBase64),
        [r2KeyField]: null,
        [rotKey]: 0,
      };

      await updateSlot(updatedSlot);

      const sideName = sideToAssign === 'anverso' ? 'Anverso' : 'Reverso';
      showToast(`${sideName} cargado en Expediente #${padNum(currentId)}`, 'success');

      const hasAnverso = slotHasSideImage(updatedSlot, 'anverso');
      const hasReverso = slotHasSideImage(updatedSlot, 'reverso');

      if (hasAnverso && hasReverso) {
        playSound('complete');
        setFocusedSide(null);
        showToast(
          `¡Expediente #${padNum(currentId)} completado (2 caras)! Presiona ENTER ⏎ para pasar al siguiente cupo`,
          'success'
        );
      } else {
        playSound('paste');
        // Enfocar la cara realmente faltante
        setFocusedSide(!hasAnverso ? 'anverso' : 'reverso');
      }
    },
    [focusedSide, getSlot, updateSlot, showToast, playSound]
  );

  const extractBase64FromDataTransfer = useCallback(async (dt: DataTransfer): Promise<string | null> => {
    if (dt.files && dt.files.length > 0) {
      for (let i = 0; i < dt.files.length; i++) {
        const f = dt.files[i];
        if (f.type.startsWith('image/')) {
          return new Promise((resolve) => {
            const r = new FileReader();
            r.onload = () => resolve(r.result as string);
            r.onerror = () => resolve(null);
            r.readAsDataURL(f);
          });
        }
      }
    }

    if (dt.items && dt.items.length > 0) {
      for (let i = 0; i < dt.items.length; i++) {
        const item = dt.items[i];
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) {
            return new Promise((resolve) => {
              const r = new FileReader();
              r.onload = () => resolve(r.result as string);
              r.onerror = () => resolve(null);
              r.readAsDataURL(file);
            });
          }
        }
      }
    }

    const html = dt.getData('text/html');
    if (html) {
      const match = html.match(/<img[^>]+src=["']([^"']+)["']/i);
      if (match && match[1]) {
        const src = match[1];
        if (src.startsWith('data:image')) return src;
        try {
          return await convertImageUrlToBase64(src);
        } catch {
          // Fallback
        }
      }
    }

    const uri = dt.getData('text/uri-list') || dt.getData('text/plain');
    if (uri && (uri.startsWith('blob:') || uri.startsWith('http') || uri.startsWith('data:image'))) {
      if (uri.startsWith('data:image')) return uri;
      try {
        return await convertImageUrlToBase64(uri);
      } catch {
        // Fallback
      }
    }

    return null;
  }, []);

  const hasOpenModal = Boolean(
    showConfigModal ||
      showPreviewModal ||
      showPdfModal ||
      showAmexLinkModal ||
      showDeleteConfirmModal ||
      zoomImage ||
      cropTarget
  );

  // Window drag/drop prevention
  useEffect(() => {
    const handleWindowDragOver = (e: DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.dataTransfer) {
        e.dataTransfer.dropEffect = 'copy';
      }
    };

    const handleWindowDrop = async (e: DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setDragHoverSide(null);

      if (hasOpenModal) return;

      const dt = e.dataTransfer;
      if (!dt) return;

      const base64 = await extractBase64FromDataTransfer(dt);
      if (base64) {
        await processImagePayload(base64, focusedSide);
      }
    };

    window.addEventListener('dragenter', handleWindowDragOver, false);
    window.addEventListener('dragover', handleWindowDragOver, false);
    window.addEventListener('drop', handleWindowDrop, false);

    return () => {
      window.removeEventListener('dragenter', handleWindowDragOver);
      window.removeEventListener('dragover', handleWindowDragOver);
      window.removeEventListener('drop', handleWindowDrop);
    };
  }, [focusedSide, hasOpenModal, extractBase64FromDataTransfer, processImagePayload]);

  // Pegado global (Ctrl + V)
  useEffect(() => {
    const handlePaste = (e: ClipboardEvent) => {
      if (hasOpenModal) return;

      if (
        document.activeElement &&
        (document.activeElement.tagName === 'INPUT' || document.activeElement.tagName === 'TEXTAREA')
      ) {
        return;
      }

      const items = e.clipboardData?.items;
      if (!items) return;

      let imageItem: DataTransferItem | null = null;
      for (let i = 0; i < items.length; i++) {
        if (items[i].type.indexOf('image') !== -1) {
          imageItem = items[i];
          break;
        }
      }

      if (!imageItem) return;

      e.preventDefault();
      const file = imageItem.getAsFile();
      if (!file) return;

      const reader = new FileReader();
      reader.onload = async (event) => {
        const base64Data = event.target?.result as string;
        if (base64Data) {
          await processImagePayload(base64Data, focusedSide);
        }
      };

      reader.readAsDataURL(file);
    };

    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [focusedSide, hasOpenModal, processImagePayload]);

  // Atajos de teclado (protegidos contra modales abiertos y sin stale closure en rotateSide)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowDeleteConfirmModal(false);
        setShowConfigModal(false);
        setShowPreviewModal(false);
        setShowPdfModal(false);
        setShowAmexLinkModal(false);
        setZoomImage(null);
        setCropTarget(null);
        return;
      }

      if (hasOpenModal) return;

      const isTyping =
        document.activeElement &&
        (document.activeElement.tagName === 'INPUT' ||
          document.activeElement.tagName === 'TEXTAREA' ||
          document.activeElement.tagName === 'SELECT');

      if (isTyping) return;

      if (e.key === 'Enter') {
        e.preventDefault();
        jumpToNextIncompleteSlot();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        if (activeSlotRef.current > 1) {
          playSound('click');
          setActiveSlotId((prev) => prev - 1);
        }
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        if (activeSlotRef.current < totalSlots) {
          playSound('click');
          setActiveSlotId((prev) => prev + 1);
        }
      } else if ((e.key === 'r' || e.key === 'R') && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        const targetSide = focusedSide || 'anverso';
        void rotateSide(targetSide, 90);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [totalSlots, focusedSide, hasOpenModal, jumpToNextIncompleteSlot, playSound, setActiveSlotId, rotateSide]);

  // Índice de DNIs duplicados en el lote
  const duplicateIndex = useMemo(
    () => findDuplicateDnis(slotsData, totalSlots),
    [slotsData, totalSlots]
  );

  // Estadísticas globales
  const allSlotsArray = useMemo(
    () => Array.from({ length: totalSlots }, (_, i) => i + 1),
    [totalSlots]
  );

  const stats: DniStats = useMemo(
    () =>
      allSlotsArray.reduce(
        (acc, id) => {
          const st = getSlotStatus(slotsData[id]);
          if (st === 'ready') acc.ready++;
          else if (st === 'partial') acc.partial++;
          else acc.empty++;
          return acc;
        },
        { ready: 0, partial: 0, empty: 0 }
      ),
    [allSlotsArray, slotsData, getSlotStatus]
  );

  const progressPercent = totalSlots > 0 ? Math.round((stats.ready / totalSlots) * 100) : 0;

  const filteredSlotIds = useMemo(
    () =>
      allSlotsArray.filter((id) => {
        const slot = slotsData[id];
        if (searchQuery.trim() && !matchesSlotSearch(slot, id, searchQuery)) {
          return false;
        }
        const st = getSlotStatus(slot);
        if (currentFilter === 'ready') return st === 'ready';
        if (currentFilter === 'partial') return st === 'partial';
        if (currentFilter === 'empty') return st === 'empty';
        if (currentFilter === 'duplicates') return duplicateIndex.duplicateSlotIds.has(id);
        return true;
      }),
    [allSlotsArray, slotsData, searchQuery, currentFilter, getSlotStatus, duplicateIndex.duplicateSlotIds]
  );

  const activeSlot = slotsData[activeSlotId] || { id: activeSlotId };
  const activeStatus = getSlotStatus(activeSlot);

  return {
    totalSlots,
    setTotalSlots,
    printSize,
    setPrintSize,
    activeSlotId,
    setActiveSlotId,
    activeSlot,
    activeStatus,
    focusedSide,
    setFocusedSide,
    slotsData,
    slotsDataRef,
    setSlotsData,
    currentFilter,
    setCurrentFilter,
    soundEnabled,
    setSoundEnabled,
    searchQuery,
    setSearchQuery,
    toasts,
    isExtractingName,
    previewZoom,
    setPreviewZoom,
    dragHoverSide,
    setDragHoverSide,
    zoomImage,
    setZoomImage,
    cropTarget,
    setCropTarget,
    stats,
    progressPercent,
    filteredSlotIds,
    duplicateIndex,
    showConfigModal,
    setShowConfigModal,
    showPreviewModal,
    setShowPreviewModal,
    showPdfModal,
    setShowPdfModal,
    showAmexLinkModal,
    setShowAmexLinkModal,
    showDeleteConfirmModal,
    setShowDeleteConfirmModal,
    padNum,
    getSlot,
    updateSlot,
    updateSlotsBatch,
    updateSlotText,
    flushPendingTextSaves,
    getSlotStatus,
    jumpToNextIncompleteSlot,
    handleExtractNameWithAi,
    rotateSide,
    setSideRotation,
    clearSide,
    swapSides,
    applyCroppedImage,
    processImagePayload,
    extractBase64FromDataTransfer,
    playSound,
    showToast,
    localSaveStatus,
    clearLocalDraft,
    exportLocalBackup,
    importLocalBackup,
  };
}
