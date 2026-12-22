import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  BLOCKING_OVERLAY_SELECTOR,
  buildSafeDeltaSinceIso,
  clearPendingMutationsForTests,
  consumeMutatedScopes,
  emitModuleResyncEvent,
  hasPendingMutations,
  isOverlayBlockingSync,
  markDataMutated,
  mergeDeltaRecords,
  shouldTriggerSync,
  subscribeModuleResync,
  SYNC_CLOCK_SKEW_BUFFER_MS,
  SYNC_HIDDEN_DELTA_THRESHOLD_MS,
  SYNC_HIDDEN_FULL_THRESHOLD_MS,
  SYNC_UNHEALTHY_TAB_COOLDOWN_MS,
} from '@/lib/sync/dataSyncBus';

describe('Delta Sync Bus — Eficiencia Supabase y Frescura Transversal', () => {
  beforeEach(() => {
    clearPendingMutationsForTests();
  });

  describe('shouldTriggerSync (0 queries innecesarias)', () => {
    it('omite consultas al cambiar de módulo cuando Realtime está sano y no hay mutaciones pendientes', () => {
      expect(
        shouldTriggerSync({
          reason: 'tab-switch',
          realtimeHealthy: true,
          msSinceLastSync: 120_000,
          hasPendingMutation: false,
        })
      ).toBe('skip');
    });

    it('dispara delta sync inmediato al cambiar de módulo si hubo una mutación reciente', () => {
      expect(
        shouldTriggerSync({
          reason: 'tab-switch',
          realtimeHealthy: true,
          msSinceLastSync: 1_000,
          hasPendingMutation: true,
        })
      ).toBe('delta');
    });

    it('dispara delta sync al cambiar de módulo si Realtime está caído tras el cooldown', () => {
      expect(
        shouldTriggerSync({
          reason: 'tab-switch',
          realtimeHealthy: false,
          msSinceLastSync: SYNC_UNHEALTHY_TAB_COOLDOWN_MS,
          hasPendingMutation: false,
        })
      ).toBe('delta');

      expect(
        shouldTriggerSync({
          reason: 'tab-switch',
          realtimeHealthy: false,
          msSinceLastSync: 2_000,
          hasPendingMutation: false,
        })
      ).toBe('skip');
    });

    it('omite consulta al volver rápido (< 45s) si Realtime está sano, usa delta >= 45s y full >= 15 min', () => {
      expect(
        shouldTriggerSync({
          reason: 'visibility-return',
          realtimeHealthy: true,
          hiddenDurationMs: 10_000,
          msSinceLastSync: 30_000,
          hasPendingMutation: false,
        })
      ).toBe('skip');

      expect(
        shouldTriggerSync({
          reason: 'visibility-return',
          realtimeHealthy: true,
          hiddenDurationMs: SYNC_HIDDEN_DELTA_THRESHOLD_MS,
          msSinceLastSync: 60_000,
          hasPendingMutation: false,
        })
      ).toBe('delta');

      expect(
        shouldTriggerSync({
          reason: 'visibility-return',
          realtimeHealthy: true,
          hiddenDurationMs: SYNC_HIDDEN_FULL_THRESHOLD_MS,
          msSinceLastSync: SYNC_HIDDEN_FULL_THRESHOLD_MS,
          hasPendingMutation: false,
        })
      ).toBe('full');
    });

    it('dispara delta sync al recuperar red (online) o reconectar Realtime tras cooldown de 5s', () => {
      expect(
        shouldTriggerSync({
          reason: 'online',
          realtimeHealthy: false,
          msSinceLastSync: 10_000,
          hasPendingMutation: false,
        })
      ).toBe('delta');

      expect(
        shouldTriggerSync({
          reason: 'realtime-recovered',
          realtimeHealthy: true,
          msSinceLastSync: 6_000,
          hasPendingMutation: false,
        })
      ).toBe('delta');
    });

    it('usa full sync únicamente en refresco manual explícito', () => {
      expect(
        shouldTriggerSync({
          reason: 'manual',
          realtimeHealthy: true,
          msSinceLastSync: 500,
          hasPendingMutation: false,
        })
      ).toBe('full');
    });
  });

  describe('mergeDeltaRecords (fusión inmutable de altas, actualizaciones y borrados lógicos)', () => {
    it('inserta nuevos al inicio, actualiza existentes y elimina borrados lógicos sin mutar el array original', () => {
      const original = [
        { id: '1', wr: 'WR000000001', estado: 'en_almacen' },
        { id: '2', wr: 'WR000000002', estado: 'en_almacen' },
        { id: '3', wr: 'WR000000003', estado: 'en_ruta' },
      ];

      const merged = mergeDeltaRecords(original, [
        { item: { id: '2', wr: 'WR000000002', estado: 'entregado' }, isDeleted: false },
        { item: { id: '3', wr: 'WR000000003', estado: 'en_ruta' }, isDeleted: true },
        { item: { id: '4', wr: 'WR000000004', estado: 'en_almacen' }, isDeleted: false },
      ]);

      expect(merged.map((x) => x.id)).toEqual(['4', '1', '2']);
      expect(merged.find((x) => x.id === '2')?.estado).toBe('entregado');
      // Inmutabilidad preservada
      expect(original[1].estado).toBe('en_almacen');
      expect(original).toHaveLength(3);
    });
  });

  describe('markDataMutated, clock skew buffer y pausa segura de eventos de módulo', () => {
    it('registra y consume scopes mutados limpiamente', () => {
      expect(hasPendingMutations()).toBe(false);
      markDataMutated(['paquetes', 'clientes']);
      expect(hasPendingMutations()).toBe(true);

      const consumed = consumeMutatedScopes();
      expect(consumed.sort()).toEqual(['clientes', 'paquetes']);
      expect(hasPendingMutations()).toBe(false);
    });

    it('resta 5 segundos de solapamiento al timestamp de delta sync para evitar clock skew', () => {
      const now = 1_760_000_000_000;
      expect(buildSafeDeltaSinceIso(now)).toBe(new Date(now - SYNC_CLOCK_SKEW_BUFFER_MS).toISOString());
    });

    it('respeta la pausa segura cuando hay un modal bloqueante abierto al emitir evento de resync', () => {
      const listeners: Record<string, EventListener[]> = {};
      vi.stubGlobal('window', {
        addEventListener: (evt: string, fn: EventListener) => {
          listeners[evt] = listeners[evt] || [];
          listeners[evt].push(fn);
        },
        removeEventListener: (evt: string, fn: EventListener) => {
          listeners[evt] = (listeners[evt] || []).filter((l) => l !== fn);
        },
        dispatchEvent: (event: Event) => {
          (listeners[event.type] || []).forEach((fn) => fn(event));
          return true;
        },
      });

      const cb = vi.fn();
      let modalOpen = true;
      const unsub = subscribeModuleResync(cb, () => modalOpen);

      emitModuleResyncEvent('visibility-return');
      expect(cb).not.toHaveBeenCalled();

      modalOpen = false;
      emitModuleResyncEvent('online');
      expect(cb).toHaveBeenCalledTimes(1);
      expect(cb).toHaveBeenCalledWith('online');

      unsub();
      vi.unstubAllGlobals();
    });

    it('detecta .dni-modal-overlay y [role="dialog"] en isOverlayBlockingSync para proteger Módulo 7 de recargas', () => {
      expect(BLOCKING_OVERLAY_SELECTOR).toContain('.dni-modal-overlay');
      expect(BLOCKING_OVERLAY_SELECTOR).toContain('[role="dialog"]');

      const querySelector = vi.fn((selector: string) =>
        selector.includes('.dni-modal-overlay') ? ({ className: 'dni-modal-overlay' } as unknown as Element) : null
      );
      vi.stubGlobal('document', { querySelector });

      expect(isOverlayBlockingSync()).toBe(true);
      expect(querySelector).toHaveBeenCalledWith(BLOCKING_OVERLAY_SELECTOR);

      vi.unstubAllGlobals();
    });
  });
});
