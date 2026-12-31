import { describe, expect, it } from 'vitest';
import {
  buildComparisonExcelRows,
  buildThreeColumnTsv,
  compareWrLists,
  DEFAULT_COMPARISON_OPTIONS,
} from '../../features/herramientas/utils/wrComparator';

describe('wrComparator', () => {
  it('detecta diferencias en ambas direcciones y coincidencias en modo WRs inteligente', () => {
    const col1 = `
      WR000512739
      wr 000512740
      WR000512741
      WR000512739
    `;
    const col2 = `
      512740
      WR000512741 / WR000522598
      522599
      522598
    `;

    const res = compareWrLists(col1, col2, DEFAULT_COMPARISON_OPTIONS);

    expect(res.col1.uniqueItems).toEqual(['WR000512739', 'WR000512740', 'WR000512741']);
    expect(res.col1.duplicateOccurrences).toBe(1);
    expect(res.col2.uniqueItems).toEqual(['WR000512740', 'WR000512741', 'WR000522598', 'WR000522599']);
    expect(res.col2.duplicateOccurrences).toBe(1);

    expect(res.onlyInCol2).toEqual(['WR000522598', 'WR000522599']);
    expect(res.onlyInCol1).toEqual(['WR000512739']);
    expect(res.inBoth).toEqual(['WR000512740', 'WR000512741']);
  });

  it('reporta líneas sin WR válido en ignoredLines (ej. código de barras 13 dígitos)', () => {
    const res = compareWrLists('WR000512739', '5099020512739\nWR000512739', DEFAULT_COMPARISON_OPTIONS);
    expect(res.col2.ignoredLines).toEqual(['5099020512739']);
    expect(res.onlyInCol2).toEqual([]);
    expect(res.onlyInCol1).toEqual([]);
    expect(res.inBoth).toEqual(['WR000512739']);
  });

  it('no autocompleta números cortos cuando autocompleteShortWr es false', () => {
    const res = compareWrLists('WR000512739', '512739\nWR000512740', {
      mode: 'wr-smart',
      autocompleteShortWr: false,
      ignoreCase: true,
    });
    expect(res.col2.uniqueItems).toEqual(['WR000512740']);
    expect(res.col2.ignoredLines).toEqual(['512739']);
  });

  it('soporta modo exacto con ignoreCase configurable', () => {
    const insensitive = compareWrLists('1Z999AA101\nABC-02', '1z999aa101\nXYZ-99', {
      mode: 'exact',
      autocompleteShortWr: false,
      ignoreCase: true,
    });
    expect(insensitive.inBoth).toEqual(['1z999aa101']);
    expect(insensitive.onlyInCol2).toEqual(['XYZ-99']);
    expect(insensitive.onlyInCol1).toEqual(['ABC-02']);

    const sensitive = compareWrLists('1Z999AA101', '1z999aa101', {
      mode: 'exact',
      autocompleteShortWr: false,
      ignoreCase: false,
    });
    expect(sensitive.inBoth).toEqual([]);
    expect(sensitive.onlyInCol2).toEqual(['1z999aa101']);
  });

  it('genera TSV de 3 columnas y filas Excel correctamente', () => {
    const res = compareWrLists('WR000500001\nWR000500002', 'WR000500002\nWR000500003');
    const tsv = buildThreeColumnTsv(res, 'Sistema', 'Físico', 'only-col2');
    expect(tsv.split('\n')).toEqual([
      'Sistema\tFísico\tEn Físico pero NO en Sistema',
      'WR000500001\tWR000500002\tWR000500003',
      'WR000500002\tWR000500003\t',
    ]);

    const tsvBoth = buildThreeColumnTsv(res, 'Sistema', 'Físico', 'both-sides');
    expect(tsvBoth.split('\n')[0]).toBe('Sistema\tFísico\tSolo en Físico\tSolo en Sistema');

    const excelRows = buildComparisonExcelRows(res, 'Sistema', 'Físico');
    expect(excelRows).toHaveLength(2);
    expect(excelRows[0]['Solo en Físico (NO en Sistema)']).toBe('WR000500003');
    expect(excelRows[0]['Solo en Sistema (NO en Físico)']).toBe('WR000500001');
    expect(excelRows[0]['Coinciden (en ambas)']).toBe('WR000500002');
  });
});
