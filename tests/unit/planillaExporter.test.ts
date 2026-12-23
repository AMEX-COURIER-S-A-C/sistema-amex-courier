import { describe, it, expect } from 'vitest';
import type { CellObject } from 'write-excel-file/browser';
import { generarHojasPlanillaCobros, type FilaResultadoCobro } from '@/features/cobros/services/planilla-exporter';
import {
  buildSimpleClientKeySet,
  classifyMultiWrGroup,
  deduplicateBillingRowsByWr,
  detectDuplicateWrs,
  extractAndNormalizeWrsFromCell,
  extractMissingWrCodes,
  makeWrOccurrenceKey,
  normalizeClientNameKey,
  orderMultiStateSourceKeys,
  recalculateRowFromDetails,
  setIndexEntryIfAbsent,
  updateMultiWrDetail,
  updateSimpleRow,
} from '@/features/cobros/services/wr-matching';
import { parseInstructivo } from '@/features/cobros/services/instructivo-parser';
import { createPortalCuentaIndex, type PortalCuentaRule } from '@/features/cobros/services/portal-matching';

describe('Módulo 4: Cobros — Exportación de Planilla Excel (Sin Merge & Center)', () => {
  it('no debe aplicar rowSpan (Merge & Center) cuando un cliente tiene múltiples WRs, dejando el nombre solo en la primera celda con bordes en las subsiguientes', () => {
    const makeMockFila = (wr: string, peso: number, tracking: string): FilaResultadoCobro => ({
      filaOriginal: 1,
      wr,
      wrs: [wr],
      esMultiWr: false,
      delimiter: '',
      cliente: 'AMEX ALEJANDRO QUIJANO',
      pesoTotal: peso,
      pesoFormateado: peso.toFixed(2),
      tracking,
      tipo: 'Aéreo',
      observaciones: '',
      descripcion: '',
      dni: '',
      encontrado: true,
      matchParcial: false,
      wrsEncontrados: 1,
      totalWrsFila: 1,
      detalles: [],
    });

    const mockFilas: FilaResultadoCobro[] = [
      makeMockFila('WR000466682', 2.78, 'RAW7'),
      makeMockFila('WR000466683', 3.26, 'RAW2'),
      makeMockFila('WR000466684', 2.90, 'RAW1'),
    ];

    const { dataCobros, sheets } = generarHojasPlanillaCobros(mockFilas, 'PLANILLA COBROS PRUEBA 24 SET.xlsx');

    expect(sheets).toHaveLength(3);
    expect(sheets[0].sheet).toBe('Cruce Planilla');
    expect(sheets[2].sheet).toBe('COBRO CONSOLIDADO');

    // Fila 0: Título
    // Fila 1: Cabecera [null, NOMBRE, CONSIGNATARIO, PESO, PRECIO $, wr, TRACKING]
    const headerRow = dataCobros[1];
    expect((headerRow[1] as any)?.value).toBe('NOMBRE');
    expect((headerRow[2] as any)?.value).toBe('CONSIGNATARIO');

    // Fila 2: Primer WR del cliente (i = 0)
    const primeraFila = dataCobros[2];
    const celdaNombre1 = primeraFila[1] as any;
    expect(celdaNombre1.value).toBe('AMEX ALEJANDRO QUIJANO');
    expect(celdaNombre1.rowSpan).toBeUndefined(); // Sin Merge & Center
    expect(celdaNombre1.borderColor).toBe('#000000');
    expect(celdaNombre1.borderStyle).toBe('thin');
    expect((primeraFila[2] as any).value).toBe('AMEX ALEJANDRO QUIJANO');

    // Fila 3: Segundo WR del cliente (i = 1) -> Celda NOMBRE vacía con bordes, CONSIGNATARIO TIB siempre completo
    const segundaFila = dataCobros[3];
    const celdaNombre2 = segundaFila[1] as any;
    expect(celdaNombre2.value).toBeUndefined();
    expect(celdaNombre2.rowSpan).toBeUndefined(); // Sin Merge & Center
    expect(celdaNombre2.borderColor).toBe('#000000');
    expect(celdaNombre2.borderStyle).toBe('thin');
    expect((segundaFila[2] as any).value).toBe('AMEX ALEJANDRO QUIJANO');

    // Fila 4: Tercer WR del cliente (i = 2) -> Celda NOMBRE vacía con bordes, CONSIGNATARIO TIB siempre completo
    const terceraFila = dataCobros[4];
    const celdaNombre3 = terceraFila[1] as any;
    expect(celdaNombre3.value).toBeUndefined();
    expect(celdaNombre3.rowSpan).toBeUndefined(); // Sin Merge & Center
    expect(celdaNombre3.borderColor).toBe('#000000');
    expect(celdaNombre3.borderStyle).toBe('thin');
    expect((terceraFila[2] as any).value).toBe('AMEX ALEJANDRO QUIJANO');

    // Fila 5: Fila TOTAL
    const filaTotal = dataCobros[5];
    expect((filaTotal[1] as any)?.value).toBe('TOTAL');

    // Verificación Hoja 1: "Cruce Planilla" SIN columna "PRECIO $"
    const hojaCruce = sheets[0];
    expect(hojaCruce.columns).toHaveLength(6); // [NOMBRE, PESO, CODIGO WAREHOUSE, TRACKING, TIPO DE PAQUETE, OBSERVACIONES]

    const headerRowCruce = hojaCruce.data[2] as any[];
    const encabezados = headerRowCruce.map((c) => c?.value);
    expect(encabezados).toEqual([
      'NOMBRE',
      'PESO',
      'CODIGO WAREHOUSE',
      'TRACKING',
      'TIPO DE PAQUETE',
      'OBSERVACIONES',
    ]);
    expect(encabezados).not.toContain('PRECIO $');

    // Primera fila de datos de Cruce Planilla: índice 2 debe ser CODIGO WAREHOUSE, no PRECIO $
    const primeraFilaCruce = hojaCruce.data[3] as any[];
    expect(primeraFilaCruce[0]?.value).toBe('AMEX ALEJANDRO QUIJANO');
    expect(primeraFilaCruce[1]?.value).toBe(2.78);
    expect(primeraFilaCruce[2]?.value).toBe('WR000466682'); // CODIGO WAREHOUSE directo sin PRECIO $
    expect(primeraFilaCruce[3]?.value).toBe('RAW7'); // TRACKING
  });

  it('genera la 3ra hoja COBRO CONSOLIDADO solo con WRs simples en orden del instructivo, rowSpan en consecutivos, PRECIO $ libre y fórmula SUM en TOTAL', async () => {
    const makeFila = (
      filaOriginal: number,
      cliente: string,
      wr: string,
      peso: number,
      tracking: string,
      esMultiWr = false
    ): FilaResultadoCobro => ({
      filaOriginal,
      wr,
      wrs: esMultiWr ? wr.split(' / ') : [wr],
      esMultiWr,
      delimiter: esMultiWr ? ' / ' : '',
      cliente,
      pesoTotal: peso,
      pesoFormateado: peso.toFixed(2),
      tracking,
      tipo: 'CAJA',
      observaciones: '',
      descripcion: '',
      dni: '',
      encontrado: true,
      matchParcial: false,
      wrsEncontrados: 1,
      totalWrsFila: esMultiWr ? 2 : 1,
      detalles: [],
    });

    // Simulamos filas ya ordenadas alfabéticamente por UI, pero con filaOriginal del instructivo:
    // Orden real en instructivo:
    // fila 2: FLAVIO MENDOZA (2.16)
    // fila 3: FLAVIO MENDOZA (3.70)  -> consecutivo con fila 2 => rowSpan: 2
    // fila 4: [MULTI-WR mixto 1x+1x] GABRIELLA MORE / OTRO UNICO -> pendiente, excluido de COBRO CONSOLIDADO
    // fila 5: IVAN LIENDO (0.98)
    // fila 6: WHINY ESTEBAN (11.60)
    // fila 7: IVAN LIENDO (0.58)     -> mismo cliente unificado en un solo bloque continuo por primera aparición
    const inputOrdenadoPorCliente: FilaResultadoCobro[] = [
      makeFila(2, 'FLAVIO MENDOZA', 'WR000453710', 2.16, '-'),
      makeFila(3, 'FLAVIO MENDOZA', 'WR000454346', 3.70, ''),
      makeFila(4, 'GABRIELLA MORE / OTRO UNICO', 'WR000452047 / WR000452238', 12.28, 'TBA1 / TBA2', true),
      makeFila(5, 'IVAN LIENDO', 'WR000454878', 0.98, ''),
      makeFila(7, 'IVAN LIENDO', 'WR000452841', 0.58, ''),
      makeFila(6, 'WHINY ESTEBAN', 'WR000454524', 11.60, '1Z78Y4120425181046'),
    ];

    const { sheets, dataCobroConsolidado } = generarHojasPlanillaCobros(
      inputOrdenadoPorCliente,
      'PLANILLA COBROS 16.11.xlsx',
      { getTarifaCliente: () => ({ tarifa: 10, personalizada: true }) }
    );

    const hojaConsolidado = sheets[2];
    expect(hojaConsolidado.sheet).toBe('COBRO CONSOLIDADO');
    expect(hojaConsolidado.columns).toHaveLength(6);

    // Fila 1 (índice 0): Cabeceras desde Columna A
    const header = dataCobroConsolidado[0] as CellObject[];
    expect(header.map((c) => c.value)).toEqual(['NOMBRE', 'CONSIGNATARIO', 'PESO', 'PRECIO $', 'wr', 'tracking']);
    expect(header[0].backgroundColor).toBe('#4472C4');

    // Filas 2..6 (índices 1..5): 5 WRs simples en orden del instructivo (multi-WR excluido)
    expect(dataCobroConsolidado).toHaveLength(7); // 1 header + 5 datos + 1 TOTAL

    const row2 = dataCobroConsolidado[1] as CellObject[];
    expect(row2[0].value).toBe('FLAVIO MENDOZA');
    expect(row2[0].rowSpan).toBe(2);
    expect(row2[0].backgroundColor).toBe('#E2EFDA');
    expect(row2[1].value).toBe('FLAVIO MENDOZA');
    expect(row2[2].value).toBe(2.16);
    expect(row2[2].backgroundColor).toBe('#D9E1F2');
    expect(row2[3].value).toBeUndefined(); // PRECIO $ libre incluso si tiene tarifa personalizada
    expect(row2[4].value).toBe('WR000453710');
    expect(row2[5].value).toBeUndefined(); // '-' limpiado a vacío

    const row3 = dataCobroConsolidado[2] as CellObject[];
    expect(row3[0]).toBeNull(); // Celda cubierta por rowSpan: 2
    expect(row3[1].value).toBe('FLAVIO MENDOZA');
    expect(row3[4].value).toBe('WR000454346');

    const row4 = dataCobroConsolidado[3] as CellObject[];
    expect(row4[0].value).toBe('IVAN LIENDO');
    expect(row4[0].rowSpan).toBe(2); // Unificado en un solo bloque continuo por primera aparición
    expect(row4[1].value).toBe('IVAN LIENDO');
    expect(row4[4].value).toBe('WR000454878');

    const row5 = dataCobroConsolidado[4] as CellObject[];
    expect(row5[0]).toBeNull(); // Celda cubierta por rowSpan: 2 de IVAN LIENDO
    expect(row5[1].value).toBe('IVAN LIENDO');
    expect(row5[4].value).toBe('WR000452841');

    const row6 = dataCobroConsolidado[5] as CellObject[];
    expect(row6[0].value).toBe('WHINY ESTEBAN');
    expect(row6[0].rowSpan).toBeUndefined();
    expect(row6[1].value).toBe('WHINY ESTEBAN');
    expect(row6[5].value).toBe('1Z78Y4120425181046');

    // Fila 7 (índice 6): TOTAL con fórmula SUM(D2:D6)
    const rowTotal = dataCobroConsolidado[6] as CellObject[];
    expect(rowTotal[2].value).toBe('TOTAL');
    expect(rowTotal[3].type).toBe('Formula');
    expect(rowTotal[3].value).toBe('SUM(D2:D6)');

    // Validar generación real del .xlsx con write-excel-file/node + JSZip
    const { default: writeXlsxFileNode } = await import('write-excel-file/node');
    const JSZip = (await import('jszip')).default;
    const buffer = await writeXlsxFileNode(sheets).toBuffer();
    const zip = await JSZip.loadAsync(buffer);
    const sheet3Xml = await zip.file('xl/worksheets/sheet3.xml')?.async('string');
    expect(sheet3Xml).toBeDefined();
    expect(sheet3Xml).toContain('<mergeCell ref="A2:A3"/>');
    expect(sheet3Xml).toContain('<mergeCell ref="A4:A5"/>');
    expect(sheet3Xml).toContain('<f>SUM(D2:D6)</f>');
  });

  it('autocompleta códigos WR numéricos de 6 a 9 dígitos y WR cortos en parseInstructivo y extractAndNormalizeWrsFromCell', async () => {
    expect(extractAndNormalizeWrsFromCell('546987')).toEqual({
      wrs: ['WR000546987'],
      hadBareNumber: true,
      wasNormalized: true,
      normalizedItems: [{ original: '546987', normalizado: 'WR000546987', motivo: 'sin-prefijo' }],
    });
    expect(extractAndNormalizeWrsFromCell('WR453115')).toEqual({
      wrs: ['WR000453115'],
      hadBareNumber: false,
      wasNormalized: true,
      normalizedItems: [{ original: 'WR453115', normalizado: 'WR000453115', motivo: 'ceros-completados' }],
    });
    expect(extractAndNormalizeWrsFromCell('453115-453113')).toEqual({
      wrs: ['WR000453115', 'WR000453113'],
      hadBareNumber: true,
      wasNormalized: true,
      normalizedItems: [
        { original: '453115', normalizado: 'WR000453115', motivo: 'sin-prefijo' },
        { original: '453113', normalizado: 'WR000453113', motivo: 'sin-prefijo' },
      ],
    });
    expect(extractAndNormalizeWrsFromCell('WR000455412-WR000450716')).toEqual({
      wrs: ['WR000455412', 'WR000450716'],
      hadBareNumber: false,
      wasNormalized: false,
      normalizedItems: [],
    });

    const XLSX = (await import('xlsx')).default;
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([
      ['#', 'CONSIGNATARIO', 'WR', 'OBSERVACIONES'],
      [1, 'OSCAR HURTADO', '453115', ''],
      [2, 'ALVARO ESPINOZA', 546987, ''],
      [3, 'GRUPO SIN PREFIJO', '453115-453113', ''],
      [4, 'CON PREFIJO', 'WR000455412', ''],
      [5, 'PREFIJO CORTO', 'WR453115', ''],
    ]);
    XLSX.utils.book_append_sheet(wb, ws, 'Hoja1');
    const arrayBuffer = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;

    const parsed = await parseInstructivo(arrayBuffer, 'INSTRUCTIVO PRUEBA.xlsx');
    expect(parsed.totalFilas).toBe(5);
    expect(parsed.filas[0].wrs).toEqual(['WR000453115']);
    expect(parsed.filas[0].rawWr).toBe('WR000453115');
    expect(parsed.filas[0].wrOriginal).toBe('453115');
    expect(parsed.filas[0].wrsNormalizados).toEqual([
      { original: '453115', normalizado: 'WR000453115', motivo: 'sin-prefijo' },
    ]);
    expect(parsed.filas[1].wrs).toEqual(['WR000546987']);
    expect(parsed.filas[1].rawWr).toBe('WR000546987');
    expect(parsed.filas[1].wrOriginal).toBe('546987');
    expect(parsed.filas[2].esMultiWr).toBe(true);
    expect(parsed.filas[2].wrs).toEqual(['WR000453115', 'WR000453113']);
    expect(parsed.filas[2].rawWr).toBe('WR000453115 - WR000453113');
    expect(parsed.filas[2].wrOriginal).toBe('453115-453113');
    expect(parsed.filas[3].rawWr).toBe('WR000455412');
    expect(parsed.filas[3].wrOriginal).toBeUndefined();
    expect(parsed.filas[3].wrsNormalizados).toBeUndefined();
    expect(parsed.filas[4].rawWr).toBe('WR000453115');
    expect(parsed.filas[4].wrOriginal).toBe('WR453115');
    expect(parsed.filas[4].wrsNormalizados).toEqual([
      { original: 'WR453115', normalizado: 'WR000453115', motivo: 'ceros-completados' },
    ]);
  });

  it('promueve grupos homogéneos coincidentes en 1 celda combinada, extrae coincidentes parciales en grupos mixtos y colorea estados en Cruce Planilla', async () => {
    const simpleLiss: FilaResultadoCobro = {
      filaOriginal: 2,
      wr: 'WR000455650',
      wrs: ['WR000455650'],
      esMultiWr: false,
      delimiter: '',
      cliente: 'AMEX LISS CASTILLO',
      pesoTotal: 2.0,
      pesoFormateado: '2.00',
      tracking: 'TRK-S1',
      tipo: 'CAJA',
      observaciones: '',
      descripcion: '',
      dni: '',
      encontrado: true,
      matchParcial: false,
      wrsEncontrados: 1,
      totalWrsFila: 1,
      detalles: [],
    };

    const simpleCatalina: FilaResultadoCobro = {
      ...simpleLiss,
      filaOriginal: 3,
      wr: 'WR000455808',
      wrs: ['WR000455808'],
      cliente: 'AMEX CATALINA LICAS',
      pesoTotal: 1.5,
      pesoFormateado: '1.50',
      tracking: 'TRK-C1',
    };

    const simpleJosueDobleEspacio: FilaResultadoCobro = {
      ...simpleLiss,
      filaOriginal: 4,
      wr: 'WR000451409',
      wrs: ['WR000451409'],
      cliente: 'AMEX KDR JOSUE VENTONCILLA',
      pesoTotal: 1.0,
      pesoFormateado: '1.00',
      tracking: 'TRK-J1',
    };

    // Caso A: Grupo homogéneo cuyos WRs pertenecen a AMEX LISS CASTILLO (existe en simples) -> pasa como 1 fila combinada
    const grupoLissFullMatch: FilaResultadoCobro = {
      filaOriginal: 5,
      wr: 'WR000455631-WR000455639',
      wrs: ['WR000455631', 'WR000455639'],
      esMultiWr: true,
      delimiter: ' - ',
      cliente: 'AMEX LISS CASTILLO - AMEX LISS CASTILLO',
      pesoTotal: 4.5,
      pesoFormateado: '3.02 - 1.48',
      tracking: 'TRK-L1 - TRK-L2',
      tipo: 'CAJA',
      observaciones: '',
      descripcion: '',
      dni: '',
      encontrado: true,
      matchParcial: false,
      wrsEncontrados: 2,
      totalWrsFila: 2,
      detalles: [
        { wr: 'WR000455631', cliente: 'AMEX LISS CASTILLO', peso: 3.02, tracking: 'TRK-L1', tipo: 'CAJA', encontrado: true },
        { wr: 'WR000455639', cliente: 'AMEX LISS CASTILLO', peso: 1.48, tracking: 'TRK-L2', tipo: 'CAJA', encontrado: true },
      ],
    };

    // Caso B: Grupo mixto 1x + 1x sin WR simple, sin Portal y sin repetirse en otro grupo -> NO pasa a hojas de cobro
    const grupoSinCoincidencia1x: FilaResultadoCobro = {
      filaOriginal: 6,
      wr: 'WR000450216-WR000450713',
      wrs: ['WR000450216', 'WR000450713'],
      esMultiWr: true,
      delimiter: ' - ',
      cliente: 'AMEX JHULINIO - AMEX OTRO UNICO',
      pesoTotal: 1.78,
      pesoFormateado: '1.02 - 0.76',
      tracking: 'TRK-JH1 - TRK-JH2',
      tipo: 'CAJA',
      observaciones: '',
      descripcion: '',
      dni: '',
      encontrado: true,
      matchParcial: false,
      wrsEncontrados: 2,
      totalWrsFila: 2,
      detalles: [
        { wr: 'WR000450216', cliente: 'AMEX JHULINIO', peso: 1.02, tracking: 'TRK-JH1', tipo: 'CAJA', encontrado: true },
        { wr: 'WR000450713', cliente: 'AMEX OTRO UNICO', peso: 0.76, tracking: 'TRK-JH2', tipo: 'CAJA', encontrado: true },
      ],
    };

    // Caso C: Grupo mixto donde uno coincide (AMEX CATALINA LICAS) y otro no (AMEX INK VALERIA)
    const grupoMixtoCatalina: FilaResultadoCobro = {
      filaOriginal: 7,
      wr: 'WR000455412-WR000450716',
      wrs: ['WR000455412', 'WR000450716'],
      esMultiWr: true,
      delimiter: ' - ',
      cliente: 'AMEX CATALINA LICAS - AMEX INK VALERIA',
      pesoTotal: 6.88,
      pesoFormateado: '6.46 - 0.42',
      tracking: 'TRK-M1 - -',
      tipo: 'CAJA',
      observaciones: '',
      descripcion: '',
      dni: '',
      encontrado: true,
      matchParcial: false,
      wrsEncontrados: 2,
      totalWrsFila: 2,
      detalles: [
        { wr: 'WR000455412', cliente: 'AMEX CATALINA LICAS', peso: 6.46, tracking: 'TRK-M1', tipo: 'CAJA', encontrado: true },
        { wr: 'WR000450716', cliente: 'AMEX INK VALERIA', peso: 0.42, tracking: '-', tipo: 'CAJA', encontrado: true },
      ],
    };

    // Caso D: Coincidencia con doble espacio en nombre de cliente TIB
    const grupoDobleEspacio: FilaResultadoCobro = {
      filaOriginal: 8,
      wr: 'WR000454239-WR000454687',
      wrs: ['WR000454239', 'WR000454687'],
      esMultiWr: true,
      delimiter: ' - ',
      cliente: 'AMEX FR SILVIA - AMEX  KDR JOSUE VENTONCILLA',
      pesoTotal: 0.94,
      pesoFormateado: '0.62 - 0.32',
      tracking: 'TRK-S - TRK-J2',
      tipo: 'CAJA',
      observaciones: '',
      descripcion: '',
      dni: '',
      encontrado: true,
      matchParcial: false,
      wrsEncontrados: 2,
      totalWrsFila: 2,
      detalles: [
        { wr: 'WR000454239', cliente: 'AMEX FR SILVIA', peso: 0.62, tracking: 'TRK-S', tipo: 'CAJA', encontrado: true },
        { wr: 'WR000454687', cliente: 'AMEX  KDR JOSUE VENTONCILLA', peso: 0.32, tracking: 'TRK-J2', tipo: 'CAJA', encontrado: true },
      ],
    };

    expect(normalizeClientNameKey('AMEX  KDR JOSUE VENTONCILLA')).toBe('AMEX KDR JOSUE VENTONCILLA');
    const keys = buildSimpleClientKeySet([simpleLiss, simpleCatalina, simpleJosueDobleEspacio]);
    expect(classifyMultiWrGroup(grupoLissFullMatch, keys).status).toBe('full-match');
    expect(classifyMultiWrGroup(grupoSinCoincidencia1x, keys).status).toBe('pending');
    expect(classifyMultiWrGroup(grupoMixtoCatalina, keys).status).toBe('partial-match');
    expect(classifyMultiWrGroup(grupoDobleEspacio, keys).status).toBe('partial-match');

    const { sheets, dataCruce, dataCobros, dataCobroConsolidado } = generarHojasPlanillaCobros(
      [
        simpleLiss,
        simpleCatalina,
        simpleJosueDobleEspacio,
        grupoLissFullMatch,
        grupoSinCoincidencia1x,
        grupoMixtoCatalina,
        grupoDobleEspacio,
      ],
      'PLANILLA COBROS 16.11.xlsx'
    );

    // En COBRO CONSOLIDADO: 1 header + 3 simples + 1 grupo Liss combinado + 2 extraídos parciales (Catalina WR000455412 y Josue WR000454687) + 1 TOTAL = 8 filas
    // Agrupados en bloques continuos por primera aparición en el instructivo: Liss (2), Catalina (2), Josue (2)
    expect(dataCobroConsolidado).toHaveLength(8);
    const consolidadoWrValues = dataCobroConsolidado.slice(1, 7).map((r) => (r as CellObject[])[4].value);
    expect(consolidadoWrValues).toEqual([
      'WR000455650',
      'WR000455631 / WR000455639',
      'WR000455808',
      'WR000455412',
      'WR000451409',
      'WR000454687',
    ]);
    // Ninguno de Jhulinio, Valeria ni Silvia entró a Cobros
    expect(consolidadoWrValues.join(',')).not.toContain('WR000450216');
    expect(consolidadoWrValues.join(',')).not.toContain('WR000450716');
    expect(consolidadoWrValues.join(',')).not.toContain('WR000454239');

    // En COBRO DD.MM (Hoja 2) también debe estar la celda agrupada de Liss y los extraídos (wr en índice 5)
    const hoja2WrValues = dataCobros.map((r) => (r[5] as CellObject | null | undefined)?.value).filter(Boolean);
    expect(hoja2WrValues).toContain('WR000455631 / WR000455639');
    expect(hoja2WrValues).toContain('WR000455412');
    expect(hoja2WrValues).toContain('WR000454687');
    expect(hoja2WrValues).not.toContain('WR000450216');

    // En Cruce Planilla (Hoja 1) verificar colores diferenciados en los grupos:
    const bannerCatalina = dataCruce.find(
      (r) => typeof (r[0] as CellObject | null)?.value === 'string' && String((r[0] as CellObject).value).includes('WR000455412-WR000450716')
    );
    expect((bannerCatalina?.[0] as CellObject).backgroundColor).toBe('#FFEDD5'); // Naranja parcial
    const wrCatalinaMovedRow = dataCruce.find((r) => (r[2] as CellObject | null)?.value === 'WR000455412');
    const wrValeriaPendingRow = dataCruce.find((r) => (r[2] as CellObject | null)?.value === 'WR000450716');
    expect((wrCatalinaMovedRow?.[0] as CellObject).backgroundColor).toBe('#DCFCE7'); // Verde movido
    expect((wrValeriaPendingRow?.[0] as CellObject).backgroundColor).toBe('#FEE2E2'); // Rojo pendiente

    const bannerLiss = dataCruce.find(
      (r) => typeof (r[0] as CellObject | null)?.value === 'string' && String((r[0] as CellObject).value).includes('WR000455631-WR000455639')
    );
    expect((bannerLiss?.[0] as CellObject).backgroundColor).toBe('#DCFCE7'); // Verde completo

    const { default: writeXlsxFileNode } = await import('write-excel-file/node');
    const buffer = await writeXlsxFileNode(sheets).toBuffer();
    expect(buffer.byteLength).toBeGreaterThan(1000);
  });

  it('muestra banner superior, filas en celeste y tabla resumen final de WRs normalizados solo en Cruce Planilla', async () => {
    const simpleSinPrefijo: FilaResultadoCobro = {
      filaOriginal: 6,
      wr: 'WR000453115',
      wrs: ['WR000453115'],
      wrOriginal: '453115',
      wrsNormalizados: [{ original: '453115', normalizado: 'WR000453115', motivo: 'sin-prefijo' }],
      esMultiWr: false,
      delimiter: '',
      cliente: 'AMEX OSCAR HURTADO',
      pesoTotal: 3.5,
      pesoFormateado: '3.50',
      tracking: 'TRK-OSC-1',
      tipo: 'CAJA',
      observaciones: '',
      descripcion: '',
      dni: '',
      encontrado: true,
      matchParcial: false,
      wrsEncontrados: 1,
      totalWrsFila: 1,
      detalles: [
        { wr: 'WR000453115', tracking: 'TRK-OSC-1', cliente: 'AMEX OSCAR HURTADO', tipo: 'CAJA', peso: 3.5, encontrado: true },
      ],
    };

    const simpleExacto: FilaResultadoCobro = {
      filaOriginal: 7,
      wr: 'WR000452000',
      wrs: ['WR000452000'],
      esMultiWr: false,
      delimiter: '',
      cliente: 'AMEX OSCAR HURTADO',
      pesoTotal: 1.2,
      pesoFormateado: '1.20',
      tracking: 'TRK-OSC-2',
      tipo: 'BOLSA',
      observaciones: 'Normal',
      descripcion: '',
      dni: '',
      encontrado: true,
      matchParcial: false,
      wrsEncontrados: 1,
      totalWrsFila: 1,
      detalles: [
        { wr: 'WR000452000', tracking: 'TRK-OSC-2', cliente: 'AMEX OSCAR HURTADO', tipo: 'BOLSA', peso: 1.2, encontrado: true },
      ],
    };

    const grupoConUnoNormalizado: FilaResultadoCobro = {
      filaOriginal: 12,
      wr: 'WR000453118 / WR000452005',
      wrs: ['WR000453118', 'WR000452005'],
      wrOriginal: 'WR453118 / WR000452005',
      wrsNormalizados: [{ original: 'WR453118', normalizado: 'WR000453118', motivo: 'ceros-completados' }],
      esMultiWr: true,
      delimiter: ' / ',
      cliente: 'AMEX OSCAR HURTADO / AMEX OSCAR HURTADO',
      pesoTotal: 4.0,
      pesoFormateado: '2.00 / 2.00',
      tracking: 'TRK-G1 / TRK-G2',
      tipo: 'CAJA',
      observaciones: '',
      descripcion: '',
      dni: '',
      encontrado: true,
      matchParcial: false,
      wrsEncontrados: 2,
      totalWrsFila: 2,
      detalles: [
        { wr: 'WR000453118', tracking: 'TRK-G1', cliente: 'AMEX OSCAR HURTADO', tipo: 'CAJA', peso: 2.0, encontrado: true },
        { wr: 'WR000452005', tracking: 'TRK-G2', cliente: 'AMEX OSCAR HURTADO', tipo: 'CAJA', peso: 2.0, encontrado: true },
      ],
    };

    const { sheets, dataCruce, dataCobros, dataCobroConsolidado } = generarHojasPlanillaCobros(
      [simpleSinPrefijo, simpleExacto, grupoConUnoNormalizado],
      'PLANILLA COBROS 16.11.xlsx'
    );

    // 1. Banner superior en Cruce Planilla (fila índice 1)
    const topBanner = dataCruce[1] as CellObject[];
    expect(String(topBanner[0].value)).toContain('AVISO DE NORMALIZACIÓN: 2 códigos WR (2 filas del instructivo)');
    expect(topBanner[0].backgroundColor).toBe('#E0F2FE');

    // 2. Fila simple normalizada marcada en celeste y con nota en OBSERVACIONES
    const rowOscNorm = dataCruce.find((r) => (r[2] as CellObject | null)?.value === 'WR000453115') as CellObject[];
    expect(rowOscNorm[2].backgroundColor).toBe('#E0F2FE');
    expect(rowOscNorm[2].textColor).toBe('#0369A1');
    expect(String(rowOscNorm[5].value)).toBe('WR original: 453115 → WR000453115');

    // Fila simple exacta no debe marcarse en celeste
    const rowExacta = dataCruce.find((r) => (r[2] as CellObject | null)?.value === 'WR000452000') as CellObject[];
    expect(rowExacta[2].backgroundColor).toBeUndefined();
    expect(String(rowExacta[5].value)).toBe('Normal');

    // 3. En grupo, la fila hija normalizada mantiene verde de grupo y nota WR original en OBSERVACIONES
    const rowChildNorm = dataCruce.find((r) => (r[2] as CellObject | null)?.value === 'WR000453118') as CellObject[];
    expect(rowChildNorm[0].backgroundColor).toBe('#F0FDF4');
    expect(String(rowChildNorm[5].value)).toContain('WR original: WR453118 → WR000453118');

    // 4. Tabla resumen al final de Cruce Planilla
    const auditBannerIdx = dataCruce.findIndex(
      (r) => typeof (r[0] as CellObject | null)?.value === 'string' && String((r[0] as CellObject).value).includes('AVISO DE WRS NORMALIZADOS DESDE EL INSTRUCTIVO')
    );
    expect(auditBannerIdx).toBeGreaterThan(0);
    const auditRow1 = dataCruce[auditBannerIdx + 2] as CellObject[];
    const auditRow2 = dataCruce[auditBannerIdx + 3] as CellObject[];
    expect(auditRow1[0].value).toBe(6);
    expect(auditRow1[1].value).toBe('453115');
    expect(auditRow1[2].value).toBe('WR000453115');
    expect(String(auditRow1[5].value)).toContain('Sin prefijo "WR"');
    expect(auditRow2[0].value).toBe(12);
    expect(auditRow2[1].value).toBe('WR453118');
    expect(auditRow2[2].value).toBe('WR000453118');
    expect(String(auditRow2[5].value)).toContain('Ceros completados');

    // 5. Hojas de COBRO libres de avisos
    expect(JSON.stringify(dataCobros)).not.toContain('AVISO DE');
    expect(JSON.stringify(dataCobroConsolidado)).not.toContain('AVISO DE');

    // 6. Excel válido en write-excel-file/node
    const { default: writeXlsxFileNode } = await import('write-excel-file/node');
    const buffer = await writeXlsxFileNode(sheets).toBuffer();
    expect(buffer.byteLength).toBeGreaterThan(1000);
  });

  it('reporta solo los WRs individuales faltantes en extractMissingWrCodes y recalcula fila tras rescate individual en recalculateRowFromDetails', () => {
    const filaParcial: FilaResultadoCobro = {
      filaOriginal: 117,
      wr: 'WR000451258 - WR000454689 - WR000453465 - WR000453681',
      wrs: ['WR000451258', 'WR000454689', 'WR000453465', 'WR000453681'],
      esMultiWr: true,
      delimiter: ' - ',
      cliente: 'VALENTINO VICENTE - AMEX RENY REINA SOPHIA - AMEX REYNALDO MURGUIA - AMEX REYNALDO MURGUIA',
      pesoTotal: 0.82,
      pesoFormateado: '? - 0.14 - 0.24 - 0.44',
      tracking: '9261299996388733115030 - 28189400108106245487564613 - 28189434608106244470420686',
      tipo: 'BOLSA',
      observaciones: '',
      descripcion: '',
      dni: '',
      encontrado: false,
      matchParcial: true,
      wrsEncontrados: 3,
      totalWrsFila: 4,
      detalles: [
        { wr: 'WR000451258', tracking: '', cliente: '', tipo: 'CAJA', peso: null, encontrado: false },
        { wr: 'WR000454689', tracking: '9261299996388733115030', cliente: 'AMEX RENY REINA SOPHIA', tipo: 'BOLSA', peso: 0.14, encontrado: true },
        { wr: 'WR000453465', tracking: '28189400108106245487564613', cliente: 'AMEX REYNALDO MURGUIA', tipo: 'BOLSA', peso: 0.24, encontrado: true },
        { wr: 'WR000453681', tracking: '28189434608106244470420686', cliente: 'AMEX REYNALDO MURGUIA', tipo: 'BOLSA', peso: 0.44, encontrado: true },
      ],
    };

    // Antes del rescate individual: solo debe reportar el WR individual faltante (no los 4 del grupo)
    expect(extractMissingWrCodes([filaParcial])).toEqual(['WR000451258']);

    // Simular rescate vía readListaWarehouse.php para WR000451258
    filaParcial.detalles[0] = {
      wr: 'WR000451258',
      tracking: 'TBA333941680249',
      cliente: 'GIANCARLO SALAZAR/GENERAL BORGOÑO INVERSIONES SAC',
      tipo: 'BOLSA',
      peso: 0.78,
      encontrado: true,
    };
    recalculateRowFromDetails(filaParcial);

    expect(filaParcial.encontrado).toBe(true);
    expect(filaParcial.matchParcial).toBe(false);
    expect(filaParcial.wrsEncontrados).toBe(4);
    expect(filaParcial.pesoTotal).toBe(1.6);
    expect(filaParcial.pesoFormateado).toBe('0.78 - 0.14 - 0.24 - 0.44');
    expect(filaParcial.tracking).toContain('TBA333941680249');
    expect(extractMissingWrCodes([filaParcial])).toEqual([]);
  });

  it('mantiene paridad de precedencia multi-estado (sent -> delivered -> received) con first-hit wins en R2', () => {
    const ordered = orderMultiStateSourceKeys(
      {
        received: 'r2/received.xlsx',
        sent: 'r2/sent-default.xlsx',
        delivered: 'r2/delivered.xlsx',
      },
      'r2/sent-override.xlsx'
    );
    expect(ordered).toEqual([
      'r2/sent-override.xlsx',
      'r2/delivered.xlsx',
      'r2/received.xlsx',
    ]);

    const indice: Record<string, { cliente: string; peso: number }> = {};
    // 1. Llega primero desde sent (debe ganar)
    setIndexEntryIfAbsent(indice, 'WR000460001', 'WR000460001', { cliente: 'DESDE SENT', peso: 3.25 });
    // 2. Llega después desde delivered (NO debe sobrescribir WR000460001, sí insertar WR000460002)
    setIndexEntryIfAbsent(indice, 'WR000460001', 'WR000460001', { cliente: 'DESDE DELIVERED', peso: 9.99 });
    setIndexEntryIfAbsent(indice, 'WR000460002', 'WR000460002', { cliente: 'SOLO DELIVERED', peso: 1.5 });
    // 3. Llega último desde received (NO debe sobrescribir ninguno previo, sí insertar WR000460003)
    setIndexEntryIfAbsent(indice, 'WR000460002', 'WR000460002', { cliente: 'DESDE RECEIVED', peso: 5.0 });
    setIndexEntryIfAbsent(indice, 'WR000460003', 'WR000460003', { cliente: 'SOLO RECEIVED', peso: 0.8 });

    expect(indice['WR000460001']).toEqual({ cliente: 'DESDE SENT', peso: 3.25 });
    expect(indice['WR000460002']).toEqual({ cliente: 'SOLO DELIVERED', peso: 1.5 });
    expect(indice['WR000460003']).toEqual({ cliente: 'SOLO RECEIVED', peso: 0.8 });
  });

  it('updateSimpleRow sincroniza detalles[0] y resuelve filas faltantes sin alterar otras filas con el mismo WR', () => {
    const filaA: FilaResultadoCobro = {
      filaOriginal: 10,
      wr: 'WR000470001',
      wrs: ['WR000470001'],
      esMultiWr: false,
      delimiter: ' - ',
      cliente: 'SIN CLIENTE',
      pesoFormateado: '?',
      pesoTotal: null,
      tracking: '',
      tipo: 'CAJA',
      observaciones: '',
      descripcion: '',
      dni: '',
      encontrado: false,
      matchParcial: false,
      wrsEncontrados: 0,
      totalWrsFila: 1,
      detalles: [{ wr: 'WR000470001', tracking: '', cliente: '', tipo: 'CAJA', peso: null, encontrado: false }],
    };
    const filaB: FilaResultadoCobro = { ...filaA, filaOriginal: 25 };

    const filas = [filaA, filaB].map((f) =>
      f.filaOriginal === 10 && f.wr === 'WR000470001'
        ? updateSimpleRow(f, {
            cliente: 'AMEX CARLOS VEGA',
            pesoFormateado: '2.40',
            pesoTotal: 2.4,
            tracking: 'TRK-MANUAL-1',
          })
        : f
    );

    expect(filas[0].encontrado).toBe(true);
    expect(filas[0].detalles[0].cliente).toBe('AMEX CARLOS VEGA');
    expect(filas[0].detalles[0].peso).toBe(2.4);
    expect(filas[0].detalles[0].tracking).toBe('TRK-MANUAL-1');
    expect(filas[0].detalles[0].encontrado).toBe(true);

    // La segunda fila (distinto filaOriginal) permanece intacta
    expect(filas[1].encontrado).toBe(false);
    expect(filas[1].cliente).toBe('SIN CLIENTE');
    expect(filas[1].pesoTotal).toBeNull();
  });

  it('updateMultiWrDetail edita subfilas inline, recalcula subtotales y promueve el grupo en vivo a full-match', () => {
    const filaSimpleCliente: FilaResultadoCobro = {
      filaOriginal: 5,
      wr: 'WR000480001',
      wrs: ['WR000480001'],
      esMultiWr: false,
      delimiter: '',
      cliente: 'AMEX LUCIA TORRES',
      pesoFormateado: '1.20',
      pesoTotal: 1.2,
      tracking: 'TRK-S1',
      tipo: 'BOLSA',
      observaciones: '',
      descripcion: '',
      dni: '',
      encontrado: true,
      matchParcial: false,
      wrsEncontrados: 1,
      totalWrsFila: 1,
      detalles: [{ wr: 'WR000480001', tracking: 'TRK-S1', cliente: 'AMEX LUCIA TORRES', tipo: 'BOLSA', peso: 1.2, encontrado: true }],
    };

    const grupoInicial: FilaResultadoCobro = {
      filaOriginal: 18,
      wr: 'WR000480010 - WR000480011',
      wrs: ['WR000480010', 'WR000480011'],
      esMultiWr: true,
      delimiter: ' - ',
      cliente: 'AMEX LUCIA TORRES - SIN CLIENTE',
      pesoFormateado: '1.50 - ?',
      pesoTotal: 1.5,
      tracking: 'TRK-G1',
      tipo: 'CAJA',
      observaciones: '',
      descripcion: '',
      dni: '',
      encontrado: false,
      matchParcial: true,
      wrsEncontrados: 1,
      totalWrsFila: 2,
      detalles: [
        { wr: 'WR000480010', tracking: 'TRK-G1', cliente: 'AMEX LUCIA TORRES', tipo: 'CAJA', peso: 1.5, encontrado: true },
        { wr: 'WR000480011', tracking: '', cliente: '', tipo: 'CAJA', peso: null, encontrado: false },
      ],
    };

    const simpleKeys = buildSimpleClientKeySet([filaSimpleCliente]);
    expect(classifyMultiWrGroup(grupoInicial, simpleKeys).status).toBe('partial-match');
    expect(extractMissingWrCodes([filaSimpleCliente, grupoInicial])).toEqual(['WR000480011']);

    // El operador edita inline la subfila faltante (índice 1)
    const grupoEditado = updateMultiWrDetail(grupoInicial, 1, {
      cliente: 'amex lucia torres',
      peso: 2.35,
      tracking: 'TRK-G2',
    });

    expect(grupoEditado.encontrado).toBe(true);
    expect(grupoEditado.matchParcial).toBe(false);
    expect(grupoEditado.pesoTotal).toBe(3.85);
    expect(grupoEditado.pesoFormateado).toBe('1.50 - 2.35');
    expect(grupoEditado.tracking).toBe('TRK-G1 - TRK-G2');
    expect(extractMissingWrCodes([filaSimpleCliente, grupoEditado])).toEqual([]);

    const clsFinal = classifyMultiWrGroup(grupoEditado, simpleKeys);
    expect(clsFinal.status).toBe('full-match');
    expect(clsFinal.combinedBillingRow?.wr).toBe('WR000480010 / WR000480011');
    expect(clsFinal.combinedBillingRow?.pesoTotal).toBe(3.85);
  });

  it('agrupa alias exactos y siglas del Portal bajo la Cuenta Portal en COBRO DD.MM y COBRO CONSOLIDADO conservando CONSIGNATARIO TIB y resolviendo Multi-WR', async () => {
    const cuentasPortal: PortalCuentaRule[] = [
      {
        id: 'portal-coqueticas',
        nombreCuenta: 'COQUETICAS',
        email: 'coqueticasshop@gmail.com',
        exactConsignees: ['AMEX COQUETICAS SHOP', 'MARIA LOPEZ COQUETICAS', 'COQUETICAS PERU'],
        groupKeywords: [],
      },
      {
        id: 'portal-aura',
        nombreCuenta: 'AGENCIA AURA',
        email: 'aura@test.com',
        exactConsignees: [],
        groupKeywords: ['AURA'],
      },
    ];
    const portalIndex = createPortalCuentaIndex(cuentasPortal);

    const makeSimple = (filaOriginal: number, cliente: string, wr: string, peso: number, tracking: string): FilaResultadoCobro => ({
      filaOriginal,
      wr,
      wrs: [wr],
      esMultiWr: false,
      delimiter: '',
      cliente,
      pesoTotal: peso,
      pesoFormateado: peso.toFixed(2),
      tracking,
      tipo: 'CAJA',
      observaciones: '',
      descripcion: '',
      dni: '',
      encontrado: true,
      matchParcial: false,
      wrsEncontrados: 1,
      totalWrsFila: 1,
      detalles: [{ wr, tracking, cliente, tipo: 'CAJA', peso, encontrado: true }],
    });

    const f1 = makeSimple(2, 'AMEX COQUETICAS SHOP', 'WR000500001', 1.5, 'TRK-1');
    const f2 = makeSimple(3, 'MARIA LOPEZ COQUETICAS', 'WR000500002', 2.25, 'TRK-2');
    const f3 = makeSimple(4, 'AMEX AURA JESSENIA', 'WR000500003', 3.1, 'TRK-3');
    const f4 = makeSimple(5, 'JUAN PEREZ PARTICULAR', 'WR000500004', 0.9, 'TRK-4');

    // Grupo Multi-WR cuyos 2 WRs son alias distintos de COQUETICAS -> debe promoverse como full-match bajo COQUETICAS
    const grupoCoqueticas: FilaResultadoCobro = {
      filaOriginal: 6,
      wr: 'WR000500010 - WR000500011',
      wrs: ['WR000500010', 'WR000500011'],
      esMultiWr: true,
      delimiter: ' - ',
      cliente: 'COQUETICAS PERU - AMEX COQUETICAS SHOP',
      pesoTotal: 4.0,
      pesoFormateado: '1.80 - 2.20',
      tracking: 'TRK-G1 - TRK-G2',
      tipo: 'CAJA',
      observaciones: '',
      descripcion: '',
      dni: '',
      encontrado: true,
      matchParcial: false,
      wrsEncontrados: 2,
      totalWrsFila: 2,
      detalles: [
        { wr: 'WR000500010', tracking: 'TRK-G1', cliente: 'COQUETICAS PERU', tipo: 'CAJA', peso: 1.8, encontrado: true },
        { wr: 'WR000500011', tracking: 'TRK-G2', cliente: 'AMEX COQUETICAS SHOP', tipo: 'CAJA', peso: 2.2, encontrado: true },
      ],
    };

    const { sheets, dataCruce, dataCobros, dataCobroConsolidado } = generarHojasPlanillaCobros(
      [f1, f2, f3, f4, grupoCoqueticas],
      'PLANILLA COBROS 26.11.xlsx',
      {
        resolveCuentaPortal: portalIndex.resolve,
        agruparPorCuentaPortal: true,
      }
    );

    // 1. Cruce Planilla conserva el consignatario TIB puro y agrega trazabilidad en OBSERVACIONES
    const cruceRowF2 = dataCruce.find((r) => (r[2] as CellObject | null)?.value === 'WR000500002') as CellObject[];
    expect(cruceRowF2[0].value).toBe('MARIA LOPEZ COQUETICAS');
    expect(String(cruceRowF2[5].value)).toContain('Cuenta Portal: COQUETICAS');

    const cruceRowParticular = dataCruce.find((r) => (r[2] as CellObject | null)?.value === 'WR000500004') as CellObject[];
    expect(cruceRowParticular[0].value).toBe('JUAN PEREZ PARTICULAR');
    expect(cruceRowParticular[5]).toBeNull();

    // 2. COBRO DD.MM agrupa los 3 registros de COQUETICAS (2 simples + 1 Multi-WR promovido) en un solo bloque
    const coqueticasStartIdx = dataCobros.findIndex((r) => (r[1] as CellObject | null)?.value === 'COQUETICAS');
    expect(coqueticasStartIdx).toBeGreaterThan(0);
    const coqRow1 = dataCobros[coqueticasStartIdx] as CellObject[];
    const coqRow2 = dataCobros[coqueticasStartIdx + 1] as CellObject[];
    const coqRow3 = dataCobros[coqueticasStartIdx + 2] as CellObject[];
    const coqTotal = dataCobros[coqueticasStartIdx + 3] as CellObject[];

    expect(coqRow1[1].value).toBe('COQUETICAS');
    expect(coqRow2[1].value).toBeUndefined();
    expect(coqRow3[1].value).toBeUndefined();
    expect(coqTotal[1].value).toBe('TOTAL');

    const coqConsignees = [coqRow1[2].value, coqRow2[2].value, coqRow3[2].value];
    expect(coqConsignees).toContain('AMEX COQUETICAS SHOP');
    expect(coqConsignees).toContain('MARIA LOPEZ COQUETICAS');
    expect(coqConsignees).toContain('COQUETICAS PERU / AMEX COQUETICAS SHOP');

    // AGENCIA AURA (match por sigla de grupo) y JUAN PEREZ PARTICULAR (fuera del Portal)
    const auraIdx = dataCobros.findIndex((r) => (r[1] as CellObject | null)?.value === 'AGENCIA AURA');
    expect(auraIdx).toBeGreaterThan(0);
    expect((dataCobros[auraIdx][2] as CellObject).value).toBe('AMEX AURA JESSENIA');

    const juanIdx = dataCobros.findIndex((r) => (r[1] as CellObject | null)?.value === 'JUAN PEREZ PARTICULAR');
    expect(juanIdx).toBeGreaterThan(0);
    expect((dataCobros[juanIdx][2] as CellObject).value).toBe('JUAN PEREZ PARTICULAR');

    // 3. COBRO CONSOLIDADO unifica las 3 filas de COQUETICAS (2 simples + 1 Multi-WR) en UN SOLO bloque continuo con rowSpan: 3, sin fusionar CONSIGNATARIO TIB
    const consRow1 = dataCobroConsolidado[1] as CellObject[];
    const consRow2 = dataCobroConsolidado[2] as CellObject[];
    const consRow3 = dataCobroConsolidado[3] as CellObject[];
    const consRow4 = dataCobroConsolidado[4] as CellObject[];
    const consRow5 = dataCobroConsolidado[5] as CellObject[];
    const consTotal = dataCobroConsolidado[6] as CellObject[];

    expect(consRow1[0].value).toBe('COQUETICAS');
    expect(consRow1[0].rowSpan).toBe(3);
    expect(consRow1[1].value).toBe('AMEX COQUETICAS SHOP');
    expect(consRow2[0]).toBeNull();
    expect(consRow2[1].value).toBe('MARIA LOPEZ COQUETICAS');
    expect(consRow3[0]).toBeNull();
    expect(consRow3[1].value).toBe('COQUETICAS PERU / AMEX COQUETICAS SHOP');
    expect(consRow3[4].value).toBe('WR000500010 / WR000500011');
    expect(consRow4[0].value).toBe('AGENCIA AURA');
    expect(consRow4[1].value).toBe('AMEX AURA JESSENIA');
    expect(consRow5[0].value).toBe('JUAN PEREZ PARTICULAR');
    expect(consRow5[1].value).toBe('JUAN PEREZ PARTICULAR');
    expect(consTotal[3].value).toBe('SUM(D2:D6)');

    // 4. Toggle desactivado: NO agrupa bajo COQUETICAS pero mantiene la columna CONSIGNATARIO TIB
    const sinAgrupar = generarHojasPlanillaCobros([f1, f2], 'PLANILLA COBROS 26.11.xlsx', {
      resolveCuentaPortal: portalIndex.resolve,
      agruparPorCuentaPortal: false,
    });
    const bloquesNombreSinAgrupar = sinAgrupar.dataCobros
      .map((r) => (r[1] as CellObject | null | undefined)?.value)
      .filter((v) => v && v !== 'NOMBRE' && v !== 'TOTAL' && !String(v).startsWith('COBROS REALIZADOS'));
    expect(bloquesNombreSinAgrupar).toEqual(['AMEX COQUETICAS SHOP', 'MARIA LOPEZ COQUETICAS']);

    // 5. Verificar generación binaria XLSX real sin errores
    const { default: writeXlsxFileNode } = await import('write-excel-file/node');
    const buffer = await writeXlsxFileNode(sheets).toBuffer();
    expect(buffer.byteLength).toBeGreaterThan(1000);
  });

  it('promueve con regla unificada Multi-WR (Portal, repetición >=2x dentro del mismo grupo o en otro grupo), combina los >=2x en mixtos y deja en pendiente solo 1x desconocidos', () => {
    const cuentasPortal: PortalCuentaRule[] = [
      {
        id: 'portal-tabata',
        nombreCuenta: 'TABATA SUAREZ',
        email: 'tabata@test.com',
        exactConsignees: ['AMEX TABATA SUAREZ'],
        groupKeywords: [],
      },
      {
        id: 'portal-aldo',
        nombreCuenta: 'ALDO DEMARINI',
        email: 'aldo@test.com',
        exactConsignees: ['AMEX / GINA DEMARINI'],
        groupKeywords: [],
      },
    ];
    const portalIndex = createPortalCuentaIndex(cuentasPortal);

    const makeGroup = (
      filaOriginal: number,
      wr: string,
      detalles: Array<{ wr: string; cliente: string; peso: number; tracking: string }>
    ): FilaResultadoCobro => ({
      filaOriginal,
      wr,
      wrs: detalles.map((d) => d.wr),
      esMultiWr: true,
      delimiter: ' - ',
      cliente: detalles.map((d) => d.cliente).join(' - '),
      pesoTotal: Math.round(detalles.reduce((s, d) => s + d.peso, 0) * 100) / 100,
      pesoFormateado: detalles.map((d) => d.peso.toFixed(2)).join(' - '),
      tracking: detalles.map((d) => d.tracking).join(' - '),
      tipo: 'BOLSA',
      observaciones: '',
      descripcion: '',
      dni: '',
      encontrado: true,
      matchParcial: false,
      wrsEncontrados: detalles.length,
      totalWrsFila: detalles.length,
      detalles: detalles.map((d) => ({ ...d, tipo: 'BOLSA', encontrado: true })),
    });

    // 1. Grupo homogéneo de Cuenta Portal sin WR simple -> full-match (portal-account)
    const grupoTabataPortal = makeGroup(10, 'WR000505448 - WR000506092', [
      { wr: 'WR000505448', cliente: 'AMEX TABATA SUAREZ', peso: 1.2, tracking: 'T1' },
      { wr: 'WR000506092', cliente: 'AMEX TABATA SUAREZ', peso: 0.8, tracking: 'T2' },
    ]);

    // 2. Grupo homogéneo único de 2 WRs fuera del Portal (AMEX RODRIGO CASTRO) -> >= 2x => full-match (multi-group)
    const grupoRodrigo2x = makeGroup(20, 'WR000506002 - WR000504383', [
      { wr: 'WR000506002', cliente: 'AMEX RODRIGO CASTRO CASTAÑEDA', peso: 0.42, tracking: 'R1' },
      { wr: 'WR000504383', cliente: 'AMEX RODRIGO CASTRO CASTAÑEDA', peso: 5.0, tracking: 'R2' },
    ]);

    // 3. Grupo MIXTO donde NICOLAS aparece 2x y LUIS 1x -> partial-match combinando los 2 de NICOLAS en 1 sola fila y dejando LUIS pendiente
    const grupoMixtoNicolas = makeGroup(30, 'WR000506114 - WR000500863 - WR000503531', [
      { wr: 'WR000506114', cliente: 'AMEX NICOLAS AMASIFUEN DE PAZ', peso: 0.88, tracking: 'N1' },
      { wr: 'WR000500863', cliente: 'AMEX NICOLAS AMASIFUEN DE PAZ', peso: 0.94, tracking: 'N2' },
      { wr: 'WR000503531', cliente: 'AMEX LUIS PORTOCARRERO', peso: 1.56, tracking: 'L1' },
    ]);

    // 4. Grupo MIXTO donde ALDO DEMARINI (Portal 1x) viene junto a ISABEL 1x -> extrae ALDO DEMARINI a Cobro y deja ISABEL pendiente
    const grupoMixtoPortal1x = makeGroup(40, 'WR000505706 - WR000502365', [
      { wr: 'WR000505706', cliente: 'AMEX ISABEL AMEX', peso: 2.22, tracking: 'I1' },
      { wr: 'WR000502365', cliente: 'AMEX / GINA DEMARINI', peso: 0.2, tracking: 'G1' },
    ]);

    // 5. Grupo MIXTO 1x + 1x desconocidos (KAMILA + ANTHONY) -> se mantiene pending
    const grupoDesconocidos1x = makeGroup(50, 'WR000496747 - WR000506054', [
      { wr: 'WR000496747', cliente: 'AMEX KAMILA RAMOS', peso: 1.26, tracking: 'K1' },
      { wr: 'WR000506054', cliente: 'AMEX ANTHONY MOLINA', peso: 0.3, tracking: 'A1' },
    ]);

    // 6. Cliente que aparece 1x en grupo 60 y 1x en grupo 61 (repartido en 2 grupos mixtos) -> elegible (>= 2x total)
    const grupoMixtoCruzado1 = makeGroup(60, 'WR000600001 - WR000600002', [
      { wr: 'WR000600001', cliente: 'AMEX CLIENTE CRUZADO', peso: 1.1, tracking: 'C1' },
      { wr: 'WR000600002', cliente: 'AMEX DESCONOCIDO UNO', peso: 0.5, tracking: 'U1' },
    ]);
    const grupoMixtoCruzado2 = makeGroup(61, 'WR000600003 - WR000600004', [
      { wr: 'WR000600003', cliente: 'AMEX CLIENTE CRUZADO', peso: 2.3, tracking: 'C2' },
      { wr: 'WR000600004', cliente: 'AMEX DESCONOCIDO DOS', peso: 0.6, tracking: 'U2' },
    ]);

    const { dataCruce, dataCobros, dataCobroConsolidado } = generarHojasPlanillaCobros(
      [
        grupoTabataPortal,
        grupoRodrigo2x,
        grupoMixtoNicolas,
        grupoMixtoPortal1x,
        grupoDesconocidos1x,
        grupoMixtoCruzado1,
        grupoMixtoCruzado2,
      ],
      'PLANILLA COBROS 24.11.xlsx',
      {
        resolveCuentaPortal: portalIndex.resolve,
        agruparPorCuentaPortal: true,
      }
    );

    // En COBRO CONSOLIDADO entran: Tabata (1), Rodrigo (1), Nicolas combinado (1), Aldo Demarini (1), Cliente Cruzado (2) = 6 filas (+ header + TOTAL = 8)
    expect(dataCobroConsolidado).toHaveLength(8);
    const wrsEnCobro = dataCobroConsolidado.slice(1, 7).map((r) => (r as CellObject[])[4].value);
    expect(wrsEnCobro).toEqual([
      'WR000505448 / WR000506092',
      'WR000506002 / WR000504383',
      'WR000506114 / WR000500863',
      'WR000502365',
      'WR000600001',
      'WR000600003',
    ]);

    // Verificar combinación de NICOLAS en COBRO DD.MM (1.82 kg en una sola fila)
    const nicolasIdx = dataCobros.findIndex((r) => (r[1] as CellObject | null)?.value === 'AMEX NICOLAS AMASIFUEN DE PAZ');
    expect(nicolasIdx).toBeGreaterThan(0);
    expect((dataCobros[nicolasIdx][3] as CellObject).value).toBe(1.82);
    expect((dataCobros[nicolasIdx][5] as CellObject).value).toBe('WR000506114 / WR000500863');

    // Verificar ALDO DEMARINI promovido por ser Cuenta Portal en mixto
    const aldoIdx = dataCobros.findIndex((r) => (r[1] as CellObject | null)?.value === 'ALDO DEMARINI');
    expect(aldoIdx).toBeGreaterThan(0);
    expect((dataCobros[aldoIdx][2] as CellObject).value).toBe('AMEX / GINA DEMARINI');

    // Los 1x desconocidos NO entraron a Cobros
    const cobrosJson = JSON.stringify(dataCobros);
    expect(cobrosJson).not.toContain('WR000503531'); // Luis Portocarrero 1x
    expect(cobrosJson).not.toContain('WR000505706'); // Isabel 1x
    expect(cobrosJson).not.toContain('WR000496747'); // Kamila 1x
    expect(cobrosJson).not.toContain('WR000600002'); // Desconocido Uno 1x

    const cruceText = JSON.stringify(dataCruce);
    expect(cruceText).toContain('PASADO A COBRO (CUENTA PORTAL)');
    expect(cruceText).toContain('PASADO A COBRO (REPETIDO 2+ WRs)');
  });

  it('detecta WRs repetidos normalizados entre filas (simple/simple, simple/multi-WR) e intra-celda', () => {
    const report = detectDuplicateWrs([
      { filaOriginal: 2, rawWr: '453115', wrs: ['WR000453115'], esMultiWr: false, consignatario: 'ANA PEREZ' },
      { filaOriginal: 5, rawWr: 'WR000453115', wrs: ['WR000453115'], esMultiWr: false, consignatario: 'ANA PEREZ' },
      {
        filaOriginal: 8,
        rawWr: 'WR000900001 - WR000900001',
        wrs: ['WR000900001', 'WR000900001'],
        esMultiWr: true,
        consignatario: 'LUIS DIAZ',
      },
      {
        filaOriginal: 12,
        rawWr: 'WR000453115 / WR000777777',
        wrs: ['WR000453115', 'WR000777777'],
        esMultiWr: true,
        consignatario: 'ANA PEREZ',
      },
    ]);

    expect(report.totalWrsUnicosRepetidos).toBe(2);
    expect(report.totalOcurrenciasExtra).toBe(3); // WR000453115 (+2) + WR000900001 (+1)
    expect(Array.from(report.affectedFilasOriginales).sort((a, b) => a - b)).toEqual([2, 5, 8, 12]);

    const g453 = report.byWr.get('WR000453115')!;
    expect(g453.totalOcurrencias).toBe(3);
    expect(g453.filasOriginales).toEqual([2, 5, 12]);
    expect(g453.soloIntraCelda).toBe(false);

    const g900 = report.byWr.get('WR000900001')!;
    expect(g900.totalOcurrencias).toBe(2);
    expect(g900.filasOriginales).toEqual([8]);
    expect(g900.tieneRepetidoIntraCelda).toBe(true);
    expect(g900.soloIntraCelda).toBe(true);

    const occ1 = report.byOccurrenceKey.get(makeWrOccurrenceKey(2, 0))!;
    expect(occ1.occurrenceNumber).toBe(1);
    expect(occ1.otrasFilas).toEqual([5, 12]);
    const occ3 = report.byOccurrenceKey.get(makeWrOccurrenceKey(12, 0))!;
    expect(occ3.occurrenceNumber).toBe(3);
  });

  it('en Cruce Planilla conserva todas las filas con aviso lila, mientras COBRO DD.MM y COBRO CONSOLIDADO conservan solo la 1ª ocurrencia elegible (recalculando Multi-WR)', () => {
    const makeSimple = (
      filaOriginal: number,
      cliente: string,
      wr: string,
      peso: number,
      tracking: string,
      extra?: Partial<FilaResultadoCobro>
    ): FilaResultadoCobro => ({
      filaOriginal,
      wr,
      wrs: [wr],
      esMultiWr: false,
      delimiter: '',
      cliente,
      pesoTotal: peso,
      pesoFormateado: peso.toFixed(2),
      tracking,
      tipo: 'CAJA',
      observaciones: '',
      descripcion: '',
      dni: '',
      encontrado: true,
      matchParcial: false,
      wrsEncontrados: 1,
      totalWrsFila: 1,
      detalles: [{ wr, cliente, tracking, tipo: 'CAJA', peso, encontrado: true }],
      ...extra,
    });

    const makeGroup = (
      filaOriginal: number,
      rawWr: string,
      items: Array<{ wr: string; cliente: string; peso: number; tracking: string }>
    ): FilaResultadoCobro => {
      const total = Math.round(items.reduce((s, x) => s + x.peso, 0) * 100) / 100;
      return {
        filaOriginal,
        wr: rawWr,
        wrs: items.map((x) => x.wr),
        esMultiWr: true,
        delimiter: ' / ',
        cliente: items.map((x) => x.cliente).join(' / '),
        pesoTotal: total,
        pesoFormateado: items.map((x) => x.peso.toFixed(2)).join(' / '),
        tracking: items.map((x) => x.tracking).join(' / '),
        tipo: 'CAJA',
        observaciones: '',
        descripcion: '',
        dni: '',
        encontrado: true,
        matchParcial: false,
        wrsEncontrados: items.length,
        totalWrsFila: items.length,
        detalles: items.map((x) => ({ ...x, tipo: 'CAJA', encontrado: true })),
      };
    };

    const filas: FilaResultadoCobro[] = [
      // Caso 1: Pending multi-WR en fila 5 con WR000999001 (ningún cliente tiene WR simple) -> NO califica para Cobro
      makeGroup(5, 'WR000999001 / WR000999002', [
        { wr: 'WR000999001', cliente: 'DESCONOCIDO PENDIENTE', peso: 1.0, tracking: 'PEND1' },
        { wr: 'WR000999002', cliente: 'DESCONOCIDO B', peso: 1.0, tracking: 'PEND2' },
      ]),
      // Caso 2: Simple WR000100001 en fila 10 (1ª ocurrencia elegible) — además normalizado
      makeSimple(10, 'CLIENTE ALFA', 'WR000100001', 2.0, 'T1', {
        wrOriginal: '100001',
        wrsNormalizados: [{ original: '100001', normalizado: 'WR000100001', motivo: 'sin-prefijo' }],
      }),
      // Caso 1 (cont): Simple WR000999001 en fila 12 (distinto cliente) -> 1ª elegible en Cobro (fila 5 era pendiente)
      makeSimple(12, 'CLIENTE GAMA', 'WR000999001', 1.5, 'T999'),
      // Caso 2 (cont): Simple repetido WR000100001 en fila 14 -> omitido en Cobro
      makeSimple(14, 'CLIENTE ALFA', 'WR000100001', 2.0, 'T1-DUP'),
      // Caso 3: Multi-WR elegible en fila 20 con WR000100001 (repetido) + WR000100002 (nuevo) -> recalcula solo a WR000100002 (3.25 kg)
      makeGroup(20, 'WR000100001 / WR000100002', [
        { wr: 'WR000100001', cliente: 'CLIENTE ALFA', peso: 2.0, tracking: 'T1-GRP' },
        { wr: 'WR000100002', cliente: 'CLIENTE ALFA', peso: 3.25, tracking: 'T2-OK' },
      ]),
      // Caso 4: Intra-celda repetido elegible WR000500005 / WR000500005 en fila 25 -> queda solo 1x (4.00 kg)
      makeGroup(25, 'WR000500005 / WR000500005', [
        { wr: 'WR000500005', cliente: 'CLIENTE BETA', peso: 4.0, tracking: 'TB1' },
        { wr: 'WR000500005', cliente: 'CLIENTE BETA', peso: 4.0, tracking: 'TB1' },
      ]),
    ];

    const { dataCruce, dataCobros, dataCobroConsolidado } = generarHojasPlanillaCobros(
      filas,
      'PLANILLA COBROS 23.12.xlsx'
    );

    // 1. Cruce Planilla conserva TODO y agrega banner lila + nota + tabla resumen
    const cruceStr = JSON.stringify(dataCruce);
    expect(cruceStr).toContain('AVISO DE WRS REPETIDOS:');
    expect(cruceStr).toContain('AVISO DE WRS REPETIDOS EN EL INSTRUCTIVO');
    expect(cruceStr).toContain('WR original: 100001 → WR000100001'); // preserva nota de normalización
    expect(cruceStr).toContain('Omitido en Cobro');
    expect(cruceStr).toContain('#F3E8FF'); // resaltado lila
    expect(cruceStr).toContain('T1-DUP'); // la fila repetida sigue intacta en Cruce Planilla

    // 2. COBRO CONSOLIDADO deduplicado en orden de filaOriginal entre elegibles:
    // fila 10: WR000100001 (2.00)
    // fila 12: WR000999001 (1.50)  <- entró porque fila 5 era pendiente!
    // fila 14: omitida
    // fila 20: WR000100002 (3.25)  <- WR000100001 quitado y recalculado!
    // fila 25: WR000500005 (4.00)  <- intra-celda deduplicado!
    const consolidadoRows = dataCobroConsolidado.slice(1, -1) as CellObject[][];
    expect(consolidadoRows).toHaveLength(4);
    expect(consolidadoRows.map((r) => [r[0]?.value ?? null, r[2].value, r[4].value, r[5].value])).toEqual([
      ['CLIENTE ALFA', 2.0, 'WR000100001', 'T1'],
      [null, 3.25, 'WR000100002', 'T2-OK'],
      ['CLIENTE GAMA', 1.5, 'WR000999001', 'T999'],
      ['CLIENTE BETA', 4.0, 'WR000500005', 'TB1'],
    ]);

    // 3. COBRO DD.MM tampoco contiene el duplicado T1-DUP ni doble WR000500005
    const cobrosStr = JSON.stringify(dataCobros);
    expect(cobrosStr).not.toContain('T1-DUP');
    expect(cobrosStr).not.toContain('T1-GRP');
    expect(cobrosStr).toContain('WR000100002');
    expect(cobrosStr).toContain('T2-OK');
    expect(cobrosStr).toContain('WR000999001');
    const wr5Matches = cobrosStr.match(/WR000500005/g) || [];
    expect(wr5Matches).toHaveLength(1);
  });

  it('deduplicateBillingRowsByWr omite la fila Multi-WR completa cuando todos sus WRs ya se cobraron antes', () => {
    const simple1: FilaResultadoCobro = {
      filaOriginal: 1,
      wr: 'WR000111111',
      wrs: ['WR000111111'],
      esMultiWr: false,
      delimiter: '',
      cliente: 'C1',
      pesoTotal: 1,
      pesoFormateado: '1.00',
      tracking: 'A',
      tipo: 'CAJA',
      observaciones: '',
      descripcion: '',
      dni: '',
      encontrado: true,
      matchParcial: false,
      wrsEncontrados: 1,
      totalWrsFila: 1,
      detalles: [{ wr: 'WR000111111', cliente: 'C1', tracking: 'A', tipo: 'CAJA', peso: 1, encontrado: true }],
    };
    const simple2: FilaResultadoCobro = { ...simple1, filaOriginal: 2, wr: 'WR000222222', wrs: ['WR000222222'], tracking: 'B', detalles: [{ wr: 'WR000222222', cliente: 'C1', tracking: 'B', tipo: 'CAJA', peso: 1, encontrado: true }] };
    const multiAllDup: FilaResultadoCobro = {
      ...simple1,
      filaOriginal: 3,
      wr: 'WR000111111 / WR000222222',
      wrs: ['WR000111111', 'WR000222222'],
      esMultiWr: true,
      delimiter: ' / ',
      pesoTotal: 2,
      detalles: [
        { wr: 'WR000111111', cliente: 'C1', tracking: 'A', tipo: 'CAJA', peso: 1, encontrado: true, origDetalleIndex: 0 },
        { wr: 'WR000222222', cliente: 'C1', tracking: 'B', tipo: 'CAJA', peso: 1, encontrado: true, origDetalleIndex: 1 },
      ],
    };

    const res = deduplicateBillingRowsByWr([simple1, simple2, multiAllDup]);
    expect(res.rows).toHaveLength(2);
    expect(res.omittedWrCount).toBe(2);
    expect(res.omittedOccurrenceKeys.has('3::0')).toBe(true);
    expect(res.omittedOccurrenceKeys.has('3::1')).toBe(true);
  });

  it('parseInstructivo informa wrsRepetidos y totalOcurrenciasRepetidasExtra al leer el archivo .xlsx', async () => {
    const { default: writeXlsxFileNode } = await import('write-excel-file/node');
    const sheetData = [
      [{ value: 'WR' }, { value: 'CONSIGNATARIO' }],
      [{ value: '453115' }, { value: 'ANA' }],
      [{ value: 'WR000453115' }, { value: 'ANA' }],
      [{ value: 'WR000123456-WR000123456' }, { value: 'LUIS' }],
    ];
    const buffer = await writeXlsxFileNode(sheetData).toBuffer();
    const arrayBuffer = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer;

    const parsed = await parseInstructivo(arrayBuffer, 'INSTRUCTIVO PRUEBA.xlsx');
    expect(parsed.wrsRepetidos).toEqual(['WR000453115', 'WR000123456']);
    expect(parsed.totalOcurrenciasRepetidasExtra).toBe(2);
    expect(parsed.totalFilas).toBe(3); // No se elimina ninguna fila
  });
});
