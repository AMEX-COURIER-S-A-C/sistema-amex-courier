import { describe, it, expect } from 'vitest';
import {
  DEFAULT_DELIMITERS,
  detectMultiColumnPaste,
  extractTokensFromCell,
  parseDelimitedRows,
  processSingleColumnInput,
  processTableInput,
  tableResultToTsv,
  toCsvBlobContent,
} from '@/features/herramientas/utils/wrSeparator';

describe('Módulo 19 Herramientas — Separador de WRs', () => {
  describe('parseDelimitedRows (TSV con celdas multilínea de Excel)', () => {
    it('mantiene celdas multilínea entre comillas como una sola celda', () => {
      const input = `wr\r\n"WR000513346-\r\nWR000513369"\r\nWR000511726\r\n`;
      const rows = parseDelimitedRows(input, '\t');
      expect(rows).toEqual([
        ['wr'],
        ['WR000513346-\r\nWR000513369'],
        ['WR000511726'],
      ]);
    });

    it('soporta tablas multi-columna con comillas escapadas y saltos internos', () => {
      const input = `N°\twr\tTracking\n4\t"WR000513344-\nWR000513342-\nWR000513340-\nWR000513337"\t"BUX ""A"""\n6\tWR000509966\t1Z999`;
      const rows = parseDelimitedRows(input, '\t');
      expect(rows.length).toBe(3);
      expect(rows[1][0]).toBe('4');
      expect(rows[1][1]).toBe('WR000513344-\nWR000513342-\nWR000513340-\nWR000513337');
      expect(rows[1][2]).toBe('BUX "A"');
    });
  });

  describe('extractTokensFromCell', () => {
    it('extrae WRs en modo inteligente tolerando minúsculas, espacios y separadores variados', () => {
      const res = extractTokensFromCell(
        'wr 000513346 / WR-000513369,WR000513344-WR000513342;WR000513340WR000513337',
        { mode: 'wr-smart', delimiters: DEFAULT_DELIMITERS, uppercase: true }
      );
      expect(res).toEqual([
        'WR000513346',
        'WR000513369',
        'WR000513344',
        'WR000513342',
        'WR000513340',
        'WR000513337',
      ]);
    });

    it('ignora ruido de WhatsApp (divisores, fechas, nombres, encabezados)', () => {
      const res = extractTokensFromCell(
        '[12:46, 23/12/2026] Kenneth Maldonado: ---------------- wr WR000519858 / WR000519856',
        { mode: 'wr-smart', delimiters: DEFAULT_DELIMITERS, uppercase: true }
      );
      expect(res).toEqual(['WR000519858', 'WR000519856']);
    });

    it('en modo separador libre divide trackings respetando delimitadores desactivados', () => {
      const res = extractTokensFromCell('ab-123, cd-456 / ef-789', {
        mode: 'free-delimiter',
        delimiters: { ...DEFAULT_DELIMITERS, hyphen: false },
        uppercase: true,
      });
      expect(res).toEqual(['AB-123', 'CD-456', 'EF-789']);
    });

    it('en modo separador libre respeta mayúsculas desactivado', () => {
      const res = extractTokensFromCell('abc1,abc2', {
        mode: 'free-delimiter',
        delimiters: DEFAULT_DELIMITERS,
        uppercase: false,
      });
      expect(res).toEqual(['abc1', 'abc2']);
    });
  });

  describe('processSingleColumnInput', () => {
    it('procesa columna de Excel y WhatsApp manteniendo orden original y reportando duplicados', () => {
      const input = [
        'wr',
        '----------------',
        '"WR000513346-\nWR000513369"',
        'WR000519858 / WR000519856',
        'WR000513346',
        'WR000519860, WR000519861',
      ].join('\n');

      const withoutDedup = processSingleColumnInput(input, {
        mode: 'wr-smart',
        delimiters: DEFAULT_DELIMITERS,
        deduplicate: false,
        uppercase: true,
      });

      expect(withoutDedup.items).toEqual([
        'WR000513346',
        'WR000513369',
        'WR000519858',
        'WR000519856',
        'WR000513346',
        'WR000519860',
        'WR000519861',
      ]);
      expect(withoutDedup.stats.sourceEntries).toBe(6);
      expect(withoutDedup.stats.ignoredEntries).toBe(2);
      expect(withoutDedup.stats.entriesWithMultiple).toBe(3);
      expect(withoutDedup.duplicates).toEqual([
        { value: 'WR000513346', count: 2, sourcePositions: [3, 5] },
      ]);

      const withDedup = processSingleColumnInput(input, {
        mode: 'wr-smart',
        delimiters: DEFAULT_DELIMITERS,
        deduplicate: true,
        uppercase: true,
      });

      expect(withDedup.items).toEqual([
        'WR000513346',
        'WR000513369',
        'WR000519858',
        'WR000519856',
        'WR000519860',
        'WR000519861',
      ]);
      expect(withDedup.stats.extractedCount).toBe(7);
      expect(withDedup.stats.uniqueCount).toBe(6);
    });
  });

  describe('detectMultiColumnPaste y processTableInput', () => {
    const sampleTsv = [
      'N°\twr\tTracking',
      '4\t"WR000513346-\nWR000513369"\tBUX001',
      '4\tWR000511726\t1Z999',
      '2\t\tSIN_WR',
      '0\tWR000511726\t1Z888',
    ].join('\n');

    it('detecta correctamente un pegado multi-columna TSV', () => {
      expect(detectMultiColumnPaste(sampleTsv)).toEqual({
        isMultiColumn: true,
        columnCount: 3,
        rowCount: 5,
      });
      expect(detectMultiColumnPaste('WR000513346\nWR000513369').isMultiColumn).toBe(false);
    });

    it('autodetecta columna WR, expande filas repitiendo columnas vecinas y conserva filas vacías', () => {
      const result = processTableInput(sampleTsv, {
        mode: 'wr-smart',
        delimiters: DEFAULT_DELIMITERS,
        deduplicate: false,
        uppercase: true,
        hasHeader: true,
        omitEmptyRows: false,
      });

      expect(result.detectedWrCol).toBe(1);
      expect(result.headers).toEqual(['N°', 'wr', 'Tracking']);
      expect(result.rows.map((r) => r.cells)).toEqual([
        ['4', 'WR000513346', 'BUX001'],
        ['4', 'WR000513369', 'BUX001'],
        ['4', 'WR000511726', '1Z999'],
        ['2', '', 'SIN_WR'],
        ['0', 'WR000511726', '1Z888'],
      ]);
      expect(result.rows[3].isEmptyWr).toBe(true);
      expect(result.rows[4].isDuplicate).toBe(true);
      expect(result.duplicates).toEqual([
        { value: 'WR000511726', count: 2, sourcePositions: [3, 5] },
      ]);
    });

    it('omite filas sin WR y elimina duplicados cuando ambos toggles están activos', () => {
      const result = processTableInput(sampleTsv, {
        mode: 'wr-smart',
        delimiters: DEFAULT_DELIMITERS,
        deduplicate: true,
        uppercase: true,
        hasHeader: true,
        omitEmptyRows: true,
      });

      expect(result.rows.map((r) => r.wrValue)).toEqual([
        'WR000513346',
        'WR000513369',
        'WR000511726',
      ]);
      expect(result.stats.emptyWrRows).toBe(1);
    });

    it('reporta la misma línea cuando un WR se repite dentro de la misma celda', () => {
      const result = processSingleColumnInput('WR000513346 / WR000513346 / WR000513369', {
        mode: 'wr-smart',
        delimiters: DEFAULT_DELIMITERS,
        deduplicate: true,
        uppercase: true,
      });
      expect(result.items).toEqual(['WR000513346', 'WR000513369']);
      expect(result.duplicates).toEqual([
        { value: 'WR000513346', count: 2, sourcePositions: [1] },
      ]);
    });

    it('serializa TSV y CSV correctamente para Excel', () => {
      const result = processTableInput(sampleTsv, {
        mode: 'wr-smart',
        delimiters: DEFAULT_DELIMITERS,
        deduplicate: true,
        uppercase: true,
        hasHeader: true,
        omitEmptyRows: true,
      });
      const tsv = tableResultToTsv(result, true);
      expect(tsv.split('\n')[0]).toBe('N°\twr\tTracking');
      expect(tsv.split('\n')[1]).toBe('4\tWR000513346\tBUX001');

      const csv = toCsvBlobContent(['WR', 'Nota'], [['WR000513346', 'a, "b"']]);
      expect(csv.startsWith('\uFEFF')).toBe(true);
      expect(csv).toContain('"a, ""b"""');
    });
  });
});
