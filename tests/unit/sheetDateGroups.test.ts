import { describe, expect, it } from 'vitest';
import {
  SHEET_DATE_GROUP_ORDER,
  groupSheetsByDateBucket,
  resolveSheetDateGroup,
} from '@/features/live-sheets/utils/sheetDateGroups';

describe('sheetDateGroups', () => {
  const now = new Date(2026, 11, 27, 14, 30, 0); // 27 dic 2026 14:30 local

  it('clasifica exactamente los 6 rangos de calendario local sin solaparse', () => {
    expect(resolveSheetDateGroup(new Date(2026, 11, 27, 0, 0, 0), now)).toBe('Hoy');
    expect(resolveSheetDateGroup(new Date(2026, 11, 27, 14, 29, 0), now)).toBe('Hoy');

    expect(resolveSheetDateGroup(new Date(2026, 11, 26, 23, 59, 59), now)).toBe('Ayer');
    expect(resolveSheetDateGroup(new Date(2026, 11, 26, 0, 0, 0), now)).toBe('Ayer');

    expect(resolveSheetDateGroup(new Date(2026, 11, 25, 23, 59, 59), now)).toBe('Últimos 7 días');
    expect(resolveSheetDateGroup(new Date(2026, 11, 21, 0, 0, 0), now)).toBe('Últimos 7 días');

    expect(resolveSheetDateGroup(new Date(2026, 11, 20, 23, 59, 59), now)).toBe('Últimos 15 días');
    expect(resolveSheetDateGroup(new Date(2026, 11, 13, 0, 0, 0), now)).toBe('Últimos 15 días');

    expect(resolveSheetDateGroup(new Date(2026, 11, 12, 23, 59, 59), now)).toBe('Últimos 30 días');
    expect(resolveSheetDateGroup(new Date(2026, 10, 28, 0, 0, 0), now)).toBe('Últimos 30 días');

    expect(resolveSheetDateGroup(new Date(2026, 10, 27, 23, 59, 59), now)).toBe('Anteriores');
  });

  it('envía fechas vacías o inválidas a Anteriores', () => {
    expect(resolveSheetDateGroup('', now)).toBe('Anteriores');
    expect(resolveSheetDateGroup(null, now)).toBe('Anteriores');
    expect(resolveSheetDateGroup('fecha-invalida', now)).toBe('Anteriores');
  });

  it('agrupa en el orden canónico, omite grupos vacíos y prefiere actualizadoEn sobre creadoEn', () => {
    const items = [
      { id: 'old', actualizadoEn: '', creadoEn: new Date(2026, 9, 1).toISOString() },
      { id: 'yesterday', actualizadoEn: new Date(2026, 11, 26, 18, 0).toISOString(), creadoEn: new Date(2026, 9, 1).toISOString() },
      { id: 'fifteen', actualizadoEn: new Date(2026, 11, 15, 9, 0).toISOString(), creadoEn: new Date(2026, 9, 1).toISOString() },
      { id: 'today', actualizadoEn: new Date(2026, 11, 27, 8, 0).toISOString(), creadoEn: new Date(2026, 9, 1).toISOString() },
    ];

    const grouped = groupSheetsByDateBucket(items, now);
    expect(grouped.map((g) => g.label)).toEqual(['Hoy', 'Ayer', 'Últimos 15 días', 'Anteriores']);
    expect(grouped.find((g) => g.label === 'Ayer')?.items.map((x) => x.id)).toEqual(['yesterday']);
    expect(SHEET_DATE_GROUP_ORDER).toEqual([
      'Hoy',
      'Ayer',
      'Últimos 7 días',
      'Últimos 15 días',
      'Últimos 30 días',
      'Anteriores',
    ]);
  });
});
