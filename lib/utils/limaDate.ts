export const LIMA_TIME_ZONE = 'America/Lima';

const limaDateFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: LIMA_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const limaPartsFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: LIMA_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

export interface LimaDateParts {
  year: number;
  month: number; // 1-12
  day: number; // 1-31
  hour: number;
  minute: number;
  second: number;
}

export function getLimaParts(date: Date = new Date()): LimaDateParts {
  const parts = limaPartsFormatter.formatToParts(date);
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((p) => p.type === type)?.value || 0);
  return {
    year: get('year'),
    month: get('month'),
    day: get('day'),
    hour: get('hour'),
    minute: get('minute'),
    second: get('second'),
  };
}

/**
 * Devuelve la fecha calendario en America/Lima (UTC-5) como 'YYYY-MM-DD'.
 */
export function getLimaDateString(date: Date = new Date()): string {
  const parts = limaDateFormatter.formatToParts(date);
  const y = parts.find((p) => p.type === 'year')?.value;
  const m = parts.find((p) => p.type === 'month')?.value;
  const d = parts.find((p) => p.type === 'day')?.value;
  return `${y}-${m}-${d}`;
}

/**
 * Desplaza una fecha 'YYYY-MM-DD' por deltaDays días calendario (puro, sin DST).
 */
export function shiftDateString(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + deltaDays));
  const ry = dt.getUTCFullYear();
  const rm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const rd = String(dt.getUTCDate()).padStart(2, '0');
  return `${ry}-${rm}-${rd}`;
}

export function getLimaYesterdayString(date: Date = new Date()): string {
  return shiftDateString(getLimaDateString(date), -1);
}

export function getLimaDaysAgoString(days: number, date: Date = new Date()): string {
  return shiftDateString(getLimaDateString(date), -days);
}

/**
 * Convierte un día 'YYYY-MM-DD' en America/Lima (UTC-5 fijo, Perú no usa DST)
 * a su rango exacto en ISO UTC: [00:00:00.000-05:00, 23:59:59.999-05:00].
 */
export function getLimaDayRangeUtc(dateStr: string): { startUtc: string; endUtc: string } {
  const startUtc = new Date(`${dateStr}T00:00:00.000-05:00`).toISOString();
  const endUtc = new Date(`${dateStr}T23:59:59.999-05:00`).toISOString();
  return { startUtc, endUtc };
}

/**
 * Convierte un mes calendario (year, month 1-12) en America/Lima a su rango exacto ISO UTC.
 */
export function getLimaMonthRangeUtc(year: number, month: number): { startUtc: string; endUtc: string } {
  const mm = String(month).padStart(2, '0');
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const dd = String(lastDay).padStart(2, '0');
  return {
    startUtc: new Date(`${year}-${mm}-01T00:00:00.000-05:00`).toISOString(),
    endUtc: new Date(`${year}-${mm}-${dd}T23:59:59.999-05:00`).toISOString(),
  };
}

/**
 * Convierte un año calendario en America/Lima a su rango exacto ISO UTC.
 */
export function getLimaYearRangeUtc(year: number): { startUtc: string; endUtc: string } {
  return {
    startUtc: new Date(`${year}-01-01T00:00:00.000-05:00`).toISOString(),
    endUtc: new Date(`${year}-12-31T23:59:59.999-05:00`).toISOString(),
  };
}
