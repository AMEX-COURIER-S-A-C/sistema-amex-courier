import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  isErpAppShellActive,
  restoreIosShellViewport,
  acquireOverlayLock,
  releaseOverlayLock,
  getActiveOverlayLockCount,
  installIosVisualViewportGuard,
  resetOverlayLockStateForTests,
} from '@/lib/ui/iosViewportGuard';

describe('iOS Chrome/WKWebView Viewport Guard (Header & Hamburger Preservation)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.useFakeTimers();
    resetOverlayLockStateForTests();
  });

  afterEach(() => {
    resetOverlayLockStateForTests();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('returns false when no .app-layout-shell exists in DOM (e.g. Login or Portal)', () => {
    const fakeDocument = {
      querySelector: vi.fn().mockReturnValue(null),
    };
    vi.stubGlobal('document', fakeDocument);

    expect(isErpAppShellActive()).toBe(false);
  });

  it('does not reset window scroll when outside the ERP app shell', () => {
    const scrollTo = vi.fn();
    vi.stubGlobal('window', { scrollY: 120, scrollX: 0, scrollTo, requestAnimationFrame: vi.fn() });
    vi.stubGlobal('document', {
      querySelector: vi.fn().mockReturnValue(null),
      documentElement: { scrollTop: 120 },
      body: { scrollTop: 0 },
      activeElement: null,
    });

    restoreIosShellViewport();
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('resets root scroll drift, blurs active element, and promotes header layer inside ERP shell', () => {
    const scrollTo = vi.fn();
    const blur = vi.fn();
    const headerMock = {
      style: { transform: '' },
      offsetHeight: 52,
    };
    const activeBtn = { blur };
    const rafCallbacks: FrameRequestCallback[] = [];

    const docMock = {
      querySelector: vi.fn((selector: string) => {
        if (selector === '.app-layout-shell') return {};
        if (selector === '.sap-header') return headerMock;
        return null;
      }),
      documentElement: { scrollTop: 64 },
      body: { scrollTop: 52 },
      activeElement: activeBtn,
    };

    vi.stubGlobal('document', docMock);
    vi.stubGlobal('window', {
      scrollY: 64,
      scrollX: 0,
      scrollTo,
      requestAnimationFrame: vi.fn((cb: FrameRequestCallback) => {
        rafCallbacks.push(cb);
        return rafCallbacks.length;
      }),
    });

    restoreIosShellViewport();

    expect(blur).toHaveBeenCalledTimes(1);
    expect(scrollTo).toHaveBeenCalledWith(0, 0);
    expect(docMock.documentElement.scrollTop).toBe(0);
    expect(docMock.body.scrollTop).toBe(0);
    expect(headerMock.style.transform).toBe('translate3d(0, 0, 0)');
    expect(rafCallbacks).toHaveLength(1);

    // Execute both scheduled RAF passes (handles iOS Chrome address bar animation)
    rafCallbacks[0](16);
    expect(rafCallbacks).toHaveLength(2);
    rafCallbacks[1](32);
  });

  it('reference-counts nested overlays inside ERP shell and only restores viewport when last overlay closes', () => {
    const classSet = new Set<string>();
    const scrollTo = vi.fn();
    const headerMock = { style: { transform: '' }, offsetHeight: 52 };

    vi.stubGlobal('document', {
      querySelector: vi.fn((selector: string) => {
        if (selector === '.app-layout-shell') return {};
        if (selector === '.sap-header') return headerMock;
        return null;
      }),
      documentElement: {
        scrollTop: 0,
        classList: {
          add: (cls: string) => classSet.add(cls),
          remove: (cls: string) => classSet.delete(cls),
        },
      },
      body: { scrollTop: 0, style: { overflow: '' } },
      activeElement: null,
    });
    vi.stubGlobal('window', {
      scrollY: 40,
      scrollX: 0,
      scrollTo,
      requestAnimationFrame: vi.fn(),
    });

    acquireOverlayLock();
    acquireOverlayLock();
    expect(getActiveOverlayLockCount()).toBe(2);
    expect(classSet.has('amex-overlay-open')).toBe(true);

    // Closing inner dialog must keep lock active and NOT restore yet
    releaseOverlayLock();
    expect(getActiveOverlayLockCount()).toBe(1);
    expect(classSet.has('amex-overlay-open')).toBe(true);
    expect(scrollTo).not.toHaveBeenCalled();

    // Closing outer modal releases class and restores iOS viewport
    releaseOverlayLock();
    expect(getActiveOverlayLockCount()).toBe(0);
    expect(classSet.has('amex-overlay-open')).toBe(false);
    expect(scrollTo).toHaveBeenCalledWith(0, 0);
  });

  it('restores iOS shell viewport when visualViewport re-expands after virtual keyboard closes', () => {
    const listeners: Record<string, Array<() => void>> = { resize: [], scroll: [] };
    const vv = {
      height: 844,
      offsetTop: 0,
      addEventListener: vi.fn((evt: string, fn: () => void) => {
        listeners[evt] = listeners[evt] || [];
        listeners[evt].push(fn);
      }),
      removeEventListener: vi.fn(),
    };

    const scrollTo = vi.fn();
    const headerMock = { style: { transform: '' }, offsetHeight: 52 };

    vi.stubGlobal('document', {
      querySelector: vi.fn((selector: string) => {
        if (selector === '.app-layout-shell') return {};
        if (selector === '.sap-header') return headerMock;
        return null;
      }),
      documentElement: { scrollTop: 32 },
      body: { scrollTop: 0 },
      activeElement: null,
    });
    vi.stubGlobal('window', {
      innerHeight: 844,
      scrollY: 32,
      scrollX: 0,
      scrollTo,
      requestAnimationFrame: vi.fn(),
      visualViewport: vv,
    });

    const cleanup = installIosVisualViewportGuard();

    // Simulate iOS virtual keyboard opening (height drops by 300px)
    vv.height = 544;
    listeners.resize.forEach((fn) => fn());

    // Simulate keyboard closing (height returns to 844px)
    vv.height = 844;
    listeners.resize.forEach((fn) => fn());

    vi.advanceTimersByTime(150);
    expect(scrollTo).toHaveBeenCalledWith(0, 0);
    cleanup();
  });
});
