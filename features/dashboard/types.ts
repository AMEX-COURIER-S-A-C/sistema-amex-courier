import { Paquete, Cliente, OrdenEntrega, CobroVoucher } from '@/types';

export type TimeFilter = 'ALL' | 'TODAY' | 'WEEK' | 'MONTH';
export type PackageStatusFilter =
  | 'ALL'
  | 'LINCE'
  | 'REZAGADOS'
  | 'ENTREGADO';

export interface DailyTaskItem {
  id: string;
  title: string;
  description: string;
  count: number;
  badgeText?: string;
  amountText?: string;
  urgency: 'critical' | 'warning' | 'info' | 'success';
  icon: string;
  targetTab: string;
  targetParams?: Record<string, unknown>;
  statusFilterKey?: PackageStatusFilter;
  actionLabel: string;
}

export interface ShelfCapacityStat {
  code: string;
  name: string;
  zone: string;
  count: number;
  weightKg: number;
  percentage: number;
  color: string;
}

export interface DeliveryChannelStat {
  channel: string;
  label: string;
  count: number;
  weightKg: number;
  percentage: number;
  color: string;
}

export interface PackageTypeStat {
  type: string;
  label: string;
  count: number;
  totalWeightKg: number;
  percentage: number;
  color: string;
}

export interface PipelineStageStat {
  id: string;
  label: string;
  sublabel: string;
  count: number;
  percentage: number;
  pctReferenceLabel?: string;
  color: string;
  badge?: string;
  targetTab?: string;
  statusFilterKey?: PackageStatusFilter;
}

export interface DailyActivityDataPoint {
  date: string;
  label: string;
  shortLabel: string;
  ingresos: number;
  entregas: number;
}

export interface ExecutiveKpis {
  // Carga e Inventario (Custodia real Lince + período)
  totalPaquetes: number;
  ingresosEnPeriodo: number;
  paquetesEnLince: number;
  paquetesEntregados: number;
  paquetesSinUbicar: number;
  totalPesoKgLince: number;
  pesoPromedioKg: number;

  // Excepciones reales y Cumplimiento
  paquetesRezagadosCount: number;
  pesoRezagadosKg: number;
  tasaEntregaPorcentaje: number;

  // Consignatarios TIB
  totalClientes: number;
  clientesConPaquetesActivos: number;
}

export interface DashboardTabProps {
  paquetes: Paquete[];
  clientes: Cliente[];
  entregas?: OrdenEntrega[];
  cobros?: CobroVoucher[];
  onNavigateTab: (tabId: string, extra?: unknown) => void;
  onNewPackage: () => void;
  onPrintLabel: (pkg: Paquete) => void;
  onViewPdf: (url: string) => void;
  onRefreshData?: () => Promise<void> | void;
}
