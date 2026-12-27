import { Paquete } from '@/types';
import { normalizeWarehouseLocation, parseWarehouseLocation } from '@/lib/validations/locations';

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
  pkg: Pick<Paquete, 'anaquel' | 'piso' | 'posicionEstante'>
): string {
  const raw =
    pkg.posicionEstante ||
    (pkg.anaquel && pkg.piso ? `${pkg.anaquel}-${pkg.piso}` : pkg.anaquel || '');
  const parsed = parseWarehouseLocation(raw);
  if (parsed.anaquel) return parsed.anaquel;
  if (pkg.anaquel) return normalizeWarehouseLocation(pkg.anaquel);
  return 'OFI';
}

export function matchesShelfFilter(
  pkg: Pick<Paquete, 'anaquel' | 'piso' | 'posicionEstante'>,
  selectedShelves: string[]
): boolean {
  if (!selectedShelves || selectedShelves.length === 0) return true;

  const selectedSet = new Set(selectedShelves.map(s => s.trim()).filter(Boolean));
  if (selectedSet.size === 0 || selectedSet.has('ALL')) return true;

  const canonicalShelf = getPackageShelfKey(pkg);
  if (selectedSet.has(canonicalShelf)) return true;

  if (pkg.anaquel) {
    const rawAnaquel = pkg.anaquel.trim();
    if (selectedSet.has(rawAnaquel) || selectedSet.has(normalizeWarehouseLocation(rawAnaquel))) {
      return true;
    }
  }

  if (pkg.posicionEstante) {
    const rawPos = pkg.posicionEstante.trim();
    if (selectedSet.has(rawPos) || selectedSet.has(normalizeWarehouseLocation(rawPos))) {
      return true;
    }
  }

  return false;
}

export function formatShelfLabel(shelfKey: string): string {
  if (shelfKey === 'OFI') return 'Oficina (OFI)';
  if (shelfKey === 'DSP-Z1') return 'Despacho Zona 1 (DSP-Z1)';
  if (shelfKey === 'DSP-Z2') return 'Despacho Zona 2 (DSP-Z2)';
  if (shelfKey === 'PAS-Z1') return 'Pasadizo Zona 1 (PAS-Z1)';
  if (shelfKey === 'PAS-Z2') return 'Pasadizo Zona 2 (PAS-Z2)';
  if (shelfKey.startsWith('PAS')) return `Pasadizo (${shelfKey})`;
  if (shelfKey.startsWith('DSP')) return `Despacho (${shelfKey})`;
  if (shelfKey.startsWith('A') || shelfKey.startsWith('E')) return `Anaquel ${shelfKey}`;
  return `Ubicación ${shelfKey}`;
}

export function formatShelfShortLabel(shelfKey: string): string {
  if (
    shelfKey === 'OFI' ||
    shelfKey.startsWith('DSP') ||
    shelfKey.startsWith('PAS')
  ) {
    return shelfKey;
  }
  if (shelfKey.startsWith('A') || shelfKey.startsWith('E')) {
    return `Anaquel ${shelfKey}`;
  }
  return shelfKey;
}

export function classifyShelfGroup(shelfKey: string): 'anaqueles' | 'zonas' {
  if (
    shelfKey === 'OFI' ||
    shelfKey === 'REC' ||
    shelfKey === 'TRANSITO' ||
    shelfKey.startsWith('DSP') ||
    shelfKey.startsWith('PAS')
  ) {
    return 'zonas';
  }
  return 'anaqueles';
}

export function sortShelfKeys(keys: string[]): string[] {
  return [...keys].sort((a, b) => {
    const groupA = classifyShelfGroup(a);
    const groupB = classifyShelfGroup(b);
    if (groupA !== groupB) {
      return groupA === 'anaqueles' ? -1 : 1;
    }
    return a.localeCompare(b, 'es', { numeric: true, sensitivity: 'base' });
  });
}

export function getShelfSelectionSummary(selectedShelves: string[]): string {
  if (!selectedShelves || selectedShelves.length === 0) {
    return 'Todas las Ubicaciones';
  }
  if (selectedShelves.length === 1) {
    return formatShelfLabel(selectedShelves[0]);
  }
  if (selectedShelves.length === 2) {
    return selectedShelves.map(formatShelfShortLabel).join(', ');
  }
  return `${selectedShelves.length} ubicaciones`;
}
