/**
 * Constantes y utilidades para normalización canónica y catálogo dinámico de ubicaciones de almacén
 * Sistema AMEX Courier
 *
 * REGLAS DE NEGOCIO:
 * 1. `public.estanterias_posiciones` es la Única Fuente de Verdad (SSOT) para anaqueles con pisos
 *    y zonas directas sin niveles (`nivel_piso = 'N/A'`).
 * 2. Alias históricos preservados:
 *    - 'DSP', 'DESPACHO', 'DSP-P1', 'DSP-P2' -> 'DSP-Z1'
 *    - 'REC', 'REC-*', 'RECEPCION', 'OFI-P1' -> 'OFI'
 * 3. Zonas sin piso (`nivel_piso = 'N/A'` o `TRANSITO`) siempre tienen `piso = null` y
 *    `anaquel = posicionEstante`.
 */

export const LEVEL_LESS_LOCATIONS = ['OFI', 'DSP-Z1', 'DSP-Z2', 'PAS-Z1', 'PAS-Z2', 'TRANSITO'] as const;
export type LevelLessLocation = (typeof LEVEL_LESS_LOCATIONS)[number];

export const WAREHOUSE_ZONE_CATEGORIES = [
  { value: 'ALMACENAJE', label: '📦 Almacenaje' },
  { value: 'DESPACHO', label: '🚚 Despacho' },
  { value: 'PASADIZO', label: '🚪 Pasadizo' },
  { value: 'RECEPCION', label: '🏢 Oficina / Recepción' },
  { value: 'TRANSITO', label: '🔄 Tránsito' },
  { value: 'DEVOLUCION', label: '⚠️ Devoluciones' },
  { value: 'OTRO', label: '📍 Otra Zona' },
] as const;

export interface WarehousePositionInput {
  id?: string;
  almacenId?: string | null;
  almacen_id?: string | null;
  codigoEstante?: string;
  codigo_estante?: string;
  nivelPiso?: string | null;
  nivel_piso?: string | null;
  codigoPosicion?: string;
  codigo_posicion?: string;
  zonaTipo?: string | null;
  zona_tipo?: string | null;
  descripcion?: string | null;
}

export interface WarehouseLocationCatalogEntry {
  id?: string;
  codigoPosicion: string;
  codigoEstante: string;
  nivelPiso: string | null;
  zonaTipo: string;
  descripcion: string;
  isLevelLess: boolean;
}

export type WarehouseLocationCatalog = Map<string, WarehouseLocationCatalogEntry>;

export interface ParsedWarehouseLocation {
  anaquel: string;
  piso: string | null;
  posicionEstante: string;
  isLevelLess: boolean;
}

export interface ResolvedWarehouseLocation extends ParsedWarehouseLocation {
  isValid: boolean;
  entry?: WarehouseLocationCatalogEntry;
}

const FLOOR_SUFFIX_REGEX = /^(.+)-(P\d+)$/i;

export function isLevelLessPisoValue(nivelPiso: string | null | undefined): boolean {
  const upper = String(nivelPiso ?? '').trim().toUpperCase();
  return upper === '' || upper === 'N/A' || upper === 'NA';
}

/**
 * Sanitiza un código de ubicación o zona ingresado por el usuario:
 * mayúsculas, espacios colapsados en guiones y caracteres de control removidos.
 */
export function sanitizeLocationCode(rawCode: string | null | undefined): string {
  return String(rawCode ?? '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

/**
 * Construye el catálogo O(1) indexado por `codigoPosicion` en mayúsculas
 * a partir de filas de `estanterias_posiciones` (snake_case o camelCase).
 */
export function buildWarehouseLocationCatalog(
  positions: ReadonlyArray<WarehousePositionInput>
): WarehouseLocationCatalog {
  const catalog: WarehouseLocationCatalog = new Map();

  for (const raw of positions || []) {
    const rawEstante = sanitizeLocationCode(raw.codigoEstante ?? raw.codigo_estante);
    const rawPiso = String(raw.nivelPiso ?? raw.nivel_piso ?? '').trim().toUpperCase();
    const isFlat = isLevelLessPisoValue(rawPiso);
    const rawPos = sanitizeLocationCode(raw.codigoPosicion ?? raw.codigo_posicion);
    const codigoPosicion = rawPos || (isFlat ? rawEstante : `${rawEstante}-${rawPiso}`);
    if (!codigoPosicion) continue;

    const codigoEstante = isFlat ? codigoPosicion : rawEstante || codigoPosicion;
    const nivelPiso = isFlat ? null : rawPiso;

    catalog.set(codigoPosicion, {
      id: raw.id,
      codigoPosicion,
      codigoEstante,
      nivelPiso,
      zonaTipo: String(raw.zonaTipo ?? raw.zona_tipo ?? (isFlat ? 'ZONA' : 'ALMACENAJE'))
        .trim()
        .toUpperCase(),
      descripcion: String(raw.descripcion ?? '').trim(),
      isLevelLess: isFlat,
    });
  }

  return catalog;
}

export function isLevelLessLocation(
  loc: string | null | undefined,
  catalog?: WarehouseLocationCatalog
): boolean {
  if (!loc) return false;
  const upper = normalizeWarehouseLocation(loc, catalog);

  if (catalog && catalog.size > 0) {
    const entry = catalog.get(upper);
    if (entry) return entry.isLevelLess;
  }

  if (
    upper === 'OFI' ||
    upper === 'DSP-Z1' ||
    upper === 'DSP-Z2' ||
    upper === 'PAS-Z1' ||
    upper === 'PAS-Z2' ||
    upper === 'TRANSITO' ||
    upper === 'REC' ||
    upper === 'DSP' ||
    upper === 'DESPACHO'
  ) {
    return true;
  }

  // Cualquier código plano que no termine en -P1..-Pn se considera sin nivel salvo anaqueles clásicos
  if (FLOOR_SUFFIX_REGEX.test(upper)) return false;
  if (/^[AE]\d+$/i.test(upper)) return false;
  return true;
}

/**
 * Normaliza cualquier variante de ubicación a su forma canónica de almacén.
 * Aplica alias históricos ('DSP' -> 'DSP-Z1', 'REC' -> 'OFI') y elimina sufijos
 * accidentales '-P1' en zonas directas registradas en el catálogo.
 */
export function normalizeWarehouseLocation(
  rawLoc: string | null | undefined,
  catalog?: WarehouseLocationCatalog
): string {
  if (!rawLoc) return 'OFI';
  let trimmed = sanitizeLocationCode(rawLoc);
  if (!trimmed) return 'OFI';

  // Alias históricos de Despacho
  if (
    trimmed === 'DSP' ||
    trimmed === 'DESPACHO' ||
    trimmed.startsWith('DSP-P') ||
    trimmed === 'DSP-P1' ||
    trimmed === 'DSP-P2'
  ) {
    trimmed = 'DSP-Z1';
  } else if (
    trimmed === 'REC' ||
    trimmed === 'RECEPCION' ||
    trimmed.startsWith('REC-') ||
    trimmed === 'OFI-P1' ||
    trimmed.startsWith('OFI-')
  ) {
    trimmed = 'OFI';
  } else if (trimmed.startsWith('PAS-Z1-')) {
    trimmed = 'PAS-Z1';
  } else if (trimmed.startsWith('PAS-Z2-')) {
    trimmed = 'PAS-Z2';
  }

  if (catalog && catalog.size > 0) {
    if (catalog.has(trimmed)) return trimmed;
    const floorMatch = trimmed.match(FLOOR_SUFFIX_REGEX);
    if (floorMatch) {
      const base = floorMatch[1];
      const baseEntry = catalog.get(base);
      if (baseEntry?.isLevelLess) {
        return baseEntry.codigoPosicion;
      }
    }
  }

  return trimmed;
}

/**
 * Resuelve y valida una ubicación contra el catálogo dinámico de `estanterias_posiciones`.
 * Siempre preserva el fallback heurístico cuando no se pasa catálogo.
 */
export function resolveLocationWithCatalog(
  rawLoc: string | null | undefined,
  catalog?: WarehouseLocationCatalog
): ResolvedWarehouseLocation {
  const norm = normalizeWarehouseLocation(rawLoc, catalog);

  if (catalog && catalog.size > 0) {
    const exact = catalog.get(norm);
    if (exact) {
      return {
        isValid: true,
        entry: exact,
        anaquel: exact.codigoEstante,
        piso: exact.isLevelLess ? null : exact.nivelPiso,
        posicionEstante: exact.codigoPosicion,
        isLevelLess: exact.isLevelLess,
      };
    }

    if (norm === 'TRANSITO') {
      return {
        isValid: true,
        anaquel: 'TRANSITO',
        piso: null,
        posicionEstante: 'TRANSITO',
        isLevelLess: true,
      };
    }

    const parsedFallback = parseWarehouseLocation(norm);
    return {
      isValid: false,
      ...parsedFallback,
    };
  }

  return {
    isValid: true,
    ...parseWarehouseLocation(norm),
  };
}

/**
 * Parsea y separa de forma segura una ubicación en anaquel, piso y posición estante.
 * Si se pasa `catalog`, resuelve exactamente contra las posiciones configuradas en BD.
 */
export function parseWarehouseLocation(
  rawLoc: string | null | undefined,
  catalog?: WarehouseLocationCatalog
): ParsedWarehouseLocation {
  if (catalog && catalog.size > 0) {
    const resolved = resolveLocationWithCatalog(rawLoc, catalog);
    return {
      anaquel: resolved.anaquel,
      piso: resolved.piso,
      posicionEstante: resolved.posicionEstante,
      isLevelLess: resolved.isLevelLess,
    };
  }

  const norm = normalizeWarehouseLocation(rawLoc);

  // Zonas especiales conocidas sin nivel
  if (
    norm === 'OFI' ||
    norm === 'DSP-Z1' ||
    norm === 'DSP-Z2' ||
    norm === 'PAS-Z1' ||
    norm === 'PAS-Z2' ||
    norm === 'TRANSITO'
  ) {
    return {
      anaquel: norm,
      piso: null,
      posicionEstante: norm,
      isLevelLess: true,
    };
  }

  // Solo dividir en anaquel + piso cuando el sufijo sea un nivel real (-P1..-Pn)
  const floorMatch = norm.match(FLOOR_SUFFIX_REGEX);
  if (floorMatch) {
    const ana = floorMatch[1];
    const pis = floorMatch[2].toUpperCase();
    return {
      anaquel: ana,
      piso: pis,
      posicionEstante: `${ana}-${pis}`,
      isLevelLess: false,
    };
  }

  // Código corto de anaquel clásico sin piso indicado (ej. "A1", "A2", "E1") -> "-P1"
  if (/^[AE]\d+$/i.test(norm)) {
    return {
      anaquel: norm,
      piso: 'P1',
      posicionEstante: `${norm}-P1`,
      isLevelLess: false,
    };
  }

  // Cualquier otra zona directa (ej. "PAS-Z3", "BODEGA-2", "BOLSA-MARRON") permanece sin piso
  return {
    anaquel: norm,
    piso: null,
    posicionEstante: norm,
    isLevelLess: true,
  };
}

/**
 * Formatea una etiqueta amigable para cualquier ubicación usando la descripción del catálogo
 * cuando exista o un formato limpio consistente.
 */
export function formatWarehouseLocationLabel(
  code: string,
  catalog?: WarehouseLocationCatalog,
  positions?: ReadonlyArray<WarehousePositionInput>
): string {
  const norm = sanitizeLocationCode(code);
  if (!norm) return 'Sin ubicación';

  if (catalog && catalog.size > 0) {
    const direct = catalog.get(norm);
    if (direct) {
      if (direct.descripcion) {
        return direct.descripcion.includes(direct.codigoPosicion)
          ? direct.descripcion
          : `${direct.descripcion} (${direct.codigoPosicion})`;
      }
      return direct.isLevelLess ? direct.codigoPosicion : `Anaquel ${direct.codigoEstante} (${direct.nivelPiso})`;
    }

    // Buscar si es el código de un anaquel padre (ej. 'A1')
    for (const entry of catalog.values()) {
      if (entry.codigoEstante === norm && !entry.isLevelLess) {
        return `Anaquel ${norm}`;
      }
    }
  }

  if (positions && positions.length > 0) {
    const match = positions.find(
      (p) => sanitizeLocationCode(p.codigoPosicion ?? p.codigo_posicion) === norm
    );
    const desc = String(match?.descripcion ?? '').trim();
    if (desc) {
      return desc.includes(norm) ? desc : `${desc} (${norm})`;
    }
  }

  if (norm === 'OFI') return 'Oficina (OFI)';
  if (norm === 'DSP-Z1') return 'Despacho Zona 1 (DSP-Z1)';
  if (norm === 'DSP-Z2') return 'Despacho Zona 2 (DSP-Z2)';
  if (norm === 'PAS-Z1') return 'Pasadizo Zona 1 (PAS-Z1)';
  if (norm === 'PAS-Z2') return 'Pasadizo Zona 2 (PAS-Z2)';
  if (norm === 'TRANSITO') return 'En Tránsito (TRANSITO)';
  if (/^[A-Z]+\d+$/.test(norm) && !norm.includes('-')) return `Anaquel ${norm}`;
  return norm;
}
