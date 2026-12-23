import { describe, expect, it } from 'vitest';
import {
  computeAxisSpeed,
  computeEdgeAutoScrollDelta,
  computeFollowScrollTarget,
  DEFAULT_AUTO_SCROLL_CONFIG,
  isPointerOnCanvasScrollbar
} from '@/features/live-sheets/utils/univerAutoScroll';

const MOCK_RECT = {
  left: 0,
  top: 100,
  right: 1200,
  bottom: 700,
  width: 1200,
  height: 600
};

describe('AMEX Excel — Univer Auto-Scroll Progresivo', () => {
  it('devuelve delta 0 cuando el cursor está en el centro del área visible de celdas', () => {
    const delta = computeEdgeAutoScrollDelta(600, 400, MOCK_RECT, DEFAULT_AUTO_SCROLL_CONFIG);
    expect(delta).toEqual({ deltaX: 0, deltaY: 0 });
  });

  it('acelera progresivamente hacia abajo al acercarse al borde inferior y más rápido al pasar fuera', () => {
    // contentBottom = 700 - 18 = 682; bottomZoneStart = 682 - 52 = 630
    const nearEdge = computeEdgeAutoScrollDelta(400, 640, MOCK_RECT, DEFAULT_AUTO_SCROLL_CONFIG);
    const atEdge = computeEdgeAutoScrollDelta(400, 682, MOCK_RECT, DEFAULT_AUTO_SCROLL_CONFIG);
    const outside = computeEdgeAutoScrollDelta(400, 740, MOCK_RECT, DEFAULT_AUTO_SCROLL_CONFIG);

    expect(nearEdge.deltaY).toBeGreaterThan(0);
    expect(atEdge.deltaY).toBeGreaterThan(nearEdge.deltaY);
    expect(outside.deltaY).toBeGreaterThan(atEdge.deltaY);
    expect(outside.deltaY).toBeLessThanOrEqual(DEFAULT_AUTO_SCROLL_CONFIG.maxOuterSpeedPx);
  });

  it('acelera progresivamente hacia arriba al acercarse a la fila 1 congelada (borde superior)', () => {
    // contentTop = 100 + 52 = 152; topZoneEnd = 152 + 52 = 204
    const nearTop = computeEdgeAutoScrollDelta(400, 195, MOCK_RECT, DEFAULT_AUTO_SCROLL_CONFIG);
    const overFrozenHeader = computeEdgeAutoScrollDelta(400, 130, MOCK_RECT, DEFAULT_AUTO_SCROLL_CONFIG);

    expect(nearTop.deltaY).toBeLessThan(0);
    expect(overFrozenHeader.deltaY).toBeLessThan(nearTop.deltaY);
  });

  it('soporta desplazamiento horizontal izquierdo y derecho progresivo', () => {
    // contentLeft = 46 -> leftZoneEnd = 98; contentRight = 1182 -> rightZoneStart = 1130
    const leftEdge = computeEdgeAutoScrollDelta(60, 400, MOCK_RECT, DEFAULT_AUTO_SCROLL_CONFIG);
    const rightEdge = computeEdgeAutoScrollDelta(1170, 400, MOCK_RECT, DEFAULT_AUTO_SCROLL_CONFIG);

    expect(leftEdge.deltaX).toBeLessThan(0);
    expect(leftEdge.deltaY).toBe(0);
    expect(rightEdge.deltaX).toBeGreaterThan(0);
    expect(rightEdge.deltaY).toBe(0);
  });

  it('detecta correctamente clics sobre las barras de scroll para no interferir', () => {
    expect(isPointerOnCanvasScrollbar(1190, 400, MOCK_RECT)).toBe(true);
    expect(isPointerOnCanvasScrollbar(500, 690, MOCK_RECT)).toBe(true);
    expect(isPointerOnCanvasScrollbar(500, 400, MOCK_RECT)).toBe(false);
  });

  it('mantiene curva monótona y acotada en computeAxisSpeed', () => {
    expect(computeAxisSpeed(0, 52, 2.5, 15, 30)).toBe(0);
    expect(computeAxisSpeed(-10, 52, 2.5, 15, 30)).toBe(0);
    expect(computeAxisSpeed(52, 52, 2.5, 15, 30)).toBeCloseTo(15, 4);
    expect(computeAxisSpeed(500, 52, 2.5, 15, 30)).toBe(30);
  });

  it('calcula seguimiento automático de fila/columna para pistola y teclado', () => {
    const visible = { startRow: 1, endRow: 20, startColumn: 0, endColumn: 6 };
    // Celda dentro de pantalla -> no desplaza
    expect(computeFollowScrollTarget(10, 3, visible, 1, 0)).toBeNull();
    // Celda al final / debajo del borde visible -> avanza manteniendo contexto
    const downTarget = computeFollowScrollTarget(22, 3, visible, 1, 0);
    expect(downTarget).not.toBeNull();
    expect(downTarget!.row).toBeGreaterThan(1);
    // Celda arriba del rango visible -> sube hasta mostrarla
    const upTarget = computeFollowScrollTarget(3, 3, { startRow: 10, endRow: 30, startColumn: 0, endColumn: 6 }, 1, 0);
    expect(upTarget).toEqual({ row: 3, col: 0 });
  });
});
