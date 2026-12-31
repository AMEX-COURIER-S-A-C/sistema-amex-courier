import { EstanteriaPosicion, Paquete } from '@/types';
import {
  formatWarehouseLocationLabel,
  isLevelLessLocation,
  normalizeWarehouseLocation,
  parseWarehouseLocation,
  resolveLocationWithCatalog,
  type WarehouseLocationCatalog,
  type WarehouseLocationCatalogEntry,
} from '@/lib/validations/locations';

function getCatalogEntriesForEstante(
  catalog: WarehouseLocationCatalog | undefined,
  shelfKey: string
): WarehouseLocationCatalogEntry[] {
  if (!catalog || catalog.size === 0) return [];
  const upper = shelfKey.trim().toUpperCase();
  const entries: WarehouseLocationCatalogEntry[] = [];
  for (const entry of catalog.values()) {
    if (entry.codigoEstante === upper || entry.codigoPosicion === upper) {
      entries.push(entry);
    }
  }
  return entries;
}

export type ShelfFilterValue = string | string[] | null | undefined;

export function normalizeShelfFilterSelection(value: ShelfFilterValue): string[] {
  if (!value) return [];
  const rawList = Array.isArray(value) ? value : value.split(',');
  const unique: string[] = [];
  const seen = new Set<string>();

  for (const item of rawList) {
    const trimmed = item.trim();
    if (!trimmed || trimmed.toUpperCase() === 'ALL') continue;
    if (!seen.has(trimmed)) {
      seen.add(trimmed);
      unique.push(trimmed);
    }
  }
  return unique;
}

export function serializeShelfFilter(value: ShelfFilterValue): string {
  const normalized = normalizeShelfFilterSelection(value);
  return normalized.length > 0 ? normalized.join(',') : 'ALL';
}

export function getPackageShelfKey(
  pkg: Pick<Paquete, 'anaquel' | 'piso' | 'posicionEstante'>,
  catalog?: WarehouseLocationCatalog
): string {
  const raw =
    pkg.posicionEstante ||
    (pkg.anaquel && pkg.piso ? `${pkg.anaquel}-${pkg.piso}` : pkg.anaquel || '');
  if (catalog && catalog.size > 0) {
    const resolved = resolveLocationWithCatalog(raw, catalog);
    if (resolved.anaquel) return resolved.anaquel;
  }
  const parsed = parseWarehouseLocation(raw, catalog);
  if (parsed.anaquel) return parsed.anaquel;
  if (pkg.anaquel) return normalizeWarehouseLocation(pkg.anaquel, catalog);
  return 'OFI';
}

export function matchesShelfFilter(
  pkg: Pick<Paquete, 'anaquel' | 'piso' | 'posicionEstante'>,
  selectedShelves: string[],
  catalog?: WarehouseLocationCatalog
): boolean {
  if (!selectedShelves || selectedShelves.length === 0) return true;

  const selectedSet = new Set(selectedShelves.map(s => s.trim().toUpperCase()).filter(Boolean));
  if (selectedSet.size === 0 || selectedSet.has('ALL')) return true;

  const canonicalShelf = getPackageShelfKey(pkg, catalog).toUpperCase();
  if (selectedSet.has(canonicalShelf)) return true;

  if (pkg.anaquel) {
    const rawAnaquel = pkg.anaquel.trim().toUpperCase();
    if (
      selectedSet.has(rawAnaquel) ||
      selectedSet.has(normalizeWarehouseLocation(rawAnaquel, catalog).toUpperCase())
    ) {
      return true;
    }
  }

  if (pkg.posicionEstante) {
    const rawPos = pkg.posicionEstante.trim().toUpperCase();
    if (
      selectedSet.has(rawPos) ||
      selectedSet.has(normalizeWarehouseLocation(rawPos, catalog).toUpperCase())
    ) {
      return true;
    }
  }

  return false;
}

export function formatShelfLabel(
  shelfKey: string,
  catalog?: WarehouseLocationCatalog,
  positions?: EstanteriaPosicion[]
): string {
  return formatWarehouseLocationLabel(shelfKey, catalog, positions);
}

export function formatShelfShortLabel(
  shelfKey: string,
  catalog?: WarehouseLocationCatalog
): string {
  const upper = shelfKey.trim().toUpperCase();
  const catalogEntries = getCatalogEntriesForEstante(catalog, upper);
  if (catalogEntries.length > 0) {
    if (catalogEntries.some(e => e.isLevelLess)) {
      return upper;
    }
    return `Anaquel ${upper}`;
  }
  if (
    upper === 'OFI' ||
    upper.startsWith('DSP') ||
    upper.startsWith('PAS')
  ) {
    return upper;
  }
  if (/^[A-Z]+\d+$/.test(upper)) {
    return `Anaquel ${upper}`;
  }
  return shelfKey;
}

export function classifyShelfGroup(
  shelfKey: string,
  catalog?: WarehouseLocationCatalog
): 'anaqueles' | 'zonas' {
  const upper = shelfKey.trim().toUpperCase();
  const catalogEntries = getCatalogEntriesForEstante(catalog, upper);
  if (catalogEntries.length > 0) {
    return catalogEntries.some(e => e.isLevelLess) ? 'zonas' : 'anaqueles';
  }
  if (isLevelLessLocation(upper, catalog)) {
    return 'zonas';
  }
  if (/^[A-Z]+\d+$/.test(upper)) {
    return 'anaqueles';
  }
  return 'zonas';
}

export function sortShelfKeys(
  keys: string[],
  catalog?: WarehouseLocationCatalog
): string[] {
  return [...keys].sort((a, b) => {
    const groupA = classifyShelfGroup(a, catalog);
    const groupB = classifyShelfGroup(b, catalog);
    if (groupA !== groupB) {
      return groupA === 'anaqueles' ? -1 : 1;
    }
    return a.localeCompare(b, 'es', { numeric: true, sensitivity: 'base' });
  });
}

export function getShelfSelectionSummary(
  selectedShelves: string[],
  catalog?: WarehouseLocationCatalog,
  positions?: EstanteriaPosicion[]
): string {
  if (!selectedShelves || selectedShelves.length === 0) {
    return 'Todas las Ubicaciones';
  }
  if (selectedShelves.length === 1) {
    return formatShelfLabel(selectedShelves[0], catalog, positions);
  }
  if (selectedShelves.length === 2) {
    return selectedShelves.map(s => formatShelfShortLabel(s, catalog)).join(', ');
  }
  return `${selectedShelves.length} ubicaciones`;
}
