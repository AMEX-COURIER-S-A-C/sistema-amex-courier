import { z } from 'zod';

export interface VersionedEnvelope<T> {
  __schemaVersion: number;
  updatedAt: string;
  data: T;
}

export interface VersionedStorageConfig<T> {
  key: string;
  version: number;
  schema: z.ZodType<T>;
  legacyKeys?: readonly string[];
  migrate?: (rawData: unknown, fromVersion: number) => unknown;
  shouldAcceptRaw?: (rawString: string) => boolean;
}

function isVersionedEnvelope(value: unknown): value is VersionedEnvelope<unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    '__schemaVersion' in value &&
    typeof (value as { __schemaVersion: unknown }).__schemaVersion === 'number' &&
    'data' in value
  );
}

function safeRemoveKey(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    // localStorage puede estar bloqueado por privacidad del navegador.
  }
}

function safeWriteEnvelope<T>(key: string, version: number, data: T): boolean {
  try {
    const envelope: VersionedEnvelope<T> = {
      __schemaVersion: version,
      updatedAt: new Date().toISOString(),
      data,
    };
    localStorage.setItem(key, JSON.stringify(envelope));
    return true;
  } catch (error) {
    console.warn(`[versionedStorage] Error writing "${key}":`, error);
    return false;
  }
}

/**
 * Lee y valida una entrada de localStorage contra un esquema Zod y versión esperada.
 * - Soporta migración transparente de datos legacy sin envoltorio (version = 0).
 * - Limpia automáticamente entradas corruptas, incompatibles o inválidas para evitar bucles de error.
 */
export function readVersionedStorage<T>(config: VersionedStorageConfig<T>, fallback: T): T {
  if (typeof window === 'undefined') return fallback;

  let raw: string | null = null;
  let loadedFromLegacyKey = false;

  try {
    raw = localStorage.getItem(config.key);

    if (raw === null && config.legacyKeys?.length) {
      for (const legacyKey of config.legacyKeys) {
        const candidate = localStorage.getItem(legacyKey);
        safeRemoveKey(legacyKey);
        if (candidate !== null && raw === null) {
          raw = candidate;
          loadedFromLegacyKey = true;
        }
      }
    }
  } catch (error) {
    console.warn(`[versionedStorage] Error accessing localStorage for "${config.key}":`, error);
    return fallback;
  }

  if (raw === null) return fallback;

  if (config.shouldAcceptRaw && !config.shouldAcceptRaw(raw)) {
    safeRemoveKey(config.key);
    return fallback;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    safeRemoveKey(config.key);
    return fallback;
  }

  if (isVersionedEnvelope(parsed)) {
    if (parsed.__schemaVersion === config.version) {
      const validated = config.schema.safeParse(parsed.data);
      if (validated.success) {
        return validated.data;
      }
      safeRemoveKey(config.key);
      return fallback;
    }

    if (config.migrate) {
      const migrated = config.migrate(parsed.data, parsed.__schemaVersion);
      const validated = config.schema.safeParse(migrated);
      if (validated.success) {
        safeWriteEnvelope(config.key, config.version, validated.data);
        return validated.data;
      }
    }

    safeRemoveKey(config.key);
    return fallback;
  }

  // Payload legacy sin envoltorio (ej. formato anterior a versionedStorage)
  const candidate = config.migrate ? config.migrate(parsed, 0) : parsed;
  const validated = config.schema.safeParse(candidate);
  if (validated.success) {
    // Promover al formato versionado para lecturas futuras consistentes
    if (loadedFromLegacyKey || config.key) {
      safeWriteEnvelope(config.key, config.version, validated.data);
    }
    return validated.data;
  }

  safeRemoveKey(config.key);
  return fallback;
}

/**
 * Escribe datos validados con Zod dentro de un envoltorio versionado en localStorage.
 */
export function writeVersionedStorage<T>(config: VersionedStorageConfig<T>, value: T): boolean {
  if (typeof window === 'undefined') return false;

  const validated = config.schema.safeParse(value);
  if (!validated.success) {
    console.warn(`[versionedStorage] Validation failed writing "${config.key}":`, validated.error.flatten());
    return false;
  }

  return safeWriteEnvelope(config.key, config.version, validated.data);
}

/**
 * Elimina la clave principal y cualquier clave legacy asociada.
 */
export function removeVersionedStorage(key: string, legacyKeys?: readonly string[]): void {
  if (typeof window === 'undefined') return;
  safeRemoveKey(key);
  if (legacyKeys?.length) {
    for (const legacyKey of legacyKeys) {
      safeRemoveKey(legacyKey);
    }
  }
}
