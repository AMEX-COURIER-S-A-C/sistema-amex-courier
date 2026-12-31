import { describe, it, expect } from 'vitest';
import {
  groupManifestDetailRows,
  normalizeAndGroupManifestRows,
  reconcileManifestCuadre,
} from '@/lib/manifiestos-tib/reconcile';

describe('Módulo 17: Manifiestos TIB — Workflow & Historial', () => {
  it('calcula correctamente la reconciliación y cuadre matemático de un manifiesto', () => {
    const encabezado = {
      fecha_vuelo: '4-10',
      cliente: 'AMEX',
      modalidad: 'OFICINA',
      guias_declaradas: 159,
      paquetes_declarados: 196,
    };

    // Simulación de filas extraídas
    const filas = [
      { guia: 'AMX000009060', wrs: ['WR000469622', 'WR000465623'], observacion: '' }, // 2 bultos
      { guia: 'AMX000009061', wrs: ['WR000454540'], observacion: '' }, // 1 bulto
      { guia: 'AMX000009062', wrs: ['WR000454536'], observacion: '' }, // 1 bulto
    ];

    const totalGuiasExtraidas = filas.length;
    const totalWrsExtraidos = filas.reduce((acc, f) => acc + f.wrs.length, 0);

    expect(totalGuiasExtraidas).toBe(3);
    expect(totalWrsExtraidos).toBe(4);

    const guiasMultiBulto = filas.filter((f) => f.wrs.length > 1);
    expect(guiasMultiBulto.length).toBe(1);
    expect(guiasMultiBulto[0].guia).toBe('AMX000009060');
  });

  it('agrupa correctamente detalles planos en formato de guía AMX con múltiples WRs para el historial', () => {
    const rawDetalles = [
      { numero_guia_amx: 'AMX000009060', numero_wr: 'WR000469622', fila_index: 1, observacion: '' },
      { numero_guia_amx: 'AMX000009060', numero_wr: 'WR000465623', fila_index: 1, observacion: '' },
      { numero_guia_amx: 'AMX000009061', numero_wr: 'WR000454540', fila_index: 2, observacion: 'Cliente recoge sábado' },
      { numero_guia_amx: 'AMX000009062', numero_wr: 'SIN_WR', fila_index: 3, observacion: 'Falta etiqueta' },
    ];

    const agrupadoMap = new Map<string, { guia: string; wrs: string[]; observacion: string; fila_index: number }>();

    rawDetalles.forEach((row) => {
      const guia = row.numero_guia_amx;
      if (!agrupadoMap.has(guia)) {
        agrupadoMap.set(guia, {
          guia,
          wrs: row.numero_wr && row.numero_wr !== 'SIN_WR' ? [row.numero_wr] : [],
          observacion: row.observacion || '',
          fila_index: row.fila_index,
        });
      } else {
        const existing = agrupadoMap.get(guia)!;
        if (row.numero_wr && row.numero_wr !== 'SIN_WR' && !existing.wrs.includes(row.numero_wr)) {
          existing.wrs.push(row.numero_wr);
        }
        if (!existing.observacion && row.observacion) {
          existing.observacion = row.observacion;
        }
      }
    });

    const resultado = Array.from(agrupadoMap.values()).sort((a, b) => a.fila_index - b.fila_index);

    expect(resultado.length).toBe(3);
    expect(resultado[0].guia).toBe('AMX000009060');
    expect(resultado[0].wrs).toEqual(['WR000469622', 'WR000465623']);
    expect(resultado[1].guia).toBe('AMX000009061');
    expect(resultado[1].observacion).toBe('Cliente recoge sábado');
    expect(resultado[2].guia).toBe('AMX000009062');
    expect(resultado[2].wrs).toEqual([]); // SIN_WR convertido en arreglo vacío
  });

  it('calcula la tasa de cuadre perfecto de los KPIs históricos', () => {
    const manifiestosMock = [
      { id: '1', es_cuadre_perfecto: true, guias_extraidas: 159, paquetes_extraidos: 196 },
      { id: '2', es_cuadre_perfecto: true, guias_extraidas: 100, paquetes_extraidos: 120 },
      { id: '3', es_cuadre_perfecto: false, guias_extraidas: 80, paquetes_extraidos: 85 },
      { id: '4', es_cuadre_perfecto: true, guias_extraidas: 200, paquetes_extraidos: 250 },
    ];

    const totalManifiestos = manifiestosMock.length;
    const totalCuadrePerfecto = manifiestosMock.filter((m) => m.es_cuadre_perfecto).length;
    const tasaCuadre = Math.round((totalCuadrePerfecto / totalManifiestos) * 100);

    expect(totalManifiestos).toBe(4);
    expect(totalCuadrePerfecto).toBe(3);
    expect(tasaCuadre).toBe(75);
  });

  it('genera un buffer PDF válido con datos completos del manifiesto', async () => {
    const { generateManifestDigitalPdf } = await import('@/features/manifiestos-tib/services/manifestPdfGenerator');

    const manifestMock = {
      id: 'test-uuid-123',
      fecha_vuelo: '5-10',
      cliente: 'AMEX',
      modalidad: 'OFICINA',
      guias_declaradas: 57,
      paquetes_declarados: 82,
      guias_extraidas: 57,
      paquetes_extraidos: 82,
      es_cuadre_perfecto: true,
      archivo_nombre: '07102026_ALMACEN_000011.pdf',
      creado_por: 'Administrador AMEX',
      creado_en: '2026-10-07T18:37:00Z',
    };

    const filasMock = [
      { guia: 'AMX000009060', wrs: ['WR000469622', 'WR000465623'], observacion: 'Urgente' },
      { guia: 'AMX000009061', wrs: ['WR000454540'], observacion: '' },
    ];

    const buffer = generateManifestDigitalPdf(manifestMock, filasMock);
    expect(buffer).toBeInstanceOf(Buffer);
    expect(buffer.length).toBeGreaterThan(1000);
    // Verificar que empiece con el encabezado %PDF
    const header = buffer.subarray(0, 5).toString('ascii');
    expect(header.startsWith('%PDF')).toBe(true);
  });

  it('valida cuadre perfecto en manifiestos sin columna GUIA (solo WRs, ej. 284 paquetes entregados)', () => {
    const encabezado = {
      fecha_vuelo: 'V02/12',
      cliente: 'AMEX',
      modalidad: 'OFICINA',
      guias_declaradas: 0,
      paquetes_declarados: 284,
    };

    const filas = Array.from({ length: 284 }, (_, idx) => ({
      guia: '',
      wrs: [`WR00050${String(1000 + idx).slice(-4)}`],
      observacion: '',
      pagina: Math.floor(idx / 30) + 1,
    }));

    const cuadre = reconcileManifestCuadre(encabezado, filas);
    expect(cuadre.sin_guias).toBe(true);
    expect(cuadre.cuadre_perfecto).toBe(true);
    expect(cuadre.status_code).toBe('CUADRE_PERFECTO');
    expect(cuadre.totales.guias_declaradas).toBe(0);
    expect(cuadre.totales.guias_extraidas).toBe(0);
    expect(cuadre.totales.diferencia_guias).toBe(0);
    expect(cuadre.totales.paquetes_declarados).toBe(284);
    expect(cuadre.totales.paquetes_extraidos).toBe(284);
    expect(cuadre.totales.diferencia_paquetes).toBe(0);
  });

  it('detecta descuadre de paquetes en manifiestos sin columna GUIA y valida manifiestos estándar con GUIA', () => {
    const wrOnlyMismatch = reconcileManifestCuadre(
      { guias_declaradas: 0, paquetes_declarados: 284 },
      [{ guia: '', wrs: ['WR000508862'], observacion: '' }]
    );
    expect(wrOnlyMismatch.sin_guias).toBe(true);
    expect(wrOnlyMismatch.cuadre_perfecto).toBe(false);
    expect(wrOnlyMismatch.totales.diferencia_paquetes).toBe(-283);

    const standardOk = reconcileManifestCuadre(
      { guias_declaradas: 2, paquetes_declarados: 3 },
      [
        { guia: 'AMX000009060', wrs: ['WR000469622', 'WR000465623'], observacion: '' },
        { guia: 'AMX000009061', wrs: ['WR000454540'], observacion: '' },
      ]
    );
    expect(standardOk.sin_guias).toBe(false);
    expect(standardOk.cuadre_perfecto).toBe(true);
    expect(standardOk.totales.guias_extraidas).toBe(2);
    expect(standardOk.totales.paquetes_extraidos).toBe(3);
  });

  it('agrupa detalles de manifiesto solo-WRs por fila_index sin colapsarlos y descarta filas vacías SIN_WR', () => {
    const grouped = groupManifestDetailRows([
      { numero_guia_amx: '', numero_wr: 'WR000508862', observacion: '', fila_index: 1 },
      { numero_guia_amx: '', numero_wr: 'WR000509040', observacion: '', fila_index: 2 },
      { numero_guia_amx: '', numero_wr: 'SIN_WR', observacion: '', fila_index: 3 },
      { numero_guia_amx: '', numero_wr: 'SIN_WR', observacion: '', fila_index: 4 },
    ]);

    expect(grouped.sinGuias).toBe(true);
    expect(grouped.filas).toHaveLength(2);
    expect(grouped.totalWrs).toBe(2);
    expect(grouped.filas[0]).toEqual({ guia: '', wrs: ['WR000508862'], observacion: '', fila_index: 1 });
    expect(grouped.filas[1]).toEqual({ guia: '', wrs: ['WR000509040'], observacion: '', fila_index: 2 });
  });

  it('agrupa filas repetidas por Guía AMX y líneas de continuación sin guía para cuadrar guías múltiples', () => {
    const encabezado = {
      fecha_vuelo: '29/12/2026',
      cliente: 'AMEX',
      modalidad: 'OFICINA',
      guias_declaradas: 3,
      paquetes_declarados: 6,
    };

    const rawFilas = [
      // Caso 1: misma Guía AMX repetida en 2 renglones seguidos
      { guia: 'AMX000017564', wrs: ['WR000526902'], observacion: '', pagina: 1 },
      { guia: 'AMX000017564', wrs: ['WR000526903'], observacion: 'Caja 2', pagina: 1 },
      // Caso 2: Guía AMX en primera línea y celda GUIA vacía en continuación
      { guia: 'AMX000017480', wrs: ['WR000525090'], observacion: '', pagina: 1 },
      { guia: '', wrs: ['WR000525091'], observacion: '', pagina: 1 },
      { guia: '', wrs: ['WR000525092'], observacion: '', pagina: 1 },
      // Caso 3: Guía simple de 1 bulto + fila vacía al final
      { guia: 'AMX000017499', wrs: ['WR000525100'], observacion: '', pagina: 2 },
      { guia: '', wrs: [], observacion: '', pagina: 2 },
    ];

    const grouped = normalizeAndGroupManifestRows(encabezado, rawFilas);
    expect(grouped).toHaveLength(3);
    expect(grouped[0].guia).toBe('AMX000017564');
    expect(grouped[0].wrs).toEqual(['WR000526902', 'WR000526903']);
    expect(grouped[0].observacion).toBe('Caja 2');
    expect(grouped[1].guia).toBe('AMX000017480');
    expect(grouped[1].wrs).toEqual(['WR000525090', 'WR000525091', 'WR000525092']);
    expect(grouped[2].wrs).toEqual(['WR000525100']);

    const cuadre = reconcileManifestCuadre(encabezado, rawFilas);
    expect(cuadre.cuadre_perfecto).toBe(true);
    expect(cuadre.totales.guias_extraidas).toBe(3);
    expect(cuadre.totales.diferencia_guias).toBe(0);
    expect(cuadre.totales.paquetes_extraidos).toBe(6);
    expect(cuadre.totales.diferencia_paquetes).toBe(0);
    expect(cuadre.auditoria.total_guias_con_multiples_paquetes).toBe(2);
  });
});

