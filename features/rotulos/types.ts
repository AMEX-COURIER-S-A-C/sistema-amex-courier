import { RotuloSlotData } from '@/lib/rotulos/rotulos-pdf';

export type { RotuloSlotData };

export const SLOTS_PER_SHEET = 5;
export const MAX_SHEETS = 10;
export const MAX_ROTULO_SLOTS = MAX_SHEETS * SLOTS_PER_SHEET;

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
    remitente: DEFAULT_REMITENTE,
    observacion: '',
    totalRotulos: 1,
    totalCajas: '1',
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
    remitente: DEFAULT_REMITENTE,
    observacion: '',
    totalRotulos: 1,
    totalCajas: '1',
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
    remitente: DEFAULT_REMITENTE,
    observacion: '',
    totalRotulos: 1,
    totalCajas: '1',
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
    remitente: DEFAULT_REMITENTE,
    observacion: '',
    totalRotulos: 1,
    totalCajas: '1',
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
    remitente: DEFAULT_REMITENTE,
    observacion: '',
    totalRotulos: 1,
    totalCajas: '1',
    numeroRotulo: 1,
    siglas: ''
  }
];

export function generarTextoBulto(
  numeroRotulo: number,
  totalRots: number,
  totalCjs: string | number
): string {
  const safeTotalRots = Math.max(1, Number(totalRots) || 1);
  const safeNumRot = Math.min(Math.max(1, Number(numeroRotulo) || 1), safeTotalRots);
  const rotText = `RÓTULO ${safeNumRot} DE ${safeTotalRots}`;
  if (!totalCjs || String(totalCjs).trim() === '') {
    return rotText;
  }
  const cjsNum = String(totalCjs).trim();
  const cjasWord = Number(cjsNum) === 1 ? 'CAJA' : 'CAJAS';
  return `${rotText} • TOTAL: ${cjsNum} ${cjasWord}`;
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
