/**
 * Bus ligero de sincronización incremental (Delta Sync) y frescura transversal
 * entre los 18 módulos del Sistema AMEX Courier.
 *
 * Objetivos de eficiencia:
 * - 0 consultas extra a Supabase al cambiar de módulo cuando Realtime está sano
 *   y no hubo mutaciones pendientes.
 * - 0 cómputo extra en Vercel (opera 100% en navegador + consultas directas delta a Supabase).
 * - Pausa automática cuando hay un modal abierto (`hasBlockingModalOpen`) para no
 *   interrumpir formularios en edición.
 */

export type SyncScope = 'paquetes' | 'clientes' | 'entregas' | 'cobros' | 'module';

export type SyncTriggerReason =
  | 'tab-switch'
  | 'visibility-return'
  | 'online'
  | 'realtime-recovered'
  | 'manual';

export type SyncDecision = 'skip' | 'delta' | 'full';

export const SYNC_HIDDEN_DELTA_THRESHOLD_MS = 45_000; // 45s oculta -> delta sync ligero
export const SYNC_HIDDEN_FULL_THRESHOLD_MS = 15 * 60_000; // 15 min oculta -> full sync
export const SYNC_UNHEALTHY_TAB_COOLDOWN_MS = 15_000; // 15s cooldown si Realtime está caído
export const SYNC_RECONNECT_COOLDOWN_MS = 5_000; // 5s cooldown en reconexiones
export const SYNC_CLOCK_SKEW_BUFFER_MS = 5_000; // 5s de solapamiento seguro para reloj cliente/BD

export const MODULE_RESYNC_EVENT = 'amex:module-resync';
export const MODULE_SYNC_STATUS_EVENT = 'amex:module-sync-status';
export const APP_TAB_CHANGED_EVENT = 'amex:tab-changed';

const pendingMutatedScopes = new Set<SyncScope>();
let activeModuleSyncCount = 0;

/**
 * Registra una sincronización silenciosa en curso de un módulo (cuando ya hay datos
 * en pantalla y se refresca sin mostrar skeleton completo) para iluminar la barra superior fina.
 */
export function beginModuleSync(): () => void {
  activeModuleSyncCount += 1;
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent(MODULE_SYNC_STATUS_EVENT, { detail: { count: activeModuleSyncCount } })
    );
  }
  let finished = false;
  return () => {
    if (finished) return;
    finished = true;
    activeModuleSyncCount = Math.max(0, activeModuleSyncCount - 1);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent(MODULE_SYNC_STATUS_EVENT, { detail: { count: activeModuleSyncCount } })
      );
    }
  };
}

export function getActiveModuleSyncCount(): number {
  return activeModuleSyncCount;
}

export function subscribeModuleSyncStatus(callback: (isSyncing: boolean) => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = () => callback(activeModuleSyncCount > 0);
  window.addEventListener(MODULE_SYNC_STATUS_EVENT, handler);
  return () => window.removeEventListener(MODULE_SYNC_STATUS_EVENT, handler);
}

export interface SyncDecisionInput {
  reason: SyncTriggerReason;
  realtimeHealthy: boolean;
  hiddenDurationMs?: number;
  msSinceLastSync: number;
  hasPendingMutation: boolean;
}

/**
 * Máquina de decisiones pura que minimiza el consumo de Supabase Egress:
 * solo autoriza consultas cuando existe un riesgo real de datos obsoletos.
 */
export function shouldTriggerSync(input: SyncDecisionInput): SyncDecision {
  const {
    reason,
    realtimeHealthy,
    hiddenDurationMs = 0,
    msSinceLastSync,
    hasPendingMutation,
  } = input;

  if (reason === 'manual') {
    return 'full';
  }

  if (reason === 'online' || reason === 'realtime-recovered') {
    if (hasPendingMutation || msSinceLastSync >= SYNC_RECONNECT_COOLDOWN_MS) {
      return 'delta';
    }
    return 'skip';
  }

  if (reason === 'visibility-return') {
    if (hiddenDurationMs >= SYNC_HIDDEN_FULL_THRESHOLD_MS) {
      return 'full';
    }
    if (
      hiddenDurationMs >= SYNC_HIDDEN_DELTA_THRESHOLD_MS ||
      !realtimeHealthy ||
      hasPendingMutation
    ) {
      return 'delta';
    }
    return 'skip';
  }

  // reason === 'tab-switch'
  if (hasPendingMutation) {
    return 'delta';
  }

  if (!realtimeHealthy && msSinceLastSync >= SYNC_UNHEALTHY_TAB_COOLDOWN_MS) {
    return 'delta';
  }

  // Realtime está SUBSCRIBED y no hubo mutaciones pendientes -> 0 queries!
  return 'skip';
}

/**
 * Marca uno o más scopes como modificados para garantizar refresco delta inmediato
 * al cambiar de módulo sin esperar la ventana de tiempo.
 */
export function markDataMutated(scopes: SyncScope[] = ['paquetes']): void {
  for (const scope of scopes) {
    pendingMutatedScopes.add(scope);
  }
}

export function hasPendingMutations(): boolean {
  return pendingMutatedScopes.size > 0;
}

export function consumeMutatedScopes(): SyncScope[] {
  if (pendingMutatedScopes.size === 0) return [];
  const items = Array.from(pendingMutatedScopes);
  pendingMutatedScopes.clear();
  return items;
}

export function clearPendingMutationsForTests(): void {
  pendingMutatedScopes.clear();
}

/**
 * Calcula un timestamp ISO seguro con margen de solapamiento (5s) para evitar
 * perder registros por diferencias de reloj entre el navegador y PostgreSQL.
 */
export function buildSafeDeltaSinceIso(lastSyncedAtMs: number): string {
  const safeMs = Math.max(0, lastSyncedAtMs - SYNC_CLOCK_SKEW_BUFFER_MS);
  return new Date(safeMs).toISOString();
}

/**
 * Fusiona filas incrementales (delta) de forma inmutable en una colección por `id`.
 * - Si una fila delta viene con `isDeleted = true` (`eliminado_en`), la elimina de la lista.
 * - Si ya existe, la actualiza en sitio inmutablemente.
 * - Si es nueva, la inserta al inicio preservando orden cronológico descendente.
 */
export function mergeDeltaRecords<T extends { id: string }>(
  existing: T[],
  deltaItems: Array<{ item: T; isDeleted?: boolean }>
): T[] {
  if (deltaItems.length === 0) return existing;

  const deletedIds = new Set<string>();
  const updatedById = new Map<string, T>();

  for (const entry of deltaItems) {
    if (entry.isDeleted) {
      deletedIds.add(entry.item.id);
      updatedById.delete(entry.item.id);
    } else {
      deletedIds.delete(entry.item.id);
      updatedById.set(entry.item.id, entry.item);
    }
  }

  const seenIds = new Set<string>();
  const nextList: T[] = [];

  for (const current of existing) {
    if (deletedIds.has(current.id)) continue;
    const replacement = updatedById.get(current.id);
    if (replacement) {
      nextList.push({ ...current, ...replacement });
      seenIds.add(current.id);
    } else {
      nextList.push(current);
      seenIds.add(current.id);
    }
  }

  const inserted: T[] = [];
  for (const [id, item] of updatedById.entries()) {
    if (!seenIds.has(id)) {
      inserted.push(item);
    }
  }

  return inserted.length > 0 ? [...inserted, ...nextList] : nextList;
}

/**
 * Emite un evento global ligero para que módulos con carga propia (Despacho, Shalom,
 * Inventario Kardex, Auditoría, etc.) puedan refrescar silenciosamente tras una
 * recuperación de red/foco sin montar canales extra.
 */
export function emitModuleResyncEvent(reason: SyncTriggerReason): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(
      new CustomEvent(MODULE_RESYNC_EVENT, {
        detail: { reason, timestamp: Date.now() },
      })
    );
  } catch {
    // Entornos sin CustomEvent
  }
}

/**
 * Selector centralizado de overlays/modales bloqueantes que pausan sincronizaciones
 * automáticas, recargas de `VersionGuard` y el hover del sidebar de escritorio.
 */
export const BLOCKING_OVERLAY_SELECTOR =
  '.modal-backdrop, .modal-overlay, .amex-modal-backdrop, .amex-sheet-backdrop, .amex-dialog-backdrop, .tib-modal-backdrop, .acta-modal-backdrop, .dni-modal-overlay, [role="dialog"]';

/**
 * Indica si existe un modal, diálogo o bottom-sheet bloqueante abierto en pantalla,
 * permitiendo pausar refrescos automáticos para no interrumpir formularios en edición.
 */
export function isOverlayBlockingSync(): boolean {
  if (typeof document === 'undefined') return false;
  return document.querySelector(BLOCKING_OVERLAY_SELECTOR) !== null;
}

/**
 * Suscribe un callback de módulo al evento transversal de re-sincronización.
 * Respeta la pausa segura cuando hay un modal bloqueante abierto.
 */
export function subscribeModuleResync(
  callback: (reason: SyncTriggerReason) => void,
  isBlocked: () => boolean = isOverlayBlockingSync
): () => void {
  if (typeof window === 'undefined') return () => {};

  const handler = (event: Event) => {
    if (isBlocked && isBlocked()) return;
    const detail = (event as CustomEvent<{ reason?: SyncTriggerReason }>).detail;
    callback(detail?.reason || 'visibility-return');
  };

  window.addEventListener(MODULE_RESYNC_EVENT, handler);
  return () => window.removeEventListener(MODULE_RESYNC_EVENT, handler);
}

/**
 * Notifica cambios de módulo/pestaña para que VersionGuard pueda aplicar
 * actualizaciones silenciosas de despliegue sin interrumpir formularios activos.
 */
export function emitAppTabChanged(tabId: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(
      new CustomEvent(APP_TAB_CHANGED_EVENT, {
        detail: { tabId, timestamp: Date.now() },
      })
    );
  } catch {
    // Entornos sin CustomEvent
  }
}

export function subscribeAppTabChanged(callback: (tabId: string) => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = (event: Event) => {
    const detail = (event as CustomEvent<{ tabId?: string }>).detail;
    if (detail?.tabId) callback(detail.tabId);
  };
  window.addEventListener(APP_TAB_CHANGED_EVENT, handler);
  return () => window.removeEventListener(APP_TAB_CHANGED_EVENT, handler);
}
