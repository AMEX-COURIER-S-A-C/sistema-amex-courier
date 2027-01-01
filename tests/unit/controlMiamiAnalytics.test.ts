import { describe, it, expect } from 'vitest';
import {
  applyMiamiFilters,
  computeMiamiAnalytics,
  DEFAULT_MIAMI_FILTERS,
  getMonthDateRange,
  getPreviousYearMonth,
  type MiamiPackage,
} from '@/features/control-miami/utils/miamiAnalytics';
import { hasModuleAccess } from '@/lib/navigation/registry';

const SAMPLE_PACKAGES: MiamiPackage[] = [
  {
    index: 1,
    id: '1',
    wr: 'WR000527801',
    rawWr: '527801',
    cliente: 'AMEX ALPHA',
    tracking: 'TRK001',
    peso: 0.8,
    tipoEmpaque: 'SOBRE',
    rackMiami: 'A1-01',
    postal: 'USPS',
    fechaRegistro: '2026-12-28',
    horaRegistro: '10:15:00',
    timestampCompleto: '2026-12-28 10:15:00',
    operador: '',
    fotoUrl: 'https://example.com/1.jpg',
    fotos: ['https://example.com/1.jpg'],
    ticketUrl: 'https://example.com/t1.pdf',
    estado: 'RECIBIDO',
  },
  {
    index: 2,
    id: '2',
    wr: 'WR000527802',
    rawWr: '527802',
    cliente: 'AMEX ALPHA',
    tracking: 'TRK002',
    peso: 3.5,
    tipoEmpaque: 'CAJA',
    rackMiami: 'A1-01',
    postal: 'UPS',
    fechaRegistro: '2026-12-29',
    horaRegistro: '14:30:00',
    timestampCompleto: '2026-12-29 14:30:00',
    operador: '',
    fotoUrl: null,
    fotos: [],
    ticketUrl: 'https://example.com/t2.pdf',
    estado: 'ENVIADO',
  },
  {
    index: 3,
    id: '3',
    wr: 'WR000527803',
    rawWr: '527803',
    cliente: 'AMEX BETA',
    tracking: 'TRK003',
    peso: 12.2,
    tipoEmpaque: 'CAJA',
    rackMiami: 'B2-04',
    postal: 'FEDEX',
    fechaRegistro: '2026-12-29',
    horaRegistro: '19:45:00',
    timestampCompleto: '2026-12-29 19:45:00',
    operador: '',
    fotoUrl: 'https://example.com/3.jpg',
    fotos: ['https://example.com/3.jpg'],
    ticketUrl: null,
    estado: 'ENTREGADO',
  },
];

describe('Módulo 20 — Control Miami (Analítica, Filtros y Permisos)', () => {
  it('calcula métricas globales, por día, consignatario, empaque, peso, rack y hora', () => {
    const summary = computeMiamiAnalytics(SAMPLE_PACKAGES);
    expect(summary.totalPaquetes).toBe(3);
    expect(summary.totalPesoKg).toBe(16.5);
    expect(summary.pesoPromedioKg).toBe(5.5);
    expect(summary.pesoMaxKg).toBe(12.2);
    expect(summary.consignatariosUnicos).toBe(2);
    expect(summary.diasConActividad).toBe(2);
    expect(summary.conFotoCount).toBe(2);
    expect(summary.conTicketCount).toBe(2);
    expect(summary.primeraHora).toBe('10:15:00');
    expect(summary.ultimaHora).toBe('19:45:00');
    expect(summary.porDia.map((d) => d.date)).toEqual(['2026-12-28', '2026-12-29']);
    expect(summary.porConsignatario[0].name).toBe('AMEX ALPHA');
    expect(summary.porConsignatario[0].count).toBe(2);
    expect(summary.porEmpaque[0].name).toBe('CAJA');
    expect(summary.porEmpaque[0].count).toBe(2);
    expect(summary.porRack[0].name).toBe('A1-01');
    expect(summary.porHora[10].count).toBe(1);
    expect(summary.porHora[14].count).toBe(1);
    expect(summary.porHora[19].count).toBe(1);
    expect(summary.porRangoPeso.find((b) => b.name === '< 1 kg')?.count).toBe(1);
    expect(summary.porRangoPeso.find((b) => b.name === '3 – 5 kg')?.count).toBe(1);
    expect(summary.porRangoPeso.find((b) => b.name === '> 10 kg')?.count).toBe(1);
  });

  it('filtra por consignatario, empaque, foto, rango de peso y ordena correctamente', () => {
    const byPhoto = applyMiamiFilters(SAMPLE_PACKAGES, { ...DEFAULT_MIAMI_FILTERS, foto: 'WITHOUT' });
    expect(byPhoto.map((p) => p.wr)).toEqual(['WR000527802']);

    const byWeight = applyMiamiFilters(SAMPLE_PACKAGES, {
      ...DEFAULT_MIAMI_FILTERS,
      pesoMin: '1',
      pesoMax: '10',
    });
    expect(byWeight.map((p) => p.wr)).toEqual(['WR000527802']);

    const byConsignee = applyMiamiFilters(SAMPLE_PACKAGES, {
      ...DEFAULT_MIAMI_FILTERS,
      consignatario: 'AMEX ALPHA',
      sortBy: 'peso_desc',
    });
    expect(byConsignee.map((p) => p.wr)).toEqual(['WR000527802', 'WR000527801']);
  });

  it('calcula rangos mensuales completos y acota el mes actual', () => {
    expect(getMonthDateRange('2026-11', '2027-01-01')).toEqual({
      startDate: '2026-11-01',
      endDate: '2026-11-30',
    });
    expect(getMonthDateRange('2026-02', '2027-01-01')).toEqual({
      startDate: '2026-02-01',
      endDate: '2026-02-28',
    });
    expect(getMonthDateRange('2027-01', '2027-01-12')).toEqual({
      startDate: '2027-01-01',
      endDate: '2027-01-12',
    });
    expect(getPreviousYearMonth('2027-01-01')).toBe('2026-12');
    expect(getPreviousYearMonth('2026-11-15')).toBe('2026-10');
    expect(getMonthDateRange('invalid')).toBeNull();
  });

  it('restringe Control Miami a Admin y Gerencia por defecto, permitiendo acceso explícito', () => {
    expect(hasModuleAccess({ rol: 'ADMIN', permisos: {} }, 'control-miami')).toBe(true);
    expect(hasModuleAccess({ rol: 'GERENTE GENERAL', permisos: {} }, 'control-miami')).toBe(true);
    expect(hasModuleAccess({ rol: 'GERENTE_GENERAL', permisos: {} }, 'control-miami-analitica')).toBe(true);
    expect(
      hasModuleAccess({ rol: 'OPERADOR', permisos: { manifiestos_tib: true } }, 'control-miami')
    ).toBe(false);
    expect(
      hasModuleAccess({ rol: 'OPERADOR', permisos: { control_miami: true } }, 'control-miami')
    ).toBe(true);
    expect(
      hasModuleAccess({ rol: 'OPERADOR', permisos: { control_miami: { ver: true } } }, 'control-miami-analitica')
    ).toBe(true);
  });
});
