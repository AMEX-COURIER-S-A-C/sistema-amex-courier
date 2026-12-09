import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import {
  CACHE_BUST_PARAM,
  CHUNK_RECOVERY_COOLDOWN_MS,
  attemptChunkErrorRecovery,
  buildCacheBustedReloadUrl,
  canAttemptChunkRecovery,
  isChunkLoadError,
} from '@/lib/ui/chunkRecovery';
import {
  readVersionedStorage,
  removeVersionedStorage,
  writeVersionedStorage,
  type VersionedStorageConfig,
} from '@/lib/storage/versionedStorage';
import {
  clearScannerQueueStorage,
  loadScannerQueueStorage,
  saveScannerQueueStorage,
} from '@/lib/storage/scannerQueueStorage';
import {
  APP_VERSION_HEADER,
  applyContractHeaders,
  applyRequestContextHeaders,
} from '@/lib/observability/request-context';
import { emitAppTabChanged, subscribeAppTabChanged } from '@/lib/sync/dataSyncBus';

class MemoryStorage implements Storage {
  private store = new Map<string, string>();

  get length(): number {
    return this.store.size;
  }

  clear(): void {
    this.store.clear();
  }

  getItem(key: string): string | null {
    return this.store.has(key) ? this.store.get(key)! : null;
  }

  key(index: number): string | null {
    return Array.from(this.store.keys())[index] ?? null;
  }

  removeItem(key: string): void {
    this.store.delete(key);
  }

  setItem(key: string, value: string): void {
    this.store.set(key, String(value));
  }
}

describe('chunkRecovery', () => {
  let sessionStorageMock: MemoryStorage;
  let replaceSpy: ReturnType<typeof vi.fn>;
  let reloadSpy: ReturnType<typeof vi.fn>;
  let eventTarget: EventTarget;

  beforeEach(() => {
    sessionStorageMock = new MemoryStorage();
    replaceSpy = vi.fn();
    reloadSpy = vi.fn();
    eventTarget = new EventTarget();

    vi.stubGlobal('window', {
      sessionStorage: sessionStorageMock,
      location: {
        href: 'https://amexcourier.pe/rotulos-a4?previewUpdate=1&tab=a4',
        replace: replaceSpy,
        reload: reloadSpy,
      },
      addEventListener: eventTarget.addEventListener.bind(eventTarget),
      removeEventListener: eventTarget.removeEventListener.bind(eventTarget),
      dispatchEvent: eventTarget.dispatchEvent.bind(eventTarget),
    });
    vi.stubGlobal('navigator', { onLine: true });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('detects webpack/Next/browser chunk and dynamic import failures', () => {
    expect(isChunkLoadError(Object.assign(new Error('Loading chunk 412 failed.'), { name: 'ChunkLoadError' }))).toBe(true);
    expect(isChunkLoadError(new Error('Loading CSS chunk app/layout-123 failed.'))).toBe(true);
    expect(isChunkLoadError(new Error('Failed to fetch dynamically imported module: /_next/static/chunks/abc.js'))).toBe(true);
    expect(isChunkLoadError('Importing a module script failed.')).toBe(true);
    expect(isChunkLoadError({ message: 'Wrapper error', cause: new Error('ChunkLoadError: timeout') })).toBe(true);

    expect(isChunkLoadError(new Error('Database connection timeout'))).toBe(false);
    expect(isChunkLoadError(null)).toBe(false);
  });

  it('builds a clean cache-busted reload URL without previewUpdate', () => {
    const next = buildCacheBustedReloadUrl(
      'https://amexcourier.pe/rotulos-a4?previewUpdate=1&filter=hoy',
      'dpl_9876543210abcdef'
    );
    const parsed = new URL(next);
    expect(parsed.searchParams.has('previewUpdate')).toBe(false);
    expect(parsed.searchParams.get('filter')).toBe('hoy');
    expect(parsed.searchParams.get(CACHE_BUST_PARAM)).toMatch(/^9876543210ab-/);
  });

  it('enforces offline guard and 30s cooldown against reload loops', () => {
    vi.stubGlobal('navigator', { onLine: false });
    expect(canAttemptChunkRecovery()).toBe(false);
    expect(attemptChunkErrorRecovery(new Error('ChunkLoadError'))).toBe(false);
    expect(replaceSpy).not.toHaveBeenCalled();

    vi.stubGlobal('navigator', { onLine: true });
    expect(attemptChunkErrorRecovery(new Error('Failed to fetch dynamically imported module'), 'dpl_abc123')).toBe(true);
    expect(replaceSpy).toHaveBeenCalledTimes(1);

    // Immediate second failure inside cooldown window is suppressed
    expect(attemptChunkErrorRecovery(new Error('ChunkLoadError'))).toBe(false);
    expect(replaceSpy).toHaveBeenCalledTimes(1);

    // Once cooldown expires, recovery is allowed again
    const past = Date.now() + CHUNK_RECOVERY_COOLDOWN_MS + 500;
    expect(canAttemptChunkRecovery(past)).toBe(true);
  });
});

describe('versionedStorage', () => {
  let localStorageMock: MemoryStorage;

  const sampleConfig: VersionedStorageConfig<{ count: number; label: string }> = {
    key: 'amex_test_pref_v2',
    version: 2,
    legacyKeys: ['amex_test_pref_v1'],
    schema: z.object({
      count: z.number().int().nonnegative(),
      label: z.string(),
    }),
    migrate: (raw, fromVersion) => {
      if (fromVersion === 1 && typeof raw === 'object' && raw !== null) {
        const legacy = raw as { total?: number; name?: string };
        return {
          count: Number(legacy.total ?? 0),
          label: String(legacy.name ?? 'default'),
        };
      }
      return raw;
    },
  };

  beforeEach(() => {
    localStorageMock = new MemoryStorage();
    vi.stubGlobal('window', { localStorage: localStorageMock });
    vi.stubGlobal('localStorage', localStorageMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('writes and reads a Zod-validated versioned envelope', () => {
    const ok = writeVersionedStorage(sampleConfig, { count: 4, label: 'lima' });
    expect(ok).toBe(true);

    const rawStored = JSON.parse(localStorageMock.getItem(sampleConfig.key)!);
    expect(rawStored.__schemaVersion).toBe(2);
    expect(typeof rawStored.updatedAt).toBe('string');
    expect(rawStored.data).toEqual({ count: 4, label: 'lima' });

    expect(readVersionedStorage(sampleConfig, { count: 0, label: 'fallback' })).toEqual({
      count: 4,
      label: 'lima',
    });
  });

  it('rejects invalid writes without corrupting existing storage', () => {
    writeVersionedStorage(sampleConfig, { count: 2, label: 'ok' });
    // Negative count violates .nonnegative()
    const ok = writeVersionedStorage(sampleConfig, { count: -5, label: 'bad' });
    expect(ok).toBe(false);
    expect(readVersionedStorage(sampleConfig, { count: 0, label: 'fallback' })).toEqual({
      count: 2,
      label: 'ok',
    });
  });

  it('transparently upgrades unversioned legacy payloads and removes legacyKeys', () => {
    localStorageMock.setItem('amex_test_pref_v1', JSON.stringify({ count: 9, label: 'legacy' }));

    const result = readVersionedStorage(sampleConfig, { count: 0, label: 'fallback' });
    expect(result).toEqual({ count: 9, label: 'legacy' });
    expect(localStorageMock.getItem('amex_test_pref_v1')).toBeNull();

    const upgraded = JSON.parse(localStorageMock.getItem(sampleConfig.key)!);
    expect(upgraded.__schemaVersion).toBe(2);
    expect(upgraded.data).toEqual({ count: 9, label: 'legacy' });
  });

  it('runs schema version migrators and resets corrupted or incompatible entries', () => {
    localStorageMock.setItem(
      sampleConfig.key,
      JSON.stringify({ __schemaVersion: 1, updatedAt: '2026-01-01', data: { total: 7, name: 'v1' } })
    );
    expect(readVersionedStorage(sampleConfig, { count: 0, label: 'fallback' })).toEqual({
      count: 7,
      label: 'v1',
    });

    // Corrupted JSON is auto-purged
    localStorageMock.setItem(sampleConfig.key, '{bad-json');
    expect(readVersionedStorage(sampleConfig, { count: 0, label: 'fallback' })).toEqual({
      count: 0,
      label: 'fallback',
    });
    expect(localStorageMock.getItem(sampleConfig.key)).toBeNull();

    // Unknown schema version without valid migration output is auto-purged
    localStorageMock.setItem(
      sampleConfig.key,
      JSON.stringify({ __schemaVersion: 99, updatedAt: '2026-01-01', data: { bad: true } })
    );
    expect(readVersionedStorage(sampleConfig, { count: 0, label: 'fallback' })).toEqual({
      count: 0,
      label: 'fallback',
    });
    expect(localStorageMock.getItem(sampleConfig.key)).toBeNull();
  });

  it('validates and cleans up scanner staging queue storage', () => {
    saveScannerQueueStorage([
      {
        id: 'scan-1',
        code: 'WR000123456',
        format: 'CODE_128',
        time: '10:00:00',
        timestamp: 1700000000000,
        workflow: 'slotting',
        synced: false,
      },
    ]);

    expect(loadScannerQueueStorage()).toHaveLength(1);
    localStorageMock.setItem('amex_scanner_staging_queue_v2', JSON.stringify([{ broken: true }]));
    expect(loadScannerQueueStorage()).toEqual([]);

    clearScannerQueueStorage();
    expect(localStorageMock.getItem('amex_scanner_staging_queue_v2')).toBeNull();

    removeVersionedStorage('amex_test_pref_v2', ['amex_test_pref_v1']);
  });
});

describe('version propagation & module wiring', () => {
  const originalBuildId = process.env.NEXT_PUBLIC_BUILD_ID;

  afterEach(() => {
    process.env.NEXT_PUBLIC_BUILD_ID = originalBuildId;
    vi.unstubAllGlobals();
  });

  it('attaches x-app-version header in production builds only', () => {
    process.env.NEXT_PUBLIC_BUILD_ID = 'dev';
    const devRes = applyRequestContextHeaders(new Response(null), 'req-1');
    expect(devRes.headers.get(APP_VERSION_HEADER)).toBeNull();

    process.env.NEXT_PUBLIC_BUILD_ID = 'dpl_prod_20261208';
    const prodCtxRes = applyRequestContextHeaders(new Response(null), 'req-2');
    const prodContractRes = applyContractHeaders(new Response(null), 'req-3');
    expect(prodCtxRes.headers.get(APP_VERSION_HEADER)).toBe('dpl_prod_20261208');
    expect(prodContractRes.headers.get(APP_VERSION_HEADER)).toBe('dpl_prod_20261208');
  });

  it('emits and receives tab change notifications on the sync bus', () => {
    const target = new EventTarget();
    vi.stubGlobal('window', target);

    const seen: string[] = [];
    const unsubscribe = subscribeAppTabChanged((tabId) => {
      seen.push(tabId);
    });

    emitAppTabChanged('rotulos-a4');
    emitAppTabChanged('fico-cobros');
    unsubscribe();
    emitAppTabChanged('auditoria');

    expect(seen).toEqual(['rotulos-a4', 'fico-cobros']);
  });

  it('keeps VersionGuard, global-error, proxy, and navigation wired to resilience primitives', () => {
    const root = process.cwd();
    const versionGuardSrc = readFileSync(path.join(root, 'components/providers/VersionGuard.tsx'), 'utf8');
    const globalErrorSrc = readFileSync(path.join(root, 'app/global-error.tsx'), 'utf8');
    const proxySrc = readFileSync(path.join(root, 'proxy.ts'), 'utf8');
    const navSrc = readFileSync(path.join(root, 'features/dashboard/hooks/useDashboardNavigation.ts'), 'utf8');

    expect(versionGuardSrc).toContain('isOverlayBlockingSync');
    expect(versionGuardSrc).toContain('subscribeAppTabChanged');
    expect(versionGuardSrc).toContain('APP_VERSION_HEADER');
    expect(versionGuardSrc).toContain('attemptChunkErrorRecovery');

    expect(globalErrorSrc).toContain('attemptChunkErrorRecovery');
    expect(proxySrc).toContain('APP_VERSION_HEADER');
    expect(navSrc).toContain('emitAppTabChanged');
  });
});
