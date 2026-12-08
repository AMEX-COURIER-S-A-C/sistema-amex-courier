/**
 * Utilidad defensiva para iOS Chrome (CriOS / WKWebView) y Safari móvil.
 *
 * Problemas que resuelve:
 * 1. Al abrir y cerrar un modal a pantalla completa montado en `document.body` con `position: fixed`,
 *    iOS Chrome puede desplazar el scroll raíz (`window.scrollY > 0`) o dejar desincronizado el
 *    compositor de `.sap-header`, haciendo que la cabecera superior y el botón hamburguesa desaparezcan.
 * 2. Al abrir y cerrar el teclado virtual dentro de un input móvil, `visualViewport` se contrae y
 *    re-expande pudiendo dejar scroll residual en `window`/`html`/`body`.
 * 3. Al apilar modales anidados (ej. `GlobalDialogModal` sobre un `Modal` fullscreen), mutar
 *    `document.body.style.overflow` sin contador de referencias rompe el bloqueo del modal padre.
 */

let activeOverlayLockCount = 0;
let savedOutsideShellBodyOverflow: string | null = null;
let visualViewportGuardInstalled = false;
let visualViewportCleanup: (() => void) | null = null;
let keyboardRestoreTimer: ReturnType<typeof setTimeout> | null = null;

export function isErpAppShellActive(): boolean {
  if (typeof document === 'undefined') return false;
  return document.querySelector('.app-layout-shell') !== null;
}

export function getActiveOverlayLockCount(): number {
  return activeOverlayLockCount;
}

/**
 * Restaura el viewport raíz del shell ERP tras cerrar un modal fullscreen o el teclado virtual en iOS.
 * No altera el scroll interno de `.main-content`; solo corrige cualquier desplazamiento
 * accidental del documento raíz (`window` / `html` / `body`) y fuerza repintado seguro de `.sap-header`.
 */
export function restoreIosShellViewport(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (!isErpAppShellActive()) return;

  // 1. Quitar foco de controles dentro del modal que se desmonta para evitar focus-scroll en WKWebView
  const activeEl = document.activeElement as { blur?: () => void } | null;
  if (activeEl && activeEl !== document.body && typeof activeEl.blur === 'function') {
    try {
      activeEl.blur();
    } catch {}
  }

  const resetRootScroll = () => {
    try {
      if (window.scrollY !== 0 || window.scrollX !== 0) {
        window.scrollTo(0, 0);
      }
    } catch {}

    if (document.documentElement && document.documentElement.scrollTop !== 0) {
      document.documentElement.scrollTop = 0;
    }
    if (document.body && document.body.scrollTop !== 0) {
      document.body.scrollTop = 0;
    }

    // Forzar repintado no destructivo del header en WKWebView tras desmontar capas fixed/teclado
    const header = document.querySelector<HTMLElement>('.sap-header');
    if (header) {
      header.style.transform = 'translate3d(0, 0, 0)';
      void header.offsetHeight;
    }
  };

  resetRootScroll();

  if (typeof window.requestAnimationFrame === 'function') {
    window.requestAnimationFrame(() => {
      resetRootScroll();
      // Segundo frame: iOS Chrome suele terminar de re-expandir su barra de direcciones aquí
      window.requestAnimationFrame(() => {
        resetRootScroll();
      });
    });
  }
}

/**
 * Adquiere un bloqueo de overlay con conteo de referencias (soporta modales anidados).
 * Dentro de `.app-layout-shell` usa la clase `amex-overlay-open` sobre `<html>` para no
 * alterar `body.style.overflow` ni disparar saltos del compositor en iOS WKWebView.
 */
export function acquireOverlayLock(): void {
  if (typeof document === 'undefined') return;

  activeOverlayLockCount += 1;
  if (activeOverlayLockCount > 1) return;

  if (isErpAppShellActive()) {
    document.documentElement?.classList?.add('amex-overlay-open');
    return;
  }

  if (document.body?.style) {
    savedOutsideShellBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
  }
}

/**
 * Libera un bloqueo de overlay. Solo restaura el viewport raíz de iOS cuando se desmonta
 * el último overlay activo (`activeOverlayLockCount === 0`).
 */
export function releaseOverlayLock(): void {
  if (typeof document === 'undefined') return;
  if (activeOverlayLockCount === 0) return;

  activeOverlayLockCount = Math.max(0, activeOverlayLockCount - 1);
  if (activeOverlayLockCount > 0) return;

  document.documentElement?.classList?.remove('amex-overlay-open');

  if (savedOutsideShellBodyOverflow !== null && document.body?.style) {
    document.body.style.overflow = savedOutsideShellBodyOverflow;
    savedOutsideShellBodyOverflow = null;
  }

  restoreIosShellViewport();
}

/**
 * Instala (de forma idempotente) una guardia sobre `window.visualViewport` para detectar el cierre
 * del teclado virtual en iOS Chrome/Safari y restaurar el viewport del shell sin desplazar `.sap-header`.
 */
export function installIosVisualViewportGuard(): () => void {
  if (typeof window === 'undefined' || !window.visualViewport) {
    return () => {};
  }

  if (visualViewportGuardInstalled && visualViewportCleanup) {
    return visualViewportCleanup;
  }

  const vv = window.visualViewport;
  let lastHeight = vv.height;
  let keyboardWasOpen = false;

  const scheduleRestore = () => {
    if (!isErpAppShellActive()) return;
    if (keyboardRestoreTimer) {
      clearTimeout(keyboardRestoreTimer);
    }
    keyboardRestoreTimer = setTimeout(() => {
      keyboardRestoreTimer = null;
      if (activeOverlayLockCount === 0) {
        restoreIosShellViewport();
      } else {
        // Aunque siga un modal abierto, asegurar que el documento raíz no tenga scroll drift
        try {
          if (window.scrollY !== 0 || window.scrollX !== 0) {
            window.scrollTo(0, 0);
          }
        } catch {}
      }
    }, 120);
  };

  const handleViewportResize = () => {
    const currentHeight = vv.height;
    const heightDelta = window.innerHeight - currentHeight;

    if (heightDelta > 120) {
      keyboardWasOpen = true;
    } else if (keyboardWasOpen && currentHeight >= lastHeight && heightDelta <= 60) {
      keyboardWasOpen = false;
      scheduleRestore();
    }

    lastHeight = currentHeight;
  };

  const handleViewportScroll = () => {
    if (!isErpAppShellActive()) return;
    if (vv.offsetTop > 0 && !keyboardWasOpen) {
      scheduleRestore();
    }
  };

  vv.addEventListener('resize', handleViewportResize);
  vv.addEventListener('scroll', handleViewportScroll);
  visualViewportGuardInstalled = true;

  visualViewportCleanup = () => {
    vv.removeEventListener('resize', handleViewportResize);
    vv.removeEventListener('scroll', handleViewportScroll);
    if (keyboardRestoreTimer) {
      clearTimeout(keyboardRestoreTimer);
      keyboardRestoreTimer = null;
    }
    visualViewportGuardInstalled = false;
    visualViewportCleanup = null;
  };

  return visualViewportCleanup;
}

/** Solo para pruebas unitarias: reinicia contadores e instancias globales de la guardia. */
export function resetOverlayLockStateForTests(): void {
  activeOverlayLockCount = 0;
  savedOutsideShellBodyOverflow = null;
  if (visualViewportCleanup) {
    visualViewportCleanup();
  }
  visualViewportGuardInstalled = false;
  if (keyboardRestoreTimer) {
    clearTimeout(keyboardRestoreTimer);
    keyboardRestoreTimer = null;
  }
}
