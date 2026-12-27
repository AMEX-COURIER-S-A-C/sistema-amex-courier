/**
 * AMEX Courier ERP - Motor de Búsqueda Inteligente, Fuzzy y Multicriterio
 * Permite coincidencias parciales, subcadenas numéricas sin prefijos (ej: "10452" -> "WR-0010452"),
 * búsqueda sin guiones ("wr10452" -> "WR-10452"), sin tildes ("perez" -> "Pérez"), y multi-términos.
 */

/**
 * Normaliza un texto eliminando tildes, caracteres especiales y convirtiendo a minúsculas
 */
export function normalizeText(text: string | number | null | undefined): string {
  if (text === null || text === undefined) return '';
  return text
    .toString()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

/**
 * Extrae solo los dígitos y letras limpias (eliminando guiones, espacios, puntos, etc.)
 * Ej: "WR-0010452 / A1-P1" -> "wr0010452a1p1"
 */
export function cleanAlphanumeric(text: string | number | null | undefined): string {
  if (text === null || text === undefined) return '';
  return normalizeText(text).replace(/[^a-z0-9]/g, '');
}

/**
 * Extrae solo los dígitos numéricos
 * Ej: "WR-0010452" -> "0010452"
 */
export function extractDigits(text: string | number | null | undefined): string {
  if (text === null || text === undefined) return '';
  return text.toString().replace(/\D/g, '');
}

/**
 * Quita ceros iniciales de una secuencia numérica
 * Ej: "0010452" -> "10452"
 */
export function stripLeadingZeros(text: string | number | null | undefined): string {
  if (text === null || text === undefined) return '';
  const digits = extractDigits(text);
  return digits.replace(/^0+/, '') || digits;
}

/**
 * Divide una consulta en cláusulas separadas por coma, punto y coma o salto de línea (lógica OR).
 * Permite pegar o escribir varios WRs, trackings o clientes a la vez:
 * Ej: "WR000522203, WR000516769" -> ["WR000522203", "WR000516769"]
 */
export function splitSearchClauses(query: string | null | undefined): string[] {
  if (!query) return [];
  return query
    .split(/[,;\r\n]+/)
    .map(clause => clause.trim())
    .filter(clause => clause.length > 0);
}

/**
 * Formatea texto pegado en el buscador:
 * - Si proviene de una lista multilínea o tabulada (Excel / WhatsApp / TIB),
 *   convierte los saltos de línea y tabulaciones en ", " para búsqueda OR.
 * - Si es un solo valor con salto de línea final (celda única de Excel),
 *   lo limpia sin agregar comas.
 * - Si es texto simple de una línea, lo devuelve intacto.
 */
export function formatPastedSearchText(pastedText: string): string {
  if (!pastedText) return '';
  if (!/[\r\n\t]/.test(pastedText)) return pastedText;

  const items = pastedText
    .split(/[\r\n\t]+/)
    .map(part => part.trim())
    .filter(part => part.length > 0);

  if (items.length === 0) return '';
  if (items.length === 1) return items[0];
  return items.join(', ');
}

/**
 * Evalúa si un registro coincide con la consulta de búsqueda usando criterios inteligentes:
 * 1. Búsqueda multi-código (OR): cláusulas separadas por coma (,), punto y coma (;) o salto de línea.
 * 2. Búsqueda multi-término (AND): dentro de cada cláusula, CADA término (separado por espacio) debe coincidir.
 * 3. Coincidencia directa de subcadena normalizada (ignora mayúsculas y tildes).
 * 4. Coincidencia alfanumérica sin guiones ni espacios (ej: "wr448379" o "tce19" en "ttce19a2").
 * 5. Coincidencia numérica pura: si el término es un número (ej: "448379" o "452"), algún campo numérico del
 *    registro debe CONTENER esa secuencia numérica (ej: "WR-000448379" contiene "448379").
 * 6. Coincidencia de código WR (ej: "wr448379" buscando "448379" sin los ceros de relleno).
 *
 * @param query Texto ingresado por el usuario en el buscador
 * @param fields Lista de campos del registro a evaluar
 */
export function matchesFuzzySearch(
  query: string | null | undefined,
  fields: Array<string | number | null | undefined>
): boolean {
  if (!query || !query.trim()) return true;

  const clauses = splitSearchClauses(query)
    .map(clause => normalizeText(clause))
    .filter(Boolean);

  if (clauses.length === 0) return true;

  // Normalizar los campos del registro una sola vez
  const normalizedFields = fields.map(f => normalizeText(f)).filter(Boolean);
  const cleanFields = fields.map(f => cleanAlphanumeric(f)).filter(Boolean);
  const digitFields = fields.map(f => extractDigits(f)).filter(Boolean);
  const noZeroDigitFields = fields.map(f => stripLeadingZeros(f)).filter(Boolean);

  const fullRowText = normalizedFields.join(' ');
  const fullRowClean = cleanFields.join(' ');

  // Al menos una cláusula (separada por coma/;/salto de línea) debe cumplirse
  return clauses.some(normalizedClause => {
    // Dividir la cláusula en términos por espacio (ej: "wr 448379" o "perez 10452")
    const queryTerms = normalizedClause.split(/\s+/).filter(t => t.length > 0);
    if (queryTerms.length === 0) return false;

    // CADA término dentro de la cláusula debe cumplirse en el registro
    return queryTerms.every(term => {
      const termClean = cleanAlphanumeric(term);
      const isPureDigits = /^\d+$/.test(termClean);
      const isWrPrefixDigits = /^wr\d+$/i.test(termClean);

      // 1. Coincidencia directa en el texto normalizado (ej: "tce19" en "ttce19a2", "janira" en "amex janira amex")
      if (fullRowText.includes(term)) return true;

      // 2. Coincidencia alfanumérica limpia sin guiones (ej: "wr448379" en "wr448379", "tce19" en "ttce19a2")
      if (termClean && fullRowClean.includes(termClean)) return true;

      // 3. Coincidencia numérica pura: SOLO cuando el término buscado es exclusivamente numérico (ej: "448379" o "452"),
      // algún campo numérico del registro debe CONTENER esa secuencia numérica (ej: "WR-000448379" contiene "448379")
      if (isPureDigits) {
        const termDigitsNoZero = stripLeadingZeros(termClean);
        if (termDigitsNoZero && termDigitsNoZero.length >= 2) {
          const matchInDigits = digitFields.some(df => df.includes(termDigitsNoZero) || df.includes(termClean));
          const matchInNoZero = noZeroDigitFields.some(nz => nz.includes(termDigitsNoZero));
          if (matchInDigits || matchInNoZero) return true;
        }
      }

      // 4. Coincidencia de prefijo WR con número (ej: "wr448379" busca "448379" omitiendo ceros de la guía)
      if (isWrPrefixDigits) {
        const numOnly = stripLeadingZeros(termClean.replace(/^wr/i, ''));
        if (numOnly && numOnly.length >= 2) {
          const matchInDigits = digitFields.some(df => df.includes(numOnly));
          const matchInNoZero = noZeroDigitFields.some(nz => nz.includes(numOnly));
          if (matchInDigits || matchInNoZero) return true;
        }
      }

      return false;
    });
  });
}
