import { CrearParadaInput, MonedaCobro } from '@/types/despacho';
import { normalizeDistrito, parseWrAndBultos } from '@/lib/utils/phoneUtils';

export interface RawAiRutaParada {
  destinatario?: string | null;
  wrCodesRaw?: string | null;
  bultos?: string | null;
  direccion?: string | null;
  distrito?: string | null;
  telefono?: string | null;
  montoCobro?: number | string | null;
  monedaCobro?: string | null;
}

export interface ConsolidateRutaResult {
  paradas: CrearParadaInput[];
  mergedCount: number;
  totalWrCount: number;
}

const ADDRESS_FILLER_PATTERNS = [
  /^(?:la\s+)?direcci[oó]n(?:\s+(?:de\s+env[ií]o|de\s+entrega))?\s*(?:\bes\b|:|-)\s*/i,
  /^(?:enviar\s+a|entregar\s+en|delivery(?:\s+(?:a|en))?|domicilio|ubicaci[oó]n)\s*(?::|-|\bes\b)\s*/i,
  /^dir(?:\.\s*:?|\s*[:\-])\s*/i,
];

/**
 * Limpia frases de relleno típicas de Excel o WhatsApp en la dirección
 * manteniendo calle, número, dpto, manzana, lote y referencia.
 */
export function cleanRouteAddress(raw: string | null | undefined): string {
  if (!raw) return '';
  let cleaned = String(raw)
    .replace(/\r?\n+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  for (const pattern of ADDRESS_FILLER_PATTERNS) {
    cleaned = cleaned.replace(pattern, '').trim();
  }

  // Quitar comillas externas o punto final sobrante sin alterar abreviaturas
  cleaned = cleaned.replace(/^["'\s]+|["'\s]+$/g, '').trim();
  return cleaned;
}

/**
 * Genera una clave estable para fusionar paradas del mismo destinatario
 * entre múltiples capturas o bloques de texto.
 */
export function normalizeRecipientKey(name: string | null | undefined): string {
  if (!name) return '';
  return String(name)
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Limpia y formatea teléfono peruano de 9 dígitos si aplica (sin perder internacionales).
 */
export function cleanRoutePhone(raw: string | null | undefined): string {
  if (!raw) return '';
  const str = String(raw).trim();
  const digits = str.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 9 && digits.startsWith('9')) {
    return `${digits.slice(0, 3)} ${digits.slice(3, 6)} ${digits.slice(6)}`;
  }
  if (digits.length === 11 && digits.startsWith('519')) {
    const local = digits.slice(2);
    return `${local.slice(0, 3)} ${local.slice(3, 6)} ${local.slice(6)}`;
  }
  return str.replace(/\s+/g, ' ').trim();
}

/**
 * Interpreta monto y moneda (PEN / USD) desde campos extraídos por IA o texto crudo.
 */
export function detectCurrencyAndAmount(
  rawAmount: number | string | null | undefined,
  rawCurrency?: string | null
): { montoCobro: number; monedaCobro: MonedaCobro } {
  const combined = `${rawCurrency ?? ''} ${rawAmount ?? ''}`.trim().toUpperCase();
  const isPen =
    /(?:^|[\s\d])(?:S\/\.?|SOLES?|PEN)(?:$|[\s\d.,])/.test(combined) ||
    combined.includes('S/');
  const isUsd =
    combined.includes('$') ||
    /\b(?:USD|D[OÓ]LAR(?:ES)?|US\$)\b/.test(combined);

  let amount = 0;
  if (typeof rawAmount === 'number' && Number.isFinite(rawAmount)) {
    amount = Math.max(0, rawAmount);
  } else if (typeof rawAmount === 'string') {
    const numericMatch = rawAmount.replace(/,/g, '.').match(/\d+(?:\.\d{1,2})?/);
    if (numericMatch) {
      const parsed = Number.parseFloat(numericMatch[0]);
      if (Number.isFinite(parsed) && parsed > 0) amount = parsed;
    }
  }

  let monedaCobro: MonedaCobro = 'PEN';
  if (isUsd && !isPen) {
    monedaCobro = 'USD';
  } else if (isPen) {
    monedaCobro = 'PEN';
  } else if (rawCurrency && rawCurrency.toUpperCase().trim() === 'USD') {
    monedaCobro = 'USD';
  }

  return {
    montoCobro: Math.round(amount * 100) / 100,
    monedaCobro,
  };
}

function buildWrBultosDisplay(wrCodes: string, bultos: string): string {
  const cleanWr = wrCodes.trim();
  const cleanBultos = bultos.trim();
  if (!cleanWr) return cleanBultos || '1 CJ';
  if (cleanBultos && cleanBultos !== '1 CJ') {
    return `${cleanWr} · ${cleanBultos}`;
  }
  return cleanWr;
}

function normalizeDistritoSafe(rawDistrito: string | null | undefined, direccion: string): string {
  const candidate = String(rawDistrito || '').trim();
  if (candidate) {
    return normalizeDistrito(candidate);
  }
  // Intentar deducir distrito común si aparece al final de la dirección
  const upperDir = direccion
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  const commonDistricts = [
    'SAN ISIDRO',
    'SAN BORJA',
    'SURQUILLO',
    'MIRAFLORES',
    'SANTIAGO DE SURCO',
    'LA MOLINA',
    'LINCE',
    'JESUS MARIA',
    'MAGDALENA DEL MAR',
    'PUEBLO LIBRE',
    'SAN MIGUEL',
    'BARRANCO',
    'CHORRILLOS',
    'LA VICTORIA',
    'SAN LUIS',
    'BREÑA',
    'BRENA',
    'CERCADO DE LIMA',
    'CALLAO',
    'LOS OLIVOS',
    'INDEPENDENCIA',
    'SAN MARTIN DE PORRES',
    'COMAS',
    'ATE',
    'SANTA ANITA',
    'EL AGUSTINO',
    'SAN JUAN DE LURIGANCHO',
    'SAN JUAN DE MIRAFLORES',
    'VILLA MARIA DEL TRIUNFO',
    'VILLA EL SALVADOR',
    'CHACLACAYO',
    'LURIGANCHO-CHOSICA',
  ];
  for (const dist of commonDistricts) {
    if (upperDir.includes(dist)) {
      return normalizeDistrito(dist);
    }
  }
  return 'MIRAFLORES';
}

/**
 * Normaliza paradas extraídas por AMEXito IA y consolida destinatarios repetidos
 * fusionando sus códigos WR sin duplicar, conservando dirección/distrito/teléfono
 * más completos y respetando la moneda detectada (PEN / USD).
 */
export function consolidateRutaParadas(rawStops: RawAiRutaParada[]): ConsolidateRutaResult {
  const byKey = new Map<
    string,
    {
      parada: CrearParadaInput;
      wrList: string[];
      explicitBultos: string;
    }
  >();
  const orderedKeys: string[] = [];
  let mergedCount = 0;

  for (let idx = 0; idx < rawStops.length; idx++) {
    const raw = rawStops[idx];
    if (!raw || typeof raw !== 'object') continue;

    const destinatario = String(raw.destinatario || '')
      .replace(/\s+/g, ' ')
      .trim()
      .toUpperCase();
    const direccion = cleanRouteAddress(raw.direccion);
    const telefono = cleanRoutePhone(raw.telefono);
    const rawWrText = String(raw.wrCodesRaw || '').trim();
    const parsedWr = parseWrAndBultos(rawWrText);
    const distrito = normalizeDistritoSafe(raw.distrito, direccion);
    const { montoCobro, monedaCobro } = detectCurrencyAndAmount(raw.montoCobro, raw.monedaCobro);
    const explicitBultos = String(raw.bultos || '').trim().toUpperCase();

    // Ignorar filas totalmente vacías
    if (!destinatario && parsedWr.wrs.length === 0 && !direccion && !telefono) {
      continue;
    }

    const recipientKey = normalizeRecipientKey(destinatario);
    const mapKey = recipientKey || `__anon_${idx}`;

    const existing = byKey.get(mapKey);
    if (!existing) {
      const wrList = [...parsedWr.wrs];
      const autoBultos =
        wrList.length > 0
          ? wrList.length === 1
            ? '1 CJ'
            : `${wrList.length} CJS`
          : explicitBultos || parsedWr.bultos || '1 CJ';
      const wrCodes = wrList.join(' / ');
      const bultos =
        explicitBultos && !/^\d+\s*CJS?$/i.test(explicitBultos)
          ? explicitBultos
          : autoBultos;

      byKey.set(mapKey, {
        parada: {
          destinatario,
          wrCodes,
          bultos,
          wrBultos: buildWrBultosDisplay(wrCodes, bultos),
          direccion,
          distrito,
          telefono,
          montoCobro,
          monedaCobro: montoCobro > 0 ? monedaCobro : 'PEN',
        },
        wrList,
        explicitBultos: explicitBultos && !/^\d+\s*CJS?$/i.test(explicitBultos) ? explicitBultos : '',
      });
      orderedKeys.push(mapKey);
    } else {
      mergedCount += 1;

      // Fusionar WRs únicos conservando orden
      for (const wr of parsedWr.wrs) {
        if (!existing.wrList.includes(wr)) {
          existing.wrList.push(wr);
        }
      }

      // Conservar la dirección más informativa
      if (direccion && direccion.length > (existing.parada.direccion || '').length) {
        existing.parada.direccion = direccion;
      }

      // Rellenar distrito si antes estaba vacío o solo en fallback
      if (String(raw.distrito || '').trim()) {
        existing.parada.distrito = distrito;
      }

      // Rellenar teléfono si faltaba
      if (telefono && !existing.parada.telefono) {
        existing.parada.telefono = telefono;
      }

      // Conservar cobro no-cero
      if (montoCobro > 0 && !(existing.parada.montoCobro && existing.parada.montoCobro > 0)) {
        existing.parada.montoCobro = montoCobro;
        existing.parada.monedaCobro = monedaCobro;
      }

      // Actualizar WRs y recalcular bultos
      const wrCodes = existing.wrList.join(' / ');
      const recalculatedBultos = existing.explicitBultos
        ? existing.explicitBultos
        : existing.wrList.length > 0
          ? existing.wrList.length === 1
            ? '1 CJ'
            : `${existing.wrList.length} CJS`
          : existing.parada.bultos || '1 CJ';

      existing.parada.wrCodes = wrCodes;
      existing.parada.bultos = recalculatedBultos;
      existing.parada.wrBultos = buildWrBultosDisplay(wrCodes, recalculatedBultos);
    }
  }

  const paradas = orderedKeys.map((k) => byKey.get(k)!.parada);
  const totalWrCount = orderedKeys.reduce((acc, k) => acc + byKey.get(k)!.wrList.length, 0);

  return {
    paradas,
    mergedCount,
    totalWrCount,
  };
}

/**
 * Calcula totales separados por moneda (PEN / USD) para mostrar en resumen y vista previa.
 */
export function calculateCobroTotalsByCurrency(
  paradas: Array<{ montoCobro?: number; monedaCobro?: MonedaCobro }>
): { pen: number; usd: number; hasAny: boolean } {
  let pen = 0;
  let usd = 0;
  for (const p of paradas) {
    const amount = Number(p.montoCobro) || 0;
    if (amount <= 0) continue;
    if ((p.monedaCobro || 'USD') === 'PEN') {
      pen += amount;
    } else {
      usd += amount;
    }
  }
  return {
    pen: Math.round(pen * 100) / 100,
    usd: Math.round(usd * 100) / 100,
    hasAny: pen > 0 || usd > 0,
  };
}

export function formatCobroSummary(
  paradas: Array<{ montoCobro?: number; monedaCobro?: MonedaCobro }>
): string {
  const { pen, usd } = calculateCobroTotalsByCurrency(paradas);
  const parts: string[] = [];
  if (pen > 0) parts.push(`S/ ${pen.toFixed(2)}`);
  if (usd > 0) parts.push(`$ ${usd.toFixed(2)} USD`);
  return parts.join(' + ');
}
