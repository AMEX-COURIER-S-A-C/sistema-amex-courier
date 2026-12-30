'use client';

import { useEffect, useRef } from 'react';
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
 * - Referencias estables para `onEscape`/`preventEscape` para que re-renders al escribir en inputs
 *   NUNCA disparen `releaseOverlayLock()` / `blur()` mientras el modal sigue abierto.
 */
export function useMobileOverlayLock(
  isOpen: boolean,
  options?: UseMobileOverlayLockOptions
): void {
  const onEscapeRef = useRef(options?.onEscape);
  const preventEscapeRef = useRef(options?.preventEscape ?? false);

  useEffect(() => {
    onEscapeRef.current = options?.onEscape;
    preventEscapeRef.current = options?.preventEscape ?? false;
  });

  useEffect(() => {
    if (!isOpen) return;

    installIosVisualViewportGuard();
    acquireOverlayLock();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !preventEscapeRef.current && onEscapeRef.current) {
        event.preventDefault();
        onEscapeRef.current();
      }
    };

    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      releaseOverlayLock();
    };
  }, [isOpen]);
}
