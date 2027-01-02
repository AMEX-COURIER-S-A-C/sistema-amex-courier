import { describe, it, expect } from 'vitest';
import { Paquete } from '@/types';
import {
  buildLocationReportFilename,
  buildLocationReportPdfDocument,
  buildLocationReportSummary,
  downloadLocationReportPdf,
} from '@/features/inventory/utils/locationReportPdf';

function makePkg(overrides: Partial<Paquete>): Paquete {
  return {
    id: overrides.id || 'p-1',
    numeroReciboBodega: overrides.numeroReciboBodega || 'WR000514023',
    tracking: overrides.tracking || '9218490278389977190876',
    tipoEmpaque: overrides.tipoEmpaque || 'BOLSA',
    nombreConsignatario: overrides.nombreConsignatario || 'AMEX FABIAN COAQUIRA',
    descripcion: overrides.descripcion || '',
    pesoKg: overrides.pesoKg ?? 0.36,
    ubicacionActual: overrides.ubicacionActual || 'AmexLince',
    anaquel: overrides.anaquel || 'DSP-Z2',
    piso: overrides.piso || '',
    posicionEstante: overrides.posicionEstante || 'DSP-Z2',
    estadoTib: overrides.estadoTib || 'EnAlmacen',
    estadoAmex: overrides.estadoAmex || 'en_almacen',
    creadoEn: overrides.creadoEn || '2026-12-31T19:51:18Z',
  };
}

describe('locationReportPdf utility', () => {
  it('agrupa bultos por ubicación con almacén primero, en ruta después y entregados al final', () => {
    const list: Paquete[] = [
      makePkg({ id: '1', estadoAmex: 'entregado', ubicacionActual: 'Entregado', posicionEstante: 'DSP-Z2', pesoKg: 1.5, numeroReciboBodega: 'WR000500001' }),
      makePkg({ id: '2', estadoAmex: 'en_almacen', posicionEstante: 'DSP-Z2', pesoKg: 2.0, numeroReciboBodega: 'WR000500010' }),
      makePkg({ id: '3', estadoAmex: 'en_ruta', ubicacionActual: 'AmexLince', posicionEstante: 'OFI', pesoKg: 3.0, numeroReciboBodega: 'WR000500005' }),
      makePkg({ id: '4', estadoAmex: 'en_almacen', posicionEstante: 'A1-P2', pesoKg: 0.5, numeroReciboBodega: 'WR000500003' }),
      makePkg({ id: '5', estadoAmex: 'en_almacen', posicionEstante: 'A1-P2', pesoKg: 1.0, numeroReciboBodega: 'WR000500002' }),
    ];

    const summary = buildLocationReportSummary(list);
    expect(summary.totalPackages).toBe(5);
    expect(summary.inWarehouseCount).toBe(3);
    expect(summary.inTransitCount).toBe(1);
    expect(summary.deliveredCount).toBe(1);
    expect(summary.totalWeightKg).toBe(8);
    expect(summary.singleClientName).toBe('AMEX FABIAN COAQUIRA');
    expect(summary.groups.map((g) => g.label)).toEqual(['A1-P2', 'DSP-Z2', 'EN RUTA', 'ENTREGADO']);
    expect(summary.groups[0].packages.map((p) => p.numeroReciboBodega)).toEqual(['WR000500002', 'WR000500003']);
    expect(summary.groups[0].totalWeightKg).toBe(1.5);
  });

  it('genera nombre de archivo inteligente para un solo cliente o múltiples clientes por alcance', () => {
    const fixedDate = new Date('2027-01-02T18:00:00Z'); // 2027-01-02 Lima

    const singleSummary = buildLocationReportSummary([
      makePkg({ id: '1', nombreConsignatario: 'AMEX FABIÁN COAQUIRA' }),
      makePkg({ id: '2', nombreConsignatario: 'amex  fabián   coaquira' }),
    ]);
    expect(buildLocationReportFilename(singleSummary, 'filtered', fixedDate)).toBe(
      'Reporte_Ubicacion_AMEX_FABIAN_COAQUIRA_2b_2027-01-02.pdf'
    );

    const multiSummary = buildLocationReportSummary([
      makePkg({ id: '1', nombreConsignatario: 'CLIENTE UNO' }),
      makePkg({ id: '2', nombreConsignatario: 'CLIENTE DOS' }),
    ]);
    expect(buildLocationReportFilename(multiSummary, 'selected', fixedDate)).toBe(
      'Reporte_Ubicacion_Seleccion_2b_2027-01-02.pdf'
    );
    expect(buildLocationReportFilename(multiSummary, 'filtered', fixedDate)).toBe(
      'Reporte_Ubicacion_Vista_2b_2027-01-02.pdf'
    );
    expect(buildLocationReportFilename(multiSummary, 'all', fixedDate)).toBe(
      'Reporte_Ubicacion_Todo_2b_2027-01-02.pdf'
    );
  });

  it('genera PDF A4 Vertical paginado sin límite de 100 filas', () => {
    const zones = ['A1-P1', 'A1-P2', 'A2-P1', 'DSP-Z1', 'DSP-Z2', 'CS', 'OFI'];
    const list: Paquete[] = Array.from({ length: 135 }, (_, i) =>
      makePkg({
        id: `p-${i + 1}`,
        numeroReciboBodega: `WR00051${String(1000 + i)}`,
        nombreConsignatario: i < 10 ? 'AMEX FABIAN COAQUIRA' : `CLIENTE PRUEBA ${i + 1}`,
        posicionEstante: zones[i % zones.length],
        estadoAmex: i % 5 === 0 ? 'entregado' : 'en_almacen',
        ubicacionActual: i % 5 === 0 ? 'Entregado' : 'AmexLince',
        pesoKg: 1.25,
      })
    );

    const result = buildLocationReportPdfDocument(list, {
      scope: 'filtered',
      emittedAt: new Date('2027-01-02T18:00:00Z'),
    });

    expect(result.summary.totalPackages).toBe(135);
    expect(result.totalPages).toBeGreaterThanOrEqual(3);
    expect(result.doc.internal.pageSize.getWidth()).toBeCloseTo(210, 0);
    expect(result.doc.internal.pageSize.getHeight()).toBeCloseTo(297, 0);
    expect(result.filename).toBe('Reporte_Ubicacion_Vista_135b_2027-01-02.pdf');
  });

  it('retorna error controlado cuando la lista está vacía', async () => {
    const res = await downloadLocationReportPdf([]);
    expect(res.success).toBe(false);
    expect(res.count).toBe(0);
    expect(res.pages).toBe(0);
    expect(res.error).toContain('No hay paquetes');
  });
});
