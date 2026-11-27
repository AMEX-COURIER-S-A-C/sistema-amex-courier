/**
 * Utilidades para extracción, normalización y formateo de códigos WR/TIB en Live Sheets
 */

/**
 * Limpia caracteres de control invisibles de pistolas USB/Bluetooth, espacios y pasa a mayúsculas.
 */
export function sanitizeScanInput(val: string | undefined | null): string {
  if (!val) return '';
  return String(val)
    .replace(/[\u0000-\u001F\u007F]+/g, '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '');
}

/**
 * Normaliza los dígitos clave de un código WR o numérico eliminando prefijo alfabético, guiones y ceros iniciales.
 * Ejemplos:
 *  - 'WR000506854'   -> '506854'
 *  - 'WR-000506854'  -> '506854'
 *  - '000506854'     -> '506854'
 *  - '506854'        -> '506854'
 */
export function extractNormalizedDigits(val: string | undefined | null): string {
  const clean = sanitizeScanInput(val);
  if (!clean) return '';
  return clean.replace(/^[A-Za-z\-_]*0*/, '');
}

/**
 * Separa una celda de Columna B que puede contener uno o múltiples códigos WR
 * (ej. "WR000506872-WR000502713" o "WR000506872 / WR000502713") sin romper "WR-000506854".
 */
export function splitManifestCodes(rawCell: string | undefined | null): string[] {
  if (!rawCell) return [];
  const raw = String(rawCell).replace(/[\u0000-\u0009\u000B-\u001F\u007F]+/g, ' ').trim();
  if (!raw) return [];

  const chunks = raw
    .split(/[\r\n,;/|]+/)
    .flatMap((part) => part.split(/\s*[-–—]\s*(?=WR\d)/i))
    .map((token) => sanitizeScanInput(token))
    .filter(Boolean);

  return Array.from(new Set(chunks));
}

/**
 * Genera todas las llaves equivalentes de búsqueda O(1) para un código WR o TIB.
 * Soporta variantes con/sin prefijo WR, con/sin guion y con/sin ceros iniciales.
 */
export function getCodeLookupKeys(rawCode: string | undefined | null): string[] {
  const clean = sanitizeScanInput(rawCode);
  if (!clean) return [];

  const keys = new Set<string>();
  keys.add(clean);

  const withoutHyphens = clean.replace(/[-_]/g, '');
  const isPureDigits = /^\d+$/.test(withoutHyphens);
  const isWrPrefixed = /^WR\d+$/.test(withoutHyphens);

  if (withoutHyphens) {
    keys.add(withoutHyphens);
    if (isPureDigits) {
      keys.add(`WR${withoutHyphens}`);
    }
  }

  const digits = extractNormalizedDigits(clean);
  if (digits && (isPureDigits || isWrPrefixed || /^[A-Za-z]{1,4}[-_]?\d+$/.test(clean))) {
    keys.add(digits);
    if (isPureDigits || isWrPrefixed) {
      keys.add(`WR${digits}`);
    }
  }

  if (isWrPrefixed || (isPureDigits && withoutHyphens.length <= 12)) {
    const last6 = extractLast6Digits(withoutHyphens);
    if (last6 && last6.length >= 4) {
      keys.add(last6);
    }
  }

  return Array.from(keys);
}

/**
 * Extrae texto plano seguro de una celda de Univer soportando tanto `cell.v` como texto enriquecido `cell.p`
 * y el resultado de `getDisplayValues()`.
 */
export function extractCellDisplayText(rawVal: unknown, displayVal?: unknown): string {
  const cleanStr = (input: unknown): string => {
    if (input === null || input === undefined) return '';
    if (typeof input === 'object') {
      const maybeObj = input as {
        v?: unknown;
        p?: { body?: { dataStream?: string } };
      };
      if (maybeObj.p?.body?.dataStream) {
        return String(maybeObj.p.body.dataStream)
          .replace(/[\r\n]+/g, ' ')
          .trim();
      }
      if (maybeObj.v !== undefined && maybeObj.v !== null) {
        return String(maybeObj.v)
          .replace(/[\r\n]+/g, ' ')
          .trim();
      }
      return '';
    }
    return String(input)
      .replace(/[\r\n]+/g, ' ')
      .trim();
  };

  const fromDisplay = cleanStr(displayVal);
  if (fromDisplay) return fromDisplay;
  return cleanStr(rawVal);
}

/**
 * Extrae los últimos 6 dígitos numéricos del código Warehouse (Columna B) para la Columna C
 * Ejemplo: 'WR000460103' -> '460103', '460103' -> '460103'
 */
export function extractLast6Digits(val: string | undefined | null): string {
  if (!val) return '';
  const digitsOnly = String(val).replace(/\D/g, '');
  if (!digitsOnly) return '';
  return digitsOnly.length > 6 ? digitsOnly.slice(-6) : digitsOnly;
}

/**
 * Genera un código largo determinista de 44 caracteres para compartir una hoja.
 */
export function getSheetLongCode(uuid: string): string {
  if (!uuid) return '1OorcHFtZDOQFkIo8vegZlCDs-EBgCeBb_JEu-R_Fjdo';
  try {
    const clean = uuid.replace(/-/g, '');
    let binary = '';
    for (let i = 0; i < clean.length; i += 2) {
      binary += String.fromCharCode(parseInt(clean.substr(i, 2), 16) || 0);
    }
    const b64 = btoa(binary)
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
    const salt = 'ZDOQFkIo8vegZlCDs-EBgCeBb_JEu-R_Fjdo';
    return `1${b64}${salt}`.slice(0, 44);
  } catch {
    return `1${uuid.replace(/-/g, '')}ZDOQFkIo8veg`.slice(0, 44);
  }
}
