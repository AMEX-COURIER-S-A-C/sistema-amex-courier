import { describe, it, expect } from 'vitest';
import { normalizeExtractedDocumentNumber } from '@/lib/openai/analyzer';

describe('DNI Matrix AI Document Normalization', () => {
  it('strips explicit check digit after hyphen/space on 8-digit Peruvian DNI', () => {
    expect(normalizeExtractedDocumentNumber('76219579-3')).toBe('76219579');
    expect(normalizeExtractedDocumentNumber('CUI 76219579-3')).toBe('76219579');
    expect(normalizeExtractedDocumentNumber('DNI: 45879632 1')).toBe('45879632');
    expect(normalizeExtractedDocumentNumber('73674972')).toBe('73674972');
  });

  it('preserves 9-digit Carnet de Extranjería (CE) even when it does not start with 00', () => {
    expect(normalizeExtractedDocumentNumber('001234567')).toBe('001234567');
    expect(normalizeExtractedDocumentNumber('123456789')).toBe('123456789');
    expect(normalizeExtractedDocumentNumber('CE 987654321')).toBe('987654321');
  });

  it('discards 6-digit ubigeo/emission codes', () => {
    expect(normalizeExtractedDocumentNumber('873517')).toBe('');
    expect(normalizeExtractedDocumentNumber('')).toBe('');
    expect(normalizeExtractedDocumentNumber(null)).toBe('');
  });
});
