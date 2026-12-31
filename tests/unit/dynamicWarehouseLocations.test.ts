import { describe, expect, it } from 'vitest';
import type { Cliente, EstanteriaPosicion, Paquete } from '@/types';
import {
  buildWarehouseLocationCatalog,
  formatWarehouseLocationLabel,
  isLevelLessLocation,
  isLevelLessPisoValue,
  parseWarehouseLocation,
  resolveLocationWithCatalog,
  sanitizeLocationCode,
} from '@/lib/validations/locations';
import {
  classifyShelfGroup,
  formatShelfLabel,
  formatShelfShortLabel,
  getPackageShelfKey,
  sortShelfKeys,
} from '@/features/inventory/utils/shelfFilter';
import { computeDashboardMetrics } from '@/features/dashboard/hooks/useDashboardMetrics';
import { getZoneFilterOptions } from '@/features/inventory/utils/physicalInventoryPdf';

const SAMPLE_POSITIONS: EstanteriaPosicion[] = [
  {
    id: 'pos-a1-p1',
    almacenId: '',
    codigoEstante: 'A1',
    nivelPiso: 'P1',
    codigoPosicion: 'A1-P1',
    zonaTipo: 'ALMACENAJE',
    descripcion: 'Anaquel A1 - Piso 1',
    creadoEn: '2026-12-30T00:00:00Z',
  },
  {
    id: 'pos-a3-p5',
    almacenId: '',
    codigoEstante: 'A3',
    nivelPiso: 'P5',
    codigoPosicion: 'A3-P5',
    zonaTipo: 'ALMACENAJE',
    descripcion: 'Anaquel A3 - Piso 5',
    creadoEn: '2026-12-30T00:00:00Z',
  },
  {
    id: 'pos-b1-p1',
    almacenId: '',
    codigoEstante: 'B1',
    nivelPiso: 'P1',
    codigoPosicion: 'B1-P1',
    zonaTipo: 'ALMACENAJE',
    descripcion: 'Anaquel B1 - Piso 1',
    creadoEn: '2026-12-30T00:00:00Z',
  },
  {
    id: 'pos-b1-p2',
    almacenId: '',
    codigoEstante: 'B1',
    nivelPiso: 'P2',
    codigoPosicion: 'B1-P2',
    zonaTipo: 'ALMACENAJE',
    descripcion: 'Anaquel B1 - Piso 2',
    creadoEn: '2026-12-30T00:00:00Z',
  },
  {
    id: 'pos-ofi',
    almacenId: '',
    codigoEstante: 'OFI',
    nivelPiso: 'N/A',
    codigoPosicion: 'OFI',
    zonaTipo: 'RECEPCION',
    descripcion: 'Oficina Central',
    creadoEn: '2026-12-30T00:00:00Z',
  },
  {
    id: 'pos-dsp-z1',
    almacenId: '',
    codigoEstante: 'DSP-Z1',
    nivelPiso: 'N/A',
    codigoPosicion: 'DSP-Z1',
    zonaTipo: 'DESPACHO',
    descripcion: 'Despacho Zona 1',
    creadoEn: '2026-12-30T00:00:00Z',
  },
  {
    id: 'pos-pas-z3',
    almacenId: '',
    codigoEstante: 'PAS-Z3',
    nivelPiso: 'N/A',
    codigoPosicion: 'PAS-Z3',
    zonaTipo: 'PASADIZO',
    descripcion: 'Pasadizo Zona 3 (Nuevo)',
    creadoEn: '2026-12-30T00:00:00Z',
  },
  {
    id: 'pos-bodega-2',
    almacenId: '',
    codigoEstante: 'BODEGA-2',
    nivelPiso: 'N/A',
    codigoPosicion: 'BODEGA-2',
    zonaTipo: 'ALMACENAJE',
    descripcion: 'Bodega Segundo Piso',
    creadoEn: '2026-12-30T00:00:00Z',
  },
];

function makePkg(overrides: Partial<Paquete>): Paquete {
  return {
    id: overrides.id ?? 'pkg-dyn-1',
    numeroReciboBodega: overrides.numeroReciboBodega ?? 'WR000900001',
    tracking: overrides.tracking ?? 'TRK-DYN-1',
    tipoEmpaque: overrides.tipoEmpaque ?? 'CAJA',
    numeroFactura: '',
    nombreConsignatario: overrides.nombreConsignatario ?? 'CLIENTE TEST',
    descripcion: overrides.descripcion ?? 'Carga',
    pesoKg: overrides.pesoKg ?? 3.0,
    ubicacionActual: overrides.ubicacionActual ?? 'AmexLince',
    anaquel: overrides.anaquel ?? 'OFI',
    piso: overrides.piso ?? '',
    posicionEstante: overrides.posicionEstante ?? 'OFI',
    estadoTib: overrides.estadoTib ?? 'Enviado',
    estadoEntrega: overrides.estadoEntrega ?? 'Enviado',
    estadoAmex: overrides.estadoAmex ?? 'en_almacen',
    usuarioEmail: 'ops@amex.pe',
    creadoEn: overrides.creadoEn ?? '2026-12-30T10:00:00.000Z',
    actualizadoEn: overrides.actualizadoEn ?? '2026-12-30T10:00:00.000Z',
  };
}

describe('Catálogo Dinámico de Ubicaciones WMS (SSOT)', () => {
  it('sanitiza códigos y detecta zonas sin piso correctamente', () => {
    expect(sanitizeLocationCode('  bodega   2  ')).toBe('BODEGA-2');
    expect(sanitizeLocationCode('--pas--z3--')).toBe('PAS-Z3');
    expect(isLevelLessPisoValue('N/A')).toBe(true);
    expect(isLevelLessPisoValue('')).toBe(true);
    expect(isLevelLessPisoValue('P1')).toBe(false);
  });

  it('valida zonas nuevas, anaqueles con piso > P4 y rechaza ubicaciones no registradas', () => {
    const catalog = buildWarehouseLocationCatalog(SAMPLE_POSITIONS);

    // Zona directa nueva PAS-Z3
    const pasZ3 = resolveLocationWithCatalog('pas-z3', catalog);
    expect(pasZ3.isValid).toBe(true);
    expect(pasZ3.isLevelLess).toBe(true);
    expect(pasZ3.anaquel).toBe('PAS-Z3');
    expect(pasZ3.piso).toBeNull();
    expect(pasZ3.posicionEstante).toBe('PAS-Z3');

    // Quita sufijo accidental -P1 en zona directa catalogada
    const bodega2WithSuffix = resolveLocationWithCatalog('BODEGA-2-P1', catalog);
    expect(bodega2WithSuffix.isValid).toBe(true);
    expect(bodega2WithSuffix.isLevelLess).toBe(true);
    expect(bodega2WithSuffix.posicionEstante).toBe('BODEGA-2');
    expect(bodega2WithSuffix.piso).toBeNull();

    // Piso superior P5 en anaquel dinámico A3
    const rackP5 = resolveLocationWithCatalog('a3-p5', catalog);
    expect(rackP5.isValid).toBe(true);
    expect(rackP5.isLevelLess).toBe(false);
    expect(rackP5.anaquel).toBe('A3');
    expect(rackP5.piso).toBe('P5');

    // Alias históricos preservados cuando OFI/DSP-Z1 existen en catálogo
    expect(resolveLocationWithCatalog('REC', catalog).posicionEstante).toBe('OFI');
    expect(resolveLocationWithCatalog('REC', catalog).isValid).toBe(true);
    expect(resolveLocationWithCatalog('DESPACHO', catalog).posicionEstante).toBe('DSP-Z1');
    expect(resolveLocationWithCatalog('DESPACHO', catalog).isValid).toBe(true);

    // Typo / zona inexistente rechazada estrictamente
    const invalid = resolveLocationWithCatalog('PAS-Z9', catalog);
    expect(invalid.isValid).toBe(false);
    expect(isLevelLessLocation('BODEGA-2', catalog)).toBe(true);
    expect(isLevelLessLocation('A3-P5', catalog)).toBe(false);
    expect(parseWarehouseLocation('BODEGA-2', catalog).piso).toBeNull();
  });

  it('clasifica, ordena y etiqueta anaqueles y zonas nuevas usando el catálogo', () => {
    const catalog = buildWarehouseLocationCatalog(SAMPLE_POSITIONS);

    expect(classifyShelfGroup('B1', catalog)).toBe('anaqueles');
    expect(classifyShelfGroup('A3', catalog)).toBe('anaqueles');
    expect(classifyShelfGroup('PAS-Z3', catalog)).toBe('zonas');
    expect(classifyShelfGroup('BODEGA-2', catalog)).toBe('zonas');

    expect(sortShelfKeys(['BODEGA-2', 'B1', 'OFI', 'A3', 'PAS-Z3'], catalog)).toEqual([
      'A3',
      'B1',
      'BODEGA-2',
      'OFI',
      'PAS-Z3',
    ]);

    expect(formatWarehouseLocationLabel('PAS-Z3', catalog, SAMPLE_POSITIONS)).toBe(
      'Pasadizo Zona 3 (Nuevo) (PAS-Z3)'
    );
    expect(formatShelfLabel('BODEGA-2', catalog, SAMPLE_POSITIONS)).toBe(
      'Bodega Segundo Piso (BODEGA-2)'
    );
    expect(formatShelfShortLabel('B1', catalog)).toBe('Anaquel B1');
    expect(formatShelfShortLabel('PAS-Z3', catalog)).toBe('PAS-Z3');
    expect(getPackageShelfKey({ anaquel: 'BODEGA-2', piso: '', posicionEstante: 'BODEGA-2' }, catalog)).toBe(
      'BODEGA-2'
    );
  });

  it('incluye zonas y anaqueles dinámicos en Dashboard metrics y PDF sin código hardcodeado', () => {
    const paquetes: Paquete[] = [
      makePkg({ id: '1', anaquel: 'PAS-Z3', posicionEstante: 'PAS-Z3', pesoKg: 5.5 }),
      makePkg({ id: '2', anaquel: 'BODEGA-2', posicionEstante: 'BODEGA-2', pesoKg: 10.0 }),
      makePkg({ id: '3', anaquel: 'B1', piso: 'P1', posicionEstante: 'B1-P1', pesoKg: 2.0 }),
      makePkg({ id: '4', anaquel: 'B1', piso: 'P2', posicionEstante: 'B1-P2', pesoKg: 3.0 }),
    ];
    const clientes: Cliente[] = [];

    const metrics = computeDashboardMetrics(
      paquetes,
      clientes,
      'ALL',
      new Date('2026-12-30T15:00:00Z'),
      SAMPLE_POSITIONS
    );

    const pasZ3Stat = metrics.shelfStats.find(s => s.code === 'PAS-Z3');
    const bodegaStat = metrics.shelfStats.find(s => s.code === 'BODEGA-2');
    const b1Stat = metrics.shelfStats.find(s => s.code === 'B1');

    expect(pasZ3Stat?.count).toBe(1);
    expect(pasZ3Stat?.weightKg).toBe(5.5);
    expect(bodegaStat?.count).toBe(1);
    expect(bodegaStat?.weightKg).toBe(10.0);
    expect(b1Stat?.count).toBe(2);
    expect(b1Stat?.weightKg).toBe(5.0);

    // PDF agrupa dinámicamente Anaquel B1 (todos los pisos) sin limitarse a A1/A2
    const pdfZones = getZoneFilterOptions(paquetes).zones;
    expect(pdfZones.some(z => z.key === 'B1' && z.isRackSummary && z.count === 2)).toBe(true);
    expect(pdfZones.some(z => z.key === 'PAS-Z3' && z.count === 1)).toBe(true);
    expect(pdfZones.some(z => z.key === 'BODEGA-2' && z.count === 1)).toBe(true);
  });
});
