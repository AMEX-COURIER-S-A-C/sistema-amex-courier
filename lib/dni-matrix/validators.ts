import type { DniSlotData } from './db';
import type { DniPrintSize } from './docx-exporter';

export type DniValidationStatus =
  | 'empty'
  | 'valid_dni'
  | 'valid_ce'
  | 'suspicious_ubigeo'
  | 'invalid_length';

export interface DniValidationResult {
  status: DniValidationStatus;
  normalized: string;
  message: string;
}

export interface DuplicateDniIndex {
  duplicatesByDni: Map<string, number[]>;
  duplicateSlotIds: Set<number>;
}

/**
 * Normaliza un valor guardado de tamaño de impresión respetando `xlarge`, `large` y `standard`.
 * Migra únicamente el valor legacy `medium` a `standard`, y usa `xlarge` cuando no hay ajuste previo.
 */
export function normalizePrintSizeSetting(saved?: string | null): DniPrintSize {
  if (saved === 'xlarge' || saved === 'large' || saved === 'standard') {
    return saved;
  }
  if (saved === 'medium') {
    return 'standard';
  }
  return 'xlarge';
}

/**
 * Normaliza un número de documento para validación y detección de duplicados.
 */
export function normalizeDniForComparison(raw?: string | null): string {
  return String(raw || '')
    .replace(/[^0-9A-Za-z]/g, '')
    .trim()
    .toUpperCase();
}

/**
 * Valida el formato de un DNI peruano (8 dígitos) o Carnet de Extranjería (9 dígitos)
 * y alerta sobre códigos de 6 dígitos (típico código de ubigeo/emisión en DNIe).
 */
export function validateDniNumber(raw?: string | null): DniValidationResult {
  const normalized = normalizeDniForComparison(raw);

  if (!normalized) {
    return {
      status: 'empty',
      normalized: '',
      message: '',
    };
  }

  if (/^\d{8}$/.test(normalized)) {
    return {
      status: 'valid_dni',
      normalized,
      message: 'DNI válido (8 dígitos)',
    };
  }

  if (/^\d{9}$/.test(normalized)) {
    return {
      status: 'valid_ce',
      normalized,
      message: 'CE válido (9 dígitos)',
    };
  }

  if (/^\d{6}$/.test(normalized)) {
    return {
      status: 'suspicious_ubigeo',
      normalized,
      message: '6 dígitos: parece código interno/ubigeo, verifica el CUI de 8 dígitos',
    };
  }

  return {
    status: 'invalid_length',
    normalized,
    message: `Longitud inusual (${normalized.length} caracteres): verifica DNI (8) o CE (9)`,
  };
}

/**
 * Detecta DNIs/CEs duplicados dentro del rango activo `[1..totalSlots]`.
 */
export function findDuplicateDnis(
  slotsData: Record<number, DniSlotData>,
  totalSlots: number
): DuplicateDniIndex {
  const occurrences = new Map<string, number[]>();

  for (let id = 1; id <= totalSlots; id++) {
    const slot = slotsData[id];
    const normalized = normalizeDniForComparison(slot?.dni);
    if (normalized.length < 6) continue;

    const list = occurrences.get(normalized);
    if (list) {
      list.push(id);
    } else {
      occurrences.set(normalized, [id]);
    }
  }

  const duplicatesByDni = new Map<string, number[]>();
  const duplicateSlotIds = new Set<number>();

  occurrences.forEach((slotIds, dni) => {
    if (slotIds.length > 1) {
      duplicatesByDni.set(dni, slotIds);
      slotIds.forEach((id) => duplicateSlotIds.add(id));
    }
  });

  return { duplicatesByDni, duplicateSlotIds };
}

function stripAccents(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase();
}

/**
 * Evalúa si un cupo coincide con una búsqueda por número de cupo (`#15`, `015`),
 * nombres/apellidos (sin distinción de tildes) o número de DNI.
 */
export function matchesSlotSearch(
  slot: DniSlotData | undefined,
  slotId: number,
  rawQuery: string
): boolean {
  const query = rawQuery.trim();
  if (!query) return true;

  const cleanHash = query.replace(/^#/, '').trim();
  const paddedId = String(slotId).padStart(3, '0');
  if (/^\d+$/.test(cleanHash)) {
    const numericVal = parseInt(cleanHash, 10);
    if (slotId === numericVal || paddedId.includes(cleanHash)) {
      return true;
    }
  }

  const normalizedQuery = stripAccents(query);
  const label = stripAccents(slot?.label || '');
  const dni = normalizeDniForComparison(slot?.dni);
  const normalizedQueryCompact = normalizeDniForComparison(query);

  if (label && label.includes(normalizedQuery)) {
    return true;
  }

  if (dni && normalizedQueryCompact && dni.includes(normalizedQueryCompact)) {
    return true;
  }

  return false;
}
