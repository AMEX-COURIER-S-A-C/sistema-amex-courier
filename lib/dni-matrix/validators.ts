import { z } from 'zod';
import type { DniSlotData } from './db';
import type { DniPrintSize } from './docx-exporter';
import { isUsableSlotImage } from './export-utils';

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

export const DEFAULT_PREVIEW_ZOOM = 1;
export const MIN_PREVIEW_ZOOM = 0.6;
export const MAX_PREVIEW_ZOOM = 2.5;
export const PREVIEW_ZOOM_MIGRATION_KEY = 'previewZoomFitDefaultV2';
export const DNI_RAM_IMAGE_CACHE_LIMIT = 16;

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
 * Normaliza el zoom visual de vista previa del DNI.
 * - Nuevo valor por defecto: 1 (100 %, encaje completo sin recortar bordes).
 * - Migra una sola vez los valores automáticos heredados (1.78, 1.14 y 1.2) a 1.0,
 *   pero respeta cualquier valor elegido manualmente después.
 */
export function normalizePreviewZoomSetting(
  saved: unknown,
  hasMigratedToFitDefault = false
): number {
  const numeric = typeof saved === 'number' ? saved : Number(saved);
  if (!Number.isFinite(numeric) || numeric <= 0) {
    return DEFAULT_PREVIEW_ZOOM;
  }

  const rounded = Number(numeric.toFixed(2));
  if (rounded === 1.78 || rounded === 1.14) {
    return DEFAULT_PREVIEW_ZOOM;
  }
  if (!hasMigratedToFitDefault && rounded === 1.2) {
    return DEFAULT_PREVIEW_ZOOM;
  }

  return Math.min(MAX_PREVIEW_ZOOM, Math.max(MIN_PREVIEW_ZOOM, rounded));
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

const ALLOWED_BACKUP_IMAGE_RE = /^data:image\/(?:jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=\s]+$/i;
const ALLOWED_PROXY_IMAGE_RE = /^\/api\/storage\/file\?key=[^#\s]+$/i;
const VALID_SLOT_PRESETS = [50, 100, 200, 300, 500, 1000] as const;

function sanitizeBackupImageValue(value?: string | null): string | null {
  if (!value || typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.includes('[local_only]')) return null;
  if (ALLOWED_BACKUP_IMAGE_RE.test(trimmed) || ALLOWED_PROXY_IMAGE_RE.test(trimmed)) {
    return trimmed;
  }
  return null;
}

/**
 * Sanea un cupo almacenado localmente en IndexedDB descartando imágenes corruptas
 * o marcadores legacy `[local_only]`, manteniendo los datos válidos intactos.
 */
export function sanitizeLocalSlot(slot: DniSlotData): DniSlotData {
  const cleanAnverso = isUsableSlotImage(slot.anverso) ? slot.anverso : null;
  const cleanReverso = isUsableSlotImage(slot.reverso) ? slot.reverso : null;

  return {
    ...slot,
    anverso: cleanAnverso,
    reverso: cleanReverso,
    hasAnverso: Boolean(cleanAnverso),
    hasReverso: Boolean(cleanReverso),
    anversoKey: cleanAnverso ? slot.anversoKey || null : null,
    reversoKey: cleanReverso ? slot.reversoKey || null : null,
    anversoRotation: cleanAnverso && Number.isFinite(slot.anversoRotation) ? slot.anversoRotation : 0,
    reversoRotation: cleanReverso && Number.isFinite(slot.reversoRotation) ? slot.reversoRotation : 0,
  };
}

/**
 * Mantiene los strings Base64 en memoria React únicamente para los cupos protegidos
 * (ej. cupo activo) y los más recientes hasta `maxCachedImageSlots`, liberando el Base64
 * de los demás cupos pero conservando intactos sus metadatos (`label`, `dni`, rotaciones)
 * y banderas `hasAnverso`/`hasReverso` para rehidratación instantánea desde IndexedDB.
 */
export function evictExcessSlotImagesFromState(
  slotsMap: Record<number, DniSlotData>,
  protectedSlotIds: number[] = [],
  maxCachedImageSlots = DNI_RAM_IMAGE_CACHE_LIMIT
): Record<number, DniSlotData> {
  const protectedSet = new Set(protectedSlotIds);
  const withLoadedImages: Array<{ id: number; updatedAt: number }> = [];

  for (const rawKey of Object.keys(slotsMap)) {
    const id = Number(rawKey);
    const slot = slotsMap[id];
    if (!slot) continue;
    if (isUsableSlotImage(slot.anverso) || isUsableSlotImage(slot.reverso)) {
      withLoadedImages.push({ id, updatedAt: slot.updatedAt || 0 });
    }
  }

  if (withLoadedImages.length <= maxCachedImageSlots) {
    return slotsMap;
  }

  // Conservar todos los cupos protegidos + los más recientemente editados hasta el límite
  const keepSet = new Set<number>();
  for (const id of protectedSet) {
    if (slotsMap[id]) keepSet.add(id);
  }

  const remainingCandidates = withLoadedImages
    .filter((entry) => !keepSet.has(entry.id))
    .sort((a, b) => b.updatedAt - a.updatedAt || b.id - a.id);

  for (const candidate of remainingCandidates) {
    if (keepSet.size >= maxCachedImageSlots) break;
    keepSet.add(candidate.id);
  }

  let changed = false;
  const nextMap: Record<number, DniSlotData> = { ...slotsMap };

  for (const entry of withLoadedImages) {
    if (keepSet.has(entry.id)) continue;
    const slot = nextMap[entry.id];
    if (!slot) continue;
    const hasAnverso = isUsableSlotImage(slot.anverso) || Boolean(slot.hasAnverso);
    const hasReverso = isUsableSlotImage(slot.reverso) || Boolean(slot.hasReverso);
    nextMap[entry.id] = {
      ...slot,
      anverso: undefined,
      reverso: undefined,
      hasAnverso,
      hasReverso,
    };
    changed = true;
  }

  return changed ? nextMap : slotsMap;
}

export interface DniLocalBackupPayload {
  version: 1;
  exportedAt: string;
  totalSlots: number;
  printSize: DniPrintSize;
  slots: DniSlotData[];
}

export type ParseLocalBackupResult =
  | { ok: true; data: DniLocalBackupPayload }
  | { ok: false; error: string };

const BackupSlotSchema = z.object({
  id: z.number().int().min(1).max(1000),
  label: z.string().max(120).optional(),
  dni: z.string().max(25).optional(),
  clienteId: z.string().max(120).optional(),
  paqueteId: z.string().max(120).optional(),
  anverso: z.string().nullable().optional(),
  reverso: z.string().nullable().optional(),
  anversoRotation: z.number().finite().optional(),
  reversoRotation: z.number().finite().optional(),
  updatedAt: z.number().finite().optional(),
});

const LocalBackupSchema = z.object({
  version: z.number().int().min(1).max(10).optional().default(1),
  exportedAt: z.string().optional(),
  totalSlots: z.number().int().min(1).max(1000).optional(),
  printSize: z.string().optional(),
  slots: z.array(BackupSlotSchema).max(1000),
});

function normalizeTotalSlotsPreset(raw?: number, maxSlotId = 0): number {
  const target = Math.max(raw || 100, maxSlotId);
  for (const preset of VALID_SLOT_PRESETS) {
    if (preset >= target) return preset;
  }
  return 1000;
}

/**
 * Serializa los cupos cargados del lote en un JSON portátil para respaldo local.
 */
export function serializeLocalBackup(params: {
  slots: Record<number, DniSlotData>;
  totalSlots: number;
  printSize: DniPrintSize;
}): string {
  const activeSlots: DniSlotData[] = Object.values(params.slots)
    .map((slot) => sanitizeLocalSlot(slot))
    .filter((s) => Boolean(s.anverso || s.reverso || s.label?.trim() || s.dni?.trim()))
    .sort((a, b) => a.id - b.id)
    .map((s) => ({
      id: s.id,
      label: s.label || '',
      dni: s.dni || '',
      clienteId: s.clienteId,
      paqueteId: s.paqueteId,
      anverso: s.anverso || null,
      reverso: s.reverso || null,
      anversoRotation: s.anversoRotation || 0,
      reversoRotation: s.reversoRotation || 0,
      updatedAt: s.updatedAt || Date.now(),
    }));

  const payload: DniLocalBackupPayload = {
    version: 1,
    exportedAt: new Date().toISOString(),
    totalSlots: normalizeTotalSlotsPreset(params.totalSlots),
    printSize: normalizePrintSizeSetting(params.printSize),
    slots: activeSlots,
  };

  return JSON.stringify(payload);
}

/**
 * Valida y sanea un archivo `.json` de respaldo local antes de restaurarlo en IndexedDB.
 */
export function parseLocalBackup(rawJson: string): ParseLocalBackupResult {
  if (!rawJson || typeof rawJson !== 'string') {
    return { ok: false, error: 'El archivo de respaldo está vacío.' };
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawJson);
  } catch {
    return { ok: false, error: 'El archivo seleccionado no es un JSON válido.' };
  }

  const parsed = LocalBackupSchema.safeParse(parsedJson);
  if (!parsed.success) {
    return {
      ok: false,
      error: 'El formato del respaldo no corresponde a un lote válido de Matriz DNI.',
    };
  }

  const deduped = new Map<number, DniSlotData>();
  let maxId = 0;

  for (const item of parsed.data.slots) {
    const cleanAnverso = sanitizeBackupImageValue(item.anverso);
    const cleanReverso = sanitizeBackupImageValue(item.reverso);
    const cleanLabel = (item.label || '').trim().toUpperCase().slice(0, 60);
    const cleanDni = normalizeDniForComparison(item.dni).slice(0, 15);

    if (!cleanAnverso && !cleanReverso && !cleanLabel && !cleanDni) {
      continue;
    }

    if (item.id > maxId) maxId = item.id;

    deduped.set(item.id, {
      id: item.id,
      label: cleanLabel,
      dni: cleanDni,
      clienteId: item.clienteId,
      paqueteId: item.paqueteId,
      anverso: cleanAnverso,
      reverso: cleanReverso,
      anversoKey: null,
      reversoKey: null,
      anversoRotation: cleanAnverso ? (((item.anversoRotation || 0) % 360) + 360) % 360 : 0,
      reversoRotation: cleanReverso ? (((item.reversoRotation || 0) % 360) + 360) % 360 : 0,
      updatedAt: item.updatedAt || Date.now(),
    });
  }

  const slots = Array.from(deduped.values()).sort((a, b) => a.id - b.id);

  return {
    ok: true,
    data: {
      version: 1,
      exportedAt: parsed.data.exportedAt || new Date().toISOString(),
      totalSlots: normalizeTotalSlotsPreset(parsed.data.totalSlots, maxId),
      printSize: normalizePrintSizeSetting(parsed.data.printSize),
      slots,
    },
  };
}
