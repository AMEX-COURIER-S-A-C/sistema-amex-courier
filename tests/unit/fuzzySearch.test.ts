import { describe, it, expect } from 'vitest';
import {
  normalizeText,
  cleanAlphanumeric,
  stripLeadingZeros,
  splitSearchClauses,
  formatPastedSearchText,
  matchesFuzzySearch,
} from '@/lib/fuzzySearch';

describe('Fuzzy Search — Motor de Búsqueda Inteligente', () => {
  it('debe normalizar texto eliminando tildes y mayúsculas', () => {
    expect(normalizeText('Ángel Ramón PÉREZ')).toBe('angel ramon perez');
  });

  it('debe limpiar caracteres alfanuméricos ignorando guiones y espacios', () => {
    expect(cleanAlphanumeric('WR-0010452 / A1-P2')).toBe('wr0010452a1p2');
  });

  it('debe remover ceros a la izquierda para comparaciones numéricas', () => {
    expect(stripLeadingZeros('WR-000451')).toBe('451');
  });

  it('debe encontrar coincidencias parciales con matchesFuzzySearch', () => {
    const fields = ['WR-000448379', 'CARLOS GONZALEZ', '72345678', '1Z9999999999999999'];

    // Búsqueda por número sin ceros
    expect(matchesFuzzySearch('448379', fields)).toBe(true);

    // Búsqueda por apellido sin tilde
    expect(matchesFuzzySearch('gonzalez', fields)).toBe(true);

    // Búsqueda multi-término
    expect(matchesFuzzySearch('carlos 448379', fields)).toBe(true);

    // Búsqueda por DNI
    expect(matchesFuzzySearch('72345678', fields)).toBe(true);

    // Búsqueda no coincidente
    expect(matchesFuzzySearch('rodriguez', fields)).toBe(false);
  });

  it('debe buscar códigos alfanuméricos como "tce19" respetando letras y evitando falsos positivos', () => {
    const pkg1 = ['WR000486530', 'TTCE19A2', 'AMEX JANIRA AMEX'];
    const pkg2 = ['WR000486286', 'TCE19A6', 'AMEX JANIRA AMEX'];
    const pkg3 = ['WR000190799', 'TBA312433818928', 'OTRO CLIENTE'];
    const pkg4 = ['WR000482073', 'GCE19A3', 'AMEX JANIRA AMEX'];

    // Debe coincidir con paquetes que realmente contengan "tce19" dentro del tracking
    expect(matchesFuzzySearch('tce19', pkg1)).toBe(true);
    expect(matchesFuzzySearch('tce19', pkg2)).toBe(true);

    // NO debe coincidir con paquetes que solo tienen "19" en el WR o en otro tracking como "GCE19"
    expect(matchesFuzzySearch('tce19', pkg3)).toBe(false);
    expect(matchesFuzzySearch('tce19', pkg4)).toBe(false);
  });

  it('debe buscar con prefijo WR "wr486530" omitiendo ceros', () => {
    const pkg = ['WR000486530', 'TTCE19A2', 'AMEX JANIRA AMEX'];
    expect(matchesFuzzySearch('wr486530', pkg)).toBe(true);
  });

  it('debe soportar búsqueda multi-código OR con comas, punto y coma y saltos de línea manteniendo AND en espacios', () => {
    const pkg1 = ['WR000522203', 'TBA337157577637', 'AMEX GABRIELA MORE'];
    const pkg2 = ['WR000516769', '17212', 'AMEX FELIX CLUSMAN'];
    const pkg3 = ['WR000514584', '385704116140', 'AMEX MARIA MUNOZ'];

    // Comas y punto y coma actúan como OR
    expect(matchesFuzzySearch('522203, 516769', pkg1)).toBe(true);
    expect(matchesFuzzySearch('522203, 516769', pkg2)).toBe(true);
    expect(matchesFuzzySearch('522203, 516769', pkg3)).toBe(false);

    expect(matchesFuzzySearch('WR000522203; 385704116140', pkg1)).toBe(true);
    expect(matchesFuzzySearch('WR000522203; 385704116140', pkg3)).toBe(true);
    expect(matchesFuzzySearch('WR000522203; 385704116140', pkg2)).toBe(false);

    // Espacios siguen siendo AND dentro de cada cláusula
    expect(matchesFuzzySearch('GABRIELA MORE, FELIX CLUSMAN', pkg1)).toBe(true);
    expect(matchesFuzzySearch('GABRIELA MORE, FELIX CLUSMAN', pkg2)).toBe(true);
    expect(matchesFuzzySearch('GABRIELA CLUSMAN', pkg1)).toBe(false);
    expect(matchesFuzzySearch('GABRIELA CLUSMAN', pkg2)).toBe(false);
  });

  it('debe formatear listas pegadas desde Excel/WhatsApp a formato separado por comas', () => {
    expect(splitSearchClauses('WR000522203, WR000516769; 523614')).toEqual([
      'WR000522203',
      'WR000516769',
      '523614',
    ]);

    expect(formatPastedSearchText('WR000522203\r\nWR000516769\nWR000523614\n')).toBe(
      'WR000522203, WR000516769, WR000523614'
    );
    expect(formatPastedSearchText('WR000522203\tWR000516769')).toBe('WR000522203, WR000516769');
    expect(formatPastedSearchText('WR000522203\r\n')).toBe('WR000522203');
    expect(formatPastedSearchText('AMEX GABRIELA ')).toBe('AMEX GABRIELA ');
  });
});
