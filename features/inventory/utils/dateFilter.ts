import { DateFilterState } from '../types';
import {
  getLimaDateString,
  getLimaDaysAgoString,
  getLimaDayRangeUtc,
  getLimaMonthRangeUtc,
  getLimaParts,
  getLimaYearRangeUtc,
  getLimaYesterdayString,
} from '@/lib/utils/limaDate';

export const MONTH_NAMES = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre'
];

export const initialDateFilter: DateFilterState = (() => {
  const nowParts = getLimaParts();
  return {
    type: 'ALL',
    field: 'registrado',
    exactDate: '',
    month: nowParts.month,
    year: nowParts.year,
    startDate: '',
    endDate: ''
  };
})();

/**
 * Convierte un objeto Date a string en zona America/Lima 'YYYY-MM-DD'
 */
export function toLocalDateString(d: Date): string {
  return getLimaDateString(d);
}

/**
 * Evalúa si la fecha ISO de un paquete cumple con el filtro de fecha configurado.
 */
export function isPackageInDateFilter(
  pkgDateIso: string | undefined | null,
  filter: DateFilterState,
  referenceNow: Date = new Date()
): boolean {
  if (filter.type === 'ALL') {
    return true;
  }

  if (!pkgDateIso) {
    return false;
  }

  const itemDate = new Date(pkgDateIso);
  if (isNaN(itemDate.getTime())) {
    return false;
  }

  const itemParts = getLimaParts(itemDate);
  const pkgYear = itemParts.year;
  const pkgMonth = itemParts.month;
  const pkgDateStr = toLocalDateString(itemDate);

  const nowParts = getLimaParts(referenceNow);
  const todayStr = toLocalDateString(referenceNow);

  switch (filter.type) {
    case 'TODAY':
      return pkgDateStr === todayStr;

    case 'YESTERDAY':
      return pkgDateStr === getLimaYesterdayString(referenceNow);

    case 'LAST_7_DAYS': {
      const minStr = getLimaDaysAgoString(7, referenceNow);
      return pkgDateStr >= minStr && pkgDateStr <= todayStr;
    }

    case 'THIS_MONTH':
      return pkgYear === nowParts.year && pkgMonth === nowParts.month;

    case 'LAST_MONTH': {
      const prevYear = nowParts.month === 1 ? nowParts.year - 1 : nowParts.year;
      const prevMonth = nowParts.month === 1 ? 12 : nowParts.month - 1;
      return pkgYear === prevYear && pkgMonth === prevMonth;
    }

    case 'THIS_YEAR':
      return pkgYear === nowParts.year;

    case 'EXACT_DAY':
      if (!filter.exactDate) return true;
      return pkgDateStr === filter.exactDate;

    case 'MONTH_YEAR': {
      const targetMonth = filter.month || nowParts.month;
      const targetYear = filter.year || nowParts.year;
      return pkgMonth === targetMonth && pkgYear === targetYear;
    }

    case 'YEAR': {
      const targetYear = filter.year || nowParts.year;
      return pkgYear === targetYear;
    }

    case 'CUSTOM_RANGE': {
      const start = filter.startDate?.trim() || '';
      const end = filter.endDate?.trim() || '';
      if (start && pkgDateStr < start) return false;
      if (end && pkgDateStr > end) return false;
      return true;
    }

    default:
      return true;
  }
}

/**
 * Devuelve una etiqueta legible del filtro de fecha actual.
 */
export function getDateFilterSummary(filter: DateFilterState): string {
  const prefix = filter.field === 'modificado' && filter.type !== 'ALL' ? 'Modificado · ' : '';
  switch (filter.type) {
    case 'ALL':
      return 'Todas las fechas';
    case 'TODAY':
      return `${prefix}Hoy`;
    case 'YESTERDAY':
      return `${prefix}Ayer`;
    case 'LAST_7_DAYS':
      return `${prefix}Últimos 7 días`;
    case 'THIS_MONTH':
      return `${prefix}Este Mes`;
    case 'LAST_MONTH':
      return `${prefix}Mes Pasado`;
    case 'THIS_YEAR':
      return `${prefix}Este Año`;
    case 'EXACT_DAY':
      return `${prefix}${filter.exactDate ? `Día: ${filter.exactDate}` : 'Día Específico'}`;
    case 'MONTH_YEAR': {
      const mIdx = (filter.month || 1) - 1;
      const mName = MONTH_NAMES[mIdx] || '';
      return `${prefix}${mName} ${filter.year || ''}`;
    }
    case 'YEAR':
      return `${prefix}Año ${filter.year || ''}`;
    case 'CUSTOM_RANGE':
      if (filter.startDate && filter.endDate) {
        return `${prefix}${filter.startDate} al ${filter.endDate}`;
      } else if (filter.startDate) {
        return `${prefix}Desde ${filter.startDate}`;
      } else if (filter.endDate) {
        return `${prefix}Hasta ${filter.endDate}`;
      }
      return `${prefix}Rango Personalizado`;
    default:
      return `${prefix}Filtro de Fecha`;
  }
}

/**
 * Convierte un DateFilterState en límites ISO (fechaDesde, fechaHasta) para consultas SQL.
 */
export function resolveDateFilterRange(
  filter: DateFilterState,
  referenceNow: Date = new Date()
): { fechaDesde: string | null; fechaHasta: string | null } {
  if (filter.type === 'ALL') {
    return { fechaDesde: null, fechaHasta: null };
  }

  const nowParts = getLimaParts(referenceNow);
  const todayStr = toLocalDateString(referenceNow);

  switch (filter.type) {
    case 'TODAY': {
      const { startUtc, endUtc } = getLimaDayRangeUtc(todayStr);
      return { fechaDesde: startUtc, fechaHasta: endUtc };
    }

    case 'YESTERDAY': {
      const yestStr = getLimaYesterdayString(referenceNow);
      const { startUtc, endUtc } = getLimaDayRangeUtc(yestStr);
      return { fechaDesde: startUtc, fechaHasta: endUtc };
    }

    case 'LAST_7_DAYS': {
      const minStr = getLimaDaysAgoString(7, referenceNow);
      return {
        fechaDesde: getLimaDayRangeUtc(minStr).startUtc,
        fechaHasta: getLimaDayRangeUtc(todayStr).endUtc
      };
    }

    case 'THIS_MONTH': {
      const { startUtc, endUtc } = getLimaMonthRangeUtc(nowParts.year, nowParts.month);
      return { fechaDesde: startUtc, fechaHasta: endUtc };
    }

    case 'LAST_MONTH': {
      const prevYear = nowParts.month === 1 ? nowParts.year - 1 : nowParts.year;
      const prevMonth = nowParts.month === 1 ? 12 : nowParts.month - 1;
      const { startUtc, endUtc } = getLimaMonthRangeUtc(prevYear, prevMonth);
      return { fechaDesde: startUtc, fechaHasta: endUtc };
    }

    case 'THIS_YEAR': {
      const { startUtc, endUtc } = getLimaYearRangeUtc(nowParts.year);
      return { fechaDesde: startUtc, fechaHasta: endUtc };
    }

    case 'EXACT_DAY': {
      if (!filter.exactDate) return { fechaDesde: null, fechaHasta: null };
      const { startUtc, endUtc } = getLimaDayRangeUtc(filter.exactDate);
      return { fechaDesde: startUtc, fechaHasta: endUtc };
    }

    case 'MONTH_YEAR': {
      const ty = filter.year || nowParts.year;
      const tm = filter.month || nowParts.month;
      const { startUtc, endUtc } = getLimaMonthRangeUtc(ty, tm);
      return { fechaDesde: startUtc, fechaHasta: endUtc };
    }

    case 'YEAR': {
      const ty = filter.year || nowParts.year;
      const { startUtc, endUtc } = getLimaYearRangeUtc(ty);
      return { fechaDesde: startUtc, fechaHasta: endUtc };
    }

    case 'CUSTOM_RANGE': {
      const start = filter.startDate?.trim() || '';
      const end = filter.endDate?.trim() || '';
      return {
        fechaDesde: start ? getLimaDayRangeUtc(start).startUtc : null,
        fechaHasta: end ? getLimaDayRangeUtc(end).endUtc : null
      };
    }

    default:
      return { fechaDesde: null, fechaHasta: null };
  }
}
