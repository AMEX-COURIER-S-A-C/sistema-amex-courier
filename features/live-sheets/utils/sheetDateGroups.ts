export const SHEET_DATE_GROUP_ORDER = [
  'Hoy',
  'Ayer',
  'Últimos 7 días',
  'Últimos 15 días',
  'Últimos 30 días',
  'Anteriores',
] as const;

export type SheetDateGroupLabel = (typeof SHEET_DATE_GROUP_ORDER)[number];

export interface SheetDateGroup<T> {
  label: SheetDateGroupLabel;
  items: T[];
}

function startOfLocalDay(year: number, month: number, day: number): number {
  return new Date(year, month, day, 0, 0, 0, 0).getTime();
}

/**
 * Clasifica una fecha en rangos de calendario local sin solaparse:
 * - Hoy:            0 días atrás
 * - Ayer:           1 día atrás
 * - Últimos 7 días: 2 a 6 días atrás
 * - Últimos 15 días: 7 a 14 días atrás
 * - Últimos 30 días: 15 a 29 días atrás
 * - Anteriores:     30+ días atrás (o fecha inválida)
 *
 * Usa `new Date(year, month, day - offset)` para evitar desfases por cambios de horario (DST).
 */
export function resolveSheetDateGroup(
  dateInput: string | number | Date | null | undefined,
  now: Date = new Date()
): SheetDateGroupLabel {
  if (dateInput === null || dateInput === undefined || dateInput === '') {
    return 'Anteriores';
  }

  const parsed = dateInput instanceof Date ? dateInput.getTime() : new Date(dateInput).getTime();
  if (!Number.isFinite(parsed)) {
    return 'Anteriores';
  }

  const y = now.getFullYear();
  const m = now.getMonth();
  const d = now.getDate();

  const todayStart = startOfLocalDay(y, m, d);
  if (parsed >= todayStart) return 'Hoy';

  const yesterdayStart = startOfLocalDay(y, m, d - 1);
  if (parsed >= yesterdayStart) return 'Ayer';

  const sevenDaysStart = startOfLocalDay(y, m, d - 6);
  if (parsed >= sevenDaysStart) return 'Últimos 7 días';

  const fifteenDaysStart = startOfLocalDay(y, m, d - 14);
  if (parsed >= fifteenDaysStart) return 'Últimos 15 días';

  const thirtyDaysStart = startOfLocalDay(y, m, d - 29);
  if (parsed >= thirtyDaysStart) return 'Últimos 30 días';

  return 'Anteriores';
}

export type SheetDateField = 'actualizadoEn' | 'creadoEn';

const SHEET_DATE_TIME_FORMATTER = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'America/Lima',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

/**
 * Formatea fecha y hora en español/Perú (`DD/MM/YYYY HH:mm`, zona `America/Lima`).
 * Devuelve `'—'` si la entrada está vacía o es inválida.
 */
export function formatSheetDateTime(
  dateInput: string | number | Date | null | undefined
): string {
  if (dateInput === null || dateInput === undefined || dateInput === '') {
    return '—';
  }
  const date = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (!Number.isFinite(date.getTime())) {
    return '—';
  }
  const parts = SHEET_DATE_TIME_FORMATTER.formatToParts(date);
  const pick = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value || '00';
  const hour = pick('hour') === '24' ? '00' : pick('hour');
  return `${pick('day')}/${pick('month')}/${pick('year')} ${hour}:${pick('minute')}`;
}

export function groupSheetsByDateBucket<T extends { actualizadoEn?: string | null; creadoEn?: string | null }>(
  items: readonly T[],
  now: Date = new Date(),
  dateField: SheetDateField = 'actualizadoEn'
): SheetDateGroup<T>[] {
  const buckets = new Map<SheetDateGroupLabel, T[]>();
  for (const label of SHEET_DATE_GROUP_ORDER) {
    buckets.set(label, []);
  }

  for (const item of items) {
    const rawDate =
      dateField === 'creadoEn'
        ? item.creadoEn || item.actualizadoEn
        : item.actualizadoEn || item.creadoEn;
    const label = resolveSheetDateGroup(rawDate, now);
    buckets.get(label)!.push(item);
  }

  return SHEET_DATE_GROUP_ORDER.map((label) => ({
    label,
    items: buckets.get(label)!,
  })).filter((group) => group.items.length > 0);
}
