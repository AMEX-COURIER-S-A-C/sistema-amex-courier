import type { Cliente, Paquete } from '@/types';
import type {
  CrearParadaInput,
  DespachoParada,
  DespachoRuta,
  MetodoCobroParada,
  MonedaCobro,
  ResumenCobrosRuta,
  SugerenciaParadaAutocompletado
} from '@/types/despacho';
import {
  ZONAS_LIMA_DISTRITOS,
  normalizeDistrito,
  parseWrAndBultos
} from '@/lib/utils/phoneUtils';

const CHOFER_MEMORY_STORAGE_KEY = 'amex_despacho_chofer_memory_v1';

export interface ChoferMemoryEntry {
  telefono: string;
  placa: string;
  actualizadoEn: string;
}

/**
 * Devuelve la fecha actual en zona horaria America/Lima en formato YYYY-MM-DD,
 * evitando saltos al día siguiente después de las 19:00 hora Perú.
 */
export function getLimaDateString(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Lima',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(date);

  const year = parts.find(p => p.type === 'year')?.value || '2026';
  const month = parts.find(p => p.type === 'month')?.value || '01';
  const day = parts.find(p => p.type === 'day')?.value || '01';
  return `${year}-${month}-${day}`;
}

export function normalizeNameKey(value: string | null | undefined): string {
  return String(value || '')
    .trim()
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');
}

/**
 * Calcula el resumen financiero y cuadre de cobros del chofer para una lista de paradas.
 */
export function calcularResumenCobros(
  paradas: Array<{
    montoCobro?: number;
    monedaCobro?: MonedaCobro | string | null;
    metodoCobro?: MetodoCobroParada | string | null;
  }>
): ResumenCobrosRuta {
  let totalPorCobrarPen = 0;
  let totalPorCobrarUsd = 0;
  let cobradoEfectivoPen = 0;
  let cobradoEfectivoUsd = 0;
  let cobradoDigitalPen = 0;
  let cobradoDigitalUsd = 0;
  let yaPagadoOficinaPen = 0;
  let yaPagadoOficinaUsd = 0;
  let pendienteCobroPen = 0;
  let pendienteCobroUsd = 0;
  let paradasConCobro = 0;
  let paradasCobradas = 0;

  for (const p of paradas) {
    const monto = Math.round((Number(p.montoCobro) || 0) * 100) / 100;
    if (monto <= 0) continue;

    paradasConCobro += 1;
    const isUsd = String(p.monedaCobro || 'PEN').toUpperCase() === 'USD';
    const metodo = p.metodoCobro ? String(p.metodoCobro).toUpperCase() : null;

    if (isUsd) totalPorCobrarUsd += monto;
    else totalPorCobrarPen += monto;

    if (metodo === 'EFECTIVO') {
      paradasCobradas += 1;
      if (isUsd) cobradoEfectivoUsd += monto;
      else cobradoEfectivoPen += monto;
    } else if (metodo === 'YAPE_PLIN' || metodo === 'TRANSFERENCIA') {
      paradasCobradas += 1;
      if (isUsd) cobradoDigitalUsd += monto;
      else cobradoDigitalPen += monto;
    } else if (metodo === 'YA_PAGADO_OFICINA') {
      paradasCobradas += 1;
      if (isUsd) yaPagadoOficinaUsd += monto;
      else yaPagadoOficinaPen += monto;
    } else {
      if (isUsd) pendienteCobroUsd += monto;
      else pendienteCobroPen += monto;
    }
  }

  const r2 = (n: number) => Math.round(n * 100) / 100;

  return {
    totalPorCobrarPen: r2(totalPorCobrarPen),
    totalPorCobrarUsd: r2(totalPorCobrarUsd),
    cobradoEfectivoPen: r2(cobradoEfectivoPen),
    cobradoEfectivoUsd: r2(cobradoEfectivoUsd),
    cobradoDigitalPen: r2(cobradoDigitalPen),
    cobradoDigitalUsd: r2(cobradoDigitalUsd),
    yaPagadoOficinaPen: r2(yaPagadoOficinaPen),
    yaPagadoOficinaUsd: r2(yaPagadoOficinaUsd),
    pendienteCobroPen: r2(pendienteCobroPen),
    pendienteCobroUsd: r2(pendienteCobroUsd),
    paradasConCobro,
    paradasCobradas
  };
}

export function formatDualCurrencySummary(pen: number, usd: number): string {
  const parts: string[] = [];
  if (pen > 0) parts.push(`S/ ${pen.toFixed(2)}`);
  if (usd > 0) parts.push(`$ ${usd.toFixed(2)}`);
  return parts.length > 0 ? parts.join(' + ') : 'S/ 0.00';
}

export function getMetodoCobroLabel(metodo?: MetodoCobroParada | string | null): string {
  switch (metodo) {
    case 'EFECTIVO':
      return 'Efectivo';
    case 'YAPE_PLIN':
      return 'Yape / Plin';
    case 'TRANSFERENCIA':
      return 'Transferencia';
    case 'YA_PAGADO_OFICINA':
      return 'Pagó a oficina';
    default:
      return 'Por cobrar';
  }
}

/**
 * Agrupa paradas por zona geográfica de Lima y Callao y luego por distrito,
 * preservando el orden relativo de las paradas dentro del mismo distrito.
 */
export function agruparParadasPorDistrito<T extends { distrito?: string | null }>(paradas: T[]): T[] {
  const districtRank = new Map<string, number>();
  let idx = 0;
  for (const zona of ZONAS_LIMA_DISTRITOS) {
    for (const d of zona.distritos) {
      districtRank.set(d.value, idx++);
    }
  }

  return paradas
    .map((parada, originalIndex) => {
      const norm = normalizeDistrito(parada.distrito || '');
      const rank = districtRank.get(norm) ?? 9999;
      return { parada, norm, rank, originalIndex };
    })
    .sort((a, b) => {
      if (a.rank !== b.rank) return a.rank - b.rank;
      if (a.norm !== b.norm) return a.norm.localeCompare(b.norm);
      return a.originalIndex - b.originalIndex;
    })
    .map(item => item.parada);
}

/**
 * Separa un texto `wr_bultos` almacenado en BD en `wrCodes` y `bultos` editables.
 */
export function splitWrBultosSnapshot(wrBultos: string): { wrCodes: string; bultos: string } {
  const raw = String(wrBultos || '').trim();
  if (!raw) return { wrCodes: '', bultos: '1 CJ' };

  const dotParts = raw.split('·').map(s => s.trim()).filter(Boolean);
  if (dotParts.length >= 2) {
    const parsed = parseWrAndBultos(dotParts[0]);
    return {
      wrCodes: parsed.normalizedWrs || dotParts[0],
      bultos: dotParts.slice(1).join(' · ') || parsed.bultos || '1 CJ'
    };
  }

  const parsed = parseWrAndBultos(raw);
  if (parsed.count > 0) {
    return {
      wrCodes: parsed.normalizedWrs,
      bultos: parsed.bultos || (parsed.count === 1 ? '1 CJ' : `${parsed.count} CJS`)
    };
  }

  return {
    wrCodes: '',
    bultos: raw || '1 CJ'
  };
}

/**
 * Convierte una DespachoParada existente al formato editable de RutaBuilderModal.
 */
export function paradaToBuilderInput(parada: DespachoParada): CrearParadaInput {
  const { wrCodes, bultos } = splitWrBultosSnapshot(parada.wrBultos);
  return {
    id: parada.id,
    orden: parada.orden,
    destinatario: parada.destinatario,
    wrBultos: parada.wrBultos,
    wrCodes: parada.wrCodes ?? wrCodes,
    bultos: parada.bultos ?? bultos,
    direccion: parada.direccion,
    distrito: parada.distrito,
    telefono: parada.telefonoRaw || parada.telefonoNormalizado || '',
    montoCobro: Number(parada.montoCobro) || 0,
    monedaCobro: parada.monedaCobro || 'PEN',
    estado: parada.estado,
    motivoNoEntrega: parada.motivoNoEntrega ?? null,
    metodoCobro: parada.metodoCobro ?? null,
    cobradoEn: parada.cobradoEn ?? null,
    entregadoEn: parada.entregadoEn ?? null,
    fotos: Array.isArray(parada.fotos) ? parada.fotos : []
  };
}

/**
 * Memoria persistente por chofer (teléfono + placa) combinando localStorage y rutas recientes.
 */
export function getChoferMemoryMap(rutas: DespachoRuta[] = []): Record<string, ChoferMemoryEntry> {
  const map: Record<string, ChoferMemoryEntry> = {};

  // 1. Sembrar desde rutas recientes (ordenadas de más reciente a más antigua)
  for (const ruta of rutas) {
    const key = normalizeNameKey(ruta.choferNombre);
    if (!key) continue;
    const prev = map[key];
    const tel = String(ruta.choferTelefono || '').trim();
    const placa = String(ruta.vehiculoPlaca || '').trim().toUpperCase();
    if (!prev) {
      if (tel || placa) {
        map[key] = {
          telefono: tel,
          placa,
          actualizadoEn: ruta.creadoEn || ''
        };
      }
    } else {
      if (!prev.telefono && tel) prev.telefono = tel;
      if (!prev.placa && placa) prev.placa = placa;
    }
  }

  // 2. Combinar con localStorage (tiene prioridad lo último guardado manualmente)
  if (typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem(CHOFER_MEMORY_STORAGE_KEY);
      if (raw) {
        const stored = JSON.parse(raw) as Record<string, ChoferMemoryEntry>;
        for (const [key, val] of Object.entries(stored || {})) {
          if (!val) continue;
          const existing = map[key];
          map[key] = {
            telefono: val.telefono || existing?.telefono || '',
            placa: val.placa || existing?.placa || '',
            actualizadoEn: val.actualizadoEn || existing?.actualizadoEn || ''
          };
        }
      }
    } catch {
      // Ignorar si localStorage no está disponible
    }
  }

  return map;
}

export function saveChoferMemory(choferNombre: string, telefono?: string | null, placa?: string | null): void {
  if (typeof window === 'undefined') return;
  const key = normalizeNameKey(choferNombre);
  if (!key) return;

  const cleanTel = String(telefono || '').trim();
  const cleanPlaca = String(placa || '').trim().toUpperCase();
  if (!cleanTel && !cleanPlaca) return;

  try {
    const raw = window.localStorage.getItem(CHOFER_MEMORY_STORAGE_KEY);
    const current = raw ? (JSON.parse(raw) as Record<string, ChoferMemoryEntry>) : {};
    const prev = current[key];
    current[key] = {
      telefono: cleanTel || prev?.telefono || '',
      placa: cleanPlaca || prev?.placa || '',
      actualizadoEn: new Date().toISOString()
    };
    window.localStorage.setItem(CHOFER_MEMORY_STORAGE_KEY, JSON.stringify(current));
  } catch {
    // Ignorar error de almacenamiento
  }
}

export interface HistorialParadaMinima {
  id: string;
  destinatario: string;
  direccion: string;
  distrito: string;
  telefonoRaw: string;
  wrBultos: string;
}

/**
 * Sugerencias de autocompletado no bloqueantes desde Clientes, Paquetes e historial de rutas.
 */
export function buscarSugerenciasParadas(
  query: string,
  sources: {
    clientes?: Cliente[];
    paquetes?: Paquete[];
    paradasRecientes?: HistorialParadaMinima[];
  },
  limit = 6
): SugerenciaParadaAutocompletado[] {
  const q = normalizeNameKey(query);
  if (!q || q.length < 2) return [];

  const results: SugerenciaParadaAutocompletado[] = [];
  const seenKeys = new Set<string>();

  // 1. Directorio de clientes
  for (const c of sources.clientes || []) {
    const fullName = `${c.nombre || ''} ${c.apellido || ''}`.replace(/\s+/g, ' ').trim();
    const normName = normalizeNameKey(fullName);
    if (!normName.includes(q) && !normalizeNameKey(c.telefono).includes(q)) continue;
    const dedupeKey = `${normName}|${normalizeNameKey(c.direccionEntrega)}`;
    if (seenKeys.has(dedupeKey)) continue;
    seenKeys.add(dedupeKey);

    results.push({
      id: `cli-${c.id}`,
      destinatario: fullName.toUpperCase(),
      direccion: String(c.direccionEntrega || '').trim(),
      distrito: normalizeDistrito(c.distrito || 'MIRAFLORES'),
      telefono: String(c.telefono || '').trim(),
      fuente: 'cliente'
    });
    if (results.length >= limit) return results;
  }

  // 2. Rutas previas (tienen dirección exacta de reparto y celular probado)
  for (const p of sources.paradasRecientes || []) {
    const normName = normalizeNameKey(p.destinatario);
    const normWr = normalizeNameKey(p.wrBultos);
    if (!normName.includes(q) && !normWr.includes(q)) continue;
    const dedupeKey = `${normName}|${normalizeNameKey(p.direccion)}`;
    if (seenKeys.has(dedupeKey)) continue;
    seenKeys.add(dedupeKey);

    const { wrCodes, bultos } = splitWrBultosSnapshot(p.wrBultos);
    results.push({
      id: `hist-${p.id}`,
      destinatario: String(p.destinatario || '').trim().toUpperCase(),
      direccion: String(p.direccion || '').trim(),
      distrito: normalizeDistrito(p.distrito || 'MIRAFLORES'),
      telefono: String(p.telefonoRaw || '').trim(),
      wrCodes,
      bultos,
      fuente: 'ruta_previa'
    });
    if (results.length >= limit) return results;
  }

  // 3. Paquetes en inventario (opcional, nunca bloqueante)
  for (const pkg of sources.paquetes || []) {
    if (pkg.eliminadoEn) continue;
    const normWr = normalizeNameKey(pkg.numeroReciboBodega);
    const normCons = normalizeNameKey(pkg.nombreConsignatario);
    if (!normWr.includes(q) && !normCons.includes(q)) continue;

    const matchingClient = (sources.clientes || []).find(c => c.id === pkg.clienteId);
    const destName = (
      pkg.nombreConsignatario ||
      (matchingClient ? `${matchingClient.nombre} ${matchingClient.apellido || ''}`.trim() : '')
    ).trim();
    if (!destName) continue;

    const dedupeKey = `${normalizeNameKey(destName)}|${normWr}`;
    if (seenKeys.has(dedupeKey)) continue;
    seenKeys.add(dedupeKey);

    results.push({
      id: `pkg-${pkg.id}`,
      destinatario: destName.toUpperCase(),
      direccion: String(matchingClient?.direccionEntrega || '').trim(),
      distrito: normalizeDistrito(matchingClient?.distrito || 'MIRAFLORES'),
      telefono: String(matchingClient?.telefono || '').trim(),
      wrCodes: pkg.numeroReciboBodega,
      bultos: '1 CJ',
      fuente: 'paquete'
    });
    if (results.length >= limit) return results;
  }

  return results;
}
