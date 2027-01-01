import { RotuloSlotData } from '@/lib/rotulos/rotulos-pdf';
import { DEFAULT_REMITENTE, SLOTS_PER_SHEET, hasSlotData } from '../types';

export type SlotsAiDataMap = Record<number, { text: string; image: string | null }>;

export interface ReorderSheetResult {
  changed: boolean;
  nextSlots: RotuloSlotData[];
  nextAiData: SlotsAiDataMap;
  movedSlotId: number;
  idRemap: Map<number, number>;
}

export interface MoveToSheetResult {
  ok: boolean;
  reason?: 'same_sheet' | 'invalid_sheet' | 'sheet_full' | 'empty_source';
  nextSlots: RotuloSlotData[];
  nextAiData: SlotsAiDataMap;
  targetSlotId: number;
  targetSheet: number;
}

function createEmptySlot(id: number): RotuloSlotData {
  return {
    id,
    nombre: '',
    dni: '',
    celular: '',
    destino: '',
    siglas: '',
    agencia: 'SHALOM',
    agenciaOtra: '',
    modalidad: '',
    remitente: DEFAULT_REMITENTE,
    observacion: 'RÓTULO 1 DE 1 • TOTAL: 0 CAJAS',
    numeroRotulo: 1,
    totalRotulos: 1,
    totalCajas: '0',
    groupId: undefined,
    fechaImpresion: undefined,
  };
}

/**
 * Calcula el desplazamiento visual (en px) de cada elemento durante un arrastre
 * estilo iOS nativo (inserción en cascada).
 */
export function computeCascadeDisplacement(
  index: number,
  fromIndex: number,
  toIndex: number,
  stepPx: number
): number {
  if (fromIndex === toIndex || index === fromIndex) return 0;
  if (fromIndex < toIndex && index > fromIndex && index <= toIndex) {
    return -stepPx;
  }
  if (fromIndex > toIndex && index >= toIndex && index < fromIndex) {
    return stepPx;
  }
  return 0;
}

/**
 * Reordena en cascada (estilo iOS) los 5 espacios de una hoja específica,
 * preservando IDs canónicos 1..N y moviendo también sus datos de AMEXito IA.
 */
export function reorderSheetSlots(
  slots: RotuloSlotData[],
  sheetNumber: number,
  fromIndex: number,
  toIndex: number,
  slotsAiData: SlotsAiDataMap = {}
): ReorderSheetResult {
  const startIdx = (sheetNumber - 1) * SLOTS_PER_SHEET;
  const endIdx = startIdx + SLOTS_PER_SHEET;

  if (
    sheetNumber < 1 ||
    startIdx >= slots.length ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= SLOTS_PER_SHEET ||
    toIndex >= SLOTS_PER_SHEET ||
    fromIndex === toIndex
  ) {
    const unchangedId = startIdx + fromIndex + 1;
    return {
      changed: false,
      nextSlots: slots,
      nextAiData: slotsAiData,
      movedSlotId: unchangedId,
      idRemap: new Map(),
    };
  }

  const sheetSlice = slots.slice(startIdx, endIdx);
  if (fromIndex >= sheetSlice.length || toIndex >= sheetSlice.length) {
    const unchangedId = startIdx + fromIndex + 1;
    return {
      changed: false,
      nextSlots: slots,
      nextAiData: slotsAiData,
      movedSlotId: unchangedId,
      idRemap: new Map(),
    };
  }

  const reorderedSlice = [...sheetSlice];
  const [movedItem] = reorderedSlice.splice(fromIndex, 1);
  reorderedSlice.splice(toIndex, 0, movedItem);

  const idRemap = new Map<number, number>();
  const normalizedSlice = reorderedSlice.map((item, idx) => {
    const newId = startIdx + idx + 1;
    idRemap.set(item.id, newId);
    return {
      ...item,
      id: newId,
    };
  });

  const nextSlots = [
    ...slots.slice(0, startIdx),
    ...normalizedSlice,
    ...slots.slice(endIdx),
  ];

  // Remapear datos de AMEXito IA correspondientes a los espacios de esta hoja
  const nextAiData: SlotsAiDataMap = { ...slotsAiData };
  for (const oldId of idRemap.keys()) {
    delete nextAiData[oldId];
  }
  for (const [oldId, newId] of idRemap.entries()) {
    if (slotsAiData[oldId]) {
      nextAiData[newId] = slotsAiData[oldId];
    }
  }

  return {
    changed: true,
    nextSlots,
    nextAiData,
    movedSlotId: startIdx + toIndex + 1,
    idRemap,
  };
}

/**
 * Envía un espacio a la primera posición libre de otra hoja existente,
 * dejando libre el espacio de origen y moviendo sus datos de AMEXito IA.
 */
export function moveSlotToSheet(
  slots: RotuloSlotData[],
  sourceSlotId: number,
  targetSheet: number,
  slotsAiData: SlotsAiDataMap = {}
): MoveToSheetResult {
  const totalSheets = Math.max(1, Math.ceil(slots.length / SLOTS_PER_SHEET));
  const sourceSheet = Math.max(1, Math.ceil(sourceSlotId / SLOTS_PER_SHEET));

  if (targetSheet < 1 || targetSheet > totalSheets) {
    return {
      ok: false,
      reason: 'invalid_sheet',
      nextSlots: slots,
      nextAiData: slotsAiData,
      targetSlotId: sourceSlotId,
      targetSheet: sourceSheet,
    };
  }

  if (targetSheet === sourceSheet) {
    return {
      ok: false,
      reason: 'same_sheet',
      nextSlots: slots,
      nextAiData: slotsAiData,
      targetSlotId: sourceSlotId,
      targetSheet: sourceSheet,
    };
  }

  const sourceSlot = slots.find((s) => s.id === sourceSlotId);
  if (!sourceSlot || !hasSlotData(sourceSlot)) {
    return {
      ok: false,
      reason: 'empty_source',
      nextSlots: slots,
      nextAiData: slotsAiData,
      targetSlotId: sourceSlotId,
      targetSheet: sourceSheet,
    };
  }

  const targetStart = (targetSheet - 1) * SLOTS_PER_SHEET;
  const targetEnd = targetStart + SLOTS_PER_SHEET;
  const targetSheetSlots = slots.slice(targetStart, targetEnd);
  const freeTarget = targetSheetSlots.find((s) => !hasSlotData(s));

  if (!freeTarget) {
    return {
      ok: false,
      reason: 'sheet_full',
      nextSlots: slots,
      nextAiData: slotsAiData,
      targetSlotId: sourceSlotId,
      targetSheet,
    };
  }

  const nextSlots = slots.map((s) => {
    if (s.id === freeTarget.id) {
      return { ...sourceSlot, id: freeTarget.id };
    }
    if (s.id === sourceSlotId) {
      return createEmptySlot(sourceSlotId);
    }
    return s;
  });

  const nextAiData: SlotsAiDataMap = { ...slotsAiData };
  if (slotsAiData[sourceSlotId]) {
    nextAiData[freeTarget.id] = slotsAiData[sourceSlotId];
    delete nextAiData[sourceSlotId];
  }

  return {
    ok: true,
    nextSlots,
    nextAiData,
    targetSlotId: freeTarget.id,
    targetSheet,
  };
}

/**
 * Remapea un Set de IDs de error tras un reordenamiento.
 */
export function remapSlotIdSet(prev: Set<number>, idRemap: Map<number, number>): Set<number> {
  if (prev.size === 0 || idRemap.size === 0) return prev;
  const next = new Set<number>();
  for (const id of prev) {
    next.add(idRemap.get(id) ?? id);
  }
  return next;
}
