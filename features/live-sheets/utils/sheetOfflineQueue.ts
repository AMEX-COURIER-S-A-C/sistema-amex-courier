import type { ItemCotejo, TipoEstadoItemCotejo } from '@/types';
import type { SheetTemplateMode } from '../types';

export interface PendingRowSyncOp {
  itemIdx: number;
  tempOrRealId: string;
  consignatario: string;
  codigoWr: string;
  casillero: string;
  tracking: string;
  pesoKg: number;
  posicionEstante: string;
  notas: string;
  estado: TipoEstadoItemCotejo;
  vecesEscaneado: number;
  escaneadoEn: string | null;
  escaneadoPor: string | null;
  orden: number;
  actualizadoEn: string;
}

export interface PendingExtraMetaOp {
  descripcion: string;
  extraCells: Record<string, string>;
  templateMode?: SheetTemplateMode;
  updatedAt: string;
}

export interface SheetOfflineQueueState {
  version: 1;
  hojaId: string;
  pendingRows: Record<string, PendingRowSyncOp>;
  pendingExtraMeta: PendingExtraMetaOp | null;
}

const STORAGE_PREFIX = 'amex_excel_offline_queue_v1:';

function getStorageKey(hojaId: string): string {
  return `${STORAGE_PREFIX}${hojaId}`;
}

export function getQueueRowKey(op: Pick<PendingRowSyncOp, 'tempOrRealId' | 'orden'>): string {
  if (op.tempOrRealId && !op.tempOrRealId.startsWith('temp-')) {
    return `id:${op.tempOrRealId}`;
  }
  return `order:${op.orden}`;
}

export function createEmptyOfflineQueue(hojaId: string): SheetOfflineQueueState {
  return {
    version: 1,
    hojaId,
    pendingRows: {},
    pendingExtraMeta: null
  };
}

export function loadOfflineQueue(hojaId: string): SheetOfflineQueueState {
  if (!hojaId || typeof window === 'undefined') {
    return createEmptyOfflineQueue(hojaId);
  }
  try {
    const raw = window.localStorage?.getItem(getStorageKey(hojaId));
    if (!raw) return createEmptyOfflineQueue(hojaId);
    const parsed = JSON.parse(raw) as Partial<SheetOfflineQueueState>;
    if (!parsed || parsed.version !== 1 || typeof parsed.pendingRows !== 'object') {
      return createEmptyOfflineQueue(hojaId);
    }
    return {
      version: 1,
      hojaId,
      pendingRows: parsed.pendingRows || {},
      pendingExtraMeta: parsed.pendingExtraMeta || null
    };
  } catch {
    return createEmptyOfflineQueue(hojaId);
  }
}

export function getOfflinePendingCount(state: SheetOfflineQueueState): number {
  const rowCount = Object.keys(state.pendingRows || {}).length;
  const metaCount = state.pendingExtraMeta ? 1 : 0;
  return rowCount + metaCount;
}

export function clearOfflineQueue(hojaId: string): void {
  if (!hojaId || typeof window === 'undefined') return;
  try {
    window.localStorage?.removeItem(getStorageKey(hojaId));
  } catch {
    // ignore
  }
}

export function saveOfflineQueue(hojaId: string, state: SheetOfflineQueueState): void {
  if (!hojaId || typeof window === 'undefined') return;
  try {
    if (getOfflinePendingCount(state) === 0) {
      window.localStorage?.removeItem(getStorageKey(hojaId));
      return;
    }
    window.localStorage?.setItem(getStorageKey(hojaId), JSON.stringify(state));
  } catch {
    // Ignorar cuota excedida o modo privado estricto
  }
}

/**
 * Encola y deduplica operaciones de filas por llave (ID real o número de orden),
 * conservando siempre el último estado editado por el operador.
 */
export function enqueueOfflineRowOps(
  hojaId: string,
  ops: PendingRowSyncOp[]
): SheetOfflineQueueState {
  const state = loadOfflineQueue(hojaId);
  if (!hojaId || ops.length === 0) return state;

  const nextRows: Record<string, PendingRowSyncOp> = { ...state.pendingRows };

  for (const op of ops) {
    const key = getQueueRowKey(op);
    // Si antes existía como fila temporal por orden y ahora ya tiene ID real, limpiar la entrada previa
    if (key.startsWith('id:')) {
      const legacyOrderKey = `order:${op.orden}`;
      if (legacyOrderKey in nextRows) {
        delete nextRows[legacyOrderKey];
      }
    }
    nextRows[key] = { ...op };
  }

  const nextState: SheetOfflineQueueState = {
    ...state,
    pendingRows: nextRows
  };
  saveOfflineQueue(hojaId, nextState);
  return nextState;
}

export function enqueueOfflineExtraMeta(
  hojaId: string,
  meta: PendingExtraMetaOp
): SheetOfflineQueueState {
  const state = loadOfflineQueue(hojaId);
  if (!hojaId) return state;

  const nextState: SheetOfflineQueueState = {
    ...state,
    pendingExtraMeta: {
      descripcion: meta.descripcion,
      extraCells: { ...meta.extraCells },
      templateMode: meta.templateMode,
      updatedAt: meta.updatedAt
    }
  };
  saveOfflineQueue(hojaId, nextState);
  return nextState;
}

/**
 * Marca filas como sincronizadas SOLO si no fueron editadas nuevamente mientras la petición viajaba.
 */
export function markOfflineRowsSynced(
  hojaId: string,
  syncedSnapshots: Array<{ key: string; actualizadoEn: string }>
): SheetOfflineQueueState {
  const state = loadOfflineQueue(hojaId);
  if (!hojaId || syncedSnapshots.length === 0) return state;

  const nextRows: Record<string, PendingRowSyncOp> = { ...state.pendingRows };
  for (const snap of syncedSnapshots) {
    const current = nextRows[snap.key];
    if (current && current.actualizadoEn === snap.actualizadoEn) {
      delete nextRows[snap.key];
    }
  }

  const nextState: SheetOfflineQueueState = {
    ...state,
    pendingRows: nextRows
  };
  saveOfflineQueue(hojaId, nextState);
  return nextState;
}

/**
 * Reemplaza IDs temporales en filas que volvieron a editarse mientras se insertaban en Supabase.
 */
export function reconcileOfflineTempIds(
  hojaId: string,
  orderToRealId: Map<number, string>
): SheetOfflineQueueState {
  const state = loadOfflineQueue(hojaId);
  if (!hojaId || orderToRealId.size === 0) return state;

  let changed = false;
  const nextRows: Record<string, PendingRowSyncOp> = {};

  for (const [key, op] of Object.entries(state.pendingRows)) {
    if (op.tempOrRealId.startsWith('temp-') && orderToRealId.has(op.orden)) {
      const realId = orderToRealId.get(op.orden)!;
      const updatedOp: PendingRowSyncOp = { ...op, tempOrRealId: realId };
      nextRows[`id:${realId}`] = updatedOp;
      changed = true;
    } else {
      nextRows[key] = op;
    }
  }

  if (!changed) return state;
  const nextState: SheetOfflineQueueState = { ...state, pendingRows: nextRows };
  saveOfflineQueue(hojaId, nextState);
  return nextState;
}

export function markOfflineExtraMetaSynced(
  hojaId: string,
  syncedUpdatedAt: string
): SheetOfflineQueueState {
  const state = loadOfflineQueue(hojaId);
  if (!hojaId || !state.pendingExtraMeta) return state;
  if (state.pendingExtraMeta.updatedAt !== syncedUpdatedAt) {
    return state;
  }

  const nextState: SheetOfflineQueueState = {
    ...state,
    pendingExtraMeta: null
  };
  saveOfflineQueue(hojaId, nextState);
  return nextState;
}

/**
 * Re-aplica sobre los ítems traídos de Supabase cualquier cambio local aún pendiente en cola offline
 * (por ejemplo si el usuario recargó la pestaña antes de que terminara de sincronizar).
 */
export function mergeOfflineQueueIntoItems(
  remoteItems: ItemCotejo[],
  queueState: SheetOfflineQueueState
): ItemCotejo[] {
  const ops = Object.values(queueState.pendingRows || {});
  if (ops.length === 0) return remoteItems;

  const merged = remoteItems.map((it) => ({ ...it }));
  const indexById = new Map<string, number>();
  merged.forEach((it, idx) => {
    if (it.id) indexById.set(it.id, idx);
  });

  const sortedOps = [...ops].sort((a, b) => a.orden - b.orden);

  for (const op of sortedOps) {
    const existingIdx =
      !op.tempOrRealId.startsWith('temp-') ? indexById.get(op.tempOrRealId) : undefined;

    if (existingIdx !== undefined) {
      const base = merged[existingIdx];
      merged[existingIdx] = {
        ...base,
        consignatario: op.consignatario,
        codigoWr: op.codigoWr,
        casillero: op.casillero,
        tracking: op.tracking,
        pesoKg: op.pesoKg,
        posicionEstante: op.posicionEstante,
        notas: op.notas,
        estado: op.estado,
        vecesEscaneado: op.vecesEscaneado,
        escaneadoEn: op.escaneadoEn || undefined,
        escaneadoPor: op.escaneadoPor || undefined,
        orden: op.orden || base.orden,
        actualizadoEn: op.actualizadoEn
      };
      continue;
    }

    // Fila nueva creada offline: insertarla en su posición `orden - 1` o al final sin duplicar
    const targetIdx = Math.max(0, (op.orden || merged.length + 1) - 1);
    while (merged.length < targetIdx) {
      const gapOrder = merged.length + 1;
      merged.push({
        id: `temp-gap-${gapOrder}`,
        hojaId: queueState.hojaId,
        codigoWr: '',
        casillero: '',
        consignatario: '',
        tracking: '',
        pesoKg: 0,
        posicionEstante: 'REC',
        notas: '',
        estado: 'PENDIENTE',
        vecesEscaneado: 0,
        orden: gapOrder,
        creadoEn: op.actualizadoEn,
        actualizadoEn: op.actualizadoEn
      });
    }

    const offlineItem: ItemCotejo = {
      id: op.tempOrRealId,
      hojaId: queueState.hojaId,
      codigoWr: op.codigoWr,
      casillero: op.casillero,
      consignatario: op.consignatario,
      tracking: op.tracking,
      pesoKg: op.pesoKg,
      posicionEstante: op.posicionEstante,
      notas: op.notas,
      estado: op.estado,
      vecesEscaneado: op.vecesEscaneado,
      escaneadoEn: op.escaneadoEn || undefined,
      escaneadoPor: op.escaneadoPor || undefined,
      orden: op.orden || merged.length + 1,
      creadoEn: op.actualizadoEn,
      actualizadoEn: op.actualizadoEn
    };

    if (targetIdx < merged.length) {
      // Si ya existe otra fila remota en ese índice (por otro operador), agregarla al final para no pisar datos ajenos
      const occupant = merged[targetIdx];
      const isOccupantEmpty =
        !occupant.codigoWr && !occupant.tracking && !occupant.consignatario && !occupant.notas;
      if (isOccupantEmpty) {
        merged[targetIdx] = { ...offlineItem, id: occupant.id };
      } else {
        merged.push({ ...offlineItem, orden: merged.length + 1 });
      }
    } else {
      merged.push(offlineItem);
    }
  }

  return merged;
}
