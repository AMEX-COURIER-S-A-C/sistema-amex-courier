/**
 * Tipos para el Módulo de Rutas y Despacho Móvil para Choferes (TMS Última Milla)
 */

export type EstadoRuta = 'BORRADOR' | 'EN_RUTA' | 'COMPLETADO' | 'CANCELADO';
export type EstadoParada = 'PENDIENTE' | 'EN_CAMINO' | 'ENTREGADO' | 'NO_ENTREGADO' | 'REPROGRAMADO';
export type MonedaCobro = 'USD' | 'PEN';
export type MetodoCobroParada = 'EFECTIVO' | 'YAPE_PLIN' | 'TRANSFERENCIA' | 'YA_PAGADO_OFICINA';

export interface ResumenCobrosRuta {
  totalPorCobrarPen: number;
  totalPorCobrarUsd: number;
  cobradoEfectivoPen: number;
  cobradoEfectivoUsd: number;
  cobradoDigitalPen: number;
  cobradoDigitalUsd: number;
  yaPagadoOficinaPen: number;
  yaPagadoOficinaUsd: number;
  pendienteCobroPen: number;
  pendienteCobroUsd: number;
  paradasConCobro: number;
  paradasCobradas: number;
}

export interface DespachoRuta {
  id: string;
  codigoRuta: string;
  nombreRuta: string;
  fechaDespacho: string;
  choferNombre: string;
  choferTelefono?: string | null;
  vehiculoPlaca?: string | null;
  estado: EstadoRuta;
  totalParadas: number;
  paradasEntregadas: number;
  paradasProblema?: number;
  paradasEnCamino?: number;
  resumenCobros?: ResumenCobrosRuta;
  notas?: string | null;
  fotos?: string[];
  creadoPor?: string | null;
  creadoEn: string;
  actualizadoEn: string;
}

export interface DespachoParada {
  id: string;
  rutaId: string;
  orden: number;
  destinatario: string;
  /** WRs and box count captured as route-stop text; not a link to module 3 inventory. */
  wrBultos: string;
  wrCodes?: string;
  bultos?: string;
  direccion: string;
  distrito: string;
  telefonoRaw: string;
  telefonoNormalizado: string;
  montoCobro: number;
  monedaCobro: MonedaCobro;
  metodoCobro?: MetodoCobroParada | null;
  cobradoEn?: string | null;
  estado: EstadoParada;
  motivoNoEntrega?: string | null;
  entregadoEn?: string | null;
  fotos?: string[];
  creadoEn: string;
}

export interface DespachoRutaConParadas extends DespachoRuta {
  paradas: DespachoParada[];
}

export interface CrearRutaInput {
  nombreRuta: string;
  choferNombre: string;
  choferTelefono?: string;
  vehiculoPlaca?: string;
  fechaDespacho?: string;
  notas?: string;
}

export interface ActualizarRutaInput {
  nombreRuta?: string;
  choferNombre: string;
  choferTelefono?: string;
  vehiculoPlaca?: string;
  fechaDespacho: string;
  notas?: string;
}

export interface CrearParadaInput {
  id?: string;
  orden?: number;
  destinatario: string;
  wrBultos: string;
  wrCodes?: string;
  bultos?: string;
  direccion: string;
  distrito: string;
  telefono: string;
  montoCobro?: number;
  monedaCobro?: MonedaCobro;
  estado?: EstadoParada;
  motivoNoEntrega?: string | null;
  metodoCobro?: MetodoCobroParada | null;
  cobradoEn?: string | null;
  entregadoEn?: string | null;
  fotos?: string[];
}

export interface ParadaReprogramableItem {
  id: string;
  rutaId: string;
  codigoRuta: string;
  fechaDespacho: string;
  destinatario: string;
  wrBultos: string;
  wrCodes: string;
  bultos: string;
  direccion: string;
  distrito: string;
  telefono: string;
  montoCobro: number;
  monedaCobro: MonedaCobro;
  estado: EstadoParada;
  motivoNoEntrega?: string | null;
}

export interface SugerenciaParadaAutocompletado {
  id: string;
  destinatario: string;
  direccion: string;
  distrito: string;
  telefono: string;
  wrCodes?: string;
  bultos?: string;
  fuente: 'cliente' | 'paquete' | 'ruta_previa';
}
