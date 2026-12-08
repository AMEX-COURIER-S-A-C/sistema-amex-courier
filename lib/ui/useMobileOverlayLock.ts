'use client';

import { useEffect } from 'react';
import {
  acquireOverlayLock,
  releaseOverlayLock,
  installIosVisualViewportGuard,
} from './iosViewportGuard';

export interface UseMobileOverlayLockOptions {
  /** Callback opcional al presionar la tecla Escape mientras el overlay está abierto. */
  onEscape?: () => void;
  /** Si es true, deshabilita el cierre con Escape. */
  preventEscape?: boolean;
}

/**
 * Hook único obligatorio para modales, bottom sheets, diálogos y drawers móviles.
 *
 * Garantiza:
 * - Bloqueo con conteo de referencias (soporta overlays anidados sin romper el padre).
 * - Restauración automática de `.sap-header` y `window.scrollY === 0` al cerrarse en iOS WKWebView.
 * - Guardia activa en `window.visualViewport` para evitar desplazamiento residual al cerrar el teclado virtual.
 */
export function useMobileOverlayLock(
  isOpen: boolean,
  options?: UseMobileOverlayLockOptions
): void {
  const onEscape = options?.onEscape;
  const preventEscape = options?.preventEscape ?? false;

  useEffect(() => {
    if (!isOpen) return;

    installIosVisualViewportGuard();
    acquireOverlayLock();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !preventEscape && onEscape) {
        event.preventDefault();
        onEscape();
      }
    };

    if (onEscape && !preventEscape) {
      document.addEventListener('keydown', handleKeyDown);
    }

    return () => {
      if (onEscape && !preventEscape) {
        document.removeEventListener('keydown', handleKeyDown);
      }
      releaseOverlayLock();
    };
  }, [isOpen, onEscape, preventEscape]);
}
