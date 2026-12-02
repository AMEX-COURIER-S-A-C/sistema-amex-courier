import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { isErpAppShellActive, restoreIosShellViewport } from '@/lib/ui/iosViewportGuard';

describe('iOS Chrome/WKWebView Viewport Guard (Header & Hamburger Preservation)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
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
});
