import { describe, expect, it } from 'vitest';
import {
  SHEET_DATE_GROUP_ORDER,
  formatSheetDateTime,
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

  it('agrupa por creadoEn cuando se indica dateField = "creadoEn"', () => {
    const items = [
      {
        id: 'created-today-mod-old',
        creadoEn: new Date(2026, 11, 27, 9, 0).toISOString(),
        actualizadoEn: new Date(2026, 9, 1, 9, 0).toISOString(),
      },
      {
        id: 'created-old-mod-today',
        creadoEn: new Date(2026, 11, 15, 9, 0).toISOString(),
        actualizadoEn: new Date(2026, 11, 27, 12, 0).toISOString(),
      },
    ];

    const groupedByCreated = groupSheetsByDateBucket(items, now, 'creadoEn');
    expect(groupedByCreated.map((g) => g.label)).toEqual(['Hoy', 'Últimos 15 días']);
    expect(groupedByCreated[0]?.items.map((x) => x.id)).toEqual(['created-today-mod-old']);
    expect(groupedByCreated[1]?.items.map((x) => x.id)).toEqual(['created-old-mod-today']);
  });

  it('formatea fecha y hora en formato DD/MM/YYYY HH:mm (America/Lima)', () => {
    // 2026-12-30T18:16:00Z = 2026-12-30 13:16 en America/Lima (UTC-5)
    expect(formatSheetDateTime('2026-12-30T18:16:00.000Z')).toBe('30/12/2026 13:16');
    // 2026-12-31T05:05:00Z = 2026-12-31 00:05 en America/Lima (sin hora 24)
    expect(formatSheetDateTime('2026-12-31T05:05:00.000Z')).toBe('31/12/2026 00:05');
    expect(formatSheetDateTime('')).toBe('—');
    expect(formatSheetDateTime(null)).toBe('—');
    expect(formatSheetDateTime('fecha-invalida')).toBe('—');
  });
});
