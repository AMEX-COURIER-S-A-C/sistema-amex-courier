/**
 * Utilidad defensiva para iOS Chrome (CriOS / WKWebView) y Safari móvil.
 *
 * Problema que resuelve:
 * Al abrir y cerrar un modal a pantalla completa montado en `document.body` (como TibImageModal)
 * con `position: fixed`, iOS Chrome puede desplazar el scroll raíz (`window.scrollY > 0`) o dejar
 * desincronizado el compositor de `.sap-header`, haciendo que la cabecera superior y el botón
 * hamburguesa desaparezcan fuera de la pantalla tras cerrar el modal.
 */

export function isErpAppShellActive(): boolean {
  if (typeof document === 'undefined') return false;
  return document.querySelector('.app-layout-shell') !== null;
}

/**
 * Restaura el viewport raíz del shell ERP tras cerrar un modal fullscreen en móviles iOS.
 * No altera el scroll interno de `.main-content`; solo corrige cualquier desplazamiento
 * accidental del documento raíz (`window` / `html` / `body`) y fuerza repintado seguro de `.sap-header`.
 */
export function restoreIosShellViewport(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (!isErpAppShellActive()) return;

  // 1. Quitar foco de botones dentro del modal que se desmonta para evitar focus-scroll en WKWebView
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

    // Forzar repintado no destructivo del header en WKWebView tras desmontar capas fixed/blur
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
