import { normalizeInstructivoWrToken } from '@/features/cobros/services/wr-matching';
import { DEFAULT_ACTA_DATA, type ActaEntregaData, type ActaMatchStatus, type ActaPaqueteItem } from '../types';

export function resolveActaCargoText(cargoTexto?: string | null): string {
  if (cargoTexto === undefined || cargoTexto === null) {
    return DEFAULT_ACTA_DATA.cargoTexto;
  }
  return cargoTexto;
}

export interface TibCrossApiDetail {
  wr: string;
  tracking?: string;
  cliente?: string;
  tipo?: string;
  peso?: number | null;
  encontrado?: boolean;
}

export interface TibCrossApiRow {
  wr?: string;
  wrs?: string[];
  cliente?: string;
  consignatarioTib?: string;
  tracking?: string;
  tipo?: string;
  pesoTotal?: number | null;
  encontrado?: boolean;
  detalles?: TibCrossApiDetail[];
}

function cleanText(value: unknown): string {
  if (value === null || value === undefined) return '';
  const str = String(value).trim();
  return str === '-' || str === '—' ? '' : str;
}

function preserveEditableText(value: unknown): string {
  if (value === null || value === undefined) return '';
  const str = String(value);
  const trimmed = str.trim();
  return trimmed === '-' || trimmed === '—' ? '' : str;
}

function cleanWeight(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const num = typeof value === 'number' ? value : parseFloat(String(value).replace(',', '.'));
  if (!Number.isFinite(num) || num < 0) return null;
  return Math.round(num * 100) / 100;
}

/**
 * Normaliza un token individual pegado o ingresado en Formato de Entrega.
 * Códigos cortos numéricos (ej. "492027") o WR sin ceros ("WR492027") se completan a "WR000492027".
 */
export function normalizeActaWrCode(rawToken: string): string {
  const clean = String(rawToken || '').trim().toUpperCase();
  if (!clean) return '';
  return normalizeInstructivoWrToken(clean);
}

/**
 * Extrae y normaliza códigos WR desde un bloque de texto pegado
 * (separados por saltos de línea, comas, punto y coma, tabuladores o espacios).
 */
export function parseRawWrInput(rawText: string): string[] {
  if (!rawText || !rawText.trim()) return [];
  return rawText
    .split(/[\r\n,;\t\s]+/)
    .map((token) => normalizeActaWrCode(token))
    .filter((code) => code.length > 0);
}

/**
 * Crea un ítem vacío (pendiente de cruce) a partir de un código WR.
 */
export function createEmptyActaItem(wr: string): ActaPaqueteItem {
  return {
    wr: normalizeActaWrCode(wr),
    consignatario: '',
    tracking: '',
    tipo: '',
    pesoKg: null,
    matchStatus: 'pending',
  };
}

/**
 * Crea una fila manual vacía para edición directa en tabla (estilo Facturas).
 */
export function createManualActaItem(): ActaPaqueteItem {
  return {
    wr: '',
    consignatario: '',
    tracking: '',
    tipo: 'CAJA',
    pesoKg: null,
    matchStatus: 'manual',
  };
}

/**
 * Sincroniza `paquetes` (string[]) y `paquetesDetalle` (ActaPaqueteItem[])
 * garantizando correspondencia 1-a-1 incluso cuando existen códigos repetidos (multibulto)
 * o filas manuales recién agregadas aún sin código WR.
 */
export function syncPaquetesDetalle(
  paquetes: string[],
  existing?: ActaPaqueteItem[]
): ActaPaqueteItem[] {
  const rawCodes = paquetes || [];
  if (existing && existing.length === rawCodes.length) {
    const exactOrderMatch = existing.every((item, idx) => {
      const rawCode = String(rawCodes[idx] || '').trim().toUpperCase();
      const itemWr = String(item.wr || '').trim().toUpperCase();
      if (itemWr === rawCode) return true;
      const normRaw = normalizeActaWrCode(rawCode);
      const normItem = normalizeActaWrCode(itemWr);
      return Boolean(normRaw) && normRaw === normItem;
    });
    if (exactOrderMatch) {
      return existing.map((item) => ({
        wr: String(item.wr || '').toUpperCase(),
        consignatario: preserveEditableText(item.consignatario),
        tracking: preserveEditableText(item.tracking),
        tipo: preserveEditableText(item.tipo),
        pesoKg: cleanWeight(item.pesoKg),
        matchStatus: item.matchStatus || 'pending',
      }));
    }
  }

  const safeCodes = rawCodes.map((c) => normalizeActaWrCode(c)).filter(Boolean);

  // Reconstrucción preservando colas por WR (soporta duplicados)
  const buckets = new Map<string, ActaPaqueteItem[]>();
  for (const item of existing || []) {
    const key = normalizeActaWrCode(item.wr);
    if (!key) continue;
    const list = buckets.get(key) || [];
    list.push({
      wr: key,
      consignatario: cleanText(item.consignatario),
      tracking: cleanText(item.tracking),
      tipo: cleanText(item.tipo),
      pesoKg: cleanWeight(item.pesoKg),
      matchStatus: item.matchStatus || 'pending',
    });
    buckets.set(key, list);
  }

  return safeCodes.map((code) => {
    const bucket = buckets.get(code);
    if (bucket && bucket.length > 0) {
      return bucket.shift()!;
    }
    return createEmptyActaItem(code);
  });
}

/**
 * Devuelve la lista de ítems detallada lista para renderizar o exportar
 * (compatible con actas antiguas que solo tenían `paquetes: string[]`).
 */
export function getResolvedActaItems(data: Pick<ActaEntregaData, 'paquetes' | 'paquetesDetalle'>): ActaPaqueteItem[] {
  return syncPaquetesDetalle(data.paquetes || [], data.paquetesDetalle);
}

/**
 * Cruza la lista actual de ítems contra la respuesta de `/api/cobros/cruzar-planilla`,
 * manteniendo intacto el orden original y soportando códigos WR repetidos.
 */
export function mergeTibMatchResults(
  items: ActaPaqueteItem[],
  filasApi: TibCrossApiRow[]
): {
  items: ActaPaqueteItem[];
  matchedCount: number;
  notFoundWrs: string[];
} {
  const byWr = new Map<
    string,
    { consignatario: string; tracking: string; tipo: string; pesoKg: number | null; encontrado: boolean }
  >();

  for (const fila of filasApi || []) {
    if (Array.isArray(fila.detalles) && fila.detalles.length > 0) {
      for (const det of fila.detalles) {
        const key = normalizeActaWrCode(det.wr || '');
        if (!key) continue;
        const found = Boolean(det.encontrado);
        const prev = byWr.get(key);
        if (!prev || (!prev.encontrado && found)) {
          byWr.set(key, {
            consignatario: cleanText(det.cliente).toUpperCase(),
            tracking: cleanText(det.tracking),
            tipo: cleanText(det.tipo).toUpperCase(),
            pesoKg: cleanWeight(det.peso),
            encontrado: found,
          });
        }
      }
    } else if (fila.wr) {
      const key = normalizeActaWrCode(fila.wr);
      if (!key) continue;
      const found = Boolean(fila.encontrado);
      const clientRaw = cleanText(fila.consignatarioTib || fila.cliente);
      const sanitizedClient = clientRaw.toUpperCase() === 'SIN CLIENTE' ? '' : clientRaw.toUpperCase();
      byWr.set(key, {
        consignatario: found ? sanitizedClient : '',
        tracking: found ? cleanText(fila.tracking) : '',
        tipo: found ? cleanText(fila.tipo).toUpperCase() : '',
        pesoKg: found ? cleanWeight(fila.pesoTotal) : null,
        encontrado: found,
      });
    }
  }

  let matchedCount = 0;
  const notFoundSet = new Set<string>();

  const merged: ActaPaqueteItem[] = items.map((item) => {
    const key = normalizeActaWrCode(item.wr);
    const hit = byWr.get(key);

    if (hit && hit.encontrado) {
      matchedCount++;
      return {
        wr: key,
        consignatario: hit.consignatario || item.consignatario || '',
        tracking: hit.tracking || item.tracking || '',
        tipo: hit.tipo || item.tipo || 'CAJA',
        pesoKg: hit.pesoKg !== null ? hit.pesoKg : item.pesoKg,
        matchStatus: 'matched',
      };
    }

    if (key) notFoundSet.add(key);
    // Si el usuario ya había editado manualmente esta fila, preservar sus datos manuales
    if (item.matchStatus === 'manual') {
      return { ...item, wr: key };
    }

    return {
      wr: key,
      consignatario: item.consignatario || '',
      tracking: item.tracking || '',
      tipo: item.tipo || '',
      pesoKg: item.pesoKg,
      matchStatus: 'not_found',
    };
  });

  return {
    items: merged,
    matchedCount,
    notFoundWrs: Array.from(notFoundSet),
  };
}

/**
 * Ordena los ítems alfabéticamente por Consignatario (los vacíos al final) y desempata por WR.
 */
export function sortActaItemsByConsignatario(items: ActaPaqueteItem[]): ActaPaqueteItem[] {
  return [...items].sort((a, b) => {
    const ca = cleanText(a.consignatario).toUpperCase();
    const cb = cleanText(b.consignatario).toUpperCase();
    if (ca && !cb) return -1;
    if (!ca && cb) return 1;
    const cmp = ca.localeCompare(cb, 'es', { sensitivity: 'base' });
    if (cmp !== 0) return cmp;
    return a.wr.localeCompare(b.wr, 'es', { numeric: true });
  });
}

/**
 * Calcula totales de paquetes, peso y estado de cruce.
 */
export function calculateActaTotals(items: ActaPaqueteItem[]): {
  totalPaquetes: number;
  totalPesoKg: number;
  conPesoCount: number;
  matchedCount: number;
  notFoundCount: number;
  pendingCount: number;
  manualCount: number;
} {
  let totalPeso = 0;
  let conPesoCount = 0;
  let matchedCount = 0;
  let notFoundCount = 0;
  let pendingCount = 0;
  let manualCount = 0;

  for (const item of items) {
    if (typeof item.pesoKg === 'number' && Number.isFinite(item.pesoKg)) {
      totalPeso += item.pesoKg;
      conPesoCount++;
    }
    if (item.matchStatus === 'matched') matchedCount++;
    else if (item.matchStatus === 'not_found') notFoundCount++;
    else if (item.matchStatus === 'manual') manualCount++;
    else pendingCount++;
  }

  return {
    totalPaquetes: items.length,
    totalPesoKg: Math.round(totalPeso * 100) / 100,
    conPesoCount,
    matchedCount,
    notFoundCount,
    pendingCount,
    manualCount,
  };
}

/**
 * Filtra valores basura o IDs internos de TIB (ej. "#14874", "POR_REGISTRAR")
 * para que nunca aparezcan en el campo DNI / CE del Acta de Entrega.
 */
export function sanitizeActaRecibidoDni(rawDni: string | undefined | null): string {
  const clean = String(rawDni || '').trim();
  if (!clean) return '';
  if (/^#\d+$/.test(clean)) return '';
  if (clean.toUpperCase() === 'POR_REGISTRAR') return '';
  return clean;
}

export function formatPesoKg(pesoKg: number | null | undefined): string {
  if (pesoKg === null || pesoKg === undefined || !Number.isFinite(pesoKg)) return '—';
  return pesoKg.toFixed(2);
}

/**
 * Deserializa la columna JSONB `paquetes` de `actas_entrega_historial`,
 * soportando tanto arrays legacy (`string[]`) como objetos detallados (`ActaPaqueteItem[]`).
 */
export function deserializeHistorialPaquetes(raw: unknown): {
  paquetes: string[];
  paquetesDetalle: ActaPaqueteItem[];
} {
  if (!Array.isArray(raw) || raw.length === 0) {
    return { paquetes: [], paquetesDetalle: [] };
  }

  const detalle: ActaPaqueteItem[] = [];
  for (const entry of raw) {
    if (typeof entry === 'string') {
      const code = normalizeActaWrCode(entry);
      if (code) detalle.push(createEmptyActaItem(code));
    } else if (entry && typeof entry === 'object') {
      const obj = entry as Record<string, unknown>;
      const code = normalizeActaWrCode(String(obj.wr || obj.code || ''));
      if (!code) continue;
      const statusRaw = String(obj.matchStatus || '');
      const matchStatus: ActaMatchStatus =
        statusRaw === 'matched' || statusRaw === 'not_found' || statusRaw === 'manual'
          ? statusRaw
          : 'pending';
      detalle.push({
        wr: code,
        consignatario: cleanText(obj.consignatario),
        tracking: cleanText(obj.tracking),
        tipo: cleanText(obj.tipo),
        pesoKg: cleanWeight(obj.pesoKg),
        matchStatus,
      });
    }
  }

  return {
    paquetes: detalle.map((d) => d.wr),
    paquetesDetalle: detalle,
  };
}
