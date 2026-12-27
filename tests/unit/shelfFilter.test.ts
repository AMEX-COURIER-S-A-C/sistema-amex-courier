import { describe, expect, it } from 'vitest';
import {
  classifyShelfGroup,
  formatShelfLabel,
  formatShelfShortLabel,
  getPackageShelfKey,
  getShelfSelectionSummary,
  matchesShelfFilter,
  normalizeShelfFilterSelection,
  serializeShelfFilter,
  sortShelfKeys,
} from '@/features/inventory/utils/shelfFilter';

describe('Multi-Ubicación Inventory Shelf Filter', () => {
  it('normaliza y serializa selecciones simples y múltiples', () => {
    expect(normalizeShelfFilterSelection(undefined)).toEqual([]);
    expect(normalizeShelfFilterSelection('ALL')).toEqual([]);
    expect(normalizeShelfFilterSelection(['ALL', 'A1', 'DSP-Z2', 'A1'])).toEqual(['A1', 'DSP-Z2']);
    expect(normalizeShelfFilterSelection('OFI, PAS-Z1, ALL')).toEqual(['OFI', 'PAS-Z1']);

    expect(serializeShelfFilter([])).toBe('ALL');
    expect(serializeShelfFilter(['A1'])).toBe('A1');
    expect(serializeShelfFilter(['A1', 'DSP-Z2', 'OFI'])).toBe('A1,DSP-Z2,OFI');
  });

  it('filtra paquetes por una o varias ubicaciones incluyendo anaqueles con piso y zonas sin nivel', () => {
    const pkgA1 = { anaquel: 'A1', piso: 'P2', posicionEstante: 'A1-P2' };
    const pkgDsp2 = { anaquel: 'DSP-Z2', piso: '', posicionEstante: 'DSP-Z2' };
    const pkgOfi = { anaquel: 'OFI', piso: '', posicionEstante: 'OFI' };
    const pkgLegacyRec = { anaquel: 'REC', piso: '', posicionEstante: 'REC' };

    expect(matchesShelfFilter(pkgA1, [])).toBe(true);
    expect(matchesShelfFilter(pkgA1, ['A1'])).toBe(true);
    expect(matchesShelfFilter(pkgA1, ['A2', 'DSP-Z2'])).toBe(false);
    expect(matchesShelfFilter(pkgA1, ['A1', 'DSP-Z2'])).toBe(true);
    expect(matchesShelfFilter(pkgDsp2, ['A1', 'DSP-Z2'])).toBe(true);
    expect(matchesShelfFilter(pkgOfi, ['A1', 'DSP-Z2'])).toBe(false);
    expect(matchesShelfFilter(pkgLegacyRec, ['OFI'])).toBe(true);
  });

  it('resuelve clave canónica del paquete sin separar DSP-Z2 en DSP y Z2', () => {
    expect(getPackageShelfKey({ anaquel: 'DSP-Z2', piso: '', posicionEstante: 'DSP-Z2' })).toBe('DSP-Z2');
    expect(getPackageShelfKey({ anaquel: 'PAS-Z1', piso: '', posicionEstante: 'PAS-Z1' })).toBe('PAS-Z1');
    expect(getPackageShelfKey({ anaquel: 'A2', piso: 'P3', posicionEstante: 'A2-P3' })).toBe('A2');
    expect(getPackageShelfKey({ anaquel: 'REC', piso: '', posicionEstante: 'REC' })).toBe('OFI');
  });

  it('agrupa, ordena y formatea etiquetas y resumen del selector', () => {
    expect(classifyShelfGroup('A1')).toBe('anaqueles');
    expect(classifyShelfGroup('A10')).toBe('anaqueles');
    expect(classifyShelfGroup('OFI')).toBe('zonas');
    expect(classifyShelfGroup('DSP-Z2')).toBe('zonas');
    expect(classifyShelfGroup('PAS-Z1')).toBe('zonas');

    expect(sortShelfKeys(['PAS-Z2', 'A10', 'OFI', 'A2', 'DSP-Z1', 'A1'])).toEqual([
      'A1',
      'A2',
      'A10',
      'DSP-Z1',
      'OFI',
      'PAS-Z2',
    ]);

    expect(formatShelfLabel('OFI')).toBe('Oficina (OFI)');
    expect(formatShelfLabel('A1')).toBe('Anaquel A1');
    expect(formatShelfShortLabel('DSP-Z2')).toBe('DSP-Z2');
    expect(formatShelfShortLabel('A1')).toBe('Anaquel A1');

    expect(getShelfSelectionSummary([])).toBe('Todas las Ubicaciones');
    expect(getShelfSelectionSummary(['OFI'])).toBe('Oficina (OFI)');
    expect(getShelfSelectionSummary(['OFI', 'DSP-Z2'])).toBe('OFI, DSP-Z2');
    expect(getShelfSelectionSummary(['A1', 'OFI', 'DSP-Z2'])).toBe('3 ubicaciones');
  });
});
