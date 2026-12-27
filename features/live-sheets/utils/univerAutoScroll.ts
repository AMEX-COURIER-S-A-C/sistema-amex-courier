/**
 * Auto-desplazamiento progresivo para Univer Sheets (Módulo 2 - AMEX Excel).
 *
 * Resuelve dos limitaciones del motor canvas de Univer:
 * 1. Su `ScrollTimer` interno solo se activa con márgenes muy pequeños (t=0, l=0, b=15),
 *    por lo que arrastrar selección, autorrelleno ("cuadrito") o mover celdas cerca de los
 *    bordes visibles (o de la fila 1 congelada) no desplaza la pantalla con fluidez.
 * 2. Al girar la rueda del mouse mientras se mantiene presionado el botón izquierdo,
 *    la selección/autorrelleno no se actualiza hasta mover nuevamente el cursor.
 */

export interface CanvasBounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

export interface AutoScrollConfig {
  /** Zona de activación (px) dentro del área útil de celdas cerca de cada borde */
  edgeMarginPx: number;
  /** Altura (px) desde el borde superior del canvas hasta el inicio de las celdas desplazables (cabecera A/B/C + fila 1 congelada) */
  topHeaderInsetPx: number;
  /** Ancho (px) de la columna de números de fila a la izquierda */
  leftHeaderInsetPx: number;
  /** Margen (px) reservado para la barra de scroll vertical a la derecha */
  rightScrollbarPx: number;
  /** Margen (px) reservado para la barra de scroll horizontal abajo */
  bottomScrollbarPx: number;
  /** Velocidad mínima (px por frame @ 60fps) al rozar el borde */
  minSpeedPx: number;
  /** Velocidad máxima (px por frame) en el borde interior */
  maxInnerSpeedPx: number;
  /** Velocidad máxima (px por frame) cuando el puntero sale fuera del borde */
  maxOuterSpeedPx: number;
}

export const DEFAULT_AUTO_SCROLL_CONFIG: AutoScrollConfig = {
  edgeMarginPx: 52,
  topHeaderInsetPx: 52, // ~22px letras de columna + ~30px fila 1 congelada
  leftHeaderInsetPx: 46,
  rightScrollbarPx: 18,
  bottomScrollbarPx: 18,
  minSpeedPx: 2.5,
  maxInnerSpeedPx: 15,
  maxOuterSpeedPx: 30
};

/**
 * Calcula una velocidad progresiva suave (curva cuadrática) según qué tan cerca o
 * más allá del borde se encuentra el puntero.
 * - `penetrationPx <= 0`: fuera de la zona de borde -> 0
 * - `0 < penetrationPx <= edgeMarginPx`: aceleración suave de precisión (`minSpeedPx` -> `maxInnerSpeedPx`)
 * - `penetrationPx > edgeMarginPx`: aceleración adicional al salir del área de celdas (hasta `maxOuterSpeedPx`)
 */
export function computeAxisSpeed(
  penetrationPx: number,
  edgeMarginPx: number,
  minSpeedPx: number,
  maxInnerSpeedPx: number,
  maxOuterSpeedPx: number
): number {
  if (penetrationPx <= 0 || edgeMarginPx <= 0) return 0;

  if (penetrationPx <= edgeMarginPx) {
    const ratio = penetrationPx / edgeMarginPx;
    // Curva cuadrática suave para control fino cerca del límite interior
    return minSpeedPx + (maxInnerSpeedPx - minSpeedPx) * ratio * ratio;
  }

  const overflowRatio = Math.min(1, (penetrationPx - edgeMarginPx) / 80);
  return maxInnerSpeedPx + (maxOuterSpeedPx - maxInnerSpeedPx) * overflowRatio;
}

/**
 * Calcula el delta `(deltaX, deltaY)` en píxeles de desplazamiento para la posición actual del cursor.
 */
export function computeEdgeAutoScrollDelta(
  clientX: number,
  clientY: number,
  rect: CanvasBounds,
  config: AutoScrollConfig
): { deltaX: number; deltaY: number } {
  const {
    edgeMarginPx,
    topHeaderInsetPx,
    leftHeaderInsetPx,
    rightScrollbarPx,
    bottomScrollbarPx,
    minSpeedPx,
    maxInnerSpeedPx,
    maxOuterSpeedPx
  } = config;

  // Área útil de celdas desplazables dentro del canvas
  const contentTop = rect.top + topHeaderInsetPx;
  const contentBottom = rect.bottom - bottomScrollbarPx;
  const contentLeft = rect.left + leftHeaderInsetPx;
  const contentRight = rect.right - rightScrollbarPx;

  if (contentBottom <= contentTop || contentRight <= contentLeft) {
    return { deltaX: 0, deltaY: 0 };
  }

  // Asegurar que la zona activa no supere el 35% del alto/ancho disponible en pantallas pequeñas
  const effectiveMarginY = Math.min(edgeMarginPx, (contentBottom - contentTop) * 0.35);
  const effectiveMarginX = Math.min(edgeMarginPx, (contentRight - contentLeft) * 0.3);

  let deltaY = 0;
  const topZoneEnd = contentTop + effectiveMarginY;
  const bottomZoneStart = contentBottom - effectiveMarginY;

  if (clientY < topZoneEnd) {
    const penetration = topZoneEnd - clientY;
    deltaY = -computeAxisSpeed(
      penetration,
      effectiveMarginY,
      minSpeedPx,
      maxInnerSpeedPx,
      maxOuterSpeedPx
    );
  } else if (clientY > bottomZoneStart) {
    const penetration = clientY - bottomZoneStart;
    deltaY = computeAxisSpeed(
      penetration,
      effectiveMarginY,
      minSpeedPx,
      maxInnerSpeedPx,
      maxOuterSpeedPx
    );
  }

  let deltaX = 0;
  const leftZoneEnd = contentLeft + effectiveMarginX;
  const rightZoneStart = contentRight - effectiveMarginX;

  if (clientX < leftZoneEnd) {
    const penetration = leftZoneEnd - clientX;
    deltaX = -computeAxisSpeed(
      penetration,
      effectiveMarginX,
      minSpeedPx,
      maxInnerSpeedPx,
      maxOuterSpeedPx
    );
  } else if (clientX > rightZoneStart) {
    const penetration = clientX - rightZoneStart;
    deltaX = computeAxisSpeed(
      penetration,
      effectiveMarginX,
      minSpeedPx,
      maxInnerSpeedPx,
      maxOuterSpeedPx
    );
  }

  return {
    deltaX: Math.round(deltaX * 10) / 10,
    deltaY: Math.round(deltaY * 10) / 10
  };
}

/**
 * Determina si un `pointerdown` comenzó en la franja de barras de desplazamiento del canvas
 * (donde no debe interferir el auto-scroll de selección).
 */
export function isPointerOnCanvasScrollbar(
  clientX: number,
  clientY: number,
  rect: CanvasBounds,
  rightScrollbarPx: number = DEFAULT_AUTO_SCROLL_CONFIG.rightScrollbarPx,
  bottomScrollbarPx: number = DEFAULT_AUTO_SCROLL_CONFIG.bottomScrollbarPx
): boolean {
  return clientX >= rect.right - rightScrollbarPx || clientY >= rect.bottom - bottomScrollbarPx;
}

/**
 * Calcula la fila destino a desplazar si la fila activa queda fuera del rango visible.
 * Devuelve `null` si la celda ya está cómodamente visible.
 */
export function computeFollowScrollTarget(
  targetRow: number,
  targetCol: number,
  visibleRange: { startRow: number; endRow: number; startColumn: number; endColumn: number } | null | undefined,
  frozenRows: number,
  frozenCols: number
): { row: number; col: number } | null {
  if (!visibleRange) return null;

  const minScrollRow = Math.max(0, frozenRows);
  const minScrollCol = Math.max(0, frozenCols);

  const visibleHeight = Math.max(1, visibleRange.endRow - visibleRange.startRow);
  const visibleWidth = Math.max(1, visibleRange.endColumn - visibleRange.startColumn);

  // Mantener un pequeño margen de anticipación de 1 fila abajo al escanear
  const rowOutsideTop = targetRow < visibleRange.startRow && targetRow >= minScrollRow;
  const rowOutsideBottom = targetRow >= visibleRange.endRow;
  const colOutsideLeft = targetCol < visibleRange.startColumn && targetCol >= minScrollCol;
  const colOutsideRight = targetCol >= visibleRange.endColumn;

  if (!rowOutsideTop && !rowOutsideBottom && !colOutsideLeft && !colOutsideRight) {
    return null;
  }

  let nextTopRow = Math.max(minScrollRow, visibleRange.startRow);
  if (rowOutsideTop) {
    nextTopRow = Math.max(minScrollRow, targetRow);
  } else if (rowOutsideBottom) {
    // Dejar 2 filas de contexto visible por debajo de la fila activa
    nextTopRow = Math.max(minScrollRow, targetRow - Math.max(1, visibleHeight - 3));
  }

  let nextLeftCol = Math.max(minScrollCol, visibleRange.startColumn);
  if (colOutsideLeft) {
    nextLeftCol = Math.max(minScrollCol, targetCol);
  } else if (colOutsideRight) {
    nextLeftCol = Math.max(minScrollCol, targetCol - Math.max(1, visibleWidth - 2));
  }

  return { row: nextTopRow, col: nextLeftCol };
}

export interface AttachDragAutoScrollOptions {
  hostEl: HTMLElement;
  hasFrozenHeaderRow: boolean;
  /** Permite consultar si el editor de texto manual está abierto para no interferir */
  isTextEditorOpen?: () => boolean;
}

/**
 * Instala el controlador de auto-scroll progresivo durante arrastres (selección, autorrelleno
 * y movimiento de celdas) + soporte de rueda del mouse mientras se mantiene presionado el clic.
 * Devuelve una función `dispose()` para limpiar todos los listeners y `requestAnimationFrame`.
 */
export function attachUniverDragAutoScroll({
  hostEl,
  hasFrozenHeaderRow,
  isTextEditorOpen
}: AttachDragAutoScrollOptions): () => void {
  const config: AutoScrollConfig = {
    ...DEFAULT_AUTO_SCROLL_CONFIG,
    topHeaderInsetPx: hasFrozenHeaderRow ? 52 : 24
  };

  let isDragging = false;
  let activeCanvas: HTMLCanvasElement | null = null;
  let activePointerId = 1;
  let lastClientX = 0;
  let lastClientY = 0;
  let startClientX = 0;
  let startClientY = 0;
  let startedInRowHeader = false;
  let startedInColHeader = false;
  let hasMovedEnough = false;
  let rafId: number | null = null;
  let wheelSyncRafId: number | null = null;
  let lastFrameAt = 0;
  let isDispatchingSynthetic = false;

  const findMainCanvas = (eventTarget?: EventTarget | null): HTMLCanvasElement | null => {
    if (eventTarget instanceof HTMLCanvasElement && hostEl.contains(eventTarget)) {
      return eventTarget;
    }
    const canvases = hostEl.querySelectorAll('canvas');
    let best: HTMLCanvasElement | null = null;
    let bestArea = 0;
    canvases.forEach(c => {
      const r = c.getBoundingClientRect();
      const area = r.width * r.height;
      if (area > bestArea) {
        bestArea = area;
        best = c;
      }
    });
    return best;
  };

  const dispatchSyntheticPointerMove = (canvas: HTMLCanvasElement, clientX: number, clientY: number) => {
    const rect = canvas.getBoundingClientRect();
    // Mantener el evento sintético dentro del área desplazable de celdas para que:
    // 1. Univer seleccione la fila/columna recién revelada al borde (sin invadir la fila 1 congelada).
    // 2. No active un doble-scroll simultáneo con el ScrollTimer interno de Univer (b=15).
    const minX = startedInRowHeader ? rect.left + 8 : rect.left + config.leftHeaderInsetPx + 4;
    const maxX = startedInRowHeader ? rect.left + config.leftHeaderInsetPx - 4 : rect.right - config.rightScrollbarPx - 4;
    const minY = startedInColHeader ? rect.top + 6 : rect.top + config.topHeaderInsetPx + 4;
    const maxY = startedInColHeader ? rect.top + 18 : rect.bottom - config.bottomScrollbarPx - 4;

    const clampedX = Math.max(minX, Math.min(maxX, clientX));
    const clampedY = Math.max(minY, Math.min(maxY, clientY));

    isDispatchingSynthetic = true;
    try {
      canvas.dispatchEvent(
        new PointerEvent('pointermove', {
          bubbles: true,
          cancelable: true,
          clientX: clampedX,
          clientY: clampedY,
          buttons: 1,
          button: 0,
          pointerId: activePointerId,
          pointerType: 'mouse',
          isPrimary: true
        })
      );
    } catch {
      // Fallback silencioso si el navegador restringe PointerEvent
    } finally {
      isDispatchingSynthetic = false;
    }
  };

  const stopDragging = () => {
    isDragging = false;
    hasMovedEnough = false;
    activeCanvas = null;
    lastFrameAt = 0;
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    if (wheelSyncRafId !== null) {
      cancelAnimationFrame(wheelSyncRafId);
      wheelSyncRafId = null;
    }
  };

  const tick = (now: number) => {
    if (!isDragging || !activeCanvas || !activeCanvas.isConnected) {
      stopDragging();
      return;
    }

    const dtMs = lastFrameAt > 0 ? Math.min(48, Math.max(8, now - lastFrameAt)) : 16.67;
    lastFrameAt = now;
    const frameScale = dtMs / 16.67;

    if (hasMovedEnough) {
      const rect = activeCanvas.getBoundingClientRect();
      const { deltaX, deltaY } = computeEdgeAutoScrollDelta(
        lastClientX,
        lastClientY,
        rect,
        config
      );

      if (deltaX !== 0 || deltaY !== 0) {
        const scaledX = deltaX * frameScale;
        const scaledY = deltaY * frameScale;

        isDispatchingSynthetic = true;
        try {
          activeCanvas.dispatchEvent(
            new WheelEvent('wheel', {
              bubbles: true,
              cancelable: true,
              deltaX: scaledX,
              deltaY: scaledY,
              deltaMode: 0,
              clientX: Math.max(rect.left + 8, Math.min(rect.right - 24, lastClientX)),
              clientY: Math.max(rect.top + config.topHeaderInsetPx + 4, Math.min(rect.bottom - 24, lastClientY))
            })
          );
        } finally {
          isDispatchingSynthetic = false;
        }

        // Notificar a Univer que la celda bajo el puntero cambió tras el scroll
        dispatchSyntheticPointerMove(activeCanvas, lastClientX, lastClientY);
      }
    }

    rafId = requestAnimationFrame(tick);
  };

  const handlePointerDown = (e: PointerEvent) => {
    if (e.pointerType === 'touch') return;
    if (e.button !== 0) return;
    if (isTextEditorOpen?.()) return;

    const target = e.target as HTMLElement | null;
    if (!target) return;
    if (
      target.tagName === 'INPUT' ||
      target.tagName === 'TEXTAREA' ||
      target.isContentEditable
    ) {
      return;
    }

    const canvas = findMainCanvas(e.target);
    if (!canvas || e.target !== canvas) return;

    const rect = canvas.getBoundingClientRect();
    if (isPointerOnCanvasScrollbar(e.clientX, e.clientY, rect, config.rightScrollbarPx, config.bottomScrollbarPx)) {
      return;
    }

    activeCanvas = canvas;
    activePointerId = e.pointerId || 1;
    isDragging = true;
    hasMovedEnough = false;
    startClientX = e.clientX;
    startClientY = e.clientY;
    startedInRowHeader = e.clientX < rect.left + config.leftHeaderInsetPx;
    startedInColHeader = e.clientY < rect.top + 22;
    lastClientX = e.clientX;
    lastClientY = e.clientY;
    lastFrameAt = 0;

    if (rafId === null) {
      rafId = requestAnimationFrame(tick);
    }
  };

  const handleWindowPointerMove = (e: PointerEvent) => {
    if (isDispatchingSynthetic || !isDragging) return;

    // Si el botón izquierdo ya fue soltado fuera de la ventana, detener de inmediato
    if ((e.buttons & 1) === 0) {
      stopDragging();
      return;
    }

    lastClientX = e.clientX;
    lastClientY = e.clientY;

    if (!hasMovedEnough) {
      const dist = Math.hypot(e.clientX - startClientX, e.clientY - startClientY);
      if (dist >= 4) {
        hasMovedEnough = true;
      }
    }

    // Si el cursor salió físicamente fuera del canvas mientras se arrastra, reenviar el movimiento
    // al canvas (clampeado al borde útil) para que el arrastre nunca se "corte" en los bordes
    if (activeCanvas && hasMovedEnough) {
      const rect = activeCanvas.getBoundingClientRect();
      const isOutsideCanvas =
        e.clientX < rect.left ||
        e.clientX > rect.right ||
        e.clientY < rect.top ||
        e.clientY > rect.bottom;
      if (isOutsideCanvas) {
        dispatchSyntheticPointerMove(activeCanvas, lastClientX, lastClientY);
      }
    }
  };

  const handleWindowWheel = (e: WheelEvent) => {
    if (isDispatchingSynthetic || !isDragging || !activeCanvas) return;

    // Si el cursor está fuera del canvas mientras arrastra y gira la rueda, redirigir la rueda al canvas
    const rect = activeCanvas.getBoundingClientRect();
    const targetIsCanvas = e.target === activeCanvas;
    if (!targetIsCanvas) {
      isDispatchingSynthetic = true;
      try {
        activeCanvas.dispatchEvent(
          new WheelEvent('wheel', {
            bubbles: true,
            cancelable: true,
            deltaX: e.deltaX,
            deltaY: e.deltaY,
            deltaMode: e.deltaMode,
            clientX: Math.max(rect.left + 8, Math.min(rect.right - 24, lastClientX)),
            clientY: Math.max(rect.top + config.topHeaderInsetPx + 4, Math.min(rect.bottom - 24, lastClientY))
          })
        );
      } finally {
        isDispatchingSynthetic = false;
      }
    }

    // Tras procesar la rueda del mouse, re-sincronizar la selección/autorrelleno bajo el cursor
    hasMovedEnough = true;
    if (wheelSyncRafId !== null) {
      cancelAnimationFrame(wheelSyncRafId);
    }
    const canvasRef = activeCanvas;
    wheelSyncRafId = requestAnimationFrame(() => {
      wheelSyncRafId = null;
      if (isDragging && canvasRef.isConnected) {
        dispatchSyntheticPointerMove(canvasRef, lastClientX, lastClientY);
      }
    });
  };

  hostEl.addEventListener('pointerdown', handlePointerDown, true);
  window.addEventListener('pointermove', handleWindowPointerMove, true);
  window.addEventListener('pointerup', stopDragging, true);
  window.addEventListener('pointercancel', stopDragging, true);
  window.addEventListener('blur', stopDragging);
  window.addEventListener('contextmenu', stopDragging, true);
  window.addEventListener('wheel', handleWindowWheel, { capture: true, passive: true });

  return () => {
    stopDragging();
    hostEl.removeEventListener('pointerdown', handlePointerDown, true);
    window.removeEventListener('pointermove', handleWindowPointerMove, true);
    window.removeEventListener('pointerup', stopDragging, true);
    window.removeEventListener('pointercancel', stopDragging, true);
    window.removeEventListener('blur', stopDragging);
    window.removeEventListener('contextmenu', stopDragging, true);
    window.removeEventListener('wheel', handleWindowWheel, true);
  };
}
