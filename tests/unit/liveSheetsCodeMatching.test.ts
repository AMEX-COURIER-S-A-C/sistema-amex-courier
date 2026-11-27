import { describe, it, expect } from 'vitest';
import {
  extractCellDisplayText,
  extractLast6Digits,
  extractNormalizedDigits,
  getCodeLookupKeys,
  sanitizeScanInput,
  splitManifestCodes
} from '@/features/live-sheets/utils/codeFormatters';

describe('live-sheets codeFormatters (Hoja de Cotejo)', () => {
  it('sanitizeScanInput elimina caracteres invisibles de pistola USB y espacios', () => {
    expect(sanitizeScanInput('\u0002 wr 000506854 \r\n')).toBe('WR000506854');
    expect(sanitizeScanInput(null)).toBe('');
  });

  it('extractNormalizedDigits normaliza variantes WR, guion y ceros iniciales', () => {
    expect(extractNormalizedDigits('WR000506854')).toBe('506854');
    expect(extractNormalizedDigits('WR-000506854')).toBe('506854');
    expect(extractNormalizedDigits('000506854')).toBe('506854');
    expect(extractNormalizedDigits('506854')).toBe('506854');
  });

  it('splitManifestCodes separa múltiples WRs sin romper WR-000506854', () => {
    expect(splitManifestCodes('WR000506872-WR000502713')).toEqual([
      'WR000506872',
      'WR000502713'
    ]);
    expect(splitManifestCodes('WR000506872 / WR000502713')).toEqual([
      'WR000506872',
      'WR000502713'
    ]);
    expect(splitManifestCodes('WR-000506854')).toEqual(['WR-000506854']);
  });

  it('getCodeLookupKeys cruza WR completo, ceros iniciales, guiones y TIB sin falsos positivos en trackings largos', () => {
    const manifestKeys = new Set(getCodeLookupKeys('WR000506854'));
    expect(getCodeLookupKeys('000506854').some((k) => manifestKeys.has(k))).toBe(true);
    expect(getCodeLookupKeys('WR-000506854').some((k) => manifestKeys.has(k))).toBe(true);
    expect(getCodeLookupKeys('506854').some((k) => manifestKeys.has(k))).toBe(true);

    // Un tracking largo de 26 dígitos que casualmente termine en 506854 NO debe colisionar por last6
    const longTrackingKeys = getCodeLookupKeys('28189434650899562228506854');
    expect(longTrackingKeys).not.toContain('506854');
  });

  it('extractCellDisplayText recupera texto enriquecido (cell.p / getDisplayValues) aunque cell.v sea null', () => {
    expect(extractCellDisplayText(null, 'AMEX / FREDDIE RENZO RIVERA RIOS')).toBe(
      'AMEX / FREDDIE RENZO RIVERA RIOS'
    );
    expect(
      extractCellDisplayText({ p: { body: { dataStream: 'WR000506854\r\n' } } }, undefined)
    ).toBe('WR000506854');
    expect(extractCellDisplayText('WR000506854', '')).toBe('WR000506854');
  });

  it('extractLast6Digits extrae los últimos 6 dígitos del código WR', () => {
    expect(extractLast6Digits('WR000460103')).toBe('460103');
    expect(extractLast6Digits('460103')).toBe('460103');
  });
});
