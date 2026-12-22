import type { DniSlotData } from './db';

/**
 * Retorna la fecha actual (o dada) en formato YYYY-MM-DD usando la zona horaria
 * oficial de Perú (America/Lima), evitando desfases UTC después de las 19:00 hrs.
 */
export function getLimaDateString(date: Date = new Date()): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Lima',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(date);

    const year = parts.find((p) => p.type === 'year')?.value;
    const month = parts.find((p) => p.type === 'month')?.value;
    const day = parts.find((p) => p.type === 'day')?.value;

    if (year && month && day) {
      return `${year}-${month}-${day}`;
    }
  } catch {
    // Fallback determinista UTC-5 si Intl timeZone no estuviera disponible
  }

  const limaMs = date.getTime() - 5 * 60 * 60 * 1000;
  return new Date(limaMs).toISOString().slice(0, 10);
}

/**
 * Sanitiza texto para nombre de archivo compatible con Windows/macOS/Linux.
 */
export function sanitizeExportSegment(text: string): string {
  return (text || '')
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\s+/g, ' ')
    .replace(/\.+$/g, '')
    .trim()
    .toUpperCase();
}

/**
 * Construye un nombre de archivo único para un expediente, evitando sobrescrituras
 * silenciosas (case-insensitive para sistemas de archivos Windows) cuando existen
 * cupos con el mismo nombre o DNI.
 */
export function buildUniqueExportFilename(
  slot: Pick<DniSlotData, 'id' | 'label' | 'dni'>,
  ext: 'docx' | 'pdf',
  usedLowerNames: Set<string>
): string {
  const cleanLabel = sanitizeExportSegment(slot.label || '');
  const cleanDni = sanitizeExportSegment(slot.dni || '');
  const fileNum = String(slot.id).padStart(3, '0');

  const baseName =
    cleanLabel && cleanDni
      ? `${cleanLabel}_${cleanDni}`
      : cleanLabel
      ? cleanLabel
      : cleanDni
      ? `DNI_${cleanDni}`
      : `Expediente_${fileNum}`;

  let candidate = `${baseName}.${ext}`;
  let lowerKey = candidate.toLowerCase();

  if (usedLowerNames.has(lowerKey)) {
    candidate = `${baseName}_(${fileNum}).${ext}`;
    lowerKey = candidate.toLowerCase();
  }

  let collisionCounter = 2;
  while (usedLowerNames.has(lowerKey)) {
    candidate = `${baseName}_(${fileNum}_${collisionCounter}).${ext}`;
    lowerKey = candidate.toLowerCase();
    collisionCounter++;
  }

  usedLowerNames.add(lowerKey);
  return candidate;
}

/**
 * Verifica si una cadena de imagen almacenada en un slot es utilizable
 * (descarta cadenas truncadas heredadas con el marcador `[local_only]`).
 */
export function isUsableSlotImage(value?: string | null): value is string {
  if (!value || typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed || trimmed.includes('[local_only]')) return false;
  return (
    trimmed.startsWith('data:image/') ||
    trimmed.startsWith('/api/') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('blob:')
  );
}

/**
 * Indica si una cara del expediente tiene imagen utilizable (ya sea cargada en RAM
 * o persistida en IndexedDB y temporalmente liberada de la memoria React).
 */
export function slotHasSideImage(
  slot: Pick<DniSlotData, 'anverso' | 'reverso' | 'hasAnverso' | 'hasReverso'> | null | undefined,
  side: 'anverso' | 'reverso'
): boolean {
  if (!slot) return false;
  if (isUsableSlotImage(slot[side])) return true;
  return Boolean(side === 'anverso' ? slot.hasAnverso : slot.hasReverso);
}
