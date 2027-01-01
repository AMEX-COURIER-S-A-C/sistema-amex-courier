import * as XLSX from 'xlsx';

export interface MiamiPackage {
  index: number;
  id: string;
  wr: string;
  rawWr: string;
  cliente: string;
  tracking: string;
  peso: number;
  tipoEmpaque: string;
  rackMiami: string;
  postal: string;
  fechaRegistro: string;
  horaRegistro: string;
  timestampCompleto: string;
  operador: string;
  fotoUrl: string | null;
  fotos?: string[];
  ticketUrl: string | null;
  estado: string;
  source?: string;
}

export type MiamiPhotoFilter = 'ALL' | 'WITH' | 'WITHOUT';
export type MiamiSortKey =
  | 'fecha_desc'
  | 'fecha_asc'
  | 'peso_desc'
  | 'peso_asc'
  | 'wr_asc'
  | 'cliente_asc';

export interface MiamiFilters {
  search: string;
  consignatario: string;
  empaque: string;
  rack: string;
  estado: string;
  foto: MiamiPhotoFilter;
  pesoMin: string;
  pesoMax: string;
  sortBy: MiamiSortKey;
}

export const DEFAULT_MIAMI_FILTERS: MiamiFilters = {
  search: '',
  consignatario: 'TODOS',
  empaque: 'TODOS',
  rack: 'TODOS',
  estado: 'TODOS',
  foto: 'ALL',
  pesoMin: '',
  pesoMax: '',
  sortBy: 'fecha_desc',
};

export interface MiamiGroupStat {
  name: string;
  count: number;
  pesoKg: number;
  pctCount: number;
  pctPeso: number;
}

export interface MiamiDayStat {
  date: string;
  count: number;
  pesoKg: number;
}

export interface MiamiHourStat {
  hour: number;
  label: string;
  count: number;
  pesoKg: number;
}

export interface MiamiAnalyticsSummary {
  totalPaquetes: number;
  totalPesoKg: number;
  pesoPromedioKg: number;
  pesoMaxKg: number;
  consignatariosUnicos: number;
  diasConActividad: number;
  conFotoCount: number;
  conTicketCount: number;
  pctConFoto: number;
  pctConTicket: number;
  primeraHora: string | null;
  ultimaHora: string | null;
  porDia: MiamiDayStat[];
  porConsignatario: MiamiGroupStat[];
  porEmpaque: MiamiGroupStat[];
  porRack: MiamiGroupStat[];
  porEstado: MiamiGroupStat[];
  porRangoPeso: MiamiGroupStat[];
  porHora: MiamiHourStat[];
}

const WEIGHT_BUCKETS = [
  { label: '< 1 kg', min: 0, max: 1 },
  { label: '1 – 3 kg', min: 1, max: 3 },
  { label: '3 – 5 kg', min: 3, max: 5 },
  { label: '5 – 10 kg', min: 5, max: 10 },
  { label: '> 10 kg', min: 10, max: Infinity },
];

export function hasPackagePhoto(pkg: MiamiPackage): boolean {
  if (Array.isArray(pkg.fotos) && pkg.fotos.length > 0) return true;
  return Boolean(pkg.fotoUrl && pkg.fotoUrl.trim().length > 0);
}

export function round2(val: number): number {
  return Math.round((Number.isFinite(val) ? val : 0) * 100) / 100;
}

/**
 * Calcula [startDate, endDate] (YYYY-MM-DD) para un mes calendario dado (YYYY-MM).
 * Si maxEndYmd se provee y el mes aún no termina, acota endDate a maxEndYmd.
 */
export function getMonthDateRange(
  yearMonth: string,
  maxEndYmd?: string
): { startDate: string; endDate: string } | null {
  const m = /^(\d{4})-(\d{2})$/.exec((yearMonth || '').trim());
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  if (month < 1 || month > 12 || year < 2000 || year > 2100) return null;
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const startDate = `${m[1]}-${m[2]}-01`;
  let endDate = `${m[1]}-${m[2]}-${String(lastDay).padStart(2, '0')}`;
  if (maxEndYmd && maxEndYmd >= startDate && maxEndYmd < endDate) {
    endDate = maxEndYmd;
  }
  return { startDate, endDate };
}

export function getPreviousYearMonth(baseYmd: string): string {
  const m = /^(\d{4})-(\d{2})/.exec((baseYmd || '').trim());
  if (!m) return '';
  let year = Number(m[1]);
  let month = Number(m[2]) - 1;
  if (month < 1) {
    month = 12;
    year -= 1;
  }
  return `${year}-${String(month).padStart(2, '0')}`;
}

function finalizeGroups(
  map: Map<string, { count: number; pesoKg: number }>,
  totalPaquetes: number,
  totalPesoKg: number,
  sort = true
): MiamiGroupStat[] {
  const arr = Array.from(map.entries()).map(([name, s]) => ({
    name,
    count: s.count,
    pesoKg: round2(s.pesoKg),
    pctCount: totalPaquetes > 0 ? round2((s.count / totalPaquetes) * 100) : 0,
    pctPeso: totalPesoKg > 0 ? round2((s.pesoKg / totalPesoKg) * 100) : 0,
  }));
  if (sort) {
    arr.sort((a, b) => b.count - a.count || b.pesoKg - a.pesoKg || a.name.localeCompare(b.name));
  }
  return arr;
}

export function computeMiamiAnalytics(packages: MiamiPackage[]): MiamiAnalyticsSummary {
  const totalPaquetes = packages.length;
  let totalPesoKg = 0;
  let pesoMaxKg = 0;
  let conFotoCount = 0;
  let conTicketCount = 0;
  let primeraHora: string | null = null;
  let ultimaHora: string | null = null;

  const dayMap = new Map<string, { count: number; pesoKg: number }>();
  const consigneeMap = new Map<string, { count: number; pesoKg: number }>();
  const packMap = new Map<string, { count: number; pesoKg: number }>();
  const rackMap = new Map<string, { count: number; pesoKg: number }>();
  const statusMap = new Map<string, { count: number; pesoKg: number }>();
  const bucketMap = new Map<string, { count: number; pesoKg: number }>();
  const hourBuckets = Array.from({ length: 24 }, (_, h) => ({
    hour: h,
    label: `${String(h).padStart(2, '0')}h`,
    count: 0,
    pesoKg: 0,
  }));

  for (const b of WEIGHT_BUCKETS) {
    bucketMap.set(b.label, { count: 0, pesoKg: 0 });
  }

  for (const pkg of packages) {
    const peso = Number.isFinite(pkg.peso) && pkg.peso > 0 ? pkg.peso : 0;
    totalPesoKg += peso;
    if (peso > pesoMaxKg) pesoMaxKg = peso;
    if (hasPackagePhoto(pkg)) conFotoCount++;
    if (pkg.ticketUrl) conTicketCount++;

    if (pkg.horaRegistro) {
      if (!primeraHora || pkg.horaRegistro < primeraHora) primeraHora = pkg.horaRegistro;
      if (!ultimaHora || pkg.horaRegistro > ultimaHora) ultimaHora = pkg.horaRegistro;
      const hourMatch = /^(\d{1,2}):/.exec(pkg.horaRegistro);
      if (hourMatch) {
        const hh = Number(hourMatch[1]);
        if (hh >= 0 && hh <= 23) {
          hourBuckets[hh].count += 1;
          hourBuckets[hh].pesoKg += peso;
        }
      }
    }

    const dayKey = pkg.fechaRegistro || 'Sin fecha';
    const dEntry = dayMap.get(dayKey) || { count: 0, pesoKg: 0 };
    dEntry.count += 1;
    dEntry.pesoKg += peso;
    dayMap.set(dayKey, dEntry);

    const cliKey = (pkg.cliente || 'SIN NOMBRE').trim().toUpperCase();
    const cEntry = consigneeMap.get(cliKey) || { count: 0, pesoKg: 0 };
    cEntry.count += 1;
    cEntry.pesoKg += peso;
    consigneeMap.set(cliKey, cEntry);

    const packKey = (pkg.tipoEmpaque || 'CAJA').trim().toUpperCase();
    const pEntry = packMap.get(packKey) || { count: 0, pesoKg: 0 };
    pEntry.count += 1;
    pEntry.pesoKg += peso;
    packMap.set(packKey, pEntry);

    const rackKey = (pkg.rackMiami || 'S/U').trim().toUpperCase();
    const rEntry = rackMap.get(rackKey) || { count: 0, pesoKg: 0 };
    rEntry.count += 1;
    rEntry.pesoKg += peso;
    rackMap.set(rackKey, rEntry);

    const statusKey = (pkg.estado || 'RECIBIDO').trim().toUpperCase();
    const sEntry = statusMap.get(statusKey) || { count: 0, pesoKg: 0 };
    sEntry.count += 1;
    sEntry.pesoKg += peso;
    statusMap.set(statusKey, sEntry);

    const matchedBucket = WEIGHT_BUCKETS.find((b) => peso >= b.min && peso < b.max) || WEIGHT_BUCKETS[0];
    const bEntry = bucketMap.get(matchedBucket.label)!;
    bEntry.count += 1;
    bEntry.pesoKg += peso;
  }

  const totalPesoRounded = round2(totalPesoKg);
  const porDia: MiamiDayStat[] = Array.from(dayMap.entries())
    .map(([date, s]) => ({ date, count: s.count, pesoKg: round2(s.pesoKg) }))
    .sort((a, b) => a.date.localeCompare(b.date));

  return {
    totalPaquetes,
    totalPesoKg: totalPesoRounded,
    pesoPromedioKg: totalPaquetes > 0 ? round2(totalPesoRounded / totalPaquetes) : 0,
    pesoMaxKg: round2(pesoMaxKg),
    consignatariosUnicos: consigneeMap.size,
    diasConActividad: porDia.filter((d) => d.date !== 'Sin fecha').length,
    conFotoCount,
    conTicketCount,
    pctConFoto: totalPaquetes > 0 ? round2((conFotoCount / totalPaquetes) * 100) : 0,
    pctConTicket: totalPaquetes > 0 ? round2((conTicketCount / totalPaquetes) * 100) : 0,
    primeraHora,
    ultimaHora,
    porDia,
    porConsignatario: finalizeGroups(consigneeMap, totalPaquetes, totalPesoRounded),
    porEmpaque: finalizeGroups(packMap, totalPaquetes, totalPesoRounded),
    porRack: finalizeGroups(rackMap, totalPaquetes, totalPesoRounded),
    porEstado: finalizeGroups(statusMap, totalPaquetes, totalPesoRounded),
    porRangoPeso: finalizeGroups(bucketMap, totalPaquetes, totalPesoRounded, false),
    porHora: hourBuckets.map((h) => ({ ...h, pesoKg: round2(h.pesoKg) })),
  };
}

export function applyMiamiFilters(
  packages: MiamiPackage[],
  filters: MiamiFilters
): MiamiPackage[] {
  const term = filters.search.trim().toLowerCase();
  const minW = filters.pesoMin.trim() === '' ? null : Number(filters.pesoMin.replace(',', '.'));
  const maxW = filters.pesoMax.trim() === '' ? null : Number(filters.pesoMax.replace(',', '.'));

  const filtered = packages.filter((p) => {
    if (filters.consignatario !== 'TODOS' && (p.cliente || '').trim().toUpperCase() !== filters.consignatario) {
      return false;
    }
    if (filters.empaque !== 'TODOS' && (p.tipoEmpaque || '').trim().toUpperCase() !== filters.empaque) {
      return false;
    }
    if (filters.rack !== 'TODOS' && (p.rackMiami || 'S/U').trim().toUpperCase() !== filters.rack) {
      return false;
    }
    if (filters.estado !== 'TODOS' && (p.estado || 'RECIBIDO').trim().toUpperCase() !== filters.estado) {
      return false;
    }
    if (filters.foto === 'WITH' && !hasPackagePhoto(p)) return false;
    if (filters.foto === 'WITHOUT' && hasPackagePhoto(p)) return false;
    if (minW !== null && Number.isFinite(minW) && p.peso < minW) return false;
    if (maxW !== null && Number.isFinite(maxW) && p.peso > maxW) return false;

    if (term) {
      return (
        (p.wr || '').toLowerCase().includes(term) ||
        (p.cliente || '').toLowerCase().includes(term) ||
        (p.tracking || '').toLowerCase().includes(term) ||
        (p.rackMiami || '').toLowerCase().includes(term) ||
        (p.tipoEmpaque || '').toLowerCase().includes(term) ||
        (p.fechaRegistro || '').toLowerCase().includes(term)
      );
    }
    return true;
  });

  const sorted = [...filtered];
  sorted.sort((a, b) => {
    switch (filters.sortBy) {
      case 'fecha_asc':
        return (a.timestampCompleto || a.fechaRegistro).localeCompare(b.timestampCompleto || b.fechaRegistro);
      case 'peso_desc':
        return b.peso - a.peso;
      case 'peso_asc':
        return a.peso - b.peso;
      case 'wr_asc':
        return a.wr.localeCompare(b.wr);
      case 'cliente_asc':
        return a.cliente.localeCompare(b.cliente);
      case 'fecha_desc':
      default:
        return (b.timestampCompleto || b.fechaRegistro).localeCompare(a.timestampCompleto || a.fechaRegistro);
    }
  });
  return sorted;
}

export function exportMiamiMultiSheetExcel(
  packages: MiamiPackage[],
  summary: MiamiAnalyticsSummary,
  startDate: string,
  endDate: string
): void {
  const wb = XLSX.utils.book_new();

  // Hoja 1: Paquetes filtrados
  const pkgRows = packages.map((p, idx) => ({
    '#': idx + 1,
    'Fecha': p.fechaRegistro,
    'Hora Miami': p.horaRegistro,
    'Guía WR': p.wr,
    'Consignatario': p.cliente,
    'Tracking USA': p.tracking,
    'Peso (kg)': p.peso,
    'Tipo Empaque': p.tipoEmpaque,
    'Rack Miami': p.rackMiami,
    'Estado TIB': p.estado,
    'Foto': p.fotoUrl || 'Sin foto',
    'Ticket': p.ticketUrl || 'Sin ticket',
  }));
  const wsPkgs = XLSX.utils.json_to_sheet(pkgRows);
  XLSX.utils.book_append_sheet(wb, wsPkgs, 'Paquetes');

  // Hoja 2: Resumen por día
  const dayRows = summary.porDia.map((d) => ({
    'Fecha': d.date,
    'Paquetes': d.count,
    'Peso Total (kg)': d.pesoKg,
    'Promedio (kg/bulto)': d.count > 0 ? round2(d.pesoKg / d.count) : 0,
  }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(dayRows), 'Por Dia');

  // Hoja 3: Consignatarios
  const cliRows = summary.porConsignatario.map((c, idx) => ({
    '#': idx + 1,
    'Consignatario': c.name,
    'Paquetes': c.count,
    '% Paquetes': c.pctCount,
    'Peso (kg)': c.pesoKg,
    '% Peso': c.pctPeso,
  }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(cliRows), 'Consignatarios');

  // Hoja 4: Empaques y Racks
  const metaRows = [
    { Categoria: 'EMPAQUE', Nombre: '---', Paquetes: 0, 'Peso (kg)': 0, '% Paquetes': 0 },
    ...summary.porEmpaque.map((e) => ({
      Categoria: 'EMPAQUE',
      Nombre: e.name,
      Paquetes: e.count,
      'Peso (kg)': e.pesoKg,
      '% Paquetes': e.pctCount,
    })),
    ...summary.porRack.map((r) => ({
      Categoria: 'RACK',
      Nombre: r.name,
      Paquetes: r.count,
      'Peso (kg)': r.pesoKg,
      '% Paquetes': r.pctCount,
    })),
    ...summary.porRangoPeso.map((b) => ({
      Categoria: 'RANGO PESO',
      Nombre: b.name,
      Paquetes: b.count,
      'Peso (kg)': b.pesoKg,
      '% Paquetes': b.pctCount,
    })),
  ].filter((r) => r.Nombre !== '---');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(metaRows), 'Estadisticas');

  const suffix = startDate === endDate ? startDate : `${startDate}_al_${endDate}`;
  XLSX.writeFile(wb, `Control_Miami_AMEX_${suffix}.xlsx`);
}
