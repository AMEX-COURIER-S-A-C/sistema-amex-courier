'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { RotuloSlotData } from '@/lib/rotulos/rotulos-pdf';
import {
  DEFAULT_SLOTS,
  DEFAULT_REMITENTE,
  SLOTS_PER_SHEET,
  MAX_SHEETS,
  MAX_ROTULO_SLOTS,
  generarTextoBulto,
  hasValidModalidad,
  parseCajasCount,
  validateSlotsForPrint,
  type CloudSyncStatus,
  type RotuloHistorialItem
} from '../types';
import { isKeyboardNavigationLocked, resolveRotulosKeyboardNavigation } from '../utils/keyboardNav';
import { moveSlotToSheet, remapSlotIdSet, reorderSheetSlots } from '../utils/slotReorder';
import { RotulosService } from '../services/rotulos.service';
import { PortalBridgeService, type PortalBridgeRotuloItem } from '../services/portalBridge.service';
import { extractPrimerNombre } from '@/lib/auth/userUtils';
import { confirmDialog } from '@/lib/dialog';

/**
 * Imprime las hojas A4 desde un iframe aislado (sin layout de la app: sidebar, grid 100vh, etc.).
 * Evita que reglas globales de pantalla (breakpoints, overflow, 100vh) dejen la vista previa en blanco.
 */
function printSheetsInIsolatedFrame(): void {
  const source = document.querySelector('.print-sheets-wrapper');
  if (!source) {
    window.print();
    return;
  }

  const iframe = document.createElement('iframe');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.style.cssText =
    'position:fixed;left:-10000px;top:0;width:210mm;height:297mm;border:0;pointer-events:none;';
  document.body.appendChild(iframe);

  const frameDoc = iframe.contentDocument;
  const frameWin = iframe.contentWindow;
  if (!frameDoc || !frameWin) {
    iframe.remove();
    window.print();
    return;
  }

  const headStyles = Array.from(
    document.querySelectorAll('link[rel="stylesheet"], style')
  )
    .map((node) => node.outerHTML)
    .join('\n');

  frameDoc.open();
  frameDoc.write(
    `<!doctype html><html><head><meta charset="utf-8"><base href="${window.location.origin}/">` +
      `${headStyles}` +
      `<style>html,body{margin:0!important;padding:0!important;background:#fff!important;overflow:visible!important;height:auto!important;width:210mm!important;display:block!important}` +
      `.print-sheets-wrapper{display:block!important;position:static!important;width:210mm!important}</style>` +
      `</head><body>${source.outerHTML}</body></html>`
  );
  frameDoc.close();

  let done = false;
  const cleanup = () => {
    if (done) return;
    done = true;
    window.setTimeout(() => iframe.remove(), 500);
  };

  const launch = () => {
    try {
      frameWin.addEventListener('afterprint', cleanup);
      frameWin.focus();
      frameWin.print();
    } catch {
      cleanup();
      window.print();
    }
    window.setTimeout(cleanup, 120000);
  };

  const waitForAssets = async () => {
    const images = Array.from(frameDoc.images);
    await Promise.all(
      images.map((img) =>
        img.complete
          ? Promise.resolve()
          : new Promise<void>((resolve) => {
              img.addEventListener('load', () => resolve());
              img.addEventListener('error', () => resolve());
            })
      )
    );
    try {
      await frameDoc.fonts?.ready;
    } catch {
      /* noop */
    }
    // Margen para que las hojas de estilo clonadas terminen de aplicarse
    await new Promise((resolve) => window.setTimeout(resolve, 400));
    launch();
  };

  void waitForAssets();
}
export function useRotulosState(currentUser?: { nombre?: string; email?: string; id?: string } | null) {
  const [slots, setSlots] = useState<RotuloSlotData[]>(DEFAULT_SLOTS);
  const [activeSlotId, setActiveSlotId] = useState<number>(1);
  const [currentSheet, setCurrentSheet] = useState<number>(1);
  const [isExportingPdf, setIsExportingPdf] = useState<boolean>(false);
  const [feedbackToast, setFeedbackToast] = useState<string | null>(null);

  // Estado de sincronización en la nube (Cloud Sync)
  const [cloudSyncStatus, setCloudSyncStatus] = useState<CloudSyncStatus>('synced');
  const autosaveTimerRef = useRef<NodeJS.Timeout | null>(null);

  // Historial de impresiones y conteo de hoy
  const [isHistoryModalOpen, setIsHistoryModalOpen] = useState<boolean>(false);
  const [todayPrintedCount, setTodayPrintedCount] = useState<number>(0);

  // Puente Portal de Clientes (Avisos En Preparación)
  const [isPortalBridgeModalOpen, setIsPortalBridgeModalOpen] = useState<boolean>(false);
  const [portalPendingCount, setPortalPendingCount] = useState<number>(0);

  // Historial para Deshacer (Undo / Ctrl + Z)
  const [history, setHistory] = useState<RotuloSlotData[][]>([]);

  // Controles de embalajes y cantidades (por defecto: 1 rótulo, 0 cajas en espacios libres para obligar a confirmar)
  const [totalRotulos, setTotalRotulos] = useState<string>('1');
  const [totalCajas, setTotalCajas] = useState<string>('0');
  const [cajasErrorSlotIds, setCajasErrorSlotIds] = useState<Set<number>>(new Set());
  const [modalidadErrorSlotIds, setModalidadErrorSlotIds] = useState<Set<number>>(new Set());
  const totalCajasInputRef = useRef<HTMLInputElement>(null);
  const modalidadGroupRef = useRef<HTMLDivElement>(null);
  const toastTimerRef = useRef<NodeJS.Timeout | null>(null);

  // AMEXito IA: Estado aislado e independiente por cada Espacio (Slot)
  const [slotsAiData, setSlotsAiData] = useState<Record<number, { text: string; image: string | null }>>({});
  const [lastReorderPulse, setLastReorderPulse] = useState<{
    sheet: number;
    fromIndex: number;
    toIndex: number;
    nonce: number;
  } | null>(null);
  const [isAiProcessing, setIsAiProcessing] = useState<boolean>(false);
  const [isAiCardExpanded, setIsAiCardExpanded] = useState<boolean>(false);

  // Datos de AMEXito IA correspondientes al espacio activo actual
  const aiInputText = slotsAiData[activeSlotId]?.text || '';
  const aiImagePreview = slotsAiData[activeSlotId]?.image || null;

  const setAiInputText = useCallback((text: string) => {
    setSlotsAiData((prev) => ({
      ...prev,
      [activeSlotId]: {
        text,
        image: prev[activeSlotId]?.image || null
      }
    }));
  }, [activeSlotId]);

  const setAiImagePreview = useCallback((image: string | null) => {
    setSlotsAiData((prev) => ({
      ...prev,
      [activeSlotId]: {
        text: prev[activeSlotId]?.text || '',
        image
      }
    }));
  }, [activeSlotId]);

  // Dropdowns
  const [isAgencyDropdownOpen, setIsAgencyDropdownOpen] = useState<boolean>(false);
  const agencyDropdownRef = useRef<HTMLDivElement>(null);

  const [isMasterActionsOpen, setIsMasterActionsOpen] = useState<boolean>(false);
  const masterActionsRef = useRef<HTMLDivElement>(null);

  const amexitoRef = useRef<HTMLDivElement>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const pendingDraftSlotsRef = useRef<RotuloSlotData[] | null>(null);
  const isExportingPdfRef = useRef<boolean>(false);

  // Flush de autosave y cierre de AudioContext al desmontar
  useEffect(() => {
    return () => {
      if (autosaveTimerRef.current) {
        clearTimeout(autosaveTimerRef.current);
        autosaveTimerRef.current = null;
      }
      if (pendingDraftSlotsRef.current && currentUser?.email) {
        const draftSlots = pendingDraftSlotsRef.current;
        pendingDraftSlotsRef.current = null;
        void RotulosService.saveDraftToCloud({
          slots: draftSlots,
          totalHojas: Math.max(1, Math.ceil(draftSlots.length / 5)),
          userEmail: currentUser.email,
          userId: currentUser?.id,
        });
      }
      if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
        audioCtxRef.current.close().catch(() => {});
        audioCtxRef.current = null;
      }
    };
  }, [currentUser?.email, currentUser?.id]);

  // Web Audio Synth (singleton AudioContext)
  const playSound = useCallback((type: 'complete' | 'paste' | 'click' | 'error') => {
    if (typeof window === 'undefined') return;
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
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
        osc.start(ctx.currentTime);
        osc.stop(ctx.currentTime + 0.35);
      } else if (type === 'paste') {
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(440, ctx.currentTime);
        gain.gain.setValueAtTime(0.12, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.15);
        osc.start(ctx.currentTime);
        osc.stop(ctx.currentTime + 0.15);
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
        gain.gain.setValueAtTime(0.15, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.25);
        osc.start(ctx.currentTime);
        osc.stop(ctx.currentTime + 0.25);
      }
    } catch {
      // Ignorar
    }
  }, []);

  const showToast = useCallback((msg: string, durationMs = 3500) => {
    setFeedbackToast(msg);
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = setTimeout(() => {
      setFeedbackToast(null);
      toastTimerRef.current = null;
    }, durationMs);
  }, []);

  // Registrar estado en la pila de deshacer
  const pushHistory = useCallback((currentSlots: RotuloSlotData[]) => {
    setHistory((prev) => {
      const copy: RotuloSlotData[] = JSON.parse(JSON.stringify(currentSlots));
      const next = [...prev, copy];
      if (next.length > 25) return next.slice(next.length - 25);
      return next;
    });
  }, []);

  // Función Deshacer (Undo / Ctrl + Z)
  const handleUndo = useCallback(() => {
    if (history.length === 0) return;
    const previous = history[history.length - 1];
    setHistory((prev) => prev.slice(0, prev.length - 1));
    setSlots(previous);
    setCajasErrorSlotIds(new Set());
    setModalidadErrorSlotIds(new Set());
    RotulosService.saveSlotsToStorage(previous);
    playSound('click');
    showToast('↩️ Acción deshecha (Ctrl + Z)');
  }, [history, playSound, showToast]);

  const canUndo = history.length > 0;

  // Atajo de teclado global para Ctrl + Z (Deshacer)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        const target = e.target as HTMLElement | null;
        const isInput = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA');
        if (!isInput && history.length > 0) {
          e.preventDefault();
          handleUndo();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleUndo, history.length]);

  // Consultar conteo de rótulos impresos hoy
  const fetchTodayCount = useCallback(async () => {
    try {
      const history = await RotulosService.fetchPrintHistory({ fecha: 'hoy', limit: 200 });
      setTodayPrintedCount(history.length);
    } catch {
      // Ignorar error no crítico
    }
  }, []);

  // Consultar conteo de avisos En Preparación pendientes de importar del Portal
  const fetchPortalPendingCount = useCallback(async () => {
    try {
      const res = await PortalBridgeService.fetchPendingFromPortal({
        onlyUnimported: true,
        limit: 100,
      });
      setPortalPendingCount(res.total);
    } catch {
      // Ignorar error no crítico si el puente aún no está configurado
    }
  }, []);

  // Cargar slots guardados (Prioridad: Supabase Nube -> Fallback: localStorage)
  useEffect(() => {
    let isMounted = true;
    async function loadInitialData() {
      fetchTodayCount();
      fetchPortalPendingCount();

      if (currentUser?.email) {
        setCloudSyncStatus('saving');
        const cloudDraft = await RotulosService.loadDraftFromCloud(currentUser.email);
        if (isMounted && cloudDraft && Array.isArray(cloudDraft.slots) && cloudDraft.slots.length >= 5) {
          setSlots(cloudDraft.slots);
          setCurrentSheet(Math.min(currentSheet, cloudDraft.totalHojas));
          if (cloudDraft.slots[0]?.totalRotulos) setTotalRotulos(String(cloudDraft.slots[0].totalRotulos));
          setTotalCajas(
            cloudDraft.slots[0]?.totalCajas !== undefined && cloudDraft.slots[0]?.totalCajas !== null
              ? String(cloudDraft.slots[0].totalCajas)
              : '0'
          );
          setCloudSyncStatus('synced');
          RotulosService.saveSlotsToStorage(cloudDraft.slots);
          return;
        }
      }

      // Si no hay borrador en la nube o no está autenticado, cargar de localStorage
      const loaded = RotulosService.loadSlotsFromStorage();
      if (isMounted && loaded) {
        setSlots(loaded);
        if (loaded[0]?.totalRotulos) setTotalRotulos(String(loaded[0].totalRotulos));
        setTotalCajas(
          loaded[0]?.totalCajas !== undefined && loaded[0]?.totalCajas !== null
            ? String(loaded[0].totalCajas)
            : '0'
        );
      }
      if (isMounted) setCloudSyncStatus('synced');
    }

    loadInitialData();
    return () => {
      isMounted = false;
    };
  }, [currentUser?.email, fetchTodayCount, fetchPortalPendingCount]);

  // Sincronizar controles numéricos SOLO cuando cambia el slot activo (elimina bucle y pisado al escribir)
  useEffect(() => {
    const current = slots.find((s) => s.id === activeSlotId);
    if (current) {
      setTotalRotulos(current.totalRotulos ? String(current.totalRotulos) : '1');
      const rawCjs = current.totalCajas !== undefined && current.totalCajas !== null ? String(current.totalCajas).trim() : '';
      setTotalCajas(rawCjs !== '' ? rawCjs : '0');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSlotId]);

  // Click outside listener
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (agencyDropdownRef.current && !agencyDropdownRef.current.contains(event.target as Node)) {
        setIsAgencyDropdownOpen(false);
      }
      if (masterActionsRef.current && !masterActionsRef.current.contains(event.target as Node)) {
        setIsMasterActionsOpen(false);
      }
      if (amexitoRef.current && !amexitoRef.current.contains(event.target as Node)) {
        if (!isAiProcessing) {
          setIsAiCardExpanded(false);
        }
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isAiProcessing]);

  const saveSlots = (newSlots: RotuloSlotData[], recordHistory = false) => {
    if (recordHistory) {
      pushHistory(slots);
    }
    setSlots(newSlots);
    RotulosService.saveSlotsToStorage(newSlots);

    // Guardado en tiempo real en la nube (Cloud Sync debounced a 1.5s)
    if (currentUser?.email) {
      setCloudSyncStatus('saving');
      pendingDraftSlotsRef.current = newSlots;
      if (autosaveTimerRef.current) {
        clearTimeout(autosaveTimerRef.current);
      }
      autosaveTimerRef.current = setTimeout(async () => {
        autosaveTimerRef.current = null;
        pendingDraftSlotsRef.current = null;
        const totalHojas = Math.max(1, Math.ceil(newSlots.length / 5));
        const ok = await RotulosService.saveDraftToCloud({
          slots: newSlots,
          totalHojas,
          userEmail: currentUser.email!,
          userId: currentUser?.id
        });
        setCloudSyncStatus(ok ? 'synced' : 'error');
      }, 1500);
    }
  };

  const totalSheets = Math.max(1, Math.ceil(slots.length / 5));
  const activeSheetNum = Math.max(1, Math.ceil(activeSlotId / 5));
  const activeSlot = slots.find((s) => s.id === activeSlotId) || slots[0];
  const currentSheetSlots = slots.slice((currentSheet - 1) * 5, currentSheet * 5);

  const updateActiveSlot = (fields: Partial<RotuloSlotData>) => {
    // El remitente queda fijo e inmodificable como AMEX COURIER PERÚ
    const { remitente: _ignored, ...cleanFields } = fields;
    const targetSlot = slots.find((s) => s.id === activeSlotId);
    const targetGroupId = targetSlot?.groupId;

    if (
      cleanFields.modalidad !== undefined &&
      hasValidModalidad(cleanFields.modalidad) &&
      modalidadErrorSlotIds.size > 0
    ) {
      setModalidadErrorSlotIds((prev) => {
        const next = new Set(prev);
        next.delete(activeSlotId);
        if (targetGroupId) {
          slots.forEach((s) => {
            if (s.groupId === targetGroupId) next.delete(s.id);
          });
        }
        return next;
      });
    }

    const updated = slots.map((s) => {
      if (s.id === activeSlotId) {
        const slotTotRots = cleanFields.totalRotulos !== undefined ? cleanFields.totalRotulos : (s.totalRotulos || 1);
        const slotTotCjs = cleanFields.totalCajas !== undefined ? cleanFields.totalCajas : (s.totalCajas ?? '0');
        const numRot = s.numeroRotulo || 1;
        const autoObs = (cleanFields.totalCajas !== undefined || cleanFields.totalRotulos !== undefined)
          ? generarTextoBulto(numRot, slotTotRots, slotTotCjs)
          : (cleanFields.observacion !== undefined ? cleanFields.observacion : s.observacion);

        return { ...s, ...cleanFields, remitente: DEFAULT_REMITENTE, observacion: autoObs };
      }
      if (targetGroupId && s.groupId === targetGroupId) {
        const syncedFields = { ...cleanFields };
        delete syncedFields.id;
        delete syncedFields.numeroRotulo;

        if (cleanFields.totalCajas !== undefined || cleanFields.totalRotulos !== undefined) {
          const slotNumRot = s.numeroRotulo || 1;
          const slotTotRots = cleanFields.totalRotulos !== undefined ? cleanFields.totalRotulos : (s.totalRotulos || 1);
          const slotTotCjs = cleanFields.totalCajas !== undefined ? cleanFields.totalCajas : (s.totalCajas ?? '0');
          syncedFields.observacion = generarTextoBulto(slotNumRot, slotTotRots, slotTotCjs);
        }
        return { ...s, ...syncedFields, remitente: DEFAULT_REMITENTE };
      }
      return s;
    });
    saveSlots(updated, false);
  };

  const applyTotalRotulosDuplication = (targetCount: number) => {
    pushHistory(slots);
    let workingSlots = [...slots];
    const currentSlot = workingSlots.find((s) => s.id === activeSlotId) || workingSlots[0];
    const groupId = currentSlot.groupId || `grp_${currentSlot.id}_${Date.now()}`;

    let groupSlots = workingSlots.filter((s) => s.groupId === groupId);
    if (groupSlots.length === 0) {
      groupSlots = [currentSlot];
    }

    const currentGroupCount = groupSlots.length;
    const effectiveTotalCajas = currentSlot.totalCajas !== undefined && currentSlot.totalCajas !== null && String(currentSlot.totalCajas).trim() !== ''
      ? String(currentSlot.totalCajas)
      : (totalCajas || '0');

    // CASO 1: Reducir cantidad (o volver a 1)
    if (targetCount <= currentGroupCount) {
      groupSlots.sort((a, b) => (a.numeroRotulo || 1) - (b.numeroRotulo || 1));

      workingSlots = workingSlots.map((s) => {
        if (s.groupId === groupId) {
          const rotIdx = s.numeroRotulo || 1;
          if (rotIdx <= targetCount) {
            return {
              ...s,
              groupId: targetCount === 1 ? undefined : groupId,
              totalRotulos: targetCount,
              numeroRotulo: rotIdx,
              observacion: generarTextoBulto(rotIdx, targetCount, effectiveTotalCajas)
            };
          } else {
            return {
              id: s.id,
              nombre: '',
              dni: '',
              celular: '',
              agencia: 'SHALOM',
              destino: '',
              modalidad: '' as const,
              remitente: 'AMEX COURIER PERÚ',
              observacion: '',
              totalRotulos: 1,
              totalCajas: '0',
              numeroRotulo: 1, // Corregido: era s.id
              siglas: '',
              groupId: undefined
            };
          }
        }
        return s;
      });

      // Poda de hojas vacías sobrantes al final
      while (workingSlots.length > 5) {
        const lastSheet = workingSlots.slice(workingSlots.length - 5);
        const isSheetEmpty = lastSheet.every(
          (s) => !s.nombre?.trim() && !s.dni?.trim() && !s.celular?.trim() && !s.destino?.trim()
        );
        if (isSheetEmpty) {
          workingSlots = workingSlots.slice(0, workingSlots.length - 5);
        } else {
          break;
        }
      }
      const maxAvailableSheet = Math.max(1, Math.ceil(workingSlots.length / 5));
      if (currentSheet > maxAvailableSheet) {
        setCurrentSheet(maxAvailableSheet);
      }
      if (activeSlotId > workingSlots.length) {
        setActiveSlotId(workingSlots.length);
      }

      saveSlots(workingSlots, false);
      if (targetCount > 1) {
        playSound('click');
        showToast(`🔢 Cantidad ajustada a ${targetCount} rótulos.`);
      }
      return;
    }

    // CASO 2: Aumentar cantidad (duplicar en espacios libres)
    const neededCopies = targetCount - currentGroupCount;
    const isFree = (s: RotuloSlotData) =>
      !s.nombre?.trim() && !s.destino?.trim() && s.groupId !== groupId && s.id !== activeSlotId;

    let freeSlotIndices: number[] = [];
    for (let i = 0; i < workingSlots.length; i++) {
      if (isFree(workingSlots[i])) {
        freeSlotIndices.push(i);
      }
    }

    const activeIdx = workingSlots.findIndex((s) => s.id === activeSlotId);
    const afterActive = freeSlotIndices.filter((idx) => idx > activeIdx);
    const beforeActive = freeSlotIndices.filter((idx) => idx < activeIdx);
    freeSlotIndices = [...afterActive, ...beforeActive];

    while (freeSlotIndices.length < neededCopies && workingSlots.length < MAX_ROTULO_SLOTS) {
      const startId = workingSlots.length + 1;
      const addedSlots: RotuloSlotData[] = Array.from({ length: 5 }, (_, idx) => {
        const id = startId + idx;
        return {
          id,
          nombre: '',
          dni: '',
          celular: '',
          agencia: currentSlot.agencia || '',
          agenciaOtra: currentSlot.agenciaOtra,
          destino: '',
          modalidad: '',
          remitente: DEFAULT_REMITENTE,
          observacion: '',
          totalRotulos: 1,
          totalCajas: '0',
          numeroRotulo: 1, // Corregido: era id
          siglas: ''
        };
      });
      const newStartIdx = workingSlots.length;
      workingSlots = [...workingSlots, ...addedSlots];
      for (let k = 0; k < 5; k++) {
        freeSlotIndices.push(newStartIdx + k);
      }
    }

    const actualCopiesPossible = Math.min(neededCopies, freeSlotIndices.length);
    if (actualCopiesPossible < neededCopies) {
      showToast(`⚠️ Solo hay ${actualCopiesPossible} espacio(s) libre(s) disponible(s).`);
    }

    const finalTotal = currentGroupCount + actualCopiesPossible;
    const assignedIndices = new Set<number>();
    for (let c = 0; c < actualCopiesPossible; c++) {
      const targetSlotIdx = freeSlotIndices[c];
      assignedIndices.add(targetSlotIdx);
      const newRotuloNum = currentGroupCount + c + 1;

      workingSlots[targetSlotIdx] = {
        ...workingSlots[targetSlotIdx],
        nombre: currentSlot.nombre,
        dni: currentSlot.dni,
        celular: currentSlot.celular,
        agencia: currentSlot.agencia,
        agenciaOtra: currentSlot.agenciaOtra,
        destino: currentSlot.destino,
        modalidad: currentSlot.modalidad || '',
        remitente: DEFAULT_REMITENTE,
        totalCajas: effectiveTotalCajas,
        siglas: currentSlot.siglas,
        groupId: groupId,
        totalRotulos: finalTotal,
        numeroRotulo: newRotuloNum,
        observacion: generarTextoBulto(newRotuloNum, finalTotal, effectiveTotalCajas)
      };
    }

    workingSlots = workingSlots.map((s, idx) => {
      if (assignedIndices.has(idx)) return s;
      if (s.id === activeSlotId || s.groupId === groupId) {
        const rotIdx = s.numeroRotulo || 1;
        return {
          ...s,
          groupId: groupId,
          totalRotulos: finalTotal,
          numeroRotulo: rotIdx,
          observacion: generarTextoBulto(rotIdx, finalTotal, s.totalCajas || effectiveTotalCajas)
        };
      }
      return s;
    });

    saveSlots(workingSlots, false);
    playSound('paste');
    showToast(`⚡ ¡Duplicado automáticamente en ${actualCopiesPossible} espacio(s) libre(s)! (Total: ${finalTotal} rótulos)`);
  };

  const handleTotalRotulosChange = (rawVal: string) => {
    const cleanVal = rawVal.replace(/\D/g, '');
    setTotalRotulos(cleanVal);
    if (!cleanVal) return;

    const targetCount = parseInt(cleanVal, 10);
    if (targetCount < 1) return;
    if (targetCount > MAX_ROTULO_SLOTS) {
      showToast(`⚠️ El sistema soporta un máximo de ${MAX_ROTULO_SLOTS} rótulos (${MAX_SHEETS} hojas A4).`);
      setTotalRotulos(String(MAX_ROTULO_SLOTS));
    }
    applyTotalRotulosDuplication(Math.min(MAX_ROTULO_SLOTS, targetCount));
  };

  const handleTotalRotulosBlur = () => {
    if (!totalRotulos || totalRotulos.trim() === '' || totalRotulos === '0') {
      setTotalRotulos('1');
      applyTotalRotulosDuplication(1);
    }
  };

  const handleTotalCajasChange = (rawVal: string) => {
    const onlyDigits = rawVal.replace(/\D/g, '');
    const cleanVal =
      onlyDigits.length > 1 && onlyDigits.startsWith('0')
        ? onlyDigits.replace(/^0+/, '') || '0'
        : onlyDigits;
    setTotalCajas(cleanVal);

    if (parseCajasCount(cleanVal) >= 1 && cajasErrorSlotIds.size > 0) {
      const targetGroupId = activeSlot?.groupId;
      setCajasErrorSlotIds((prev) => {
        const next = new Set(prev);
        next.delete(activeSlotId);
        if (targetGroupId) {
          slots.forEach((s) => {
            if (s.groupId === targetGroupId) next.delete(s.id);
          });
        }
        return next;
      });
    }

    // Se delega a updateActiveSlot para sincronizar consistentemente con el número de rótulo de cada slot del grupo
    updateActiveSlot({
      totalCajas: cleanVal
    });
  };

  const handleTotalCajasBlur = () => {
    if (!totalCajas || totalCajas.trim() === '') {
      handleTotalCajasChange('0');
    }
  };

  const handleSelectSheet = (sheetNum: number) => {
    setCurrentSheet(sheetNum);
    const minSlot = (sheetNum - 1) * 5 + 1;
    const maxSlot = sheetNum * 5;
    if (activeSlotId < minSlot || activeSlotId > maxSlot) {
      setActiveSlotId(minSlot);
    }
    playSound('click');
  };

  const handleReorderSheetSlots = useCallback(
    (
      fromIndex: number,
      toIndex: number,
      options?: { sheet?: number; animatePreview?: boolean }
    ) => {
      const targetSheet = options?.sheet ?? currentSheet;
      const res = reorderSheetSlots(slots, targetSheet, fromIndex, toIndex, slotsAiData);
      if (!res.changed) return;

      pushHistory(slots);
      setSlots(res.nextSlots);
      setSlotsAiData(res.nextAiData);
      setCajasErrorSlotIds((prev) => remapSlotIdSet(prev, res.idRemap));
      setModalidadErrorSlotIds((prev) => remapSlotIdSet(prev, res.idRemap));
      setActiveSlotId(res.movedSlotId);
      setCurrentSheet(targetSheet);
      saveSlots(res.nextSlots, false);
      playSound('click');
      showToast(`↕ Espacio #${fromIndex + 1} movido al #${toIndex + 1}`);

      if (options?.animatePreview !== false) {
        setLastReorderPulse({
          sheet: targetSheet,
          fromIndex,
          toIndex,
          nonce: Date.now() + Math.random(),
        });
      }
    },
    [currentSheet, playSound, pushHistory, saveSlots, showToast, slots, slotsAiData]
  );

  const handleMoveSlotToSheet = useCallback(
    (targetSheet: number, sourceSlotId: number = activeSlotId) => {
      const res = moveSlotToSheet(slots, sourceSlotId, targetSheet, slotsAiData);
      if (!res.ok) {
        if (res.reason === 'sheet_full') {
          playSound('error');
          showToast(`⚠️ La Hoja ${targetSheet} está llena (5/5). Libera un espacio primero.`);
        } else if (res.reason === 'empty_source') {
          playSound('error');
          showToast('⚠️ El espacio actual está vacío, no hay rótulo para mover.');
        }
        return;
      }

      pushHistory(slots);
      setSlots(res.nextSlots);
      setSlotsAiData(res.nextAiData);
      setActiveSlotId(res.targetSlotId);
      setCurrentSheet(res.targetSheet);
      saveSlots(res.nextSlots, false);
      playSound('complete');
      const targetSlotInSheet = ((res.targetSlotId - 1) % SLOTS_PER_SHEET) + 1;
      showToast(`✓ Rótulo movido a Hoja ${res.targetSheet} — Espacio #${targetSlotInSheet}`);
    },
    [activeSlotId, playSound, pushHistory, saveSlots, showToast, slots, slotsAiData]
  );

  // Navegación por teclado: ↑ / ↓ entre espacios, Alt + ↑ / ↓ para reordenar, y PageUp/PageDown o Alt + ←/→ entre hojas
  useEffect(() => {
    const handleKeyboardNavigation = (e: KeyboardEvent) => {
      if (
        e.key !== 'ArrowUp' &&
        e.key !== 'ArrowDown' &&
        e.key !== 'PageUp' &&
        e.key !== 'PageDown' &&
        !(e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight'))
      ) {
        return;
      }

      if (
        isKeyboardNavigationLocked(e.target, {
          isHistoryModalOpen,
          isAgencyDropdownOpen,
          isMasterActionsOpen
        })
      ) {
        return;
      }

      // Reordenar espacio activo con Alt + ↑ / ↓ (estilo iOS dentro de la hoja actual)
      if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        const inSheetIdx = (activeSlotId - 1) % SLOTS_PER_SHEET;
        const delta = e.key === 'ArrowDown' ? 1 : -1;
        const targetIdx = inSheetIdx + delta;
        e.preventDefault();
        if (targetIdx >= 0 && targetIdx < SLOTS_PER_SHEET) {
          handleReorderSheetSlots(inSheetIdx, targetIdx, { animatePreview: true });
        }
        return;
      }

      const result = resolveRotulosKeyboardNavigation({
        key: e.key,
        altKey: e.altKey,
        ctrlKey: e.ctrlKey,
        metaKey: e.metaKey,
        shiftKey: e.shiftKey,
        slots,
        activeSlotId,
        currentSheet
      });

      if (!result.handled) return;

      e.preventDefault();
      if (result.moved) {
        setActiveSlotId(result.nextSlotId);
        if (result.nextSheet !== currentSheet) {
          setCurrentSheet(result.nextSheet);
        }
        playSound('click');
      }
    };

    window.addEventListener('keydown', handleKeyboardNavigation);
    return () => window.removeEventListener('keydown', handleKeyboardNavigation);
  }, [
    slots,
    activeSlotId,
    currentSheet,
    isHistoryModalOpen,
    isAgencyDropdownOpen,
    isMasterActionsOpen,
    playSound,
    handleReorderSheetSlots
  ]);

  const handleAddNewSheet = () => {
    if (totalSheets >= MAX_SHEETS) {
      playSound('error');
      showToast(`⚠️ Has alcanzado el límite máximo de ${MAX_SHEETS} hojas (${MAX_ROTULO_SLOTS} rótulos).`);
      return;
    }
    pushHistory(slots);
    const startId = slots.length + 1;
    const newSheetSlots: RotuloSlotData[] = Array.from({ length: 5 }, (_, idx) => {
      const id = startId + idx;
      return {
        id,
        nombre: '',
        dni: '',
        celular: '',
        agencia: activeSlot.agencia || '',
        agenciaOtra: activeSlot.agenciaOtra,
        destino: '',
        modalidad: '',
        remitente: DEFAULT_REMITENTE,
        observacion: '',
        totalRotulos: 1,
        totalCajas: '0',
        numeroRotulo: 1,
        siglas: ''
      };
    });
    const updated = [...slots, ...newSheetSlots];
    const newSheetNum = Math.ceil(updated.length / 5);
    saveSlots(updated, false);
    setCurrentSheet(newSheetNum);
    setActiveSlotId(startId);
    setTotalRotulos('1');
    setTotalCajas('0');
    playSound('complete');
  };

  const handleDeleteCurrentSheet = async () => {
    if (slots.length <= 5) {
      playSound('error');
      showToast('⚠️ No puedes eliminar la única hoja existente.');
      return;
    }

    const startIndex = (currentSheet - 1) * 5;
    const sheetSlotsToDelete = slots.slice(startIndex, startIndex + 5);
    const hasData = sheetSlotsToDelete.some((s) => Boolean(s.nombre?.trim() || s.destino?.trim()));
    if (hasData) {
      const confirmed = await confirmDialog({
        title: 'Eliminar hoja de rótulos',
        message: `La Hoja #${currentSheet} contiene datos en sus rótulos. ¿Deseas eliminar esta hoja y sus 5 espacios?`,
        confirmText: 'Sí, eliminar hoja',
        variant: 'danger'
      });
      if (!confirmed) {
        return;
      }
    }

    pushHistory(slots);
    const remainingSlots = slots.filter((_, idx) => idx < startIndex || idx >= startIndex + 5);
    const reindexedSlots = remainingSlots.map((s, idx) => {
      const newId = idx + 1;
      const rotIdx = s.numeroRotulo || 1;
      return {
        ...s,
        id: newId,
        numeroRotulo: rotIdx,
        observacion: s.totalRotulos && s.totalCajas ? generarTextoBulto(rotIdx, s.totalRotulos, s.totalCajas) : s.observacion
      };
    });

    const deletedSheetNum = currentSheet;
    const newTotalSheets = Math.ceil(reindexedSlots.length / 5);
    const newCurrentSheet = Math.min(currentSheet, newTotalSheets);
    const newActiveSlotId = (newCurrentSheet - 1) * 5 + 1;

    saveSlots(reindexedSlots, false);
    setCajasErrorSlotIds(new Set());
    setModalidadErrorSlotIds(new Set());
    setCurrentSheet(newCurrentSheet);
    setActiveSlotId(newActiveSlotId);

    // Reindexar datos de IA de los espacios restantes
    setSlotsAiData((prev) => {
      const next: Record<number, { text: string; image: string | null }> = {};
      remainingSlots.forEach((s, idx) => {
        const oldId = s.id;
        const newId = idx + 1;
        if (prev[oldId]) {
          next[newId] = prev[oldId];
        }
      });
      return next;
    });

    playSound('click');
  };

  const handleClearActiveSlot = () => {
    pushHistory(slots);
    const updated = slots.map((s) => {
      if (s.id === activeSlotId) {
        return {
          id: s.id,
          nombre: '',
          dni: '',
          celular: '',
          agencia: 'SHALOM' as const,
          destino: '',
          modalidad: '' as const,
          remitente: DEFAULT_REMITENTE,
          observacion: '',
          totalRotulos: 1,
          totalCajas: '0',
          numeroRotulo: 1, // Corregido: era s.id
          siglas: '',
          groupId: undefined
        };
      }
      return s;
    });
    setTotalRotulos('1');
    setTotalCajas('0');
    setCajasErrorSlotIds((prev) => {
      if (!prev.has(activeSlotId)) return prev;
      const next = new Set(prev);
      next.delete(activeSlotId);
      return next;
    });
    setModalidadErrorSlotIds((prev) => {
      if (!prev.has(activeSlotId)) return prev;
      const next = new Set(prev);
      next.delete(activeSlotId);
      return next;
    });
    saveSlots(updated, false);

    // Limpiar datos de AMEXito IA del espacio actual
    setSlotsAiData((prev) => {
      if (!prev[activeSlotId]) return prev;
      const next = { ...prev };
      delete next[activeSlotId];
      return next;
    });

    const inSheetNum = ((activeSlotId - 1) % 5) + 1;
    showToast(`Hoja ${activeSheetNum} — Espacio #${inSheetNum} limpiado.`);
  };

  const handleClearCurrentSheet = () => {
    pushHistory(slots);
    const startIdx = (currentSheet - 1) * 5;
    const endIdx = currentSheet * 5;
    const updated = slots.map((s, idx) => {
      if (idx >= startIdx && idx < endIdx) {
        return {
          id: s.id,
          nombre: '',
          dni: '',
          celular: '',
          agencia: 'SHALOM' as const,
          destino: '',
          modalidad: '' as const,
          remitente: DEFAULT_REMITENTE,
          observacion: '',
          totalRotulos: 1,
          totalCajas: '0',
          numeroRotulo: 1, // Corregido: era s.id
          siglas: '',
          groupId: undefined
        };
      }
      return s;
    });
    setTotalRotulos('1');
    setTotalCajas('0');
    saveSlots(updated, false);

    // Limpiar datos de AMEXito IA y errores de los 5 espacios de esta hoja
    const sheetSlotIds = slots.slice(startIdx, endIdx).map((s) => s.id);
    setCajasErrorSlotIds((prev) => {
      if (prev.size === 0) return prev;
      const next = new Set(prev);
      sheetSlotIds.forEach((id) => next.delete(id));
      return next;
    });
    setModalidadErrorSlotIds((prev) => {
      if (prev.size === 0) return prev;
      const next = new Set(prev);
      sheetSlotIds.forEach((id) => next.delete(id));
      return next;
    });
    setSlotsAiData((prev) => {
      const next = { ...prev };
      sheetSlotIds.forEach((id) => delete next[id]);
      return next;
    });

    playSound('click');
    showToast(`🧹 Hoja #${currentSheet} reiniciada (5 espacios limpios).`);
  };

  const handleClearAll = async () => {
    const hasAnyData = slots.some((s) => Boolean(s.nombre?.trim() || s.destino?.trim()));
    if (hasAnyData) {
      const confirmed = await confirmDialog({
        title: 'Reiniciar todas las hojas',
        message: `¿Estás seguro de reiniciar todas las ${totalSheets} hojas (${slots.length} espacios)? Se borrarán los datos.`,
        confirmText: 'Sí, reiniciar todo',
        variant: 'warning'
      });
      if (!confirmed) {
        return;
      }
    }
    pushHistory(slots);
    setSlots(DEFAULT_SLOTS);
    saveSlots(DEFAULT_SLOTS, false);
    setSlotsAiData({});
    setCurrentSheet(1);
    setActiveSlotId(1);
    setTotalRotulos('1');
    setTotalCajas('0');
    setCajasErrorSlotIds(new Set());
    setModalidadErrorSlotIds(new Set());
    playSound('click');
    showToast('🧹 Todas las hojas reiniciadas a 1 hoja limpia (5 espacios).');
  };

  const handleSmartCopyToNextFreeSlot = () => {
    const sourceSlot = activeSlot;
    if (!sourceSlot.nombre?.trim() && !sourceSlot.destino?.trim()) {
      playSound('error');
      showToast('⚠️ El rótulo actual está vacío. Digita datos antes de copiar.');
      return;
    }

    const currentIndex = slots.findIndex((s) => s.id === activeSlotId);
    if (currentIndex === -1) return;

    let targetIndex = -1;
    for (let i = currentIndex + 1; i < slots.length; i++) {
      const s = slots[i];
      if (!s.nombre?.trim() && !s.destino?.trim()) {
        targetIndex = i;
        break;
      }
    }

    pushHistory(slots);
    let workingSlots = [...slots];
    let createdNewSheet = false;

    if (targetIndex === -1) {
      if (totalSheets >= MAX_SHEETS) {
        playSound('error');
        showToast(`⚠️ Límite de ${MAX_SHEETS} hojas (${MAX_ROTULO_SLOTS} rótulos) alcanzado. No hay más espacios disponibles.`);
        return;
      }
      const startId = workingSlots.length + 1;
      const addedSlots: RotuloSlotData[] = Array.from({ length: 5 }, (_, idx) => {
        const id = startId + idx;
        return {
          id,
          nombre: '',
          dni: '',
          celular: '',
          agencia: sourceSlot.agencia || '',
          agenciaOtra: sourceSlot.agenciaOtra,
          destino: '',
          modalidad: '',
          remitente: DEFAULT_REMITENTE,
          observacion: '',
          totalRotulos: 1,
          totalCajas: '0',
          numeroRotulo: 1, // Corregido: era id
          siglas: ''
        };
      });
      targetIndex = workingSlots.length;
      workingSlots = [...workingSlots, ...addedSlots];
      createdNewSheet = true;
    }

    const targetSlotId = workingSlots[targetIndex].id;
    const targetSheet = Math.ceil(targetSlotId / 5);

    // Corregido: número de rótulo es 1 (o independiente), no el ID físico targetSlotId
    const safeNumRotulo = 1;
    const safeTotalRotulos = sourceSlot.totalRotulos || 1;
    const safeTotalCajas = sourceSlot.totalCajas !== undefined && sourceSlot.totalCajas !== null && String(sourceSlot.totalCajas).trim() !== ''
      ? String(sourceSlot.totalCajas)
      : '0';

    workingSlots[targetIndex] = {
      ...workingSlots[targetIndex],
      nombre: sourceSlot.nombre,
      dni: sourceSlot.dni,
      celular: sourceSlot.celular,
      agencia: sourceSlot.agencia,
      agenciaOtra: sourceSlot.agenciaOtra,
      destino: sourceSlot.destino,
      modalidad: sourceSlot.modalidad || '',
      remitente: DEFAULT_REMITENTE,
      observacion: generarTextoBulto(safeNumRotulo, safeTotalRotulos, safeTotalCajas),
      totalRotulos: safeTotalRotulos,
      totalCajas: safeTotalCajas,
      numeroRotulo: safeNumRotulo,
      siglas: sourceSlot.siglas
    };

    saveSlots(workingSlots, false);
    setCurrentSheet(targetSheet);
    setActiveSlotId(targetSlotId);
    playSound('paste');

    const skippedCount = targetIndex - currentIndex - 1;
    const targetInSheet = ((targetSlotId - 1) % 5) + 1;
    if (createdNewSheet) {
      showToast(`⚡ ¡Hoja #${targetSheet} creada! Copiado en Hoja ${targetSheet} — Espacio #${targetInSheet}`);
    } else if (skippedCount > 0) {
      showToast(`⚡ Copiado a Hoja ${targetSheet} — Espacio #${targetInSheet} (Omitió ${skippedCount} ocupado(s))`);
    } else {
      showToast(`⚡ Copiado a Hoja ${targetSheet} — Espacio #${targetInSheet}`);
    }
  };

  const ensureValidSlotsBeforeOutput = (actionLabel: 'imprimir' | 'descargar el PDF'): boolean => {
    const check = validateSlotsForPrint(slots);
    if (!check.hasAnyData) {
      setIsMasterActionsOpen(false);
      playSound('error');
      showToast(`⚠️ No hay ningún rótulo con datos para ${actionLabel}.`, 4500);
      return false;
    }

    if (!check.ok && check.invalidSlots.length > 0) {
      const invalidCajasIds = new Set(check.invalidCajasSlots.map((item) => item.slotId));
      const invalidModalidadIds = new Set(check.invalidModalidadSlots.map((item) => item.slotId));
      setCajasErrorSlotIds(invalidCajasIds);
      setModalidadErrorSlotIds(invalidModalidadIds);
      setIsMasterActionsOpen(false);

      const first = check.invalidSlots[0];
      setCurrentSheet(first.sheetNum);
      setActiveSlotId(first.slotId);
      setTimeout(() => {
        if (first.missingCajas) {
          totalCajasInputRef.current?.scrollIntoView({ block: 'nearest' });
          totalCajasInputRef.current?.focus();
          totalCajasInputRef.current?.select();
        } else if (first.missingModalidad) {
          modalidadGroupRef.current?.scrollIntoView({ block: 'nearest' });
          const firstBtn = modalidadGroupRef.current?.querySelector('button');
          firstBtn?.focus();
        }
      }, 80);

      const hasCajasErrors = check.invalidCajasSlots.length > 0;
      const hasModalidadErrors = check.invalidModalidadSlots.length > 0;
      const extraCount = check.invalidSlots.length - 4;
      const suffix = extraCount > 0 ? ` y ${extraCount} más` : '';

      let toastMessage: string;
      if (hasCajasErrors && !hasModalidadErrors) {
        const listed = check.invalidSlots
          .slice(0, 4)
          .map((item) =>
            item.nombre
              ? `Hoja ${item.sheetNum} — Espacio #${item.slotInSheet} (${item.nombre})`
              : `Hoja ${item.sheetNum} — Espacio #${item.slotInSheet}`
          )
          .join(', ');
        toastMessage = `⚠️ Total de cajas/bultos mínimo es 1. Falta completar en: ${listed}${suffix}.`;
      } else if (!hasCajasErrors && hasModalidadErrors) {
        const listed = check.invalidSlots
          .slice(0, 4)
          .map((item) =>
            item.nombre
              ? `Hoja ${item.sheetNum} — Espacio #${item.slotInSheet} (${item.nombre})`
              : `Hoja ${item.sheetNum} — Espacio #${item.slotInSheet}`
          )
          .join(', ');
        toastMessage = `⚠️ Debes seleccionar Modalidad (Terrestre o Aéreo) para ${actionLabel}. Falta en: ${listed}${suffix}.`;
      } else {
        const listed = check.invalidSlots
          .slice(0, 4)
          .map((item) => {
            const missingText =
              item.missingCajas && item.missingModalidad
                ? 'falta cajas y modalidad'
                : item.missingCajas
                  ? 'falta cajas'
                  : 'falta modalidad';
            return item.nombre
              ? `Hoja ${item.sheetNum} — Espacio #${item.slotInSheet} (${item.nombre}: ${missingText})`
              : `Hoja ${item.sheetNum} — Espacio #${item.slotInSheet} (${missingText})`;
          })
          .join(', ');
        toastMessage = `⚠️ Falta completar antes de ${actionLabel}: ${listed}${suffix}.`;
      }

      playSound('error');
      showToast(toastMessage, 7500);
      return false;
    }

    if (cajasErrorSlotIds.size > 0) {
      setCajasErrorSlotIds(new Set());
    }
    if (modalidadErrorSlotIds.size > 0) {
      setModalidadErrorSlotIds(new Set());
    }
    return true;
  };

  const handlePrintDirect = () => {
    if (!ensureValidSlotsBeforeOutput('imprimir')) return;

    // Registrar evento de impresión en Supabase
    RotulosService.recordPrintEvent({
      slots,
      tipoAccion: 'IMPRESION_DIRECTA',
      currentUser
    })
      .then((res) => {
        if (res.success && res.count > 0) {
          fetchTodayCount();
          showToast(`🖨️ ${res.count} ${res.count === 1 ? 'rótulo registrado' : 'rótulos registrados'} en historial`);
        }
      })
      .catch((err) => console.warn('Error registrando impresión:', err));

    printSheetsInIsolatedFrame();
  };

  const handleDownloadPdf = async () => {
    if (isExportingPdfRef.current) return;
    if (!ensureValidSlotsBeforeOutput('descargar el PDF')) return;

    isExportingPdfRef.current = true;
    try {
      setIsExportingPdf(true);
      const operadorNombre = extractPrimerNombre(currentUser?.nombre, currentUser?.email);

      // Registrar evento en Supabase en paralelo
      RotulosService.recordPrintEvent({
        slots,
        tipoAccion: 'DESCARGA_PDF',
        currentUser
      })
        .then((res) => {
          if (res.success && res.count > 0) {
            fetchTodayCount();
          }
        })
        .catch((err) => console.warn('Error registrando descarga PDF:', err));

      await RotulosService.generatePdf(slots, totalSheets, operadorNombre);
      showToast(`📄 ¡PDF A4 (${totalSheets} ${totalSheets === 1 ? 'hoja' : 'hojas'}) descargado y registrado en historial!`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error al generar PDF';
      showToast(`❌ ${msg}`);
    } finally {
      isExportingPdfRef.current = false;
      setIsExportingPdf(false);
    }
  };

  // Cargar datos desde el historial hacia el editor activo
  const handleLoadFromHistory = useCallback((item: RotuloHistorialItem) => {
    const snap = item.slotSnapshot;
    updateActiveSlot({
      nombre: snap?.nombre || item.destinatarioNombre || '',
      dni: snap?.dni || item.destinatarioDni || '',
      celular: snap?.celular || item.destinatarioTelefono || '',
      agencia: snap?.agencia || item.agencia || '',
      agenciaOtra: snap?.agenciaOtra || item.agenciaOtra || '',
      destino: snap?.destino || item.destino || '',
      modalidad: snap?.modalidad || '',
      siglas: snap?.siglas || item.siglas || '',
      totalRotulos: item.cantidadRotulos || 1,
      totalCajas: item.totalCajas || '1',
      observacion: snap?.observacion || item.observacion || ''
    });
    setTotalRotulos(String(item.cantidadRotulos || 1));
    setTotalCajas(String(item.totalCajas || '1'));
    playSound('complete');
    showToast(`⚡ Rótulo de "${item.destinatarioNombre}" cargado al espacio #${activeSlotId}`);
    setIsHistoryModalOpen(false);
  }, [activeSlotId, playSound, showToast, updateActiveSlot]);

  // Importar uno o varios avisos validados (EN_PREPARACION) desde Portal de Clientes AMEX
  const handleImportFromPortal = useCallback(
    async (items: PortalBridgeRotuloItem[], mode: 'active_slot' | 'free_slots') => {
      if (!Array.isArray(items) || items.length === 0) return;

      pushHistory(slots);
      let workingSlots = [...slots];
      const importedIds: string[] = [];
      let firstPlacedSlotId: number | null = null;

      const extractImportedDestinoAndModalidad = (s: PortalBridgeRotuloItem['slotData']) => {
        const rawDestino = s.destino || '';
        const legacyAereoPrefix = /^\[A[EÉ]REO\]\s*/i;
        const hasLegacyPrefix = legacyAereoPrefix.test(rawDestino);
        const cleanDestino = hasLegacyPrefix ? rawDestino.replace(legacyAereoPrefix, '').trim() : rawDestino;
        const resolvedModalidad: RotuloSlotData['modalidad'] =
          s.modalidad === 'AEREO' || s.modalidad === 'TERRESTRE'
            ? s.modalidad
            : hasLegacyPrefix
              ? 'AEREO'
              : '';
        return { destino: cleanDestino, modalidad: resolvedModalidad };
      };

      if (mode === 'active_slot') {
        const item = items[0];
        const idx = workingSlots.findIndex((s) => s.id === activeSlotId);
        if (idx !== -1) {
          const s = item.slotData;
          const cjsNum = s.totalCajas ? String(s.totalCajas).replace(/[^0-9]/g, '') || '1' : '1';
          const { destino, modalidad } = extractImportedDestinoAndModalidad(s);
          workingSlots[idx] = {
            ...workingSlots[idx],
            groupId: undefined,
            nombre: s.nombre || '',
            dni: s.dni || '',
            celular: s.celular || '',
            agencia: s.agencia || 'SHALOM',
            agenciaOtra: s.agenciaOtra || undefined,
            destino,
            modalidad,
            remitente: DEFAULT_REMITENTE,
            siglas: s.siglas || '',
            totalCajas: cjsNum,
            totalRotulos: 1,
            numeroRotulo: 1,
            observacion: generarTextoBulto(1, 1, cjsNum),
          };
          setTotalCajas(cjsNum);
          setTotalRotulos('1');
          importedIds.push(item.solicitudId);
          firstPlacedSlotId = activeSlotId;
        }
      } else {
        for (const item of items) {
          let slotIdx = workingSlots.findIndex(
            (s) =>
              !s.nombre?.trim() &&
              !s.dni?.trim() &&
              !s.celular?.trim() &&
              !s.destino?.trim()
          );

          if (slotIdx === -1) {
            if (workingSlots.length >= MAX_ROTULO_SLOTS) {
              break;
            }
            const nextStartId = workingSlots.length + 1;
            const addedSlots: RotuloSlotData[] = Array.from(
              { length: SLOTS_PER_SHEET },
              (_, i) => ({
                id: nextStartId + i,
                nombre: '',
                dni: '',
                celular: '',
                agencia: '',
                destino: '',
                modalidad: '',
                remitente: DEFAULT_REMITENTE,
                observacion: '',
                totalRotulos: 1,
                totalCajas: '0',
                numeroRotulo: 1,
                siglas: '',
              })
            );
            slotIdx = workingSlots.length;
            workingSlots = [...workingSlots, ...addedSlots];
          }

          if (slotIdx !== -1) {
            const target = workingSlots[slotIdx];
            const s = item.slotData;
            const cjsNum = s.totalCajas ? String(s.totalCajas).replace(/[^0-9]/g, '') || '1' : '1';
            const { destino, modalidad } = extractImportedDestinoAndModalidad(s);
            workingSlots[slotIdx] = {
              ...target,
              groupId: undefined,
              nombre: s.nombre || '',
              dni: s.dni || '',
              celular: s.celular || '',
              agencia: s.agencia || 'SHALOM',
              agenciaOtra: s.agenciaOtra || undefined,
              destino,
              modalidad,
              remitente: DEFAULT_REMITENTE,
              siglas: s.siglas || '',
              totalCajas: cjsNum,
              totalRotulos: 1,
              numeroRotulo: 1,
              observacion: generarTextoBulto(1, 1, cjsNum),
            };
            if (firstPlacedSlotId === null) {
              firstPlacedSlotId = target.id;
            }
            if (target.id === activeSlotId) {
              setTotalCajas(cjsNum);
              setTotalRotulos('1');
            }
            importedIds.push(item.solicitudId);
          }
        }
      }

      if (importedIds.length === 0) {
        playSound('error');
        showToast('⚠️ Se alcanzó el límite máximo de 50 rótulos (10 hojas). Libera un espacio antes de importar.');
        return;
      }

      saveSlots(workingSlots, false);
      playSound('complete');

      if (firstPlacedSlotId !== null) {
        setActiveSlotId(firstPlacedSlotId);
        setCurrentSheet(Math.max(1, Math.ceil(firstPlacedSlotId / SLOTS_PER_SHEET)));
      }

      try {
        await PortalBridgeService.markImportedInPortal({ solicitudIds: importedIds });
      } catch (err) {
        console.warn('[useRotulosState] No se pudo marcar importación en Portal:', err);
      }

      fetchPortalPendingCount();
      setIsPortalBridgeModalOpen(false);

      if (importedIds.length < items.length) {
        showToast(
          `📥 Se importaron ${importedIds.length} de ${items.length} avisos (límite 50 espacios alcanzado).`
        );
      } else if (importedIds.length === 1) {
        showToast(
          `📥 Aviso ${items[0].codigoSolicitud} (${items[0].slotData.nombre}) importado del Portal.`
        );
      } else {
        showToast(`📥 ¡${importedIds.length} avisos del Portal cargados a tus hojas A4!`);
      }
    },
    [activeSlotId, fetchPortalPendingCount, playSound, pushHistory, saveSlots, showToast, slots]
  );

  const handlePasteCapture = (e: React.ClipboardEvent<HTMLTextAreaElement | HTMLDivElement>) => {
    setIsAiCardExpanded(true);
    const items = e.clipboardData?.items;
    if (!items) return;

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item.type.indexOf('image') !== -1) {
        e.preventDefault();
        const file = item.getAsFile();
        if (file) {
          const reader = new FileReader();
          const targetSlotId = activeSlotId;
          reader.onload = (event) => {
            const base64 = event.target?.result as string;
            setSlotsAiData((prev) => ({
              ...prev,
              [targetSlotId]: {
                text: prev[targetSlotId]?.text || '',
                image: base64
              }
            }));
            playSound('paste');
            const inSheetNum = ((targetSlotId - 1) % 5) + 1;
            showToast(`📸 ¡Captura pegada en Espacio #${inSheetNum}! Haz clic en "Rellenar con AMEXito IA".`);
          };
          reader.readAsDataURL(file);
        }
        return;
      }
    }
  };

  const handleProcessWithAmexito = async () => {
    const currentAiData = slotsAiData[activeSlotId];
    const currentText = currentAiData?.text || '';
    const currentImage = currentAiData?.image || null;

    if (!currentText.trim() && !currentImage) {
      playSound('error');
      showToast('⚠️ Pega primero el texto o captura del pedido de WhatsApp.');
      return;
    }

    try {
      setIsAiProcessing(true);
      playSound('click');
      showToast('🤖 AMEXito está leyendo y organizando los datos del pedido...');

      const extracted = await RotulosService.parseWithAi({
        text: currentText,
        imageBase64: currentImage || undefined
      });

      pushHistory(slots);
      const orders = extracted.items && extracted.items.length > 0 ? extracted.items : [extracted];

      let workingSlots = [...slots];
      let currentTargetId = activeSlotId;

      for (let oIdx = 0; oIdx < orders.length; oIdx++) {
        const order = orders[oIdx];
        const isTargetActive = oIdx === 0;

        let slotIdx = workingSlots.findIndex((s) => s.id === currentTargetId);
        if (
          slotIdx === -1 ||
          (!isTargetActive && (workingSlots[slotIdx].nombre?.trim() || workingSlots[slotIdx].destino?.trim()))
        ) {
          const nextFreeIdx = workingSlots.findIndex(
            (s, idx) => idx > slotIdx && !s.nombre?.trim() && !s.destino?.trim()
          );
          if (nextFreeIdx !== -1) {
            slotIdx = nextFreeIdx;
          } else if (workingSlots.length < MAX_ROTULO_SLOTS) {
            const startId = workingSlots.length + 1;
            const addedSlots: RotuloSlotData[] = Array.from({ length: SLOTS_PER_SHEET }, (_, idx) => ({
              id: startId + idx,
              nombre: '',
              dni: '',
              celular: '',
              agencia: 'SHALOM',
              destino: '',
              modalidad: '',
              remitente: DEFAULT_REMITENTE,
              observacion: '',
              totalRotulos: 1,
              totalCajas: '0',
              numeroRotulo: 1,
              siglas: ''
            }));
            slotIdx = workingSlots.length;
            workingSlots = [...workingSlots, ...addedSlots];
          }
        }

        if (slotIdx !== -1) {
          const targetSlot = workingSlots[slotIdx];
          const rawAiCjs = order.totalCajas ? String(order.totalCajas).replace(/[^0-9]/g, '') : '';
          const parsedAiCjs = rawAiCjs ? parseInt(rawAiCjs, 10) : 0;
          const cjsNum = parsedAiCjs >= 1 ? String(parsedAiCjs) : '0';
          const rotCount = 1;
          const numRot = 1;

          workingSlots[slotIdx] = {
            ...targetSlot,
            nombre: order.nombre || '',
            dni: order.dni ? String(order.dni).replace(/\D/g, '').slice(0, 11) : '',
            celular: order.celular ? String(order.celular).replace(/\D/g, '').slice(0, 9) : '',
            agencia: order.agencia || 'SHALOM',
            agenciaOtra: order.agenciaOtra || '',
            destino: order.destino || '',
            modalidad: '',
            remitente: DEFAULT_REMITENTE,
            siglas: order.siglas || '',
            totalCajas: cjsNum,
            totalRotulos: rotCount,
            numeroRotulo: numRot,
            observacion: generarTextoBulto(numRot, rotCount, cjsNum)
          };

          if (isTargetActive) {
            setTotalCajas(cjsNum);
            setTotalRotulos('1');
          }

          currentTargetId = targetSlot.id + 1;
        }
      }

      saveSlots(workingSlots, false);
      playSound('complete');

      // Limpiar los datos de AMEXito IA del espacio que se acaba de procesar exitosamente
      setSlotsAiData((prev) => {
        const next = { ...prev };
        delete next[activeSlotId];
        return next;
      });

      if (orders.length > 1) {
        showToast(`🤖 ¡AMEXito extrajo ${orders.length} pedidos y los colocó en espacios libres!`);
      } else {
        const inSheetNum = ((activeSlotId - 1) % 5) + 1;
        showToast(`🤖 ¡AMEXito rellenó Hoja ${activeSheetNum} — Espacio #${inSheetNum}!`);
      }
      setIsAiCardExpanded(false);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error al conectar con AMEXito IA.';
      playSound('error');
      showToast(`❌ ${msg}`);
    } finally {
      setIsAiProcessing(false);
    }
  };

  const handleNumericKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (
      e.key === 'Backspace' ||
      e.key === 'Delete' ||
      e.key === 'Tab' ||
      e.key === 'Escape' ||
      e.key === 'Enter' ||
      e.key === 'ArrowLeft' ||
      e.key === 'ArrowRight' ||
      e.key === 'ArrowUp' ||
      e.key === 'ArrowDown' ||
      e.key === 'PageUp' ||
      e.key === 'PageDown' ||
      e.key === 'Home' ||
      e.key === 'End' ||
      e.altKey ||
      e.ctrlKey ||
      e.metaKey
    ) {
      return;
    }
    if (!/^[0-9]$/.test(e.key)) {
      e.preventDefault();
    }
  };

  const handleNumericPaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const pasteData = e.clipboardData.getData('text');
    if (!/^\d+$/.test(pasteData)) {
      e.preventDefault();
      const cleanDigits = pasteData.replace(/\D/g, '');
      if (cleanDigits) {
        document.execCommand('insertText', false, cleanDigits);
      }
    }
  };

  return {
    slots,
    activeSlotId,
    setActiveSlotId,
    currentSheet,
    setCurrentSheet,
    totalSheets,
    activeSheetNum,
    activeSlot,
    currentSheetSlots,
    totalRotulos,
    totalCajas,
    cajasErrorSlotIds,
    modalidadErrorSlotIds,
    totalCajasInputRef,
    modalidadGroupRef,
    isExportingPdf,
    feedbackToast,
    // Deshacer
    canUndo,
    handleUndo,
    // Sincronización en la nube e Historial
    cloudSyncStatus,
    isHistoryModalOpen,
    setIsHistoryModalOpen,
    todayPrintedCount,
    fetchTodayCount,
    handleLoadFromHistory,
    // Puente Portal
    isPortalBridgeModalOpen,
    setIsPortalBridgeModalOpen,
    portalPendingCount,
    fetchPortalPendingCount,
    handleImportFromPortal,
    // AI
    slotsAiData,
    aiInputText,
    setAiInputText,
    aiImagePreview,
    setAiImagePreview,
    isAiProcessing,
    isAiCardExpanded,
    setIsAiCardExpanded,
    amexitoRef,
    // Dropdowns
    isAgencyDropdownOpen,
    setIsAgencyDropdownOpen,
    agencyDropdownRef,
    isMasterActionsOpen,
    setIsMasterActionsOpen,
    masterActionsRef,
    // Handlers
    playSound,
    showToast,
    updateActiveSlot,
    handleTotalRotulosChange,
    handleTotalRotulosBlur,
    handleTotalCajasChange,
    handleTotalCajasBlur,
    handleSelectSheet,
    handleAddNewSheet,
    handleDeleteCurrentSheet,
    handleReorderSheetSlots,
    handleMoveSlotToSheet,
    lastReorderPulse,
    handleClearActiveSlot,
    handleClearCurrentSheet,
    handleClearAll,
    handleSmartCopyToNextFreeSlot,
    handlePrintDirect,
    handleDownloadPdf,
    handlePasteCapture,
    handleProcessWithAmexito,
    handleNumericKeyDown,
    handleNumericPaste
  };
}
