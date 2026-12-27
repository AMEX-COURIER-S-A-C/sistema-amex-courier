import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import type { ItemCotejo } from '@/types';
import {
  clearOfflineQueue,
  enqueueOfflineExtraMeta,
  enqueueOfflineRowOps,
  getOfflinePendingCount,
  getQueueRowKey,
  loadOfflineQueue,
  markOfflineExtraMetaSynced,
  markOfflineRowsSynced,
  mergeOfflineQueueIntoItems,
  reconcileOfflineTempIds,
  type PendingRowSyncOp
} from '@/features/live-sheets/utils/sheetOfflineQueue';

function makeOp(partial: Partial<PendingRowSyncOp> = {}): PendingRowSyncOp {
  return {
    itemIdx: 0,
    tempOrRealId: 'uuid-1',
    consignatario: 'ROSARIO VASQUEZ',
    codigoWr: 'WR000517637',
    casillero: '517637',
    tracking: 'WR000517637',
    pesoKg: 0,
    posicionEstante: 'REC',
    notas: 'ROSARIO VASQUEZ',
    estado: 'ESCANEADO',
    vecesEscaneado: 1,
    escaneadoEn: '2026-12-26T22:45:00.000Z',
    escaneadoPor: 'Superadmin AMEX',
    orden: 1,
    actualizadoEn: '2026-12-26T22:45:00.000Z',
    ...partial
  };
}

function makeItem(partial: Partial<ItemCotejo> & { id: string }): ItemCotejo {
  return {
    hojaId: 'hoja-offline-1',
    codigoWr: '',
    casillero: '',
    consignatario: '',
    tracking: '',
    pesoKg: 0,
    posicionEstante: 'REC',
    notas: '',
    estado: 'PENDIENTE',
    vecesEscaneado: 0,
    orden: 1,
    creadoEn: '2026-12-26T22:00:00.000Z',
    actualizadoEn: '2026-12-26T22:00:00.000Z',
    ...partial
  };
}

describe('sheetOfflineQueue (resiliencia ante cortes de internet)', () => {
  const originalWindow = globalThis.window;
  let store: Map<string, string>;

  beforeEach(() => {
    store = new Map();
    (globalThis as unknown as { window: unknown }).window = {
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => store.set(k, v),
        removeItem: (k: string) => store.delete(k)
      }
    };
  });

  afterEach(() => {
    (globalThis as unknown as { window: unknown }).window = originalWindow;
  });

  it('deduplica ediciones repetidas a la misma fila y limpia storage al terminar de sincronizar', () => {
    const hojaId = 'hoja-offline-1';
    const op1 = makeOp({
      tempOrRealId: 'uuid-1',
      tracking: 'WR000111111',
      actualizadoEn: '2026-12-26T22:45:01.000Z'
    });
    const op2 = makeOp({
      tempOrRealId: 'uuid-1',
      tracking: 'WR000222222',
      actualizadoEn: '2026-12-26T22:45:05.000Z'
    });

    enqueueOfflineRowOps(hojaId, [op1]);
    const afterSecond = enqueueOfflineRowOps(hojaId, [op2]);

    expect(getOfflinePendingCount(afterSecond)).toBe(1);
    const key = getQueueRowKey(op2);
    expect(afterSecond.pendingRows[key].tracking).toBe('WR000222222');

    // Si llega confirmación de una versión vieja (op1), NO debe borrar la edición nueva (op2)
    const afterStaleSync = markOfflineRowsSynced(hojaId, [
      { key, actualizadoEn: op1.actualizadoEn }
    ]);
    expect(getOfflinePendingCount(afterStaleSync)).toBe(1);

    // Al confirmar la versión actual (op2), vacía la cola y borra la llave de localStorage
    const afterFreshSync = markOfflineRowsSynced(hojaId, [
      { key, actualizadoEn: op2.actualizadoEn }
    ]);
    expect(getOfflinePendingCount(afterFreshSync)).toBe(0);
    expect(store.size).toBe(0);
  });

  it('reconcilia IDs temporales a UUIDs reales cuando una fila vuelve a editarse en vuelo', () => {
    const hojaId = 'hoja-offline-2';
    const tempOp = makeOp({
      itemIdx: 4,
      tempOrRealId: 'temp-row-5-abc',
      orden: 5,
      tracking: 'WR000519610'
    });

    enqueueOfflineRowOps(hojaId, [tempOp]);
    const reconciled = reconcileOfflineTempIds(hojaId, new Map([[5, 'real-uuid-5']]));

    expect(reconciled.pendingRows['order:5']).toBeUndefined();
    expect(reconciled.pendingRows['id:real-uuid-5']?.tempOrRealId).toBe('real-uuid-5');
    expect(reconciled.pendingRows['id:real-uuid-5']?.tracking).toBe('WR000519610');
  });

  it('respalda y sincroniza extraCells sin perder ediciones hechas mientras subía', () => {
    const hojaId = 'hoja-offline-3';
    enqueueOfflineExtraMeta(hojaId, {
      descripcion: 'Hoja libre',
      extraCells: { 'A-1': 'Primero' },
      templateMode: 'BLANK',
      updatedAt: '2026-12-26T22:50:00.000Z'
    });
    enqueueOfflineExtraMeta(hojaId, {
      descripcion: 'Hoja libre',
      extraCells: { 'A-1': 'Segundo' },
      templateMode: 'BLANK',
      updatedAt: '2026-12-26T22:50:05.000Z'
    });

    // Confirmar timestamp anterior no borra la versión nueva
    const kept = markOfflineExtraMetaSynced(hojaId, '2026-12-26T22:50:00.000Z');
    expect(kept.pendingExtraMeta?.extraCells['A-1']).toBe('Segundo');

    const cleared = markOfflineExtraMetaSynced(hojaId, '2026-12-26T22:50:05.000Z');
    expect(cleared.pendingExtraMeta).toBeNull();
    expect(getOfflinePendingCount(cleared)).toBe(0);
  });

  it('re-aplica cambios pendientes sobre datos remotos tras recargar sin pisar filas nuevas de otro operador', () => {
    const hojaId = 'hoja-offline-1';
    const remoteItems: ItemCotejo[] = [
      makeItem({
        id: 'uuid-1',
        consignatario: 'ROSARIO',
        codigoWr: 'WR000517637',
        tracking: '',
        estado: 'PENDIENTE',
        orden: 1
      }),
      makeItem({
        id: 'uuid-remote-2',
        consignatario: 'OTRO OPERADOR',
        codigoWr: 'WR000999999',
        tracking: 'WR000999999',
        estado: 'ESCANEADO',
        orden: 2
      })
    ];

    enqueueOfflineRowOps(hojaId, [
      // Escaneo offline sobre fila existente uuid-1
      makeOp({
        itemIdx: 0,
        tempOrRealId: 'uuid-1',
        tracking: 'WR000517637',
        estado: 'ESCANEADO',
        orden: 1
      }),
      // Fila nueva creada offline con orden 2 (donde otro operador ya creó uuid-remote-2)
      makeOp({
        itemIdx: 1,
        tempOrRealId: 'temp-row-2-xyz',
        consignatario: '',
        codigoWr: '',
        tracking: 'WR000510627',
        notas: 'NO ASIGNADO',
        estado: 'NO_LISTADO',
        orden: 2
      })
    ]);

    const merged = mergeOfflineQueueIntoItems(remoteItems, loadOfflineQueue(hojaId));

    expect(merged).toHaveLength(3);
    expect(merged[0].id).toBe('uuid-1');
    expect(merged[0].tracking).toBe('WR000517637');
    expect(merged[0].estado).toBe('ESCANEADO');
    // No sobrescribió la fila del otro operador
    expect(merged[1].id).toBe('uuid-remote-2');
    expect(merged[1].tracking).toBe('WR000999999');
    // Preservó la fila offline al final
    expect(merged[2].tracking).toBe('WR000510627');
    expect(merged[2].estado).toBe('NO_LISTADO');

    // Al reiniciar la hoja se limpia por completo la cola local
    clearOfflineQueue(hojaId);
    expect(getOfflinePendingCount(loadOfflineQueue(hojaId))).toBe(0);
  });
});
