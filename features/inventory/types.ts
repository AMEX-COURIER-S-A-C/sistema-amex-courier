import { TipoUbicacion } from '@/types';

export interface BatchShelfData {
  almacenCodigo: string;
  codigoEstante: string;
  cantidadPisos: number;
  zonaTipo: string;
  descripcion: string;
}

export interface SinglePositionData {
  almacenCodigo: string;
  codigoEstante: string;
  nivelPiso: string;
  zonaTipo: string;
  descripcion: string;
}

export interface DirectZoneData {
  almacenCodigo: string;
  codigoZona: string;
  zonaTipo: string;
  descripcion: string;
}

export interface TransferFormData {
  targetUbicacion: TipoUbicacion;
  targetAnaquel: string;
  targetPiso: string;
  motivo: string;
  operador: string;
}

export interface InventoryStats {
  total: number;
  enAlmacen: number;
  enRuta: number;
  entregados: number;
  listosRecojo: number;
  pesoTotalKg: number;
}

export type DateFilterType =
  | 'ALL'
  | 'TODAY'
  | 'YESTERDAY'
  | 'LAST_7_DAYS'
  | 'THIS_MONTH'
  | 'LAST_MONTH'
  | 'THIS_YEAR'
  | 'EXACT_DAY'
  | 'MONTH_YEAR'
  | 'YEAR'
  | 'CUSTOM_RANGE';

export type DateFilterField = 'registrado' | 'modificado';

export type InventorySortField = 'registrado' | 'modificado';
export type InventorySortDirection = 'asc' | 'desc';

export interface DateFilterState {
  type: DateFilterType;
  field?: DateFilterField;
  exactDate?: string; // YYYY-MM-DD
  month?: number; // 1-12
  year?: number; // YYYY
  startDate?: string; // YYYY-MM-DD
  endDate?: string; // YYYY-MM-DD
}

export interface CrossStatusSearchMatches {
  total: number;
  en_almacen: number;
  en_ruta: number;
  entregado: number;
}
