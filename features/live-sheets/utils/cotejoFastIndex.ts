import type { ItemCotejo } from '@/types';
import {
  extractLast6Digits,
  extractNormalizedDigits,
  getCodeLookupKeys,
  sanitizeScanInput,
  splitManifestCodes
} from './codeFormatters';

export interface CotejoManifestRowMeta {
  itemIdx: number;
  effectiveConsignee: string;
  lookupKeys: string[];
}

export interface CotejoFastIndex {
  sourceItems: ItemCotejo[];
  manifestKeyToRows: Map<string, number[]>;
  manifestRowMeta: CotejoManifestRowMeta[];
  scannedKeyCounts: Map<string, number>;
}

export interface CotejoScanMatchResult {
  cleanCode: string;
  cleanDigits: string;
  isMatch: boolean;
  clientName: string;
  hasValidName: boolean;
  resolvedName: string;
  matchedManifestIndices: number[];
}

/**
 * Construye un índice O(1) en memoria a partir de `items` con herencia de nombre
 * de grupo en Columna A, llaves de manifiesto (Col B/C) y conteo de códigos
 * escaneados (Col D).
 */
export function buildCotejoFastIndex(items: ItemCotejo[]): CotejoFastIndex {
  const manifestKeyToRows = new Map<string, number[]>();
  const manifestRowMeta: CotejoManifestRowMeta[] = new Array(items.length);
  const scannedKeyCounts = new Map<string, number>();

  let runningGroupName = '';

  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    const rawConsignee = (it.consignatario || '').trim();
    const wrTokens = splitManifestCodes(it.codigoWr);
    const hasWr = wrTokens.length > 0;
    // Regla estricta: en COTEJO solo filas con Columna B (codigo_wr) válida pertenecen al manifiesto.
    // Una fila sin codigo_wr (ej. escaneo al final de la hoja) jamás debe auto-emparejarse por Columna C.
    const tibClean = hasWr ? extractLast6Digits(it.codigoWr) || sanitizeScanInput(it.casillero) : '';

    if (rawConsignee && rawConsignee !== '[NOMBRE]') {
      runningGroupName = rawConsignee;
    } else if (!hasWr && !rawConsignee) {
      runningGroupName = '';
    }

    const effectiveConsignee =
      rawConsignee && rawConsignee !== '[NOMBRE]'
        ? rawConsignee
        : hasWr
        ? runningGroupName
        : '';

    const entryKeys = new Set<string>();
    if (hasWr) {
      for (const token of wrTokens) {
        for (const key of getCodeLookupKeys(token)) {
          entryKeys.add(key);
        }
      }
      if (tibClean) {
        for (const key of getCodeLookupKeys(tibClean)) {
          entryKeys.add(key);
        }
      }
    }

    const lookupKeys = Array.from(entryKeys);
    manifestRowMeta[i] = {
      itemIdx: i,
      effectiveConsignee,
      lookupKeys
    };

    for (const key of lookupKeys) {
      const existing = manifestKeyToRows.get(key);
      if (existing) {
        existing.push(i);
      } else {
        manifestKeyToRows.set(key, [i]);
      }
    }

    const scannedClean = sanitizeScanInput(it.tracking);
    if (scannedClean) {
      for (const key of getCodeLookupKeys(scannedClean)) {
        scannedKeyCounts.set(key, (scannedKeyCounts.get(key) || 0) + 1);
      }
    }
  }

  return {
    sourceItems: items,
    manifestKeyToRows,
    manifestRowMeta,
    scannedKeyCounts
  };
}

/**
 * Resuelve en O(1) si un código escaneado coincide con el manifiesto de la hoja actual.
 */
export function matchCodeInCotejoFastIndex(
  index: CotejoFastIndex,
  scanText: string
): CotejoScanMatchResult {
  const cleanCode = sanitizeScanInput(scanText);
  const cleanDigits = extractNormalizedDigits(cleanCode);
  const scanKeys = getCodeLookupKeys(cleanCode);

  const matchedSet = new Set<number>();
  let firstMatchedIdx = -1;

  for (const key of scanKeys) {
    const rows = index.manifestKeyToRows.get(key);
    if (rows && rows.length > 0) {
      if (firstMatchedIdx === -1) {
        firstMatchedIdx = rows[0];
      }
      for (const idx of rows) {
        matchedSet.add(idx);
      }
    }
  }

  const isMatch = firstMatchedIdx !== -1;
  const clientName = isMatch
    ? (index.manifestRowMeta[firstMatchedIdx]?.effectiveConsignee || '').trim()
    : '';

  const hasValidName =
    !!clientName &&
    clientName !== '[NOMBRE]' &&
    clientName !== 'CLIENTE AMEX' &&
    clientName !== 'NO ASIGNADO';

  return {
    cleanCode,
    cleanDigits,
    isMatch,
    clientName,
    hasValidName,
    resolvedName: hasValidName ? clientName : isMatch ? 'CLIENTE AMEX' : 'NO ASIGNADO',
    matchedManifestIndices: Array.from(matchedSet)
  };
}

/**
 * Aplica de forma incremental en O(1) el cambio de un código escaneado en Columna D
 * sobre `scannedKeyCounts`, devuelve las filas del manifiesto cuyo estado visual pudo cambiar
 * y enlaza el índice al nuevo arreglo `nextItems` sin reconstruir todo el manifiesto.
 */
export function applySingleScanToCotejoFastIndex(
  index: CotejoFastIndex,
  prevTracking: string | undefined,
  nextTracking: string,
  nextItems: ItemCotejo[]
): {
  affectedManifestIndices: number[];
  isManifestRowFound: (itemIdx: number) => boolean;
} {
  const prevClean = sanitizeScanInput(prevTracking);
  const nextClean = sanitizeScanInput(nextTracking);
  const affectedManifestSet = new Set<number>();

  if (prevClean !== nextClean) {
    if (prevClean) {
      for (const key of getCodeLookupKeys(prevClean)) {
        const nextCount = (index.scannedKeyCounts.get(key) || 0) - 1;
        if (nextCount > 0) {
          index.scannedKeyCounts.set(key, nextCount);
        } else {
          index.scannedKeyCounts.delete(key);
        }
        const rows = index.manifestKeyToRows.get(key);
        if (rows) {
          for (const idx of rows) affectedManifestSet.add(idx);
        }
      }
    }

    if (nextClean) {
      for (const key of getCodeLookupKeys(nextClean)) {
        index.scannedKeyCounts.set(key, (index.scannedKeyCounts.get(key) || 0) + 1);
        const rows = index.manifestKeyToRows.get(key);
        if (rows) {
          for (const idx of rows) affectedManifestSet.add(idx);
        }
      }
    }
  }

  // Extender metadatos vacíos si se agregaron filas de escaneo al final (Col A/B vacías)
  while (index.manifestRowMeta.length < nextItems.length) {
    index.manifestRowMeta.push({
      itemIdx: index.manifestRowMeta.length,
      effectiveConsignee: '',
      lookupKeys: []
    });
  }
  index.sourceItems = nextItems;

  const isManifestRowFound = (itemIdx: number): boolean => {
    const meta = index.manifestRowMeta[itemIdx];
    if (!meta || meta.lookupKeys.length === 0) return false;
    return meta.lookupKeys.some((k) => (index.scannedKeyCounts.get(k) || 0) > 0);
  };

  return {
    affectedManifestIndices: Array.from(affectedManifestSet),
    isManifestRowFound
  };
}
