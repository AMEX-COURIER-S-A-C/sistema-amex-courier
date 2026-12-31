'use client';

import { useState, useMemo } from 'react';
import { Paquete, Cliente, OrdenEntrega, CobroVoucher, EstanteriaPosicion } from '@/types';
import { getLimaDateString, getLimaParts } from '@/lib/utils/limaDate';
import { useWarehouseLocations } from '@/lib/warehouse/useWarehouseLocations';
import {
  buildWarehouseLocationCatalog,
  parseWarehouseLocation,
  resolveLocationWithCatalog,
} from '@/lib/validations/locations';
import {
  TimeFilter,
  PackageStatusFilter,
  DailyTaskItem,
  ShelfCapacityStat,
  DeliveryChannelStat,
  PackageTypeStat,
  ExecutiveKpis,
  PipelineStageStat,
  DailyActivityDataPoint,
} from '../types';

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

interface UseDashboardMetricsProps {
  paquetes: Paquete[];
  clientes: Cliente[];
  entregas?: OrdenEntrega[];
  cobros?: CobroVoucher[];
  positions?: EstanteriaPosicion[];
}

export function isPaqueteEntregado(pkg: Paquete): boolean {
  return pkg.estadoAmex === 'entregado';
}

export function isPaqueteEnAlmacen(pkg: Paquete): boolean {
  return !isPaqueteEntregado(pkg);
}

export function isPaqueteSinUbicar(pkg: Paquete): boolean {
  if (!isPaqueteEnAlmacen(pkg)) return false;
  const pos = (pkg.posicionEstante || pkg.anaquel || '').trim().toUpperCase();
  if (!pos) return true;
  return (
    pos === 'REC' ||
    pos === 'REC-P1' ||
    pos === 'SIN_ASIGNAR' ||
    pos.includes('RECEPCION') ||
    pos.includes('ALMACEN LINCE')
  );
}

export function getDaysInWarehouse(pkg: Paquete, nowMs: number = Date.now()): number {
  if (!pkg.creadoEn) return 0;
  const createdMs = new Date(pkg.creadoEn).getTime();
  if (Number.isNaN(createdMs) || createdMs > nowMs) return 0;
  return Math.floor((nowMs - createdMs) / (24 * 60 * 60 * 1000));
}

export function isPaqueteRezagado(pkg: Paquete, nowMs: number = Date.now()): boolean {
  if (!isPaqueteEnAlmacen(pkg) || !pkg.creadoEn) return false;
  const createdMs = new Date(pkg.creadoEn).getTime();
  return !Number.isNaN(createdMs) && nowMs - createdMs > SEVEN_DAYS_MS;
}

export function isDateWithinTimeFilter(
  dateStr: string | undefined,
  timeFilter: TimeFilter,
  now: Date = new Date()
): boolean {
  if (timeFilter === 'ALL') return true;
  if (!dateStr) return false;
  const itemDate = new Date(dateStr);
  if (Number.isNaN(itemDate.getTime())) return false;

  if (timeFilter === 'TODAY') {
    return getLimaDateString(itemDate) === getLimaDateString(now);
  }

  if (timeFilter === 'WEEK') {
    const diffMs = now.getTime() - itemDate.getTime();
    return diffMs >= 0 && diffMs <= SEVEN_DAYS_MS;
  }

  if (timeFilter === 'MONTH') {
    const itemParts = getLimaParts(itemDate);
    const nowParts = getLimaParts(now);
    return itemParts.month === nowParts.month && itemParts.year === nowParts.year;
  }

  return true;
}

interface ShelfBucketConfig {
  code: string;
  name: string;
  zone: string;
  color: string;
}

const ZONA_TIPO_COLOR: Record<string, { color: string; defaultZone: string }> = {
  DESPACHO: { color: '#1e40af', defaultZone: 'Salida y entrega rápida' },
  RECEPCION: { color: '#0369a1', defaultZone: 'Custodia administrativa' },
  ALMACENAJE: { color: '#4f46e5', defaultZone: 'Almacenaje en estante' },
  PASADIZO: { color: '#0d9488', defaultZone: 'Zona de pasadizo' },
  TRANSITO: { color: '#64748b', defaultZone: 'Tránsito interno' },
  DEVOLUCION: { color: '#dc2626', defaultZone: 'Devoluciones / Incidencias' },
  CUARENTENA: { color: '#b45309', defaultZone: 'Control / Revisión' },
  OTRO: { color: '#475569', defaultZone: 'Ubicación de almacén' },
};

const CANONICAL_SHELVES: ReadonlyArray<ShelfBucketConfig> = [
  { code: 'DSP-Z2', name: 'Despacho Zona 2', zone: 'Salida y entrega rápida', color: '#1e40af' },
  { code: 'OFI', name: 'Oficina Central', zone: 'Custodia administrativa', color: '#0369a1' },
  { code: 'A1', name: 'Anaquel A1 (P1–P4)', zone: 'Almacenaje principal', color: '#4f46e5' },
  { code: 'A2', name: 'Anaquel A2 (P1–P4)', zone: 'Almacenaje secundario', color: '#0f766e' },
  { code: 'DSP-Z1', name: 'Despacho Zona 1', zone: 'Salida Lima', color: '#0d9488' },
  { code: 'PAS-Z1', name: 'Pasadizo Zona 1', zone: 'Tránsito interno', color: '#64748b' },
  { code: 'PAS-Z2', name: 'Pasadizo Zona 2', zone: 'Tránsito interno', color: '#64748b' },
];

function buildDynamicShelfConfigs(positions: EstanteriaPosicion[]): ShelfBucketConfig[] {
  if (!positions || positions.length === 0) {
    return [...CANONICAL_SHELVES];
  }

  const canonicalByCode = new Map(CANONICAL_SHELVES.map(c => [c.code, c]));
  const grouped = new Map<
    string,
    { zonaTipo: string; descripcion: string; floors: string[]; esSinNivel: boolean }
  >();

  for (const pos of positions) {
    const code = (pos.codigoEstante || pos.codigoPosicion || '').trim().toUpperCase();
    if (!code) continue;
    const isFlat = !pos.nivelPiso || pos.nivelPiso.toUpperCase() === 'N/A';
    const existing = grouped.get(code) ?? {
      zonaTipo: (pos.zonaTipo || 'ALMACENAJE').toUpperCase(),
      descripcion: pos.descripcion || '',
      floors: [],
      esSinNivel: isFlat,
    };
    if (!isFlat && pos.nivelPiso && !existing.floors.includes(pos.nivelPiso.toUpperCase())) {
      existing.floors.push(pos.nivelPiso.toUpperCase());
    }
    if (!existing.descripcion && pos.descripcion) {
      existing.descripcion = pos.descripcion;
    }
    grouped.set(code, existing);
  }

  const result: ShelfBucketConfig[] = [];
  for (const [code, meta] of grouped.entries()) {
    const preset = canonicalByCode.get(code);
    const palette = ZONA_TIPO_COLOR[meta.zonaTipo] ?? ZONA_TIPO_COLOR.OTRO;
    const sortedFloors = [...meta.floors].sort((a, b) =>
      a.localeCompare(b, undefined, { numeric: true })
    );
    const name = meta.esSinNivel
      ? meta.descripcion || preset?.name || code
      : `Anaquel ${code}${
          sortedFloors.length > 0
            ? ` (${sortedFloors[0]}–${sortedFloors[sortedFloors.length - 1]})`
            : ''
        }`;

    result.push({
      code,
      name,
      zone: preset?.zone || palette.defaultZone,
      color: preset?.color || palette.color,
    });
  }

  return result;
}

function resolveShelfCode(
  pkg: Paquete,
  positions: EstanteriaPosicion[],
  shelfConfigCodes: Set<string>,
  catalog: ReturnType<typeof buildWarehouseLocationCatalog>
): string {
  const raw = (pkg.posicionEstante || pkg.anaquel || '').trim().toUpperCase();
  if (!raw || raw === 'REC-P1' || raw === 'SIN_ASIGNAR' || raw.includes('ALMACEN LINCE')) {
    return 'OTROS';
  }
  if (raw === 'REC' || raw.includes('OFICINA') || raw.includes('RECEPCION')) {
    return 'OFI';
  }

  if (positions.length > 0) {
    const resolved = resolveLocationWithCatalog(raw, catalog);
    if (resolved.anaquel && shelfConfigCodes.has(resolved.anaquel)) {
      return resolved.anaquel;
    }
    return 'OTROS';
  }

  const canonical = new Set(CANONICAL_SHELVES.map(c => c.code));
  const parsed = parseWarehouseLocation(raw);
  if (canonical.has(parsed.anaquel)) {
    return parsed.anaquel;
  }
  if (raw.startsWith('DSP-Z2')) return 'DSP-Z2';
  if (raw.startsWith('DSP-Z1')) return 'DSP-Z1';
  if (raw.startsWith('PAS-Z1')) return 'PAS-Z1';
  if (raw.startsWith('PAS-Z2')) return 'PAS-Z2';
  if (raw.startsWith('A1')) return 'A1';
  if (raw.startsWith('A2')) return 'A2';
  if (raw.startsWith('OFI')) return 'OFI';
  return 'OTROS';
}

function resolveDeliveryChannelKey(
  pkg: Paquete
): 'Presencial' | 'Agencia' | 'Domicilio' | 'Motorizado o Carro' {
  const raw = (pkg.tipoEntrega || '').trim().toLowerCase();
  if (raw.includes('agencia')) return 'Agencia';
  if (raw.includes('motorizado') || raw.includes('carro')) return 'Motorizado o Carro';
  if (raw.includes('domicilio')) return 'Domicilio';
  return 'Presencial';
}

export function computeDashboardMetrics(
  paquetes: Paquete[],
  clientes: Cliente[],
  timeFilter: TimeFilter,
  now: Date = new Date(),
  positions: EstanteriaPosicion[] = []
) {
  const nowMs = now.getTime();

  // 1. Custodia física actual en Almacén Lince (snapshot en tiempo real)
  const paquetesLince = paquetes.filter(isPaqueteEnAlmacen);
  const paquetesSinUbicar = paquetesLince.filter(isPaqueteSinUbicar);
  const paquetesRezagados = paquetesLince.filter((p) => isPaqueteRezagado(p, nowMs));

  const totalPesoLince = paquetesLince.reduce((acc, p) => acc + (Number(p.pesoKg) || 0), 0);
  const pesoRezagadosKg = paquetesRezagados.reduce((acc, p) => acc + (Number(p.pesoKg) || 0), 0);

  // 2. Movimientos del período seleccionado (por defecto ALL = histórico completo)
  const ingresosEnPeriodo =
    timeFilter === 'ALL'
      ? paquetes
      : paquetes.filter((p) => isDateWithinTimeFilter(p.creadoEn, timeFilter, now));

  const paquetesEntregados = paquetes.filter(
    (p) =>
      isPaqueteEntregado(p) &&
      (timeFilter === 'ALL' || isDateWithinTimeFilter(p.actualizadoEn || p.creadoEn, timeFilter, now))
  );

  // Total de paquetes distintos con actividad en el período (para calcular % entrega 0-100)
  const paquetesEnPeriodo =
    timeFilter === 'ALL'
      ? paquetes
      : paquetes.filter(
          (p) =>
            isDateWithinTimeFilter(p.creadoEn, timeFilter, now) ||
            (isPaqueteEntregado(p) && isDateWithinTimeFilter(p.actualizadoEn || p.creadoEn, timeFilter, now))
        );

  const clientesConPaquetesActivos = new Set(
    paquetesLince
      .map((p) => (p.nombreConsignatario || p.numeroReciboBodega || '').trim().toUpperCase())
      .filter(Boolean)
  ).size;

  const totalPkgRef = paquetesEnPeriodo.length;
  const tasaEntregaPorcentaje =
    totalPkgRef > 0 ? Math.round((paquetesEntregados.length / totalPkgRef) * 100) : 0;
  const pesoPromedioKg =
    paquetesLince.length > 0 ? Number((totalPesoLince / paquetesLince.length).toFixed(1)) : 0;

  const kpis: ExecutiveKpis = {
    totalPaquetes: totalPkgRef,
    ingresosEnPeriodo: ingresosEnPeriodo.length,
    paquetesEnLince: paquetesLince.length,
    paquetesEntregados: paquetesEntregados.length,
    paquetesSinUbicar: paquetesSinUbicar.length,
    totalPesoKgLince: Number(totalPesoLince.toFixed(1)),
    pesoPromedioKg,
    paquetesRezagadosCount: paquetesRezagados.length,
    pesoRezagadosKg: Number(pesoRezagadosKg.toFixed(1)),
    tasaEntregaPorcentaje,
    totalClientes: clientes.length,
    clientesConPaquetesActivos,
  };

  // 3. Prioridades reales del turno (cero alertas obsoletas de vouchers/mostrador)
  const dailyTasks: DailyTaskItem[] = [];

  if (paquetesSinUbicar.length > 0) {
    dailyTasks.push({
      id: 'task-slotting',
      title: 'Sin anaquel asignado',
      description: `${paquetesSinUbicar.length} bultos en custodia Lince sin ubicación de estante registrada`,
      count: paquetesSinUbicar.length,
      urgency: 'critical',
      icon: 'Boxes',
      targetTab: 'mm-lince',
      statusFilterKey: 'LINCE',
      actionLabel: 'Ubicar en Inventario',
    });
  }

  if (paquetesRezagados.length > 0) {
    dailyTasks.push({
      id: 'task-rezagados',
      title: 'Carga rezagada (> 7 días)',
      description: `${paquetesRezagados.length} bultos superan 7 días en custodia Lince pendientes de entrega`,
      count: paquetesRezagados.length,
      amountText: `${kpis.pesoRezagadosKg.toLocaleString('es-PE', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} kg en custodia prolongada`,
      urgency: 'warning',
      icon: 'Clock',
      targetTab: 'mm-lince',
      statusFilterKey: 'REZAGADOS',
      actionLabel: 'Ver rezagados',
    });
  }

  // 4. Ocupación real WMS · Lince (% de carga total y peso real en kg, dinámico desde estanterias_posiciones)
  const dynamicCatalog = buildWarehouseLocationCatalog(positions);
  const shelfConfigs = buildDynamicShelfConfigs(positions);
  const shelfConfigCodes = new Set(shelfConfigs.map(c => c.code));
  const shelfTotals = new Map<string, { count: number; weightKg: number }>();
  for (const cfg of shelfConfigs) {
    shelfTotals.set(cfg.code, { count: 0, weightKg: 0 });
  }

  for (const pkg of paquetesLince) {
    const code = resolveShelfCode(pkg, positions, shelfConfigCodes, dynamicCatalog);
    const current = shelfTotals.get(code) ?? { count: 0, weightKg: 0 };
    current.count += 1;
    current.weightKg += Number(pkg.pesoKg) || 0;
    shelfTotals.set(code, current);
  }

  const linceTotalDenom = paquetesLince.length || 1;
  const shelfStats: ShelfCapacityStat[] = shelfConfigs.map((cfg) => {
    const bucket = shelfTotals.get(cfg.code) ?? { count: 0, weightKg: 0 };
    return {
      code: cfg.code,
      name: cfg.name,
      zone: cfg.zone,
      count: bucket.count,
      weightKg: Number(bucket.weightKg.toFixed(1)),
      percentage: paquetesLince.length > 0 ? Math.round((bucket.count / linceTotalDenom) * 100) : 0,
      color: cfg.color,
    };
  });

  const otrosShelf = shelfTotals.get('OTROS');
  if (otrosShelf && otrosShelf.count > 0) {
    shelfStats.push({
      code: 'OTROS',
      name: 'Otras ubicaciones',
      zone: 'Ubicación especial',
      count: otrosShelf.count,
      weightKg: Number(otrosShelf.weightKg.toFixed(1)),
      percentage: Math.round((otrosShelf.count / linceTotalDenom) * 100),
      color: '#64748b',
    });
  }

  shelfStats.sort((a, b) => b.count - a.count);

  // 5. Entregas reales por canal (reading real tipoEntrega — cero bancos)
  const channelOrder: ReadonlyArray<{
    key: 'Presencial' | 'Agencia' | 'Domicilio' | 'Motorizado o Carro';
    label: string;
    color: string;
  }> = [
    { key: 'Presencial', label: 'Presencial (Mostrador Lince)', color: '#1e40af' },
    { key: 'Agencia', label: 'Agencia (Shalom / Olva)', color: '#0f766e' },
    { key: 'Domicilio', label: 'Domicilio', color: '#4f46e5' },
    { key: 'Motorizado o Carro', label: 'Motorizado o Carro', color: '#b45309' },
  ];

  const channelTotals = new Map<string, { count: number; weightKg: number }>();
  for (const ch of channelOrder) {
    channelTotals.set(ch.key, { count: 0, weightKg: 0 });
  }

  for (const pkg of paquetesEntregados) {
    const key = resolveDeliveryChannelKey(pkg);
    const current = channelTotals.get(key) ?? { count: 0, weightKg: 0 };
    current.count += 1;
    current.weightKg += Number(pkg.pesoKg) || 0;
    channelTotals.set(key, current);
  }

  const deliveredDenom = paquetesEntregados.length || 1;
  const deliveryChannels: DeliveryChannelStat[] = channelOrder.map((ch) => {
    const bucket = channelTotals.get(ch.key) ?? { count: 0, weightKg: 0 };
    return {
      channel: ch.key,
      label: ch.label,
      count: bucket.count,
      weightKg: Number(bucket.weightKg.toFixed(1)),
      percentage:
        paquetesEntregados.length > 0 ? Math.round((bucket.count / deliveredDenom) * 100) : 0,
      color: ch.color,
    };
  });

  // 6. Tipos de empaque reales (Cajas, Bolsas/Sacas, Sobres, Otros)
  const packagingSource = paquetesEnPeriodo;
  const pkgTypeBuckets = {
    CAJA: { count: 0, weightKg: 0 },
    BOLSA: { count: 0, weightKg: 0 },
    SOBRE: { count: 0, weightKg: 0 },
    OTRO: { count: 0, weightKg: 0 },
  };

  for (const pkg of packagingSource) {
    const raw = (pkg.tipoEmpaque || '').trim().toUpperCase();
    const w = Number(pkg.pesoKg) || 0;
    if (raw.includes('SOBRE')) {
      pkgTypeBuckets.SOBRE.count += 1;
      pkgTypeBuckets.SOBRE.weightKg += w;
    } else if (raw.includes('BOLSA') || raw.includes('SACA')) {
      pkgTypeBuckets.BOLSA.count += 1;
      pkgTypeBuckets.BOLSA.weightKg += w;
    } else if (raw.includes('CAJA') || raw.includes('BOX') || raw === '') {
      pkgTypeBuckets.CAJA.count += 1;
      pkgTypeBuckets.CAJA.weightKg += w;
    } else {
      pkgTypeBuckets.OTRO.count += 1;
      pkgTypeBuckets.OTRO.weightKg += w;
    }
  }

  const pkgTypeDenom = packagingSource.length || 1;
  const packageTypes: PackageTypeStat[] = [
    {
      type: 'CAJA',
      label: 'Cajas',
      count: pkgTypeBuckets.CAJA.count,
      totalWeightKg: Number(pkgTypeBuckets.CAJA.weightKg.toFixed(1)),
      percentage: packagingSource.length > 0 ? Math.round((pkgTypeBuckets.CAJA.count / pkgTypeDenom) * 100) : 0,
      color: '#1e40af',
    },
    {
      type: 'BOLSA',
      label: 'Bolsas / Sacas',
      count: pkgTypeBuckets.BOLSA.count,
      totalWeightKg: Number(pkgTypeBuckets.BOLSA.weightKg.toFixed(1)),
      percentage: packagingSource.length > 0 ? Math.round((pkgTypeBuckets.BOLSA.count / pkgTypeDenom) * 100) : 0,
      color: '#0f766e',
    },
    {
      type: 'SOBRE',
      label: 'Sobres',
      count: pkgTypeBuckets.SOBRE.count,
      totalWeightKg: Number(pkgTypeBuckets.SOBRE.weightKg.toFixed(1)),
      percentage: packagingSource.length > 0 ? Math.round((pkgTypeBuckets.SOBRE.count / pkgTypeDenom) * 100) : 0,
      color: '#b45309',
    },
  ];

  if (pkgTypeBuckets.OTRO.count > 0) {
    packageTypes.push({
      type: 'OTRO',
      label: 'Otros',
      count: pkgTypeBuckets.OTRO.count,
      totalWeightKg: Number(pkgTypeBuckets.OTRO.weightKg.toFixed(1)),
      percentage: Math.round((pkgTypeBuckets.OTRO.count / pkgTypeDenom) * 100),
      color: '#64748b',
    });
  }

  // 7. Flujo operativo real (3 etapas accionables sobre datos reales de paquetes)
  const totalRealDenom = paquetes.length || 1;
  const pipelineStages: PipelineStageStat[] = [
    {
      id: 'lince',
      label: 'En Almacén Lince',
      sublabel:
        paquetesSinUbicar.length > 0
          ? `${paquetesSinUbicar.length} sin anaquel asignado`
          : `${kpis.totalPesoKgLince.toLocaleString('es-PE', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} kg en custodia`,
      count: paquetesLince.length,
      percentage: paquetes.length > 0 ? Math.round((paquetesLince.length / totalRealDenom) * 100) : 0,
      color: '#1e40af',
      statusFilterKey: 'LINCE',
      targetTab: 'mm-lince',
    },
    {
      id: 'rezagados',
      label: 'Rezagados (> 7 días)',
      sublabel: 'Sobre custodia activa en Lince',
      count: paquetesRezagados.length,
      percentage:
        paquetesLince.length > 0 ? Math.round((paquetesRezagados.length / linceTotalDenom) * 100) : 0,
      pctReferenceLabel: 'de Lince',
      color: '#b45309',
      statusFilterKey: 'REZAGADOS',
      targetTab: 'mm-lince',
    },
    {
      id: 'entregado',
      label: 'Entregados',
      sublabel: timeFilter === 'ALL' ? 'Total histórico completado' : 'Completados en período',
      count: paquetesEntregados.length,
      percentage: tasaEntregaPorcentaje,
      color: '#15803d',
      statusFilterKey: 'ENTREGADO',
      targetTab: 'mm-lince',
    },
  ];

  // 8. Actividad diaria real (Ingresos vs Entregas usando estadoAmex)
  const daysToShow = timeFilter === 'TODAY' || timeFilter === 'WEEK' ? 7 : 14;
  const dailyActivity: DailyActivityDataPoint[] = [];
  const monthNames = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Set', 'Oct', 'Nov', 'Dic'];
  const dayNames = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];

  for (let i = daysToShow - 1; i >= 0; i--) {
    const d = new Date(now.getTime() - i * 24 * 60 * 60 * 1000);
    const dateKey = getLimaDateString(d);
    const dParts = getLimaParts(d);
    const utcDayOfWeek = new Date(Date.UTC(dParts.year, dParts.month - 1, dParts.day)).getUTCDay();
    const label = `${dayNames[utcDayOfWeek]} ${dParts.day} ${monthNames[dParts.month - 1]}`;
    const shortLabel = `${dParts.day} ${monthNames[dParts.month - 1]}`;

    let ingresos = 0;
    let entregas = 0;

    for (const p of paquetes) {
      if (p.creadoEn) {
        const createdDate = new Date(p.creadoEn);
        if (!Number.isNaN(createdDate.getTime()) && getLimaDateString(createdDate) === dateKey) {
          ingresos += 1;
        }
      }
      if (isPaqueteEntregado(p)) {
        const deliveryDateRaw = p.actualizadoEn || p.creadoEn;
        if (deliveryDateRaw) {
          const deliveryDate = new Date(deliveryDateRaw);
          if (!Number.isNaN(deliveryDate.getTime()) && getLimaDateString(deliveryDate) === dateKey) {
            entregas += 1;
          }
        }
      }
    }

    dailyActivity.push({
      date: dateKey,
      label,
      shortLabel,
      ingresos,
      entregas,
    });
  }

  return {
    kpis,
    dailyTasks,
    shelfStats,
    deliveryChannels,
    packageTypes,
    pipelineStages,
    dailyActivity,
    paquetesEnPeriodo,
  };
}

export function useDashboardMetrics({
  paquetes = [],
  clientes = [],
  positions,
}: UseDashboardMetricsProps) {
  const { positions: catalogPositions } = useWarehouseLocations(positions);
  const [timeFilter, setTimeFilter] = useState<TimeFilter>('ALL');
  const [packageFilter, setPackageFilter] = useState<PackageStatusFilter>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [referenceNowMs] = useState<number>(() => Date.now());

  const metrics = useMemo(
    () =>
      computeDashboardMetrics(
        paquetes,
        clientes,
        timeFilter,
        new Date(referenceNowMs),
        catalogPositions
      ),
    [paquetes, clientes, timeFilter, referenceNowMs, catalogPositions]
  );

  const filteredPaquetes = useMemo(() => {
    const baseList =
      packageFilter === 'LINCE' ||
      packageFilter === 'REZAGADOS'
        ? paquetes
        : metrics.paquetesEnPeriodo;

    return baseList.filter((p) => {
      if (packageFilter === 'LINCE' && !isPaqueteEnAlmacen(p)) return false;
      if (packageFilter === 'REZAGADOS' && !isPaqueteRezagado(p, referenceNowMs)) return false;
      if (packageFilter === 'ENTREGADO' && !isPaqueteEntregado(p)) return false;

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const matchWr = (p.numeroReciboBodega || '').toLowerCase().includes(q);
        const matchTracking = (p.tracking || '').toLowerCase().includes(q);
        const matchName = (p.nombreConsignatario || '').toLowerCase().includes(q);
        const matchPos = (p.posicionEstante || p.anaquel || '').toLowerCase().includes(q);
        const matchDesc = (p.descripcion || '').toLowerCase().includes(q);
        return matchWr || matchTracking || matchName || matchPos || matchDesc;
      }

      return true;
    });
  }, [paquetes, metrics.paquetesEnPeriodo, packageFilter, searchQuery, referenceNowMs]);

  return {
    timeFilter,
    setTimeFilter,
    packageFilter,
    setPackageFilter,
    searchQuery,
    setSearchQuery,
    referenceNowMs,
    kpis: metrics.kpis,
    dailyTasks: metrics.dailyTasks,
    shelfStats: metrics.shelfStats,
    deliveryChannels: metrics.deliveryChannels,
    packageTypes: metrics.packageTypes,
    pipelineStages: metrics.pipelineStages,
    dailyActivity: metrics.dailyActivity,
    filteredPaquetes,
  };
}
