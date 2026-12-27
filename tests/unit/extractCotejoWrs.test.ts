import { describe, expect, it } from 'vitest';
import {
  extractCotejoWrs,
  filterExtractedWrsByCliente,
  formatExtractedWrsPlain,
  formatExtractedWrsWithClient,
  getClientOptionsForEntries,
} from '@/features/live-sheets/utils/extractCotejoWrs';
import type { SheetRow } from '@/features/live-sheets/types';

function makeRow(partial: Partial<SheetRow> & { id: string }): SheetRow {
  return {
    nombre: '',
    codigoWarehouse: '',
    codigoTib: '',
    codigoEscaneado: '',
    estado: '',
    nombreEscaneado: '',
    isManifestFound: false,
    ...partial,
  };
}

describe('Módulo 02 Amex Excel — Extracción de WRs Correctos / Faltantes / No Encontrados', () => {
  it('clasifica correctos, faltantes y no encontrados, separa multi-WR, normaliza y deduplica', () => {
    const rows: SheetRow[] = [
      makeRow({
        id: 'r1',
        rawIndex: 0,
        nombre: 'coqueticas',
        codigoWarehouse: 'WR000506505',
        isManifestFound: true,
        codigoEscaneado: 'WR000513332',
        estado: 'ENCONTRADO',
      }),
      makeRow({
        id: 'r2',
        rawIndex: 1,
        nombre: '', // hereda 'coqueticas' desde Col A
        codigoWarehouse: '508345 - WR000524115', // multi-WR con código corto
        isManifestFound: true,
        codigoEscaneado: 'WR000518700',
        estado: 'NO ENCONTRADO',
      }),
      makeRow({
        id: 'r3',
        rawIndex: 2,
        nombre: 'coqueticas',
        codigoWarehouse: 'WR000506505', // duplicado en manifiesto -> deduplicado
        isManifestFound: true,
        codigoEscaneado: 'WR000518700', // duplicado no encontrado -> deduplicado
        estado: 'NO ENCONTRADO',
      }),
      makeRow({
        id: 'r4',
        rawIndex: 3,
        nombre: 'AMEX CARLOS',
        codigoWarehouse: 'WR000521941',
        isManifestFound: false, // faltante
        codigoEscaneado: '503339',
        estado: 'NO ENCONTRADO',
      }),
      makeRow({
        id: 'r5',
        rawIndex: 4,
        nombre: 'AMEX CARLOS',
        codigoWarehouse: 'WR000524133',
        isManifestFound: true,
      }),
    ];

    const inherited = new Map<string, string>([
      ['idx-0', 'coqueticas'],
      ['idx-1', 'coqueticas'],
      ['idx-2', 'coqueticas'],
      ['idx-3', 'AMEX CARLOS'],
      ['idx-4', 'AMEX CARLOS'],
    ]);

    const res = extractCotejoWrs({
      sheetRows: rows,
      inheritedConsignees: inherited,
      templateMode: 'COTEJO',
    });

    expect(res.correctos.map((e) => e.wr)).toEqual([
      'WR000506505',
      'WR000508345',
      'WR000524115',
      'WR000524133',
    ]);
    expect(res.correctos[1].cliente).toBe('coqueticas');
    expect(res.correctos[3].cliente).toBe('AMEX CARLOS');

    expect(res.faltantes.map((e) => e.wr)).toEqual(['WR000521941']);
    expect(res.faltantes[0].cliente).toBe('AMEX CARLOS');

    expect(res.noEncontrados.map((e) => e.wr)).toEqual([
      'WR000518700',
      'WR000503339',
    ]);

    // Total = Col B (en orden: 4 únicos) + No Encontrados de Col D (2 únicos)
    expect(res.total.map((e) => `${e.wr}:${e.estado}`)).toEqual([
      'WR000506505:CORRECTO',
      'WR000508345:CORRECTO',
      'WR000524115:CORRECTO',
      'WR000521941:FALTANTE',
      'WR000524133:CORRECTO',
      'WR000518700:NO ENCONTRADO',
      'WR000503339:NO ENCONTRADO',
    ]);

    const clients = getClientOptionsForEntries(res.correctos);
    expect(clients).toEqual([
      { nombre: 'AMEX CARLOS', count: 1 },
      { nombre: 'coqueticas', count: 3 },
    ]);

    const onlyCoqueticas = filterExtractedWrsByCliente(res.correctos, 'coqueticas');
    expect(formatExtractedWrsPlain(onlyCoqueticas)).toBe(
      'WR000506505\nWR000508345\nWR000524115'
    );
    expect(formatExtractedWrsWithClient(onlyCoqueticas)).toBe(
      'coqueticas\tWR000506505\ncoqueticas\tWR000508345\ncoqueticas\tWR000524115'
    );
  });

  it('soporta plantilla WR_LOOKUP y devuelve vacío en BLANK', () => {
    const lookupRows: SheetRow[] = [
      makeRow({
        id: 'l1',
        nombre: 'AMEX ANA',
        codigoWarehouse: 'WR000490833',
        estado: 'ENCONTRADO',
      }),
      makeRow({
        id: 'l2',
        nombre: 'NO ENCONTRADO EN BD',
        codigoWarehouse: '490999',
        estado: 'NO ENCONTRADO',
      }),
    ];

    const lookupRes = extractCotejoWrs({
      sheetRows: lookupRows,
      templateMode: 'WR_LOOKUP',
    });

    expect(lookupRes.correctos).toHaveLength(1);
    expect(lookupRes.correctos[0].wr).toBe('WR000490833');
    expect(lookupRes.faltantes).toHaveLength(0);
    expect(lookupRes.noEncontrados.map((e) => e.wr)).toEqual(['WR000490999']);
    expect(lookupRes.total.map((e) => e.wr)).toEqual(['WR000490833', 'WR000490999']);

    const blankRes = extractCotejoWrs({
      sheetRows: lookupRows,
      templateMode: 'BLANK',
    });
    expect(blankRes).toEqual({ total: [], correctos: [], faltantes: [], noEncontrados: [] });
  });
});
