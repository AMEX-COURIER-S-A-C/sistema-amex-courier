import { describe, it, expect } from 'vitest';
import { shouldUseMobileSheet } from '@/features/live-sheets/utils/mobileViewport';

describe('shouldUseMobileSheet', () => {
  it('activa vista móvil en celulares Android e iOS en vertical', () => {
    expect(shouldUseMobileSheet({ width: 375, isCoarsePointer: true })).toBe(true);
    expect(shouldUseMobileSheet({ width: 414, isCoarsePointer: true })).toBe(true);
    expect(shouldUseMobileSheet({ width: 768, isCoarsePointer: false })).toBe(true);
  });

  it('mantiene vista móvil al girar celular a horizontal (844px–932px con pointer coarse)', () => {
    expect(shouldUseMobileSheet({ width: 844, isCoarsePointer: true })).toBe(true);
    expect(shouldUseMobileSheet({ width: 932, isCoarsePointer: true })).toBe(true);
  });

  it('activa vista móvil en tablets táctiles <= 1024px (iPad / Android Tab)', () => {
    expect(shouldUseMobileSheet({ width: 820, isCoarsePointer: true })).toBe(true);
    expect(shouldUseMobileSheet({ width: 1024, isCoarsePointer: true })).toBe(true);
  });

  it('mantiene Univer en laptops y desktops con mouse (pointer fine > 768px)', () => {
    expect(shouldUseMobileSheet({ width: 1024, isCoarsePointer: false })).toBe(false);
    expect(shouldUseMobileSheet({ width: 1366, isCoarsePointer: false })).toBe(false);
    expect(shouldUseMobileSheet({ width: 1920, isCoarsePointer: false })).toBe(false);
  });

  it('mantiene Univer en pantallas táctiles muy grandes (> 1024px)', () => {
    expect(shouldUseMobileSheet({ width: 1280, isCoarsePointer: true })).toBe(false);
  });
});
