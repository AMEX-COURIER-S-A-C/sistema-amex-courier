import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_QUICK_COBRO_COLUMNS,
  QUICK_COBRO_DEFAULT_TITLE,
  QUICK_COBRO_LOGO_SRC,
  applyClientTarifas,
  applyTarifaPerKg,
  autoGroupSmallQuickCobroRows,
  buildQuickCobroHtmlTable,
  buildQuickCobroTsv,
  calculateQuickCobroTotals,
  computeQuickCobroCanvasColumns,
  countAutoGroupEligibleRows,
  createCustomQuickCobroColumn,
  duplicateQuickCobroRow,
  groupQuickCobroRowsByClientPreservingOrder,
  mergeQuickCobroRows,
  moveQuickCobroRow,
  parseEditableDecimalInput,
  parseQuickCobroWrs,
  resolveQuickCobroHeaderMeta,
  sortAndGroupQuickCobroRows,
  unmergeAllQuickCobroRows,
  unmergeQuickCobroRow,
  updateQuickCobroRowField,
  type QuickCobroColumnConfig,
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
    tarifaAplicada: overrides.tarifaAplicada,
    customValues: overrides.customValues,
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

  it('genera TSV y HTML ejecutivos de 5 columnas (CONSIGNATARIO | PESO (KG) | PRECIO $ | CODIGO WAREHOUSE | TRACKING) + TOTAL', () => {
    const rows: QuickCobroRow[] = [
      makeRow({ id: '1', consignatario: 'AMEX JUAN', peso: 2.4, precio: 16.8, wr: 'WR000500001', tracking: 'TRK01' }),
      makeRow({ id: '2', consignatario: 'AMEX JUAN', peso: 1.6, precio: 11.2, wr: 'WR000500002', tracking: 'TRK02' }),
    ];

    const tsv = buildQuickCobroTsv(rows);
    const lines = tsv.split('\n');
    expect(lines[0]).toBe('CONSIGNATARIO\tPESO (KG)\tPRECIO $\tCODIGO WAREHOUSE\tTRACKING');
    expect(lines[1]).toBe('AMEX JUAN\t2.40\t16.80\tWR000500001\tTRK01');
    expect(lines[2]).toBe('AMEX JUAN\t1.60\t11.20\tWR000500002\tTRK02');
    expect(lines[3]).toBe('TOTAL\t4.00\t28.00\t\t');

    const html = buildQuickCobroHtmlTable(rows);
    expect(html).toContain('background:#0F172A');
    expect(html).toContain('border-bottom:2px solid #F59E0B');
    expect(html).toContain('CONSIGNATARIO');
    expect(html).toContain('PESO (KG)');
    expect(html).toContain('PRECIO $');
    expect(html).toContain('CODIGO WAREHOUSE');
    expect(html).toContain('WR000500001');
    expect(html).toContain('TOTAL (2 bultos)');
    expect(html).toContain('colspan="2"');
    expect(html).toContain('28.00');
  });

  it('usa el logotipo oficial de Amex Courier y resuelve RESUMEN DE COBRO + subtítulo o fecha Lima', () => {
    expect(QUICK_COBRO_LOGO_SRC).toBe('/images/logo-amex-clean.png');
    const logoFile = path.join(process.cwd(), 'public', 'images', 'logo-amex-clean.png');
    expect(fs.existsSync(logoFile)).toBe(true);

    const fixedDate = new Date('2026-12-31T15:00:00.000Z');
    const defaultMeta = resolveQuickCobroHeaderMeta('', fixedDate);
    expect(defaultMeta.mainTitle).toBe(QUICK_COBRO_DEFAULT_TITLE);
    expect(defaultMeta.subtitle).toBe('Fecha: 31/12/2026');

    const customMeta = resolveQuickCobroHeaderMeta('  LOTE MIAMI #18  ', fixedDate);
    expect(customMeta.mainTitle).toBe('RESUMEN DE COBRO');
    expect(customMeta.subtitle).toBe('LOTE MIAMI #18');
  });

  it('permite edición fluida de decimales y recalcula PRECIO $ y totales en vivo al editar peso o precio', () => {
    expect(parseEditableDecimalInput('6.')).toEqual({ valid: true, value: 6 });
    expect(parseEditableDecimalInput('6,55')).toEqual({ valid: true, value: 6.55 });
    expect(parseEditableDecimalInput('')).toEqual({ valid: true, value: null });
    expect(parseEditableDecimalInput('abc').valid).toBe(false);

    const base: QuickCobroRow[] = [
      makeRow({ id: '1', peso: 2, precio: 13, tarifaAplicada: 6.5 }),
      makeRow({ id: '2', peso: 3, precio: 19.5, tarifaAplicada: 6.5 }),
    ];

    // Al editar peso en vivo, recalcula precio de la fila y total general
    const afterPeso = updateQuickCobroRowField(base, '1', 'peso', '4.5');
    expect(afterPeso.recalculatedPrice).toBe(true);
    expect(afterPeso.rows[0].peso).toBe(4.5);
    expect(afterPeso.rows[0].precio).toBe(29.25);
    expect(calculateQuickCobroTotals(afterPeso.rows).precioTotal).toBe(48.75);

    // Al editar precio manual en vivo, refleja el nuevo monto al instante en el total
    const afterPrecio = updateQuickCobroRowField(afterPeso.rows, '2', 'precio', '25.50');
    expect(afterPrecio.rows[1].precio).toBe(25.5);
    expect(calculateQuickCobroTotals(afterPrecio.rows).precioTotal).toBe(54.75);
  });

  it('soporta renombrar, ocultar, agregar columnas personalizadas y reordenar/duplicar filas en TSV, HTML y Canvas', () => {
    const extraCol = createCustomQuickCobroColumn('Observación');
    const customCols: QuickCobroColumnConfig[] = [
      { ...DEFAULT_QUICK_COBRO_COLUMNS[0], label: 'CLIENTE' },
      { ...DEFAULT_QUICK_COBRO_COLUMNS[1] },
      { ...DEFAULT_QUICK_COBRO_COLUMNS[2] },
      { ...DEFAULT_QUICK_COBRO_COLUMNS[3], visible: false }, // ocultar CODIGO WAREHOUSE
      { ...DEFAULT_QUICK_COBRO_COLUMNS[4] },
      extraCol,
    ];

    const base: QuickCobroRow[] = [
      makeRow({ id: 'a', consignatario: 'ANA', peso: 2, precio: 14, tracking: 'T1', customValues: { [extraCol.key]: 'URGENTE' } }),
      makeRow({ id: 'b', consignatario: 'LUIS', peso: 3, precio: 21, tracking: 'T2' }),
    ];

    const moved = moveQuickCobroRow(base, 'b', 'up');
    expect(moved.map((r) => r.id)).toEqual(['b', 'a']);

    const duplicated = duplicateQuickCobroRow(moved, 'a');
    expect(duplicated).toHaveLength(3);

    const tsv = buildQuickCobroTsv(base, { columns: customCols });
    const lines = tsv.split('\n');
    expect(lines[0]).toBe('CLIENTE\tPESO (KG)\tPRECIO $\tTRACKING\tOBSERVACIÓN');
    expect(lines[1]).toBe('ANA\t2.00\t14.00\tT1\tURGENTE');

    const html = buildQuickCobroHtmlTable(base, { columns: customCols });
    expect(html).toContain('CLIENTE');
    expect(html).toContain('OBSERVACIÓN');
    expect(html).toContain('URGENTE');
    expect(html).not.toContain('CODIGO WAREHOUSE');

    const canvasCols = computeQuickCobroCanvasColumns(
      customCols.filter((c) => c.visible),
      24,
      1032
    );
    expect(canvasCols).toHaveLength(5);
    expect(canvasCols.reduce((sum, c) => sum + c.w, 0)).toBe(1032);
  });

  it('al editar CONSIGNATARIO aplica tarifa personalizada en vivo si existe, conserva la global si no, y auto-agrupa filas no contiguas por orden de aparición', () => {
    const getTarifaCliente = (name: string) => {
      if (name.trim().toUpperCase() === 'CATALINA LICAS') {
        return { tarifa: 8.5, personalizada: true };
      }
      return { tarifa: 7, personalizada: false };
    };

    const initial: QuickCobroRow[] = [
      makeRow({ id: '1', consignatario: 'AMEX FERNANDO SHOP', peso: 6, precio: 60, tarifaAplicada: 10 }),
      makeRow({ id: '2', consignatario: 'AMEX FERNANDO SHOP', peso: 5, precio: 50, tarifaAplicada: 10 }),
      makeRow({ id: '3', consignatario: 'AMEX FERNANDO SHOP', peso: 7.12, precio: 71.2, tarifaAplicada: 10 }),
    ];

    // Cambiar fila 3 a cliente con tarifa personalizada ($8.50/kg) -> recalcula $71.20 -> $60.52 en vivo
    const step1 = updateQuickCobroRowField(initial, '3', 'consignatario', 'catalina licas', {
      fallbackRate: 10,
      getTarifaCliente,
    });
    expect(step1.recalculatedPrice).toBe(true);
    expect(step1.rows[2].precio).toBe(60.52);
    expect(step1.rows[2].tarifaPersonalizada).toBe(true);

    // Cambiar fila 1 (no contigua a fila 3) también a CATALINA LICAS -> recalcula 6 * 8.5 = $51.00
    const step2 = updateQuickCobroRowField(step1.rows, '1', 'consignatario', 'CATALINA LICAS', {
      fallbackRate: 10,
      getTarifaCliente,
    });
    expect(step2.rows[0].precio).toBe(51);

    // Auto-agrupación para vista previa: junta filas 1 y 3 (CATALINA LICAS) preservando su primera aparición
    const grouped = groupQuickCobroRowsByClientPreservingOrder(step2.rows);
    expect(grouped.map((r) => r.id)).toEqual(['1', '3', '2']);

    // Cambiar fila 3 a un cliente nuevo SIN tarifa personalizada -> vuelve a la tarifa global ($10/kg) en vez de pisar con $7
    const step3 = updateQuickCobroRowField(step2.rows, '3', 'consignatario', 'CLIENTE NUEVO', {
      fallbackRate: 10,
      getTarifaCliente,
    });
    expect(step3.recalculatedPrice).toBe(true);
    expect(step3.rows[2].precio).toBe(71.2);
    expect(step3.rows[2].tarifaPersonalizada).toBe(false);
  });

  it('agrupa filas seleccionadas en una sola fila sumando pesos, uniendo WRs/trackings con " / ", recalculando precio y preservando bultos reales', () => {
    const rows: QuickCobroRow[] = [
      makeRow({ id: 'a', wr: 'WR000512739', tracking: 'TRK-A', consignatario: 'AMEX LUIS', peso: 0.42, precio: 2.52, tarifaAplicada: 6 }),
      makeRow({ id: 'b', wr: 'WR000512740', tracking: 'TRK-B', consignatario: 'AMEX LUIS', peso: 0.65, precio: 3.9, tarifaAplicada: 6 }),
      makeRow({ id: 'c', wr: 'WR000512741', tracking: 'TRK-C', consignatario: 'AMEX MARIA', peso: 2.1, precio: 12.6, tarifaAplicada: 6 }),
    ];

    const merged = mergeQuickCobroRows(rows, ['a', 'b']);
    expect(merged).toHaveLength(2);
    expect(merged[0].wr).toBe('WR000512739 / WR000512740');
    expect(merged[0].tracking).toBe('TRK-A / TRK-B');
    expect(merged[0].peso).toBe(1.07);
    expect(merged[0].precio).toBe(6.42);
    expect(merged[0].groupedRows).toHaveLength(2);

    const totals = calculateQuickCobroTotals(merged);
    expect(totals.count).toBe(3); // 2 WRs agrupados + 1 WR individual = 3 bultos reales
    expect(totals.pesoTotal).toBe(3.17);
    expect(totals.precioTotal).toBe(19.02);

    // Desagrupar restaura exactamente las 3 filas originales
    const restored = unmergeQuickCobroRow(merged, merged[0].id);
    expect(restored).toHaveLength(3);
    expect(restored[0].wr).toBe('WR000512739');
    expect(restored[1].wr).toBe('WR000512740');
    expect(restored[1].peso).toBe(0.65);
  });

  it('auto-agrupa solo paquetes menores a 1 kg por cliente y permite desagrupar todo', () => {
    const rows: QuickCobroRow[] = [
      makeRow({ id: '1', wr: 'WR001', tracking: 'T1', consignatario: 'CLIENTE A', peso: 0.35, precio: null }),
      makeRow({ id: '2', wr: 'WR002', tracking: 'T2', consignatario: 'CLIENTE A', peso: 1.8, precio: null }),
      makeRow({ id: '3', wr: 'WR003', tracking: 'T3', consignatario: 'CLIENTE A', peso: 0.55, precio: null }),
      makeRow({ id: '4', wr: 'WR004', tracking: 'T4', consignatario: 'CLIENTE B', peso: 0.7, precio: null }),
      makeRow({ id: '5', wr: 'WR005', tracking: 'T5', consignatario: 'CLIENTE C', peso: 0.4, precio: null }),
      makeRow({ id: '6', wr: 'WR006', tracking: 'T6', consignatario: 'CLIENTE C', peso: 0.5, precio: null }),
    ];

    const stats = countAutoGroupEligibleRows(rows, 1);
    expect(stats).toEqual({ eligibleRows: 4, eligibleClients: 2 });

    const auto = autoGroupSmallQuickCobroRows(rows, { maxWeightKg: 1, fallbackTarifa: 7 });
    expect(auto.groupsCreated).toBe(2);
    expect(auto.rowsMerged).toBe(4);
    expect(auto.rows).toHaveLength(4);
    expect(auto.rows[0].wr).toBe('WR001 / WR003');
    expect(auto.rows[0].peso).toBe(0.9);
    expect(auto.rows[0].precio).toBe(6.3);
    expect(auto.rows[1].wr).toBe('WR002'); // >= 1 kg se mantiene intacto
    expect(auto.rows[2].wr).toBe('WR004'); // único < 1 kg de CLIENTE B no se agrupa
    expect(auto.rows[3].wr).toBe('WR005 / WR006');
    expect(auto.rows[3].peso).toBe(0.9);

    const unmergedAll = unmergeAllQuickCobroRows(auto.rows);
    expect(unmergedAll).toHaveLength(6);
    expect(unmergedAll.map((r) => r.wr)).toEqual(['WR001', 'WR003', 'WR002', 'WR004', 'WR005', 'WR006']);
  });
});
