import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  DEFAULT_DAY_BACKUP_POLL_MS,
  DEFAULT_NIGHT_BACKUP_POLL_MS,
  DEFAULT_DISCONNECTED_FALLBACK_MS,
  getLimaHour,
  computeAdaptivePollSleepMs,
  createJobRealtimeWatcher,
} = require('../../worker/realtime-wake.js');

describe('worker Realtime & adaptive polling', () => {
  it('computes Peru (UTC-5) hour accurately and adapts idle sleep', () => {
    // 2026-12-08T08:30:00Z => 03:30 America/Lima (madrugada)
    const nightLimaMs = Date.parse('2026-12-08T08:30:00Z');
    // 2026-12-08T19:30:00Z => 14:30 America/Lima (horario operativo)
    const dayLimaMs = Date.parse('2026-12-08T19:30:00Z');

    expect(getLimaHour(nightLimaMs)).toBe(3);
    expect(getLimaHour(dayLimaMs)).toBe(14);

    // Ramp-up inicial tras job terminado
    expect(computeAdaptivePollSleepMs({ consecutiveEmptyPolls: 1, realtimeConnected: true, nowMs: dayLimaMs })).toBe(5000);
    expect(computeAdaptivePollSleepMs({ consecutiveEmptyPolls: 2, realtimeConnected: true, nowMs: dayLimaMs })).toBe(12000);

    // En reposo con Realtime conectado: 4 min de día, 10 min de madrugada
    expect(computeAdaptivePollSleepMs({ consecutiveEmptyPolls: 3, realtimeConnected: true, nowMs: dayLimaMs })).toBe(
      DEFAULT_DAY_BACKUP_POLL_MS
    );
    expect(computeAdaptivePollSleepMs({ consecutiveEmptyPolls: 3, realtimeConnected: true, nowMs: nightLimaMs })).toBe(
      DEFAULT_NIGHT_BACKUP_POLL_MS
    );

    // Si Realtime se desconecta, degrada a polling de contingencia (45s)
    expect(computeAdaptivePollSleepMs({ consecutiveEmptyPolls: 3, realtimeConnected: false, nowMs: dayLimaMs })).toBe(
      DEFAULT_DISCONNECTED_FALLBACK_MS
    );
  });

  it('wakes immediately on INSERT/UPDATE and tracks Realtime subscription health', async () => {
    const handlers: Array<{ event: string; cb: (payload: unknown) => void }> = [];
    const subscribeCallbacks: Array<(status: string) => void> = [];
    const removeChannelSpy = vi.fn().mockResolvedValue('ok');
    const disconnectSpy = vi.fn();

    const fakeChannel = {
      on(_type: string, filter: { event: string }, cb: (payload: unknown) => void) {
        handlers.push({ event: filter.event, cb });
        return fakeChannel;
      },
      subscribe(cb: (status: string) => void) {
        subscribeCallbacks.push(cb);
        return fakeChannel;
      },
    };

    const createClientMock = vi.fn(() => ({
      channel: () => fakeChannel,
      removeChannel: removeChannelSpy,
      realtime: { disconnect: disconnectSpy },
    }));

    const onJobQueued = vi.fn();
    const onStatusChange = vi.fn();

    const watcher = createJobRealtimeWatcher({
      createClientImpl: createClientMock,
      supabaseUrl: 'https://example.supabase.co',
      supabaseServiceKey: 'service-key',
      onJobQueued,
      onStatusChange,
      logger: { log: vi.fn(), warn: vi.fn() },
    });

    expect(watcher.start()).toBe(true);
    expect(watcher.isConnected()).toBe(false);
    expect(handlers.map((h) => h.event)).toEqual(['INSERT', 'UPDATE']);
    expect(subscribeCallbacks).toHaveLength(1);

    subscribeCallbacks[0]('SUBSCRIBED');
    expect(watcher.isConnected()).toBe(true);
    expect(onStatusChange).toHaveBeenLastCalledWith(true);

    // Simular INSERT en inventario_jobs -> despierta en < 1ms
    handlers[0].cb({ new: { id: 'job-1', estado: 'queued' } });
    expect(onJobQueued).toHaveBeenCalledTimes(1);

    // Simular caída de WebSocket -> pasa a contingencia
    subscribeCallbacks[0]('CHANNEL_ERROR');
    expect(watcher.isConnected()).toBe(false);
    expect(onStatusChange).toHaveBeenLastCalledWith(false);

    await watcher.stop();
    expect(removeChannelSpy).toHaveBeenCalledTimes(1);
    expect(disconnectSpy).toHaveBeenCalledTimes(1);
    expect(watcher.isConnected()).toBe(false);
  });

  it('keeps worker.js wired with Realtime watcher, adaptive sleep, and pendingWakeRequested guard', () => {
    const workerSrc = readFileSync(path.join(process.cwd(), 'worker', 'worker.js'), 'utf8');
    expect(workerSrc).toContain('createJobRealtimeWatcher');
    expect(workerSrc).toContain('computeAdaptivePollSleepMs');
    expect(workerSrc).toContain('pendingWakeRequested');
    expect(workerSrc).toContain('realtimeWatcher.stop()');
  });

  it('connects and wakes via native WebSocket without @supabase/supabase-js dependency', async () => {
    const sentFrames: Array<Record<string, unknown>> = [];
    const handlers = new Map<string, (ev?: unknown) => void>();
    const closeSpy = vi.fn();

    class FakeWebSocket {
      readyState = 1;
      constructor(public url: string) {}
      addEventListener(type: string, fn: (ev?: unknown) => void) {
        handlers.set(type, fn);
      }
      send(raw: string) {
        sentFrames.push(JSON.parse(raw));
      }
      close() {
        closeSpy();
      }
    }

    const onJobQueued = vi.fn();
    const watcher = createJobRealtimeWatcher({
      webSocketImpl: FakeWebSocket,
      supabaseUrl: 'https://tliubfyepimzlimxrquz.supabase.co',
      supabaseServiceKey: 'srv-secret',
      onJobQueued,
      logger: { log: vi.fn(), warn: vi.fn() },
    });

    expect(watcher.start()).toBe(true);
    handlers.get('open')?.();
    expect(sentFrames).toHaveLength(1);
    expect(sentFrames[0].event).toBe('phx_join');

    handlers.get('message')?.({
      data: JSON.stringify({ event: 'phx_reply', ref: sentFrames[0].ref, payload: { status: 'ok' } }),
    });
    expect(watcher.isConnected()).toBe(true);

    handlers.get('message')?.({
      data: JSON.stringify({
        event: 'postgres_changes',
        payload: { data: { record: { id: 'job-ws-1', estado: 'queued' } } },
      }),
    });
    expect(onJobQueued).toHaveBeenCalledTimes(1);

    await watcher.stop();
    expect(closeSpy).toHaveBeenCalledTimes(1);
    expect(watcher.isConnected()).toBe(false);
  });
});
