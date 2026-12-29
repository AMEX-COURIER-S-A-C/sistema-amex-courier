/**
 * Utilidades puras de parseo y redondeo monetario / numérico (USD, PEN, pesos kg).
 * Evita truncamientos de 1,000× causados por separadores de miles (`$1,250.00` → `1`).
 */

/**
 * Redondea un monto financiero a 2 decimales evitando ruido de punto flotante IEEE-754.
 */
export function roundMoney(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * Parsea texto monetario o numérico tolerando símbolos (`$`, `S/`, `USD`, `PEN`),
 * espacios, separadores de miles y coma decimal (`2,78`, `1.250,50`, `1,250.00`, `1,250`).
 * Devuelve `null` si el texto no representa un número válido (o es negativo si `allowNegative === false`).
 */
export function parseMoney(
  raw: unknown,
  options: { allowNegative?: boolean } = {}
): number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) return null;
    if (!options.allowNegative && raw < 0) return null;
    return raw;
  }

  let s = String(raw).trim();
  if (!s) return null;

  // Quitar símbolos de moneda y espacios no separables
  s = s
    .replace(/\b(?:USD|PEN|SOL|SOLES)\b/gi, '')
    .replace(/S\/\s*/gi, '')
    .replace(/[$€£\u00A0\s]/g, '');

  if (!s || s === '-' || s === '+') return null;

  const lastComma = s.lastIndexOf(',');
  const lastDot = s.lastIndexOf('.');

  if (lastComma !== -1 && lastDot !== -1) {
    // Ambos presentes: el último separador es el decimal, el otro son miles
    if (lastComma > lastDot) {
      // Formato europeo/latino: 1.250,50
      s = s.replace(/\./g, '').replace(',', '.');
    } else {
      // Formato US/Perú: 1,250.50
      s = s.replace(/,/g, '');
    }
  } else if (lastComma !== -1) {
    // Solo comas: detectar separador de miles (ej. 1,250 o 1,250,000) vs decimal (2,78 o 2,5)
    const isThousandsComma = /^-?\d{1,3}(?:,\d{3})+$/.test(s);
    if (isThousandsComma) {
      s = s.replace(/,/g, '');
    } else {
      const commaCount = (s.match(/,/g) || []).length;
      if (commaCount > 1) return null;
      s = s.replace(',', '.');
    }
  } else if (lastDot !== -1) {
    // Solo puntos: si hay múltiples puntos tipo 1.250.000, son miles
    const dotCount = (s.match(/\./g) || []).length;
    if (dotCount > 1) {
      if (/^-?\d{1,3}(?:\.\d{3})+$/.test(s)) {
        s = s.replace(/\./g, '');
      } else {
        return null;
      }
    }
  }

  if (!/^-?\d+(?:\.\d+)?$/.test(s)) return null;
  const num = Number(s);
  if (!Number.isFinite(num)) return null;
  if (!options.allowNegative && num < 0) return null;
  return num;
}

/**
 * Variante conveniente que retorna `fallback` (0 por defecto) cuando no es válido.
 */
export function parseMoneyOrZero(raw: unknown, fallback = 0): number {
  const parsed = parseMoney(raw);
  return parsed === null ? fallback : parsed;
}
