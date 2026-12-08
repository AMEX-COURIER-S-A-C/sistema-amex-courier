'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';

export interface ResponsiveTableProps extends React.HTMLAttributes<HTMLDivElement> {
  children: React.ReactNode;
  /** Fija la primera columna (`th:first-child` / `td:first-child`) al desplazar horizontalmente. */
  stickyFirstColumn?: boolean;
  /** Etiqueta accesible para el contenedor con desplazamiento horizontal. */
  ariaLabel?: string;
}

/**
 * Contenedor estándar de tablas con desplazamiento horizontal táctil optimizado:
 * - Primera columna fija (`sticky left: 0`) con sombra lateral automática al desplazarse.
 * - Indicador sutil en el borde derecho cuando hay más columnas fuera de pantalla.
 * - `touch-action: pan-x pan-y` y `-webkit-overflow-scrolling: touch` para scroll fluido en móvil.
 */
export default function ResponsiveTable({
  children,
  stickyFirstColumn = true,
  ariaLabel = 'Tabla de datos con desplazamiento horizontal',
  className = '',
  ...props
}: ResponsiveTableProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [isScrolledLeft, setIsScrolledLeft] = useState(false);
  const [hasMoreRight, setHasMoreRight] = useState(false);

  const updateScrollState = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const scrolled = el.scrollLeft > 4;
    const moreRight = el.scrollWidth - el.clientWidth - el.scrollLeft > 4;
    setIsScrolledLeft(scrolled);
    setHasMoreRight(moreRight);
  }, []);

  useEffect(() => {
    updateScrollState();
    const el = scrollRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(updateScrollState);
    observer.observe(el);
    return () => observer.disconnect();
  }, [updateScrollState]);

  return (
    <div
      className={`amex-rtable-shell ${stickyFirstColumn ? 'amex-rtable-shell--sticky' : ''} ${className}`.trim()}
      data-scrolled={isScrolledLeft ? 'true' : 'false'}
      data-has-more-right={hasMoreRight ? 'true' : 'false'}
      {...props}
    >
      <div
        ref={scrollRef}
        className="amex-rtable-scroll"
        role="region"
        aria-label={ariaLabel}
        tabIndex={0}
        onScroll={updateScrollState}
      >
        {children}
      </div>
      {hasMoreRight && <div className="amex-rtable-fade-right" aria-hidden="true" />}
    </div>
  );
}
