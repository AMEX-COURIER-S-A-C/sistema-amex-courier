import { describe, expect, it } from 'vitest';
import {
  buildConsignatarioAggregatesFromTibItems,
  computePaginationMeta,
  isNumericIdTerm,
  mergeIncrementalConsignatario,
  normalizeConsignatarioName,
  normalizeIclientId,
  sanitizeSearchTerms,
} from '@/lib/tib/syncConsignatariosCatalog';

describe('Catálogo Consignatarios TIB (Módulo 05 Directorio de Clientes)', () => {
  it('normaliza nombres de consignatario y códigos ID TIB limpiamente', () => {
    expect(normalizeConsignatarioName('  amex /  angelo   huapaya  ')).toBe('AMEX / ANGELO HUAPAYA');
    expect(normalizeConsignatarioName(null)).toBe('');

    expect(normalizeIclientId('#31147')).toBe('31147');
    expect(normalizeIclientId(' 9104 ')).toBe('9104');
    expect(normalizeIclientId('')).toBeNull();
    expect(normalizeIclientId('null')).toBeNull();
  });

  it('sanitiza términos de búsqueda multi-palabra y detecta búsquedas por ID numérico', () => {
    expect(sanitizeSearchTerms('  amex, (janira)%  #31147 ')).toEqual(['amex', 'janira', '#31147']);
    expect(isNumericIdTerm('#31147')).toEqual({ isId: true, digits: '31147' });
    expect(isNumericIdTerm('9104')).toEqual({ isId: true, digits: '9104' });
    expect(isNumericIdTerm('JANIRA')).toEqual({ isId: false, digits: 'JANIRA' });
  });

  it('calcula metadatos de paginación seguros incluso fuera de rango', () => {
    expect(computePaginationMeta(3588, 1, 15)).toEqual({
      total: 3588,
      page: 1,
      pageSize: 15,
      totalPages: 240,
      offset: 0,
    });
    expect(computePaginationMeta(3588, 999, 15)).toEqual({
      total: 3588,
      page: 240,
      pageSize: 15,
      totalPages: 240,
      offset: 3585,
    });
    expect(computePaginationMeta(0, 3, 15)).toEqual({
      total: 0,
      page: 1,
      pageSize: 15,
      totalPages: 1,
      offset: 0,
    });
  });

  it('agrega paquetes TIB por consignatario deduplicando WRs repetidos', () => {
    const agg = buildConsignatarioAggregatesFromTibItems(
      {
        RECIBIDO: [
          {
            wr: 'WR000525840',
            cliente: 'amex janira amex',
            fecRegister: '2026-12-25',
            iclient: '31147',
          },
          {
            wr: 'WR000525840', // WR duplicado no debe inflar el conteo
            cliente: 'AMEX JANIRA AMEX',
            fecRegister: '2026-12-25',
          },
        ],
        ENVIADO: [
          {
            wr: 'WR000525841',
            cliente: 'AMEX JANIRA AMEX',
            fecRegister: '2026-12-24',
          },
        ],
        ENTREGADO: [
          {
            wr: 'WR000517285',
            cliente: 'AMEX / ANGELO HUAPAYA',
            fecRegister: '2026-12-20',
            iclient: '9104',
          },
        ],
      },
      '2026-12-25T20:00:00.000Z'
    );

    expect(agg).toHaveLength(2);
    expect(agg[0]).toMatchObject({
      nombre: 'AMEX JANIRA AMEX',
      iclient: '31147',
      total_paquetes: 2,
      recibidos: 1,
      enviados: 1,
      entregados: 0,
      ultimo_wr: 'WR000525841',
    });
    expect(agg[1]).toMatchObject({
      nombre: 'AMEX / ANGELO HUAPAYA',
      iclient: '9104',
      total_paquetes: 1,
      entregados: 1,
    });
  });

  it('preserva contadores históricos e ID TIB en la fusión incremental', () => {
    const merged = mergeIncrementalConsignatario(
      {
        nombre: 'AMEX JANIRA AMEX',
        iclient: '31147',
        total_paquetes: 3750,
        recibidos: 145,
        enviados: 626,
        entregados: 2979,
        ultimo_wr: 'WR000525840',
        ultima_fecha: '2026-12-25',
      },
      {
        nombre: 'AMEX JANIRA AMEX',
        iclient: null,
        total_paquetes: 10,
        recibidos: 150,
        enviados: 5,
        entregados: 2,
        ultimo_wr: 'WR000525999',
        ultima_fecha: '2026-12-26',
        fuente: 'tib_incremental',
        synced_at: '2026-12-26T00:00:00.000Z',
        actualizado_en: '2026-12-26T00:00:00.000Z',
      }
    );

    expect(merged.iclient).toBe('31147');
    expect(merged.recibidos).toBe(150);
    expect(merged.enviados).toBe(626);
    expect(merged.entregados).toBe(2979);
    expect(merged.total_paquetes).toBe(3755);
    expect(merged.ultimo_wr).toBe('WR000525999');
  });
});
