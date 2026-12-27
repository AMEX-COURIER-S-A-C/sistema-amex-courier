'use client';

import { useEffect, useState } from 'react';

export const MOBILE_SHEET_MEDIA_QUERY =
  '(max-width: 768px), (pointer: coarse) and (max-width: 1024px)';

export interface ViewportMetrics {
  width: number;
  isCoarsePointer: boolean;
}

/**
 * Determina si debe renderizarse la grilla táctil nativa `MobileAmexSheet` en lugar de Univer Canvas.
 * - Activa en celulares Android/iOS tanto en vertical (<=768px) como en horizontal (pointer: coarse y <=1024px)
 *   y en tablets táctiles sin mouse (<=1024px).
 * - Laptops y PCs de escritorio (pointer: fine y >768px) siempre usan Univer intacto.
 */
export function shouldUseMobileSheet({ width, isCoarsePointer }: ViewportMetrics): boolean {
  if (width <= 768) return true;
  if (isCoarsePointer && width <= 1024) return true;
  return false;
}

export function detectMobileSheetFromWindow(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (typeof window.matchMedia === 'function') {
      const mql = window.matchMedia(MOBILE_SHEET_MEDIA_QUERY);
      if (mql.matches) return true;
    }
    const isCoarsePointer =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(pointer: coarse)').matches
        : 'ontouchstart' in window;
    return shouldUseMobileSheet({
      width: window.innerWidth,
      isCoarsePointer
    });
  } catch {
    return window.innerWidth <= 768;
  }
}

/**
 * Hook reactivo a cambios de orientación (portrait <-> landscape) y tamaño de ventana.
 */
export function useIsMobileSheet(): boolean {
  const [isMobile, setIsMobile] = useState<boolean>(() => detectMobileSheetFromWindow());

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const update = () => {
      setIsMobile(detectMobileSheetFromWindow());
    };

    update();

    const mql =
      typeof window.matchMedia === 'function'
        ? window.matchMedia(MOBILE_SHEET_MEDIA_QUERY)
        : null;

    if (mql) {
      if (typeof mql.addEventListener === 'function') {
        mql.addEventListener('change', update);
      } else if (typeof mql.addListener === 'function') {
        mql.addListener(update);
      }
    }

    window.addEventListener('resize', update, { passive: true });
    window.addEventListener('orientationchange', update, { passive: true });

    return () => {
      if (mql) {
        if (typeof mql.removeEventListener === 'function') {
          mql.removeEventListener('change', update);
        } else if (typeof mql.removeListener === 'function') {
          mql.removeListener(update);
        }
      }
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
    };
  }, []);

  return isMobile;
}
