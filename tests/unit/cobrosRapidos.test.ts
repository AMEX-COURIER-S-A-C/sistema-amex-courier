import { describe, expect, it } from 'vitest';
import {
  applyClientTarifas,
  applyTarifaPerKg,
  buildQuickCobroHtmlTable,
  buildQuickCobroTsv,
  calculateQuickCobroTotals,
  parseQuickCobroWrs,
  sortAndGroupQuickCobroRows,
  type QuickCobroRow,
} from '@/features/cobros/utils/cobrosRapidosUtils';

function makeRow(overrides: Partial<QuickCobroRow>): QuickCobroRow {
  return {
    id: overrides.id ?? 'r-1',
    wr: overrides.wr ?? 'WR000500001',
    consignatario: overrides.consignatario ?? 'ANA PEREZ',
    consignatarioTib: overrides.consignatarioTib ?? overrides.consignatario ?? 'ANA PEREZ',
    cuentaPortal: overrides.cuentaPortal,
    peso: overrides.peso !== undefined ? overrides.peso : 2.5,
    precio: overrides.precio !== undefined ? overrides.precio : null,
    tracking: overrides.tracking ?? 'TRK123',
    tipo: overrides.tipo ?? 'CAJA',
    encontrado: overrides.encontrado !== undefined ? overrides.encontrado : true,
  };
}

describe('Módulo 4.3: Cobros Rápidos — Utilidades', () => {
  it('extrae, normaliza códigos cortos y deduplica WRs pegados desde Excel o texto libre', () => {
    const parsed = parseQuickCobroWrs(`
      WR000526902
      525090, 469622
      wr000526902
      465623   525090
    `);

    expect(parsed.wrs).toEqual([
      'WR000526902',
      'WR000525090',
      'WR000469622',
      'WR000465623',
    ]);
    expect(parsed.duplicatesRemoved).toBe(2);
    expect(parsed.normalizedCount).toBeGreaterThanOrEqual(3);
  });

  it('ordena y agrupa por Cuenta Portal cuando está activo sin fusionar filas WR', () => {
    const rows: QuickCobroRow[] = [
      makeRow({ id: '1', wr: 'WR0002', consignatarioTib: 'ZOE LIMA', cuentaPortal: 'TIENDA NORTE' }),
      makeRow({ id: '2', wr: 'WR0001', consignatarioTib: 'ANA PEREZ', cuentaPortal: 'TIENDA NORTE' }),
      makeRow({ id: '3', wr: 'WR0003', consignatarioTib: 'CARLOS RUIZ' }),
    ];

    const grouped = sortAndGroupQuickCobroRows(rows, true);
    expect(grouped).toHaveLength(3);
    expect(grouped[0].consignatario).toBe('CARLOS RUIZ');
    expect(grouped[1].consignatario).toBe('TIENDA NORTE');
    expect(grouped[1].wr).toBe('WR0001');
    expect(grouped[2].consignatario).toBe('TIENDA NORTE');
    expect(grouped[2].wr).toBe('WR0002');

    const ungrouped = sortAndGroupQuickCobroRows(rows, false);
    expect(ungrouped[0].consignatario).toBe('ANA PEREZ');
    expect(ungrouped[1].consignatario).toBe('CARLOS RUIZ');
    expect(ungrouped[2].consignatario).toBe('ZOE LIMA');
  });

  it('aplica tarifa $/kg global y por cliente calculando totales exactos', () => {
    const base: QuickCobroRow[] = [
      makeRow({ id: '1', consignatario: 'ANA', peso: 2.5, precio: null }),
      makeRow({ id: '2', consignatario: 'LUIS', peso: 4.0, precio: 30 }),
    ];

    const onlyMissing = applyTarifaPerKg(base, 6, { onlyMissing: true });
    expect(onlyMissing[0].precio).toBe(15);
    expect(onlyMissing[1].precio).toBe(30); // respeta precio manual existente

    const byClient = applyClientTarifas(base, (cli) => ({
      tarifa: cli === 'ANA' ? 7 : 6.5,
      personalizada: true,
    }));
    expect(byClient[0].precio).toBe(17.5);
    expect(byClient[1].precio).toBe(26);

    const totals = calculateQuickCobroTotals(byClient);
    expect(totals.count).toBe(2);
    expect(totals.pesoTotal).toBe(6.5);
    expect(totals.precioTotal).toBe(43.5);
  });

  it('genera TSV y HTML exactos de 5 columnas (CONSIGNATARIO | PESO | PRECIO $ | wr | TRACKING) + TOTAL', () => {
    const rows: QuickCobroRow[] = [
      makeRow({ id: '1', consignatario: 'AMEX JUAN', peso: 2.4, precio: 16.8, wr: 'WR000500001', tracking: 'TRK01' }),
      makeRow({ id: '2', consignatario: 'AMEX JUAN', peso: 1.6, precio: 11.2, wr: 'WR000500002', tracking: 'TRK02' }),
    ];

    const tsv = buildQuickCobroTsv(rows);
    const lines = tsv.split('\n');
    expect(lines[0]).toBe('CONSIGNATARIO\tPESO\tPRECIO $\twr\tTRACKING');
    expect(lines[1]).toBe('AMEX JUAN\t2.40\t16.80\tWR000500001\tTRK01');
    expect(lines[2]).toBe('AMEX JUAN\t1.60\t11.20\tWR000500002\tTRK02');
    expect(lines[3]).toBe('TOTAL\t4.00\t28.00\t\t');

    const html = buildQuickCobroHtmlTable(rows);
    expect(html).toContain('<th style=');
    expect(html).toContain('CONSIGNATARIO');
    expect(html).toContain('PRECIO $');
    expect(html).toContain('WR000500001');
    expect(html).toContain('TOTAL (2 bultos)');
    expect(html).toContain('28.00');
  });
});
