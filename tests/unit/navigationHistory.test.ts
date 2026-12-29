import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildUrlWithSearchParam,
  navigateBackOrFallback,
  pushAppUrl,
  readSearchParam,
  replaceAppUrl,
} from '@/lib/navigation/history';
import { APP_TITLE_BASE, formatDocumentTitle } from '@/lib/navigation/documentTitle';

describe('Navigation history utilities', () => {
  const originalWindow = globalThis.window;

  afterEach(() => {
    if (originalWindow === undefined) {
      // @ts-expect-error restore missing window in node test env
      delete globalThis.window;
    } else {
      globalThis.window = originalWindow;
    }
    vi.restoreAllMocks();
  });

  function mockWindow(initialHref = 'https://sistemaamexcourier.online/amex-excel', historyLength = 2, initialState: unknown = null) {
    const parsed = new URL(initialHref);
    const mockHistory = {
      length: historyLength,
      state: initialState,
      pushState: vi.fn((state: unknown, _title: string, url?: string | URL | null) => {
        mockHistory.state = state;
        if (url) {
          const next = new URL(String(url), parsed.origin);
          parsed.pathname = next.pathname;
          parsed.search = next.search;
          parsed.hash = next.hash;
        }
      }),
      replaceState: vi.fn((state: unknown, _title: string, url?: string | URL | null) => {
        mockHistory.state = state;
        if (url) {
          const next = new URL(String(url), parsed.origin);
          parsed.pathname = next.pathname;
          parsed.search = next.search;
          parsed.hash = next.hash;
        }
      }),
      back: vi.fn(),
    };

    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: {
        location: parsed,
        history: mockHistory,
      },
    });

    return { mockHistory, parsed };
  }

  it('pushes a new entry only when the relative URL actually changes', () => {
    const { mockHistory } = mockWindow('https://sistemaamexcourier.online/amex-excel');

    expect(pushAppUrl('/amex-excel')).toBe(false);
    expect(mockHistory.pushState).not.toHaveBeenCalled();

    expect(pushAppUrl('/amex-excel/d/ABC123', { amexFromParent: true })).toBe(true);
    expect(mockHistory.pushState).toHaveBeenCalledTimes(1);
    expect(mockHistory.pushState).toHaveBeenCalledWith(
      { amexNav: true, amexFromParent: true },
      '',
      '/amex-excel/d/ABC123'
    );

    // Repeating same URL does not stack duplicates
    expect(pushAppUrl('/amex-excel/d/ABC123', { amexFromParent: true })).toBe(false);
    expect(mockHistory.pushState).toHaveBeenCalledTimes(1);
  });

  it('preserves existing state keys when calling replaceAppUrl', () => {
    const { mockHistory } = mockWindow('https://sistemaamexcourier.online/despacho-rutas', 2, {
      amexNav: true,
      amexFromParent: true,
    });

    replaceAppUrl('/despacho-rutas?rutaId=1&modo=chofer');
    expect(mockHistory.replaceState).toHaveBeenCalledWith(
      { amexNav: true, amexFromParent: true },
      '',
      '/despacho-rutas?rutaId=1&modo=chofer'
    );
  });

  it('uses history.back() when opened from parent view inside the app', () => {
    const { mockHistory } = mockWindow(
      'https://sistemaamexcourier.online/amex-excel/d/ABC123',
      3,
      { amexNav: true, amexFromParent: true }
    );

    expect(navigateBackOrFallback('/amex-excel')).toBe('back');
    expect(mockHistory.back).toHaveBeenCalledTimes(1);
    expect(mockHistory.replaceState).not.toHaveBeenCalled();
  });

  it('falls back to replaceState when opened via direct link or new tab', () => {
    const { mockHistory } = mockWindow(
      'https://sistemaamexcourier.online/amex-excel/d/ABC123',
      1,
      null
    );

    expect(navigateBackOrFallback('/amex-excel')).toBe('replace');
    expect(mockHistory.back).not.toHaveBeenCalled();
    expect(mockHistory.replaceState).toHaveBeenCalledWith(
      { amexNav: true, amexFromParent: false },
      '',
      '/amex-excel'
    );
  });

  it('reads allowed query params and falls back cleanly on invalid values', () => {
    const allowed = ['existencias', 'movimientos', 'matriz', 'gestor'] as const;
    expect(readSearchParam('?tab=movimientos', 'tab', allowed, 'existencias')).toBe('movimientos');
    expect(readSearchParam('?tab=invalido', 'tab', allowed, 'existencias')).toBe('existencias');
    expect(readSearchParam('', 'tab', allowed, 'existencias')).toBe('existencias');
  });

  it('omits default query params and preserves unrelated params', () => {
    expect(
      buildUrlWithSearchParam('/inventario', '?foo=1&tab=movimientos', 'tab', 'existencias', 'existencias')
    ).toBe('/inventario?foo=1');
    expect(
      buildUrlWithSearchParam('/inventario', '?foo=1', 'tab', 'gestor', 'existencias')
    ).toBe('/inventario?foo=1&tab=gestor');
    expect(
      buildUrlWithSearchParam('/auditoria', '', 'tab', 'forense', 'forense')
    ).toBe('/auditoria');
  });
});

describe('Document title formatting', () => {
  it('formats module, sub-tab and detail titles consistently', () => {
    expect(formatDocumentTitle({ tab: 'live-sheets', detail: 'catalina licas 28 12' })).toBe(
      'catalina licas 28 12 · AMEX Excel'
    );
    expect(formatDocumentTitle({ tab: 'mm-lince', subLabel: 'Movimientos' })).toBe(
      'Movimientos · Inventario · AMEX'
    );
    expect(formatDocumentTitle({ tab: 'dashboard' })).toBe(`Inicio · ${APP_TITLE_BASE}`);
    expect(formatDocumentTitle({ tab: 'cobros-armar-planilla' })).toBe(
      `Armar Planilla · Cobros · ${APP_TITLE_BASE}`
    );
    expect(formatDocumentTitle({})).toBe(APP_TITLE_BASE);
  });
});
