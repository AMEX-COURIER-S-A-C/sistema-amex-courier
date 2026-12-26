export type LogoStyle = 'original' | 'clean' | 'badge';

export const MAX_ACTA_PAQUETES = 500;

export type ActaMatchStatus = 'pending' | 'matched' | 'not_found' | 'manual';

export interface ActaPaqueteItem {
  wr: string;
  consignatario: string;
  tracking: string;
  tipo: string;
  pesoKg: number | null;
  matchStatus: ActaMatchStatus;
}

export interface ActaTibCrossSummary {
  total: number;
  matched: number;
  notFoundWrs: string[];
  vpsProcesado?: boolean;
  duracionMs?: number;
}

export interface ActaEntregaData {
  id?: string;
  fecha: string;
  remitente: string;
  destinatario: string;
  paquetes: string[];
  paquetesDetalle?: ActaPaqueteItem[];
  cargoTexto: string;
  recibidoPorNombre: string;
  recibidoPorDni?: string;
  recibidoPorFecha: string;
  recibidoPorHora: string;
  logoStyle?: LogoStyle;
  notas?: string;
}

export type CloudSyncStatus = 'synced' | 'saving' | 'error';

export interface ActaHistorialItem extends ActaEntregaData {
  id: string;
  creadoEn: string;
  operadorNombre?: string;
  operadorEmail?: string;
}

export const DEFAULT_ACTA_DATA: ActaEntregaData = {
  fecha: '',
  remitente: 'AMEX COURRIER',
  destinatario: '',
  paquetes: [],
  paquetesDetalle: [],
  cargoTexto: 'Certifico que he recibido el(los) paquete(s) indicado(s) Anteriormente en buen estado y conforme a lo descrito.',
  recibidoPorNombre: '',
  recibidoPorDni: '',
  recibidoPorFecha: '',
  recibidoPorHora: '',
  logoStyle: 'clean',
  notas: ''
};
