import { RotuloSlotData } from '@/lib/rotulos/rotulos-pdf';

export type { RotuloSlotData };

export const SLOTS_PER_SHEET = 5;
export const MAX_SHEETS = 10;
export const MAX_ROTULO_SLOTS = MAX_SHEETS * SLOTS_PER_SHEET;
export const MAX_DESTINO_LENGTH = 220;

export type DestinoSizeTier = 'short' | 'medium' | 'long' | 'xl';

export function getDestinoSizeTier(destino?: string | null): DestinoSizeTier {
  const len = String(destino || '').trim().length;
  if (len <= 55) return 'short';
  if (len <= 115) return 'medium';
  if (len <= 165) return 'long';
  return 'xl';
}

export interface AgencyOption {
  id: string;
  name: string;
  subtitle: string;
  icon: string;
  badgeClass: string;
  color: string;
}

export const AVAILABLE_AGENCIES: AgencyOption[] = [
  {
    id: 'SHALOM',
    name: 'SHALOM',
    subtitle: 'Envíos y encomiendas a nivel nacional',
    icon: 'fa-solid fa-truck-fast',
    badgeClass: 'shalom',
    color: '#dc2626'
  },
  {
    id: 'OLVA',
    name: 'OLVA COURIER',
    subtitle: 'Entregas a agencias y domicilio',
    icon: 'fa-solid fa-box',
    badgeClass: 'olva',
    color: '#eab308'
  },
  {
    id: 'CRUZ DEL SUR',
    name: 'CRUZ DEL SUR',
    subtitle: 'Cruz del Sur Cargo y encomiendas',
    icon: 'fa-solid fa-bus',
    badgeClass: 'cruz',
    color: '#1e40af'
  },
  {
    id: 'OTRA',
    name: 'OTRA AGENCIA...',
    subtitle: 'Escribir nombre personalizado',
    icon: 'fa-solid fa-pen-to-square',
    badgeClass: 'otra',
    color: '#6366f1'
  }
];

export const DEFAULT_REMITENTE = 'AMEX COURIER PERÚ';

export const DEFAULT_SLOTS: RotuloSlotData[] = [
  {
    id: 1,
    nombre: '',
    dni: '',
    celular: '',
    agencia: '',
    destino: '',
    modalidad: '',
    remitente: DEFAULT_REMITENTE,
    observacion: '',
    totalRotulos: 1,
    totalCajas: '0',
    numeroRotulo: 1,
    siglas: ''
  },
  {
    id: 2,
    nombre: '',
    dni: '',
    celular: '',
    agencia: '',
    destino: '',
    modalidad: '',
    remitente: DEFAULT_REMITENTE,
    observacion: '',
    totalRotulos: 1,
    totalCajas: '0',
    numeroRotulo: 1,
    siglas: ''
  },
  {
    id: 3,
    nombre: '',
    dni: '',
    celular: '',
    agencia: '',
    destino: '',
    modalidad: '',
    remitente: DEFAULT_REMITENTE,
    observacion: '',
    totalRotulos: 1,
    totalCajas: '0',
    numeroRotulo: 1,
    siglas: ''
  },
  {
    id: 4,
    nombre: '',
    dni: '',
    celular: '',
    agencia: '',
    destino: '',
    modalidad: '',
    remitente: DEFAULT_REMITENTE,
    observacion: '',
    totalRotulos: 1,
    totalCajas: '0',
    numeroRotulo: 1,
    siglas: ''
  },
  {
    id: 5,
    nombre: '',
    dni: '',
    celular: '',
    agencia: '',
    destino: '',
    modalidad: '',
    remitente: DEFAULT_REMITENTE,
    observacion: '',
    totalRotulos: 1,
    totalCajas: '0',
    numeroRotulo: 1,
    siglas: ''
  }
];

export interface InvalidCajasSlot {
  slotId: number;
  sheetNum: number;
  slotInSheet: number;
  nombre: string;
}

export interface InvalidSlotIssue extends InvalidCajasSlot {
  missingCajas: boolean;
  missingModalidad: boolean;
}

export function hasSlotData(
  slot: Pick<RotuloSlotData, 'nombre' | 'dni' | 'celular' | 'destino'>
): boolean {
  return Boolean(
    slot.nombre?.trim() ||
    slot.dni?.trim() ||
    slot.celular?.trim() ||
    slot.destino?.trim()
  );
}

export function parseCajasCount(val: string | number | undefined | null): number {
  const digits = String(val ?? '').replace(/\D/g, '');
  if (!digits) return 0;
  const parsed = parseInt(digits, 10);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function hasValidModalidad(modalidad?: string | null): boolean {
  return modalidad === 'TERRESTRE' || modalidad === 'AEREO';
}

export function validateSlotsForPrint(slots: RotuloSlotData[]): {
  ok: boolean;
  hasAnyData: boolean;
  invalidCajasSlots: InvalidCajasSlot[];
  invalidModalidadSlots: InvalidCajasSlot[];
  invalidSlots: InvalidSlotIssue[];
} {
  const populated = slots.filter(hasSlotData);
  if (populated.length === 0) {
    return {
      ok: false,
      hasAnyData: false,
      invalidCajasSlots: [],
      invalidModalidadSlots: [],
      invalidSlots: [],
    };
  }

  const invalidCajasSlots: InvalidCajasSlot[] = [];
  const invalidModalidadSlots: InvalidCajasSlot[] = [];
  const invalidSlots: InvalidSlotIssue[] = [];

  for (const s of populated) {
    const missingCajas = parseCajasCount(s.totalCajas) < 1;
    const missingModalidad = !hasValidModalidad(s.modalidad);

    if (!missingCajas && !missingModalidad) continue;

    const base: InvalidCajasSlot = {
      slotId: s.id,
      sheetNum: Math.max(1, Math.ceil(s.id / SLOTS_PER_SHEET)),
      slotInSheet: ((s.id - 1) % SLOTS_PER_SHEET) + 1,
      nombre: (s.nombre || '').trim().toUpperCase(),
    };

    if (missingCajas) invalidCajasSlots.push(base);
    if (missingModalidad) invalidModalidadSlots.push(base);
    invalidSlots.push({
      ...base,
      missingCajas,
      missingModalidad,
    });
  }

  return {
    ok: invalidSlots.length === 0,
    hasAnyData: true,
    invalidCajasSlots,
    invalidModalidadSlots,
    invalidSlots,
  };
}

export function generarTextoBulto(
  numeroRotulo: number,
  totalRots: number,
  totalCjs: string | number
): string {
  const safeTotalRots = Math.max(1, Number(totalRots) || 1);
  const safeNumRot = Math.min(Math.max(1, Number(numeroRotulo) || 1), safeTotalRots);
  const rotText = `RÓTULO ${safeNumRot} DE ${safeTotalRots}`;
  const raw = String(totalCjs ?? '').trim();
  if (raw === '') {
    return `${rotText} • TOTAL: 0 CAJAS`;
  }
  const cjsCount = parseCajasCount(raw);
  const cjasWord = cjsCount === 1 ? 'CAJA' : 'CAJAS';
  return `${rotText} • TOTAL: ${cjsCount} ${cjasWord}`;
}

export function getAgencyClass(agencia?: string): string {
  const clean = (agencia || '').trim().toUpperCase();
  if (!clean) return 'unselected';
  switch (clean) {
    case 'SHALOM': return 'shalom';
    case 'CRUZ DEL SUR': return 'cruz';
    case 'OLVA': return 'olva';
    case 'MARVISUR': return 'marvisur';
    case 'MÓVIL BUS': return 'movil';
    case 'MOVIL BUS': return 'movil';
    case 'FLORES': return 'flores';
    case 'CIVA': return 'civa';
    case 'ANTEZANA': return 'antezana';
    default: return 'otra';
  }
}

export type CloudSyncStatus = 'synced' | 'saving' | 'offline' | 'error';

export interface RotuloHistorialItem {
  id: string;
  loteImpresionId: string;
  tipoAccion: 'IMPRESION_DIRECTA' | 'DESCARGA_PDF';
  operadorNombre?: string;
  operadorEmail?: string;
  operadorId?: string;
  agencia: string;
  agenciaOtra?: string;
  destinatarioNombre: string;
  destinatarioDni?: string;
  destinatarioTelefono?: string;
  destino?: string;
  remitente?: string;
  cantidadRotulos: number;
  totalCajas: string;
  numeroRotulo: number;
  siglas?: string;
  observacion?: string;
  hojaNumero: number;
  slotPosicion: number;
  slotSnapshot?: Partial<RotuloSlotData>;
  creadoEn: string;
}
