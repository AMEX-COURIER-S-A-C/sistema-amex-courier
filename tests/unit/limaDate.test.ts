import { describe, it, expect } from 'vitest';
import {
  getLimaDateString,
  getLimaYesterdayString,
  getLimaDayRangeUtc,
  getLimaMonthRangeUtc,
  getLimaYearRangeUtc,
  getLimaParts,
  shiftDateString,
} from '@/lib/utils/limaDate';

describe('limaDate (America/Lima UTC-5)', () => {
  it('mantiene la fecha de Lima a las 23:30 -05:00 (04:30 UTC del día siguiente)', () => {
    const lateNightLima = new Date('2026-12-29T04:30:00.000Z'); // 2026-12-28 23:30 -05:00
    expect(getLimaDateString(lateNightLima)).toBe('2026-12-28');
    expect(getLimaYesterdayString(lateNightLima)).toBe('2026-12-27');

    const parts = getLimaParts(lateNightLima);
    expect(parts.year).toBe(2026);
    expect(parts.month).toBe(12);
    expect(parts.day).toBe(28);
    expect(parts.hour).toBe(23);
    expect(parts.minute).toBe(30);
  });

  it('cambia de día exactamente a las 00:00 -05:00 (05:00 UTC)', () => {
    const midnightLima = new Date('2026-12-29T05:00:00.000Z'); // 2026-12-29 00:00 -05:00
    expect(getLimaDateString(midnightLima)).toBe('2026-12-29');
    expect(getLimaYesterdayString(midnightLima)).toBe('2026-12-28');
  });

  it('calcula el rango UTC exacto para un día en Lima', () => {
    const { startUtc, endUtc } = getLimaDayRangeUtc('2026-12-28');
    expect(startUtc).toBe('2026-12-28T05:00:00.000Z');
    expect(endUtc).toBe('2026-12-29T04:59:59.999Z');
  });

  it('calcula rangos UTC para mes y año (incluyendo febrero bisiesto)', () => {
    const feb2024 = getLimaMonthRangeUtc(2024, 2);
    expect(feb2024.startUtc).toBe('2024-02-01T05:00:00.000Z');
    expect(feb2024.endUtc).toBe('2024-03-01T04:59:59.999Z');

    const yr2026 = getLimaYearRangeUtc(2026);
    expect(yr2026.startUtc).toBe('2026-01-01T05:00:00.000Z');
    expect(yr2026.endUtc).toBe('2027-01-01T04:59:59.999Z');
  });

  it('desplaza fechas calendario a través de límites de mes y año', () => {
    expect(shiftDateString('2026-01-01', -1)).toBe('2025-12-31');
    expect(shiftDateString('2026-12-31', 1)).toBe('2027-01-01');
  });
});
