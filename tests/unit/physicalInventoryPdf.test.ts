import { describe, it, expect } from 'vitest';
import { Paquete } from '@/types';
import {
  buildPhysicalInventoryPdfDocument,
  filterActiveInWarehousePackages,
  filterGroupsByZone,
  getZoneFilterOptions,
  groupActivePackagesByLocation,
  normalizeZoneFilters,
  splitWrForVisualEmphasis,
} from '@/features/inventory/utils/physicalInventoryPdf';

function makePkg(overrides: Partial<Paquete>): Paquete {
  return {
    id: overrides.id || 'p-1',
    numeroReciboBodega: overrides.numeroReciboBodega || 'WR000506346',
    tracking: overrides.tracking || '1Z123',
    tipoEmpaque: overrides.tipoEmpaque || 'CAJA',
    nombreConsignatario: overrides.nombreConsignatario || 'CLIENTE PRUEBA',
    descripcion: '',
    pesoKg: overrides.pesoKg ?? 2.5,
    ubicacionActual: overrides.ubicacionActual || 'AmexLince',
    anaquel: overrides.anaquel || 'DSP-Z1',
    piso: overrides.piso || '',
    posicionEstante: overrides.posicionEstante || 'DSP-Z1',
    estadoTib: 'EnAlmacen',
    estadoAmex: overrides.estadoAmex || 'en_almacen',
    creadoEn: '2026-12-01T15:00:00Z',
  };
}

describe('Módulo 3 (Inventario): PDF de Inventario Físico Manual', () => {
  it('filtra solo paquetes físicamente EN ALMACÉN excluyendo entregados y en ruta', () => {
    const list: Paquete[] = [
      makePkg({ id: '1', estadoAmex: 'en_almacen', ubicacionActual: 'AmexLince' }),
      makePkg({ id: '2', estadoAmex: 'entregado', ubicacionActual: 'Entregado' }),
      makePkg({ id: '3', estadoAmex: 'en_ruta', ubicacionActual: 'AmexLince' }),
      makePkg({ id: '4', estadoAmex: 'recibido', ubicacionActual: 'AmexLince' }),
    ];

    const filtered = filterActiveInWarehousePackages(list);
    expect(filtered.map((p) => p.id)).toEqual(['1', '4']);
  });

  it('separa prefijo tenue y dígitos finales en negrita para lectura rápida de WR', () => {
    expect(splitWrForVisualEmphasis('WR000499628')).toEqual({
      prefix: 'WR000',
      highlight: '499628',
    });
    expect(splitWrForVisualEmphasis('WR506346')).toEqual({
      prefix: 'WR',
      highlight: '506346',
    });
    expect(splitWrForVisualEmphasis('GUIA-99')).toEqual({
      prefix: '',
      highlight: 'GUIA-99',
    });
  });

  it('agrupa y ordena zonas operativas prioritarias primero y anaqueles en orden numérico', () => {
    const list: Paquete[] = [
      makePkg({ id: '1', posicionEstante: 'A2-P1', nombreConsignatario: 'ZETA', pesoKg: 1.5 }),
      makePkg({ id: '2', posicionEstante: 'DSP-Z2', nombreConsignatario: 'JANIRA', pesoKg: 7.4 }),
      makePkg({ id: '3', posicionEstante: 'DSP-Z1', nombreConsignatario: 'RICARDO', pesoKg: 0.6 }),
      makePkg({ id: '4', posicionEstante: 'A1-P2', nombreConsignatario: 'CARLOS', pesoKg: 3.0 }),
      makePkg({ id: '5', posicionEstante: 'DSP-Z2', nombreConsignatario: 'ANA', pesoKg: 2.6 }),
    ];

    const groups = groupActivePackagesByLocation(list);
    expect(groups.map((g) => g.location)).toEqual(['DSP-Z1', 'DSP-Z2', 'A1-P2', 'A2-P1']);
    expect(groups[1].packages.map((p) => p.nombreConsignatario)).toEqual(['ANA', 'JANIRA']);
    expect(groups[1].totalWeightKg).toBe(10);
  });

  it('genera opciones de filtro por zona incluyendo resumen de anaquel completo cuando hay 2+ pisos', () => {
    const list: Paquete[] = [
      makePkg({ id: '1', posicionEstante: 'DSP-Z1', pesoKg: 1.0 }),
      makePkg({ id: '2', posicionEstante: 'A1-P1', pesoKg: 2.0 }),
      makePkg({ id: '3', posicionEstante: 'A1-P2', pesoKg: 3.0 }),
      makePkg({ id: '4', posicionEstante: 'A2-P1', pesoKg: 4.0 }),
    ];

    const summary = getZoneFilterOptions(list);
    expect(summary.totalPackages).toBe(4);
    expect(summary.totalWeightKg).toBe(10);
    expect(summary.zones.map((z) => z.key)).toEqual(['DSP-Z1', 'A1', 'A1-P1', 'A1-P2', 'A2-P1']);
    expect(summary.zones[1]).toMatchObject({
      key: 'A1',
      count: 2,
      weightKg: 5,
      isRackSummary: true,
    });

    const groups = groupActivePackagesByLocation(list);
    expect(filterGroupsByZone(groups, 'A1').map((g) => g.location)).toEqual(['A1-P1', 'A1-P2']);
    expect(filterGroupsByZone(groups, 'DSP-Z1').map((g) => g.location)).toEqual(['DSP-Z1']);
  });

  it('genera un PDF compacto de 2 columnas que reduce drásticamente el número de hojas', () => {
    // Escenario real: 161 bultos repartidos en 10 zonas deben caber en <= 3 hojas (antes eran 6)
    const zoneNames = [
      'DSP-Z1',
      'DSP-Z2',
      'PAS-Z1',
      'PAS-Z2',
      'OFI',
      'A1-P1',
      'A1-P2',
      'A2-P1',
      'A2-P2',
      'A3-P1',
    ];
    const realistic: Paquete[] = Array.from({ length: 161 }, (_, i) =>
      makePkg({
        id: `p-${i + 1}`,
        numeroReciboBodega: `WR00050${String(1000 + i)}`,
        nombreConsignatario: i < 5 ? 'AMEX JANIRA AMEX' : `AMEX CLIENTE PRUEBA ${i + 1}`,
        posicionEstante: zoneNames[i % zoneNames.length],
        pesoKg: 2.55,
      })
    );

    const full = buildPhysicalInventoryPdfDocument(realistic, {
      emittedAt: new Date('2026-12-03T13:30:00Z'),
    });
    expect(full.filename).toBe('Inventario_Fisico_AMEX_2026-12-03.pdf');
    expect(full.totalPackages).toBe(161);
    expect(full.totalZones).toBe(10);
    expect(full.doc.getNumberOfPages()).toBeLessThanOrEqual(3);
    expect(full.doc.output('arraybuffer').byteLength).toBeGreaterThan(5000);

    const singleZone = buildPhysicalInventoryPdfDocument(realistic, {
      emittedAt: new Date('2026-12-03T13:30:00Z'),
      zoneFilter: 'DSP-Z1',
    });
    expect(singleZone.filename).toBe('Inventario_Fisico_AMEX_DSP-Z1_2026-12-03.pdf');
    expect(singleZone.totalPackages).toBe(17);
    expect(singleZone.totalZones).toBe(1);
    expect(singleZone.doc.getNumberOfPages()).toBe(1);
    expect(singleZone.doc.output('arraybuffer').byteLength).toBeGreaterThan(3000);
  });

  it('filtra múltiples ubicaciones/anaqueles sin duplicados y genera nombres de archivo adecuados', () => {
    expect(normalizeZoneFilters('a1-p1', ['A1-P1', 'dsp-z1', 'ALL'])).toEqual(['A1-P1', 'DSP-Z1']);

    const list: Paquete[] = [
      makePkg({ id: '1', posicionEstante: 'A1-P1', pesoKg: 1 }),
      makePkg({ id: '2', posicionEstante: 'A1-P2', pesoKg: 2 }),
      makePkg({ id: '3', posicionEstante: 'A2-P1', pesoKg: 3 }),
      makePkg({ id: '4', posicionEstante: 'DSP-Z1', pesoKg: 4 }),
      makePkg({ id: '5', posicionEstante: 'DSP-Z2', pesoKg: 5 }),
      makePkg({ id: '6', posicionEstante: 'CS', pesoKg: 6 }),
    ];

    const groups = groupActivePackagesByLocation(list);
    expect(filterGroupsByZone(groups, ['A1', 'A1-P1', 'DSP-Z2']).map((g) => g.location)).toEqual([
      'DSP-Z2',
      'A1-P1',
      'A1-P2',
    ]);

    const twoZones = buildPhysicalInventoryPdfDocument(list, {
      emittedAt: new Date('2027-01-02T18:00:00Z'),
      zoneFilters: ['A1-P1', 'DSP-Z1'],
    });
    expect(twoZones.filename).toBe('Inventario_Fisico_AMEX_A1-P1_DSP-Z1_2027-01-02.pdf');
    expect(twoZones.totalPackages).toBe(2);
    expect(twoZones.totalZones).toBe(2);

    const fourZones = buildPhysicalInventoryPdfDocument(list, {
      emittedAt: new Date('2027-01-02T18:00:00Z'),
      zoneFilters: ['A1-P1', 'A1-P2', 'DSP-Z1', 'CS'],
    });
    expect(fourZones.filename).toBe('Inventario_Fisico_AMEX_4zonas_2027-01-02.pdf');
    expect(fourZones.totalPackages).toBe(4);
    expect(fourZones.totalZones).toBe(4);
  });
});
