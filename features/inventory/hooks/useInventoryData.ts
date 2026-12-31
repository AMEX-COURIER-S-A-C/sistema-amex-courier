'use client';

import { useState, useMemo, useEffect, useCallback, useRef, useDeferredValue } from 'react';
import { subscribeModuleResync } from '@/lib/sync/dataSyncBus';
import {
  formatConflictDialogMessage,
  type PackageConflictDetails,
} from '@/lib/inventory/optimisticLock';
import {
  Paquete,
  TipoEstadoEntrega,
  TipoEstadoAmex,
  TipoModalidadEntrega,
  EstanteriaPosicion,
  MovimientoKardex,
  AlmacenSede
} from '@/types';
import { supabase } from '@/lib/supabase/client';
import { matchesFuzzySearch } from '@/lib/fuzzySearch';
import { exportPaquetesToExcel, exportKardexToExcel } from '@/lib/excelExport';
import { confirmDialog, alertDialog, promptDialog } from '@/lib/dialog';
import { toast } from '@/lib/toast';
import { soundEffects } from '@/lib/audio/soundEffects';
import { inventoryService } from '../services/inventory.service';
import { useWarehouseLocationManager } from './useWarehouseLocationManager';
import {
  TransferFormData,
  DateFilterState,
  CrossStatusSearchMatches,
  InventorySortField,
  InventorySortDirection
} from '../types';
import { initialDateFilter, isPackageInDateFilter, resolveDateFilterRange } from '../utils/dateFilter';
import {
  buildWarehouseLocationCatalog,
  parseWarehouseLocation,
} from '@/lib/validations/locations';
import { useUrlSubTab } from '@/lib/navigation/useUrlSubTab';

const INVENTORY_SUB_TABS = ['existencias', 'movimientos', 'matriz', 'gestor'] as const;
type InventorySubTab = (typeof INVENTORY_SUB_TABS)[number];
const INVENTORY_SUB_TAB_LABELS: Record<InventorySubTab, string> = {
  existencias: 'Existencias',
  movimientos: 'Movimientos',
  matriz: 'Matriz',
  gestor: 'Gestor',
};
import { getPackageShelfKey, matchesShelfFilter } from '../utils/shelfFilter';

export interface UseInventoryDataProps {
  paquetes: Paquete[];
  onUpdatePackage?: (updated: Paquete) => void;
  onBatchUpdatePackages?: (updatedList: Paquete[]) => void;
  onDeletePackage?: (id: string) => void;
  onBatchDeletePackages?: (ids: string[]) => void;
  onRefreshData?: () => Promise<void> | void;
}

export function useInventoryData({
  paquetes,
  onUpdatePackage,
  onBatchUpdatePackages,
  onDeletePackage,
  onBatchDeletePackages
}: UseInventoryDataProps) {
  const applyBatchUpdatePackages = useCallback(
    (updatedList: Paquete[]) => {
      if (updatedList.length === 0) return;
      if (onBatchUpdatePackages) {
        onBatchUpdatePackages(updatedList);
      } else if (onUpdatePackage) {
        updatedList.forEach(p => onUpdatePackage(p));
      }
    },
    [onBatchUpdatePackages, onUpdatePackage]
  );

  const applyBatchDeletePackages = useCallback(
    (ids: string[]) => {
      if (ids.length === 0) return;
      if (onBatchDeletePackages) {
        onBatchDeletePackages(ids);
      } else if (onDeletePackage) {
        ids.forEach(id => onDeletePackage(id));
      }
    },
    [onBatchDeletePackages, onDeletePackage]
  );
  // Sub-pestañas: 'existencias' | 'movimientos' | 'matriz' | 'gestor' (sincronizadas con ?tab=...)
  const [activeSubTab, setActiveSubTab] = useUrlSubTab<InventorySubTab>({
    moduleTab: 'mm-lince',
    allowedValues: INVENTORY_SUB_TABS,
    defaultValue: 'existencias',
    labels: INVENTORY_SUB_TAB_LABELS,
  });

  // Filtros de Existencias (Limpios por defecto)
  const [searchTerm, setSearchTerm] = useState('');
  const deferredSearchTerm = useDeferredValue(searchTerm);
  const [locationFilter, setLocationFilter] = useState<string>('ALL');
  const [shelfFilter, setShelfFilter] = useState<string[]>([]);
  const [floorFilter, setFloorFilter] = useState<string>('ALL');
  const [packageTypeFilter, setPackageTypeFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [statusAmexFilter, setStatusAmexFilter] = useState<string>('en_almacen');
  const [deliveryTypeFilter, setDeliveryTypeFilter] = useState<string>('ALL');
  const [dateFilter, setDateFilter] = useState<DateFilterState>(initialDateFilter);
  const resetDateFilter = useCallback(() => setDateFilter(initialDateFilter), []);

  // Paginación reactiva
  const [pageSize, setPageSize] = useState<number>(50);
  const [currentPage, setCurrentPage] = useState<number>(1);

  // Resetear página a 1 al cambiar cualquier filtro o tamaño de página (sin efecto en cascada)
  const filterResetKey = `${searchTerm}|${locationFilter}|${shelfFilter.join(',')}|${floorFilter}|${packageTypeFilter}|${statusFilter}|${statusAmexFilter}|${deliveryTypeFilter}|${dateFilter.type}|${dateFilter.field ?? ''}|${dateFilter.exactDate ?? ''}|${dateFilter.month ?? ''}|${dateFilter.year ?? ''}|${dateFilter.startDate ?? ''}|${dateFilter.endDate ?? ''}|${pageSize}`;
  const [prevFilterResetKey, setPrevFilterResetKey] = useState(filterResetKey);
  if (filterResetKey !== prevFilterResetKey) {
    setPrevFilterResetKey(filterResetKey);
    if (currentPage !== 1) {
      setCurrentPage(1);
    }
  }

  // Ordenamiento (por defecto: REGISTRADO más reciente primero, igual que TIB)
  const [sortField, setSortField] = useState<InventorySortField>('registrado');
  const [sortDirection, setSortDirection] = useState<InventorySortDirection>('desc');

  const handleToggleSort = useCallback((field: InventorySortField) => {
    setSortField(prevField => {
      if (prevField === field) {
        setSortDirection(prevDir => (prevDir === 'desc' ? 'asc' : 'desc'));
        return prevField;
      }
      setSortDirection('desc');
      return field;
    });
    setCurrentPage(1);
  }, []);

  // Búsqueda y Paginación Server-Side (PostgreSQL / Supabase RPC)
  const [serverPaquetes, setServerPaquetes] = useState<Paquete[]>([]);
  const [serverTotal, setServerTotal] = useState<number>(0);
  const [serverExistenciasActivas, setServerExistenciasActivas] = useState<number>(0);
  const [serverPesoTotalKg, setServerPesoTotalKg] = useState<number>(0);
  const [isLoadingServer, setIsLoadingServer] = useState<boolean>(false);
  const [deliveringIds, setDeliveringIds] = useState<string[]>([]);
  const [recentlyDeliveredIds, setRecentlyDeliveredIds] = useState<string[]>([]);

  // Filtros de Kardex
  const [kardexSearch, setKardexSearch] = useState('');
  const [kardexTypeFilter, setKardexTypeFilter] = useState<string>('ALL');

  // Selección múltiple para acciones en lote
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  // Datos de Supabase en Tiempo Real
  const [kardexList, setKardexList] = useState<MovimientoKardex[]>([]);
  const [posicionesList, setPosicionesList] = useState<EstanteriaPosicion[]>([]);
  const [sedesList, setSedesList] = useState<AlmacenSede[]>([]);
  const [isLoadingKardex, setIsLoadingKardex] = useState(false);

  // Modales Pop-Up
  const [isGestorModalOpen, setIsGestorModalOpen] = useState(false);
  const [isMatrizModalOpen, setIsMatrizModalOpen] = useState(false);
  const [isKardexModalOpen, setIsKardexModalOpen] = useState(false);
  const [isTransferModalOpen, setIsTransferModalOpen] = useState(false);
  const [isTransferring, setIsTransferring] = useState(false);
  const [transferError, setTransferError] = useState<string | null>(null);
  const isTransferringRef = useRef(false);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [isBatchStatusModalOpen, setIsBatchStatusModalOpen] = useState(false);
  const [isBulkWrModalOpen, setIsBulkWrModalOpen] = useState(false);
  const [batchTargetStatus, setBatchTargetStatus] = useState<TipoEstadoEntrega>('EnAlmacen');
  const [batchTargetStatusAmex, setBatchTargetStatusAmex] = useState<TipoEstadoAmex | ''>('');
  const [selectedThermalPkg, setSelectedThermalPkg] = useState<Paquete | null>(null);
  const [selectedPackageForAction, setSelectedPackageForAction] = useState<Paquete | null>(null);

  // Filtros interactivos para la vista de Anaqueles
  const [shelfSearchTerm, setShelfSearchTerm] = useState('');
  const [shelfZoneFilter, setShelfZoneFilter] = useState<string>('ALL');
  const [shelfOccupancyFilter, setShelfOccupancyFilter] = useState<string>('ALL');

  // Gestor unificado de ubicaciones WMS (Anaqueles + Zonas Directas)
  const locationManager = useWarehouseLocationManager({
    posicionesList,
    setPosicionesList,
    sedesList,
  });

  // Formulario de Traslado / Reubicación
  const [transferData, setTransferData] = useState<TransferFormData>({
    targetUbicacion: 'AmexLince',
    targetAnaquel: 'A1',
    targetPiso: 'P1',
    motivo: 'Reubicación WMS de Almacén',
    operador: 'Operador Logístico AMEX'
  });

  // Formulario de Edición de Paquete
  const [editFormData, setEditFormData] = useState<Partial<Paquete>>({});

  // Carga de Kardex, Posiciones y Sedes desde Supabase
  const fetchData = useCallback(async () => {
    setIsLoadingKardex(true);
    try {
      const [sedes, posiciones, kardex] = await Promise.all([
        inventoryService.getSedes(),
        inventoryService.getPosiciones(),
        inventoryService.getKardex(200)
      ]);
      setSedesList(sedes);
      setPosicionesList(posiciones);
      setKardexList(kardex);
    } catch (err) {
      console.warn('Error fetching WMS data from Supabase:', err);
    } finally {
      setIsLoadingKardex(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) {
        void fetchData();
      }
    });

    // Suscripción Realtime a movimientos_kardex
    const kardexChannel = supabase
      .channel('kardex_realtime')
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'movimientos_kardex' },
        payload => {
          const newK = (payload.new ?? {}) as Record<string, unknown>;
          setKardexList(prev => [
            {
              id: String(newK.id ?? ''),
              paqueteId: newK.paquete_id ? String(newK.paquete_id) : undefined,
              codigoPaquete: String(newK.codigo_paquete ?? ''),
              consignatario: String(newK.consignatario ?? ''),
              origenDescripcion: String(newK.origen_descripcion ?? ''),
              destinoDescripcion: String(newK.destino_descripcion ?? ''),
              tipoMovimiento: String(newK.tipo_movimiento ?? ''),
              motivo: String(newK.motivo ?? ''),
              usuarioOperador: String(newK.usuario_operador ?? 'Operador AMEX'),
              creadoEn: String(newK.creado_en ?? new Date().toISOString())
            },
            ...prev
          ]);
        }
      )
      .subscribe();

    // Suscripción Realtime al catálogo dinámico de ubicaciones (con debounce para evitar ráfagas al crear anaqueles en lote)
    let positionsRefreshTimer: ReturnType<typeof setTimeout> | null = null;
    const refreshCatalogPositions = () => {
      if (positionsRefreshTimer) clearTimeout(positionsRefreshTimer);
      positionsRefreshTimer = setTimeout(() => {
        void inventoryService
          .getPosiciones()
          .then(posiciones => {
            if (!cancelled) {
              setPosicionesList(posiciones);
            }
          })
          .catch(err => {
            console.warn('Error refreshing estanterias_posiciones:', err);
          });
      }, 300);
    };

    const estanteriasChannel = supabase
      .channel('estanterias_posiciones_realtime')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'estanterias_posiciones' },
        () => {
          refreshCatalogPositions();
        }
      )
      .subscribe();

    const handleCatalogUpdated = () => {
      refreshCatalogPositions();
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('amex:warehouse-locations-updated', handleCatalogUpdated);
    }

    return () => {
      cancelled = true;
      if (positionsRefreshTimer) clearTimeout(positionsRefreshTimer);
      supabase.removeChannel(kardexChannel);
      supabase.removeChannel(estanteriasChannel);
      if (typeof window !== 'undefined') {
        window.removeEventListener('amex:warehouse-locations-updated', handleCatalogUpdated);
      }
    };
  }, [fetchData]);

  const matchesNonShelfFilters = useCallback(
    (p: Paquete, options?: { ignoreStatusAmex?: boolean }): boolean => {
      const query = deferredSearchTerm.trim();
      const hasSearch = query !== '';
      const hasLocation = locationFilter !== 'ALL';
      const hasStatusAmex = !options?.ignoreStatusAmex && statusAmexFilter !== 'ALL';
      const hasDeliveryType = deliveryTypeFilter !== 'ALL';
      const hasFloor = floorFilter !== 'ALL';
      const hasPackageType = packageTypeFilter !== 'ALL';
      const hasStatusTib = statusFilter !== 'ALL';
      const hasDate = Boolean(dateFilter && dateFilter.type !== 'ALL');

      // Búsqueda de texto (WR, Tracking, Consignatario, Descripción, Posición)
      if (hasSearch) {
        const matches = matchesFuzzySearch(query, [
          p.numeroReciboBodega,
          p.tracking,
          p.nombreConsignatario,
          p.descripcion,
          p.posicionEstante,
          p.anaquel,
          p.piso,
          p.tipoEmpaque,
          p.tipoEntrega
        ]);
        if (!matches) return false;
      }

      // Filtro Sede
      if (hasLocation) {
        if (locationFilter === 'AmexLince' && p.ubicacionActual === 'Entregado') return false;
        if (locationFilter === 'Entregado' && p.ubicacionActual !== 'Entregado') return false;
        if (
          locationFilter !== 'AmexLince' &&
          locationFilter !== 'Entregado' &&
          p.ubicacionActual !== locationFilter
        ) {
          return false;
        }
      }

      // Filtro Estado AMEX
      if (hasStatusAmex) {
        if (statusAmexFilter === 'en_almacen') {
          if (p.estadoAmex !== 'en_almacen' && p.estadoAmex !== 'recibido') return false;
        } else if (p.estadoAmex !== statusAmexFilter) {
          return false;
        }
      }

      // Filtro Tipo de Entrega
      if (hasDeliveryType) {
        if (p.tipoEntrega !== deliveryTypeFilter) return false;
      }

      // Filtro Piso
      if (hasFloor) {
        const parsedLoc = parseWarehouseLocation(
          p.posicionEstante || (p.anaquel && p.piso ? `${p.anaquel}-${p.piso}` : p.anaquel || '')
        );
        const pFloor = p.piso || parsedLoc.piso;
        if (pFloor !== floorFilter) return false;
      }

      // Filtro Tipo Empaque
      if (hasPackageType) {
        if ((p.tipoEmpaque || '').toUpperCase() !== packageTypeFilter.toUpperCase()) return false;
      }

      // Filtro Estado TIB
      if (hasStatusTib) {
        if (p.estadoTib !== statusFilter && p.estadoEntrega !== statusFilter) return false;
      }

      // Filtro Fecha (Registrado o Modificado)
      if (hasDate) {
        const targetDate =
          dateFilter.field === 'modificado'
            ? (p.actualizadoEn || p.creadoEn)
            : p.creadoEn;
        if (!isPackageInDateFilter(targetDate, dateFilter)) return false;
      }

      return true;
    },
    [
      deferredSearchTerm,
      locationFilter,
      statusAmexFilter,
      deliveryTypeFilter,
      floorFilter,
      packageTypeFilter,
      statusFilter,
      dateFilter
    ]
  );

  // Conteos por ubicación respetando los demás filtros activos (búsqueda facetada)
  const shelfPackageCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    if (!paquetes || paquetes.length === 0) return counts;

    for (const p of paquetes) {
      if (p.eliminadoEn) continue;
      if (!matchesNonShelfFilters(p)) continue;
      const shelfKey = getPackageShelfKey(p);
      counts[shelfKey] = (counts[shelfKey] || 0) + 1;
    }

    return counts;
  }, [paquetes, matchesNonShelfFilters]);

  // Filtrado instantáneo en memoria RAM (< 1ms, 0ms latencia) sobre el catálogo de paquetes
  const clientFilteredPaquetes = useMemo(() => {
    if (!paquetes || paquetes.length === 0) return [];
    const hasShelf = shelfFilter.length > 0;

    return paquetes.filter(p => {
      // 1. Descartar eliminados (Soft Delete)
      if (p.eliminadoEn) return false;

      // 2. Preservar temporalmente en la vista aquellos paquetes recién entregados para animación fluida
      if (recentlyDeliveredIds.includes(p.id)) return true;

      // 3. Filtros generales (búsqueda, sede, estado, entrega, piso, empaque, fecha)
      if (!matchesNonShelfFilters(p)) return false;

      // 4. Filtro Multi-Ubicación (Anaqueles y Zonas)
      if (hasShelf && !matchesShelfFilter(p, shelfFilter)) return false;

      return true;
    }).sort((a, b) => {
      const rawA = sortField === 'modificado' ? (a.actualizadoEn || a.creadoEn) : a.creadoEn;
      const rawB = sortField === 'modificado' ? (b.actualizadoEn || b.creadoEn) : b.creadoEn;
      const timeA = rawA ? new Date(rawA).getTime() : NaN;
      const timeB = rawB ? new Date(rawB).getTime() : NaN;
      const validA = !Number.isNaN(timeA);
      const validB = !Number.isNaN(timeB);
      if (!validA && !validB) return 0;
      if (!validA) return 1;
      if (!validB) return -1;
      return sortDirection === 'asc' ? timeA - timeB : timeB - timeA;
    });
  }, [
    paquetes,
    matchesNonShelfFilters,
    shelfFilter,
    sortField,
    sortDirection,
    recentlyDeliveredIds
  ]);

  const sortedServerPaquetes = useMemo(() => {
    if (serverPaquetes.length <= 1) return serverPaquetes;
    return [...serverPaquetes].sort((a, b) => {
      const rawA = sortField === 'modificado' ? (a.actualizadoEn || a.creadoEn) : a.creadoEn;
      const rawB = sortField === 'modificado' ? (b.actualizadoEn || b.creadoEn) : b.creadoEn;
      const timeA = rawA ? new Date(rawA).getTime() : NaN;
      const timeB = rawB ? new Date(rawB).getTime() : NaN;
      const validA = !Number.isNaN(timeA);
      const validB = !Number.isNaN(timeB);
      if (!validA && !validB) return 0;
      if (!validA) return 1;
      if (!validB) return -1;
      return sortDirection === 'asc' ? timeA - timeB : timeB - timeA;
    });
  }, [serverPaquetes, sortField, sortDirection]);

  const hasClientPaquetes = Boolean(paquetes && paquetes.length > 0);

  // Coincidencias en otros Estados AMEX cuando la búsqueda actual devuelve 0 resultados en el estado activo
  const otherStatusSearchMatches = useMemo<CrossStatusSearchMatches>(() => {
    const empty: CrossStatusSearchMatches = {
      total: 0,
      en_almacen: 0,
      en_ruta: 0,
      entregado: 0
    };
    if (
      !hasClientPaquetes ||
      deferredSearchTerm.trim() === '' ||
      statusAmexFilter === 'ALL' ||
      clientFilteredPaquetes.length > 0
    ) {
      return empty;
    }

    const hasShelf = shelfFilter.length > 0;
    let en_almacen = 0;
    let en_ruta = 0;
    let entregado = 0;

    for (const p of paquetes) {
      if (p.eliminadoEn) continue;
      if (!matchesNonShelfFilters(p, { ignoreStatusAmex: true })) continue;
      if (hasShelf && !matchesShelfFilter(p, shelfFilter)) continue;

      const st = p.estadoAmex;
      if (st === 'en_almacen' || st === 'recibido' || st === 'listo_recojo') {
        en_almacen++;
      } else if (st === 'en_ruta') {
        en_ruta++;
      } else if (st === 'entregado') {
        entregado++;
      }
    }

    return {
      total: en_almacen + en_ruta + entregado,
      en_almacen,
      en_ruta,
      entregado
    };
  }, [
    hasClientPaquetes,
    deferredSearchTerm,
    statusAmexFilter,
    clientFilteredPaquetes.length,
    paquetes,
    matchesNonShelfFilters,
    shelfFilter
  ]);

  // Total de paquetes efectivo y total de páginas
  const effectiveTotal = hasClientPaquetes ? clientFilteredPaquetes.length : serverTotal;
  const totalPages = Math.max(1, Math.ceil(effectiveTotal / pageSize));

  // Lista completa filtrada (para exportaciones, selección masiva, conteos)
  const filteredPaquetes = useMemo(() => {
    if (hasClientPaquetes) {
      return clientFilteredPaquetes;
    }
    return sortedServerPaquetes;
  }, [hasClientPaquetes, clientFilteredPaquetes, sortedServerPaquetes]);

  // Lista paginada reactiva para la tabla activa (50 por página con 0ms de retardo)
  const paginatedPaquetes = useMemo(() => {
    if (hasClientPaquetes) {
      const startIndex = (currentPage - 1) * pageSize;
      return clientFilteredPaquetes.slice(startIndex, startIndex + pageSize);
    }
    return sortedServerPaquetes;
  }, [hasClientPaquetes, clientFilteredPaquetes, currentPage, pageSize, sortedServerPaquetes]);

  // Búsqueda y Estadísticas Server-Side con PostgreSQL RPC + GIN Trigram
  const requestIdRef = useRef(0);

  const fetchServerPaquetes = useCallback(async (isSilent = false) => {
    const currentRequestId = ++requestIdRef.current;
    if (!isSilent && !hasClientPaquetes) setIsLoadingServer(true);
    try {
      const { fechaDesde, fechaHasta } = resolveDateFilterRange(dateFilter);
      const res = await inventoryService.searchPaquetesServerSide({
        searchTerm,
        locationFilter,
        statusAmexFilter,
        deliveryTypeFilter,
        shelfFilter,
        floorFilter,
        packageTypeFilter,
        fechaDesde,
        fechaHasta,
        page: currentPage,
        pageSize
      });

      // Si llegó una consulta posterior más reciente mientras esta viajaba, descartar
      if (currentRequestId !== requestIdRef.current) return;

      setServerPaquetes(prev => {
        const activeRecent = prev.filter(p => recentlyDeliveredIds.includes(p.id));
        const merged = [...res.paquetes];
        for (const recent of activeRecent) {
          if (!merged.some(m => m.id === recent.id)) {
            merged.push(recent);
          }
        }
        return merged;
      });
      setServerTotal(res.total);
      setServerExistenciasActivas(res.existenciasActivas);
      setServerPesoTotalKg(res.pesoTotalKg);
    } catch (err) {
      if (currentRequestId === requestIdRef.current) {
        console.error('Error fetching server-side packages:', err);
      }
    } finally {
      if (currentRequestId === requestIdRef.current && !isSilent) {
        setIsLoadingServer(false);
      }
    }
  }, [
    searchTerm,
    locationFilter,
    statusAmexFilter,
    deliveryTypeFilter,
    shelfFilter,
    floorFilter,
    packageTypeFilter,
    dateFilter,
    currentPage,
    pageSize,
    recentlyDeliveredIds,
    hasClientPaquetes
  ]);

  // Sincronización debounced con el servidor:
  // - Si los paquetes aún no están en memoria RAM (!hasClientPaquetes), consulta con los filtros activos.
  // - Si ya están cargados en RAM (hasClientPaquetes), solo sincroniza métricas globales una vez al montar
  //   (Realtime y Actualización manual mantienen la consistencia sin disparar RPCs en cada tecla).
  const hasInitialServerSyncRef = useRef(false);

  useEffect(() => {
    if (hasClientPaquetes) {
      if (hasInitialServerSyncRef.current) return;
      hasInitialServerSyncRef.current = true;
      void fetchServerPaquetes(true);
      return;
    }

    const timer = setTimeout(() => {
      hasInitialServerSyncRef.current = true;
      void fetchServerPaquetes(true);
    }, 250);

    return () => clearTimeout(timer);
  }, [fetchServerPaquetes, hasClientPaquetes]);

  const fetchServerPaquetesRef = useRef(fetchServerPaquetes);
  useEffect(() => {
    fetchServerPaquetesRef.current = fetchServerPaquetes;
  }, [fetchServerPaquetes]);

  // Suscripción Realtime única a cambios en la tabla 'paquetes' con debounce
  useEffect(() => {
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    const paquetesChannel = supabase
      .channel('paquetes_realtime_inventory')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'paquetes' },
        () => {
          if (debounceTimer) clearTimeout(debounceTimer);
          debounceTimer = setTimeout(() => {
            void fetchServerPaquetesRef.current(true);
          }, 600);
        }
      )
      .subscribe();

    return () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      supabase.removeChannel(paquetesChannel);
    };
  }, []);

  // Re-sincronización silenciosa de Inventario tras recuperación de foco/red/Realtime
  useEffect(() => {
    return subscribeModuleResync(() => {
      void fetchData();
      void fetchServerPaquetes(true);
    });
  }, [fetchData, fetchServerPaquetes]);

  // Conteos en tiempo real por Estado AMEX para píldoras rápidas
  const amexStatusCounts = useMemo(() => {
    let en_almacen = 0;
    let en_ruta = 0;
    let entregado = 0;

    const nonDeleted = paquetes.filter(p => !p.eliminadoEn);

    nonDeleted.forEach(p => {
      const st = p.estadoAmex;
      if (st === 'en_almacen' || st === 'recibido' || st === 'listo_recojo') en_almacen++;
      else if (st === 'en_ruta') en_ruta++;
      else if (st === 'entregado') entregado++;
    });

    const activas = serverExistenciasActivas > 0
      ? serverExistenciasActivas
      : nonDeleted.filter(p => p.estadoAmex !== 'entregado' && p.ubicacionActual !== 'Entregado').length;

    return {
      total: nonDeleted.length > 0 ? nonDeleted.length : serverTotal,
      activas,
      recibido: 0,
      en_almacen,
      en_ruta,
      entregado
    };
  }, [paquetes, serverTotal, serverExistenciasActivas]);

  // Filtrado reactivo de Kardex
  const filteredKardex = useMemo(() => {
    return kardexList.filter(k => {
      const matchesSearch = matchesFuzzySearch(kardexSearch, [
        k.codigoPaquete,
        k.consignatario,
        k.origenDescripcion,
        k.destinoDescripcion,
        k.usuarioOperador,
        k.motivo,
        k.tipoMovimiento
      ]);
      const matchesType = kardexTypeFilter === 'ALL' || k.tipoMovimiento === kardexTypeFilter;
      return matchesSearch && matchesType;
    });
  }, [kardexList, kardexSearch, kardexTypeFilter]);

  // Agrupación dinámica de posiciones de estantería por anaquel
  const shelfGroups = useMemo(() => {
    const groups: { [key: string]: EstanteriaPosicion[] } = {};

    const effectivePosiciones =
      posicionesList.length > 0
        ? posicionesList
        : [
            { id: '1', almacenId: 'LIN', codigoEstante: 'A1', nivelPiso: 'P1', codigoPosicion: 'A1-P1', zonaTipo: 'ALMACENAJE' },
            { id: '2', almacenId: 'LIN', codigoEstante: 'A1', nivelPiso: 'P2', codigoPosicion: 'A1-P2', zonaTipo: 'ALMACENAJE' },
            { id: '3', almacenId: 'LIN', codigoEstante: 'A1', nivelPiso: 'P3', codigoPosicion: 'A1-P3', zonaTipo: 'ALMACENAJE' },
            { id: '4', almacenId: 'LIN', codigoEstante: 'A1', nivelPiso: 'P4', codigoPosicion: 'A1-P4', zonaTipo: 'ALMACENAJE' },
            { id: '5', almacenId: 'LIN', codigoEstante: 'A2', nivelPiso: 'P1', codigoPosicion: 'A2-P1', zonaTipo: 'ALMACENAJE' },
            { id: '6', almacenId: 'LIN', codigoEstante: 'A2', nivelPiso: 'P2', codigoPosicion: 'A2-P2', zonaTipo: 'ALMACENAJE' },
            { id: '7', almacenId: 'LIN', codigoEstante: 'A2', nivelPiso: 'P3', codigoPosicion: 'A2-P3', zonaTipo: 'ALMACENAJE' },
            { id: '8', almacenId: 'LIN', codigoEstante: 'A2', nivelPiso: 'P4', codigoPosicion: 'A2-P4', zonaTipo: 'ALMACENAJE' },
            { id: '9', almacenId: 'LIN', codigoEstante: 'OFI', nivelPiso: 'N/A', codigoPosicion: 'OFI', zonaTipo: 'RECEPCION', descripcion: 'Oficina (OFI)' },
            { id: '10', almacenId: 'LIN', codigoEstante: 'DSP-Z1', nivelPiso: 'N/A', codigoPosicion: 'DSP-Z1', zonaTipo: 'DESPACHO', descripcion: 'Despacho Zona 1' },
            { id: '11', almacenId: 'LIN', codigoEstante: 'DSP-Z2', nivelPiso: 'N/A', codigoPosicion: 'DSP-Z2', zonaTipo: 'DESPACHO', descripcion: 'Despacho Zona 2' },
            { id: '12', almacenId: 'LIN', codigoEstante: 'PAS-Z1', nivelPiso: 'N/A', codigoPosicion: 'PAS-Z1', zonaTipo: 'PASADIZO', descripcion: 'Pasadizo Zona 1' },
            { id: '13', almacenId: 'LIN', codigoEstante: 'PAS-Z2', nivelPiso: 'N/A', codigoPosicion: 'PAS-Z2', zonaTipo: 'PASADIZO', descripcion: 'Pasadizo Zona 2' }
          ];

    effectivePosiciones.forEach(pos => {
      if (!groups[pos.codigoEstante]) {
        groups[pos.codigoEstante] = [];
      }
      groups[pos.codigoEstante].push(pos);
    });

    return groups;
  }, [posicionesList]);

  // Selección múltiple
  const handleSelectAll = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.checked) {
      setSelectedIds(filteredPaquetes.map(p => p.id));
    } else {
      setSelectedIds([]);
    }
  };

  const handleToggleSelect = (id: string) => {
    setSelectedIds(prev => (prev.includes(id) ? prev.filter(item => item !== id) : [...prev, id]));
  };

  // Abrir Modal de Traslado
  const openTransferModal = (singlePkg?: Paquete) => {
    setTransferError(null);
    if (singlePkg) {
      setSelectedPackageForAction(singlePkg);
      setSelectedIds([singlePkg.id]);
      const catalog = buildWarehouseLocationCatalog(posicionesList);
      const parsedLoc = parseWarehouseLocation(
        singlePkg.posicionEstante || (singlePkg.anaquel && singlePkg.piso ? `${singlePkg.anaquel}-${singlePkg.piso}` : singlePkg.anaquel || 'A1-P1'),
        catalog
      );
      const initialAnaquel = parsedLoc.anaquel || 'A1';
      const isLevelLessInit = parsedLoc.isLevelLess;

      setTransferData(prev => ({
        ...prev,
        targetUbicacion: singlePkg.ubicacionActual,
        targetAnaquel: initialAnaquel,
        targetPiso: isLevelLessInit ? '' : (singlePkg.piso || parsedLoc.piso || 'P1')
      }));
    } else {
      setSelectedPackageForAction(null);
    }
    setIsTransferModalOpen(true);
  };

  // Sincroniza en memoria los registros frescos recibidos tras un conflicto optimista
  const applyConflictFreshPackages = (conflicts: PackageConflictDetails[]) => {
    const deletedIds: string[] = [];
    const freshList: Paquete[] = [];
    for (const conflict of conflicts) {
      if (conflict.deleted) {
        deletedIds.push(conflict.packageId);
      } else if (conflict.freshPackage) {
        freshList.push(conflict.freshPackage);
      }
    }
    if (deletedIds.length > 0) {
      applyBatchDeletePackages(deletedIds);
      const delSet = new Set(deletedIds);
      setServerPaquetes((prev) => prev.filter((p) => !delSet.has(p.id)));
    }
    if (freshList.length > 0) {
      applyBatchUpdatePackages(freshList);
      const freshById = new Map(freshList.map((f) => [f.id, f]));
      setServerPaquetes((prev) => prev.map((p) => freshById.get(p.id) ?? p));
    }
  };

  // Ejecutar Traslado (con bloqueo anti-doble-clic, actualización en 1 solo render y resincronización limpia)
  const handleExecuteTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isTransferringRef.current) return;

    const idsToMove = selectedPackageForAction ? [selectedPackageForAction.id] : selectedIds;
    if (idsToMove.length === 0) return;

    isTransferringRef.current = true;
    setIsTransferring(true);
    setTransferError(null);

    try {
      // Combinar paquetes en memoria + resultados server-side para no perder ningún bulto seleccionado
      const combinedById = new Map<string, Paquete>();
      for (const p of paquetes) combinedById.set(p.id, p);
      for (const p of serverPaquetes) combinedById.set(p.id, p);
      if (selectedPackageForAction) {
        combinedById.set(selectedPackageForAction.id, selectedPackageForAction);
      }
      const combinedList = Array.from(combinedById.values());

      const expectedPackages = idsToMove
        .map((id) => combinedById.get(id))
        .filter((p): p is Paquete => Boolean(p));

      const freshness = await inventoryService.verifyPackagesFreshness(expectedPackages);
      if (!freshness.ok) {
        applyConflictFreshPackages(freshness.conflicts);
        soundEffects.playNotFound();
        setIsTransferModalOpen(false);
        setSelectedPackageForAction(null);
        await alertDialog({
          title: '⚠️ Conflicto de Edición — Traslado Cancelado',
          message: formatConflictDialogMessage(freshness.conflicts),
          confirmText: 'Entendido',
          variant: 'warning',
        });
        return;
      }

      const { updatedPackages, kardexWarning } = await inventoryService.executeTransfer(
        idsToMove,
        transferData,
        combinedList,
        posicionesList
      );

      // 1 solo render en estado global (evita congelamiento al mover 50-100+ bultos)
      applyBatchUpdatePackages(updatedPackages);

      const updatedById = new Map(updatedPackages.map((u) => [u.id, u]));
      const activeCatalog = buildWarehouseLocationCatalog(posicionesList);
      setServerPaquetes((prev) =>
        prev
          .map((p) => updatedById.get(p.id) ?? p)
          .filter((p) => {
            // Si el usuario tiene filtro de ubicación o estado activo, sacar de inmediato los bultos que salieron del filtro
            if (!updatedById.has(p.id)) return true;
            if (shelfFilter.length > 0 && !matchesShelfFilter(p, shelfFilter, activeCatalog)) {
              return false;
            }
            if (locationFilter !== 'ALL' && p.ubicacionActual !== locationFilter) {
              return false;
            }
            if (statusAmexFilter === 'en_almacen' && p.estadoAmex === 'entregado') {
              return false;
            }
            return true;
          })
      );

      const targetPos = updatedPackages[0]?.posicionEstante || transferData.targetAnaquel;
      const movedCount = updatedPackages.length || idsToMove.length;
      soundEffects.playSuccess();

      if (kardexWarning) {
        toast.warning(
          'Reubicación completada con aviso',
          `Se trasladaron ${movedCount} bulto(s) a ${targetPos}. ${kardexWarning}`
        );
      } else {
        toast.success(
          'Reubicación completada',
          `Se trasladó ${movedCount} bulto(s) a la ubicación ${targetPos}`
        );
      }

      setIsTransferModalOpen(false);
      setSelectedIds([]);
      setSelectedPackageForAction(null);
      // Refrescar silenciosamente contadores de servidor y totales de ubicación
      void fetchServerPaquetes();
    } catch (err) {
      const msg =
        err instanceof Error && err.message
          ? err.message
          : 'No se pudo completar la reubicación en base de datos.';
      console.warn('Error executing transfer:', err);
      setTransferError(msg);
      toast.error('Error al trasladar', msg);
    } finally {
      isTransferringRef.current = false;
      setIsTransferring(false);
    }
  };

  // Abrir Modal de Edición de Paquete
  const openEditModal = (pkg: Paquete) => {
    setSelectedPackageForAction(pkg);
    setEditFormData({ ...pkg });
    setIsEditModalOpen(true);
  };

  // Guardar Edición de Paquete
  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPackageForAction) return;

    // Bloqueo optimista: verificar en BD fresca si otro usuario modificó este WR mientras el modal estaba abierto
    const freshness = await inventoryService.verifyPackagesFreshness([selectedPackageForAction]);
    if (!freshness.ok) {
      applyConflictFreshPackages(freshness.conflicts);
      soundEffects.playNotFound();
      const firstConflict = freshness.conflicts[0];
      if (firstConflict?.deleted) {
        setIsEditModalOpen(false);
        setSelectedPackageForAction(null);
      } else if (firstConflict?.freshPackage) {
        // Recargar el modal con los datos reales de BD para que el usuario decida de nuevo
        setSelectedPackageForAction(firstConflict.freshPackage);
        setEditFormData({ ...firstConflict.freshPackage });
      }
      await alertDialog({
        title: '⚠️ Conflicto de Edición — WR Modificado por Otro Usuario',
        message: formatConflictDialogMessage(freshness.conflicts),
        confirmText: 'Entendido',
        variant: 'warning',
      });
      return;
    }

    const rawPos =
      editFormData.posicionEstante || `${editFormData.anaquel || 'A1'}-${editFormData.piso || 'P1'}`;
    const parsed = parseWarehouseLocation(rawPos);
    const ana = parsed.anaquel;
    const pis = parsed.piso || '';
    const pos = parsed.posicionEstante;

    const targetStatusAmex = (
      editFormData.estadoAmex === 'recibido' || editFormData.estadoAmex === 'listo_recojo'
        ? 'en_almacen'
        : (editFormData.estadoAmex || selectedPackageForAction.estadoAmex || 'en_almacen')
    ) as TipoEstadoAmex;

    if (targetStatusAmex === 'entregado') {
      if (!editFormData.tipoEntrega) {
        toast.warning('Modalidad requerida', 'Selecciona una modalidad de entrega antes de guardar.');
        return;
      }
      if (editFormData.tipoEntrega === 'Agencia' && !editFormData.detalleEntrega?.trim()) {
        toast.warning('Agencia requerida', 'Selecciona o escribe la agencia de transporte antes de guardar.');
        return;
      }
    }

    // Protección anti-chancado: si el paquete ya estaba ENTREGADO y se intenta cambiar a otro estado
    if (selectedPackageForAction.estadoAmex === 'entregado' && targetStatusAmex !== 'entregado') {
      const statusLabel =
        targetStatusAmex === 'en_almacen'
          ? 'En Almacén'
          : targetStatusAmex === 'en_ruta'
          ? 'En Ruta'
          : targetStatusAmex;

      const confirmed = await confirmDialog({
        title: '⚠️ Confirmar Reversión de Entrega',
        message: `El paquete WR #${selectedPackageForAction.numeroReciboBodega} del cliente "${selectedPackageForAction.nombreConsignatario || 'Sin Nombre'}" ya fue marcado como ENTREGADO.\n\n¿Estás seguro de regresarlo al estado "${statusLabel}"? Esto reingresará el paquete al inventario activo.`,
        confirmText: 'Sí, Revertir Entrega',
        cancelText: 'Mantener como Entregado',
        variant: 'warning'
      });

      if (!confirmed) {
        return;
      }
    }

    const nowIso = new Date().toISOString();
    const updated: Paquete = {
      ...selectedPackageForAction,
      ...editFormData,
      anaquel: ana,
      piso: pis,
      posicionEstante: pos,
      pesoKg: Number(editFormData.pesoKg || 0),
      estadoAmex: targetStatusAmex,
      actualizadoEn: nowIso
    };

    const previousPkg = selectedPackageForAction;
    try {
      await inventoryService.updatePackage(updated);
      if (onUpdatePackage) {
        onUpdatePackage(updated);
      }
      setServerPaquetes(prev => prev.map(p => (p.id === updated.id ? updated : p)));
      setIsEditModalOpen(false);
      setSelectedPackageForAction(null);
      toast.success(`Paquete ${updated.numeroReciboBodega} actualizado.`);
    } catch (err) {
      console.error('Error updating package in Supabase:', err);
      if (previousPkg && onUpdatePackage) {
        onUpdatePackage(previousPkg);
      }
      if (previousPkg) {
        setServerPaquetes(prev => prev.map(p => (p.id === previousPkg.id ? previousPkg : p)));
      }
      toast.error('No se pudo guardar los cambios en el servidor. Intenta nuevamente.');
    }
  };

  // Eliminar paquete individual con advertencia explícita de papelera
  const handleDeletePackage = async (pkgId: string, wrCode: string) => {
    const confirmed = await confirmDialog({
      title: '⚠️ Confirmar Envío a Papelera',
      message: `¿Estás seguro de enviar el paquete ${wrCode} a la papelera (Soft Delete)? Dejará de mostrarse en la vista activa de Almacén Lince, pero sus datos se conservarán en auditoría.`,
      confirmText: 'Sí, enviar a papelera',
      cancelText: 'Cancelar y conservar',
      variant: 'danger',
      safeFocusCancel: true
    });
    if (!confirmed) return;
    try {
      await inventoryService.deletePackage(pkgId);
      if (onDeletePackage) {
        onDeletePackage(pkgId);
      }
      setServerPaquetes(prev => prev.filter(x => x.id !== pkgId));
      setServerTotal(prev => Math.max(0, prev - 1));
      setSelectedIds(prev => prev.filter(x => x !== pkgId));
      toast.success('Paquete en papelera', `El paquete ${wrCode} fue enviado a la papelera (Soft Delete).`);
    } catch (err) {
      console.error('Error eliminando paquete:', err);
      await alertDialog({
        title: 'Error de eliminación',
        message: 'No se pudo eliminar el paquete. Inténtalo de nuevo o contacta al administrador.',
        variant: 'danger'
      });
    }
  };

  // Cambio rápido de estado individual TIB
  const handleQuickStatusChange = async (pkg: Paquete, newStatus: TipoEstadoEntrega) => {
    try {
      await inventoryService.quickStatusChange(pkg, newStatus);
      const updated: Paquete = { ...pkg, estadoEntrega: newStatus, estadoTib: newStatus, actualizadoEn: new Date().toISOString() };
      if (onUpdatePackage) onUpdatePackage(updated);
      setServerPaquetes(prev => prev.map(p => (p.id === updated.id ? updated : p)));
    } catch (err) {
      console.error('Error actualizando estado TIB:', err);
    }
  };

  // Cambio rápido de estado operativo individual AMEX
  const handleQuickStatusAmexChange = async (pkg: Paquete, newStatusAmex: TipoEstadoAmex) => {
    try {
      const freshness = await inventoryService.verifyPackagesFreshness([pkg]);
      if (!freshness.ok) {
        applyConflictFreshPackages(freshness.conflicts);
        soundEffects.playNotFound();
        await alertDialog({
          title: '⚠️ Conflicto de Estado — WR Modificado por Otro Usuario',
          message: formatConflictDialogMessage(freshness.conflicts),
          confirmText: 'Entendido',
          variant: 'warning',
        });
        return;
      }

      await inventoryService.quickStatusAmexChange(pkg, newStatusAmex);
      const updated: Paquete = { ...pkg, estadoAmex: newStatusAmex, actualizadoEn: new Date().toISOString() };
      if (onUpdatePackage) onUpdatePackage(updated);
      setServerPaquetes(prev => prev.map(p => (p.id === updated.id ? updated : p)));
      soundEffects.playSuccess();
      const statusLabel =
        newStatusAmex === 'entregado'
          ? 'Entregado'
          : newStatusAmex === 'en_almacen' || newStatusAmex === 'recibido' || newStatusAmex === 'listo_recojo'
          ? 'En Almacén'
          : newStatusAmex === 'en_ruta'
          ? 'En Ruta'
          : newStatusAmex;
      toast.success('Estado actualizado', `Guía ${pkg.numeroReciboBodega} cambió a "${statusLabel}"`);
    } catch (err) {
      console.error('Error actualizando estado AMEX:', err);
      toast.error('Error', 'No se pudo actualizar el estado.');
    }
  };

  // Entrega con modalidad obligatoria (Presencial, Agencia, Domicilio, Motorizado)
  const handleQuickDeliver = async (
    pkg: Paquete,
    tipoEntrega: string,
    detalleEntrega?: string
  ) => {
    if (!tipoEntrega) return;
    if (tipoEntrega === 'Agencia' && !detalleEntrega?.trim()) return;

    // Bloqueo optimista previo a la entrega: evita entregas duplicadas o sobre WRs ya modificados
    const freshness = await inventoryService.verifyPackagesFreshness([pkg]);
    if (!freshness.ok) {
      applyConflictFreshPackages(freshness.conflicts);
      soundEffects.playNotFound();
      await alertDialog({
        title: '⚠️ Conflicto de Entrega — WR Modificado por Otro Usuario',
        message: formatConflictDialogMessage(freshness.conflicts),
        confirmText: 'Entendido',
        variant: 'warning',
      });
      return;
    }
    // 1. Marcar como procesando y guardar temporalmente en entrega reciente
    setDeliveringIds(prev => [...prev, pkg.id]);
    setRecentlyDeliveredIds(prev => [...prev, pkg.id]);

    // 2. Feedback optimista inmediato en memoria (0ms)
    const nowIso = new Date().toISOString();
    const optimisticUpdated: Paquete = {
      ...pkg,
      estadoAmex: 'entregado',
      estadoTib: 'Entregado',
      estadoEntrega: 'Entregado',
      ubicacionActual: 'Entregado',
      tipoEntrega: tipoEntrega as TipoModalidadEntrega,
      detalleEntrega: detalleEntrega || undefined,
      actualizadoEn: nowIso
    };

    if (onUpdatePackage) {
      onUpdatePackage(optimisticUpdated);
    }
    setServerPaquetes(prev => prev.map(p => (p.id === pkg.id ? optimisticUpdated : p)));

    // 3. Audio de éxito corporativo y Toast instantáneo
    soundEffects.playSuccess();
    const detalleToast = tipoEntrega === 'Agencia' ? `Agencia (${detalleEntrega})` : tipoEntrega;
    toast.success('Entrega Registrada', `Guía ${pkg.numeroReciboBodega} • Modalidad: ${detalleToast}`);

    try {
      const updated = await inventoryService.quickDeliver(pkg, tipoEntrega, detalleEntrega);
      if (onUpdatePackage) {
        onUpdatePackage(updated);
      }
      setServerPaquetes(prev => prev.map(p => (p.id === updated.id ? updated : p)));
    } catch (err) {
      console.error('Error al entregar paquete:', err);
      // Revertir optimismo
      if (onUpdatePackage) {
        onUpdatePackage(pkg);
      }
      setServerPaquetes(prev => prev.map(p => (p.id === pkg.id ? pkg : p)));
      setRecentlyDeliveredIds(prev => prev.filter(id => id !== pkg.id));
      soundEffects.playNotFound();
      toast.error('Error de entrega', 'No se pudo guardar la entrega en el servidor.');
    } finally {
      setDeliveringIds(prev => prev.filter(id => id !== pkg.id));
      setTimeout(() => {
        setRecentlyDeliveredIds(prev => prev.filter(id => id !== pkg.id));
      }, 2500);
    }
  };

  // Pre-asignar o actualizar modalidad de entrega
  const handleUpdateDeliveryMethod = async (pkgId: string, tipoEntrega: string, detalleEntrega?: string) => {
    try {
      await inventoryService.updateDeliveryMethod(pkgId, tipoEntrega, detalleEntrega);
      setServerPaquetes(prev => prev.map(p => p.id === pkgId ? { ...p, tipoEntrega: tipoEntrega as TipoModalidadEntrega, detalleEntrega } : p));
      if (onUpdatePackage) {
        const found = paquetes.find(p => p.id === pkgId) || serverPaquetes.find(p => p.id === pkgId);
        if (found) {
          onUpdatePackage({ ...found, tipoEntrega: tipoEntrega as TipoModalidadEntrega, detalleEntrega });
        }
      }
      toast.success('Modalidad Actualizada', `Tipo de entrega guardado: ${tipoEntrega}`);
    } catch (err) {
      console.error('Error actualizando modalidad:', err);
      toast.error('Error', 'No se pudo actualizar la modalidad de entrega.');
    }
  };

  // Aplicar cambio de estado masivo directo (usado por modal de WRs)
  const handleBulkStatusChangeDirect = async (
    matchedIds: string[],
    targetStatusAmex: TipoEstadoAmex,
    targetStatusTib?: TipoEstadoEntrega,
    skipDelivered: boolean = true,
    tipoEntrega?: string,
    detalleEntrega?: string
  ) => {
    if (matchedIds.length === 0) return;
    try {
      if (targetStatusAmex === 'entregado') {
        setRecentlyDeliveredIds(prev => Array.from(new Set([...prev, ...matchedIds])));
      }
      const { updatedList, skippedList } = await inventoryService.batchStatusChange(
        matchedIds,
        paquetes,
        targetStatusAmex,
        targetStatusTib,
        skipDelivered,
        tipoEntrega,
        detalleEntrega
      );
      applyBatchUpdatePackages(updatedList);
      const updatedMap = new Map(updatedList.map(u => [u.id, u]));
      setServerPaquetes(prev =>
        prev.map(p => updatedMap.get(p.id) ?? p)
      );
      void fetchServerPaquetes();
      soundEffects.playSuccess();
      const statusLabel =
        targetStatusAmex === 'entregado'
          ? 'Entregado'
          : targetStatusAmex === 'en_almacen'
          ? 'En Almacén'
          : targetStatusAmex === 'en_ruta'
          ? 'En Ruta'
          : targetStatusAmex;

      const tipoLabel = tipoEntrega ? ` (${tipoEntrega}${detalleEntrega ? `: ${detalleEntrega}` : ''})` : '';

      if (skippedList.length > 0) {
        if (updatedList.length === 0) {
          toast.warning(
            'Operación protegida',
            `Los ${skippedList.length} paquetes ya figuran como ENTREGADOS y fueron protegidos.`
          );
        } else {
          toast.success(
            'Actualización parcial',
            `Se cambiaron a "${statusLabel}" ${updatedList.length} paquetes${tipoLabel}. Se protegieron ${skippedList.length} ya entregados.`
          );
        }
      } else {
        toast.success(
          'Actualización masiva completada',
          `Se cambiaron a "${statusLabel}" ${updatedList.length} paquetes con éxito${tipoLabel}.`
        );
      }

      if (targetStatusAmex === 'entregado') {
        setTimeout(() => {
          setRecentlyDeliveredIds(prev => prev.filter(id => !matchedIds.includes(id)));
        }, 2500);
      }
    } catch (err) {
      console.error('Error en cambio masivo de estado:', err);
      if (targetStatusAmex === 'entregado') {
        setRecentlyDeliveredIds(prev => prev.filter(id => !matchedIds.includes(id)));
      }
      toast.error('Error masivo', 'No se pudieron actualizar los paquetes.');
      throw err;
    }
  };

  // Cambio de estado masivo en lote (por selección en tabla)
  const handleBatchStatusChange = async (
    skipDelivered = true,
    tipoEntrega?: string,
    detalleEntrega?: string
  ) => {
    if (selectedIds.length === 0 || !batchTargetStatusAmex) return;
    if (batchTargetStatusAmex === 'entregado') {
      if (!tipoEntrega) return;
      if (tipoEntrega === 'Agencia' && !detalleEntrega?.trim()) return;
    }
    const currentSelected = [...selectedIds];
    try {
      if (batchTargetStatusAmex === 'entregado') {
        setRecentlyDeliveredIds(prev => Array.from(new Set([...prev, ...currentSelected])));
      }
      const { updatedList, skippedList } = await inventoryService.batchStatusChange(
        selectedIds,
        paquetes,
        batchTargetStatusAmex,
        undefined,
        skipDelivered,
        tipoEntrega,
        detalleEntrega
      );
      applyBatchUpdatePackages(updatedList);
      const updatedMap = new Map(updatedList.map(u => [u.id, u]));
      setServerPaquetes(prev =>
        prev.map(p => updatedMap.get(p.id) ?? p)
      );
      void fetchServerPaquetes();
      setSelectedIds([]);
      soundEffects.playSuccess();
      const statusLabel =
        batchTargetStatusAmex === 'entregado'
          ? 'Entregado'
          : batchTargetStatusAmex === 'en_almacen'
          ? 'En Almacén'
          : batchTargetStatusAmex === 'en_ruta'
          ? 'En Ruta'
          : batchTargetStatusAmex;

      if (skippedList.length > 0) {
        if (updatedList.length === 0) {
          toast.warning(
            'Operación protegida',
            `Los ${skippedList.length} paquetes ya figuran como ENTREGADOS y fueron protegidos.`
          );
        } else {
          toast.success(
            'Actualización parcial',
            `Se cambiaron a "${statusLabel}" ${updatedList.length} paquetes. Se protegieron ${skippedList.length} ya entregados.`
          );
        }
      } else {
        toast.success(
          'Actualización masiva completada',
          `Se cambiaron a "${statusLabel}" ${updatedList.length} paquetes con éxito.`
        );
      }

      if (batchTargetStatusAmex === 'entregado') {
        setTimeout(() => {
          setRecentlyDeliveredIds(prev => prev.filter(id => !currentSelected.includes(id)));
        }, 2500);
      }
    } catch (err) {
      console.error('Error actualizando estado en lote:', err);
      if (batchTargetStatusAmex === 'entregado') {
        setRecentlyDeliveredIds(prev => prev.filter(id => !currentSelected.includes(id)));
      }
      toast.error('Error masivo', 'Error al actualizar paquetes en lote.');
      throw err;
    }
  };

  // Eliminación masiva en lote con máxima seguridad y confirmación estricta
  const handleBatchDelete = async () => {
    if (selectedIds.length === 0) return;
    const count = selectedIds.length;

    // Si son 3 o más paquetes (ej: toda una página o un bloque), exigir confirmación escrita estricta
    if (count >= 3) {
      const palabraClave = 'ELIMINAR';
      const input = await promptDialog({
        title: `🚨 ADVERTENCIA CRÍTICA: Eliminación Masiva (${count} paquetes)`,
        message: `Estás a punto de enviar a la papelera (Soft Delete) ${count} paquetes seleccionados.\n\nEstos paquetes dejarán de mostrarse en la vista activa de Almacén Lince.\n\nPara confirmar que NO es un error accidental, escribe la palabra "${palabraClave}" (en mayúsculas) a continuación:`,
        placeholder: 'Escribe ELIMINAR',
        confirmText: `Confirmar eliminación de ${count} paquetes`,
        cancelText: 'Cancelar y conservar paquetes',
        variant: 'danger'
      });

      if (!input || input.trim().toUpperCase() !== palabraClave) {
        if (input !== null) {
          await alertDialog({
            title: 'Operación cancelada',
            message: `No escribiste la palabra "${palabraClave}". La eliminación masiva ha sido cancelada por seguridad y ningún paquete fue modificado.`,
            variant: 'info'
          });
        }
        return;
      }
    } else {
      // Para 1 o 2 paquetes, diálogo de confirmación con enfoque seguro en Cancelar
      const confirmed = await confirmDialog({
        title: `⚠️ Confirmar Eliminación en Lote (${count} ${count === 1 ? 'paquete' : 'paquetes'})`,
        message: `¿Estás seguro de enviar los ${count} paquetes seleccionados a la papelera (Soft Delete)? Dejarán de mostrarse en la vista activa de Almacén Lince.`,
        confirmText: 'Sí, enviar a papelera',
        cancelText: 'Cancelar y conservar',
        variant: 'danger',
        safeFocusCancel: true
      });
      if (!confirmed) return;
    }

    try {
      await inventoryService.batchDelete(selectedIds);
      const deletedSet = new Set(selectedIds);
      applyBatchDeletePackages(selectedIds);
      setServerPaquetes(prev => prev.filter(p => !deletedSet.has(p.id)));
      setServerTotal(prev => Math.max(0, prev - selectedIds.length));
      setSelectedIds([]);
      toast.success('Eliminación masiva exitosa', `Se enviaron ${count} paquetes a la papelera (Soft Delete).`);
      void fetchServerPaquetes();
    } catch (err) {
      console.error('Error eliminando en lote:', err);
      toast.error('Error masivo', 'Error al procesar la eliminación en lote.');
    }
  };

  // Exportar Existencias a Excel
  const handleExportExcel = () => {
    exportPaquetesToExcel(paginatedPaquetes.length > 0 ? paginatedPaquetes : paquetes, 'Inventario_AMEX_Lince');
  };

  // Exportar Bitácora de Movimientos y Custodia a Excel
  const handleExportKardexExcel = () => {
    exportKardexToExcel(filteredKardex, 'Bitacora_Movimientos_Custodia_AMEX');
  };

  return {
    // Sub-pestañas
    activeSubTab,
    setActiveSubTab,

    // Filtros & Búsqueda
    searchTerm,
    setSearchTerm,
    locationFilter,
    setLocationFilter,
    shelfFilter,
    setShelfFilter,
    floorFilter,
    setFloorFilter,
    packageTypeFilter,
    setPackageTypeFilter,
    statusFilter,
    setStatusFilter,
    statusAmexFilter,
    setStatusAmexFilter,
    deliveryTypeFilter,
    setDeliveryTypeFilter,
    amexStatusCounts,
    otherStatusSearchMatches,
    dateFilter,
    setDateFilter,
    resetDateFilter,

    // Ordenamiento Registrado / Modificado
    sortField,
    sortDirection,
    handleToggleSort,

    // Paginación
    pageSize,
    setPageSize,
    currentPage,
    setCurrentPage,
    totalPages,
    filteredPaquetes,
    paginatedPaquetes,

    // Server-Side Search & Métricas Agregadas
    serverTotal: effectiveTotal,
    serverExistenciasActivas,
    serverPesoTotalKg,
    isLoadingServer,
    fetchServerPaquetes,

    // Kardex
    kardexList,
    filteredKardex,
    kardexSearch,
    setKardexSearch,
    kardexTypeFilter,
    setKardexTypeFilter,
    isLoadingKardex,
    fetchData,

    // Estanterías & Posiciones
    posicionesList,
    sedesList,
    shelfGroups,
    shelfPackageCounts,

    // Filtros Mapa Anaqueles
    shelfSearchTerm,
    setShelfSearchTerm,
    shelfZoneFilter,
    setShelfZoneFilter,
    shelfOccupancyFilter,
    setShelfOccupancyFilter,

    // Selección múltiple
    selectedIds,
    setSelectedIds,
    handleSelectAll,
    handleToggleSelect,

    // Modales & Formularios
    isTransferModalOpen,
    setIsTransferModalOpen,
    isTransferring,
    transferError,
    openTransferModal,
    transferData,
    setTransferData,
    handleExecuteTransfer,

    isEditModalOpen,
    setIsEditModalOpen,
    openEditModal,
    editFormData,
    setEditFormData,
    handleSaveEdit,

    isBatchStatusModalOpen,
    setIsBatchStatusModalOpen,
    isBulkWrModalOpen,
    setIsBulkWrModalOpen,
    batchTargetStatus,
    setBatchTargetStatus,
    batchTargetStatusAmex,
    setBatchTargetStatusAmex,
    handleBatchStatusChange,
    handleBulkStatusChangeDirect,
    handleBatchDelete,

    isNewPositionModalOpen: locationManager.isNewPositionModalOpen,
    setIsNewPositionModalOpen: locationManager.setIsNewPositionModalOpen,
    newPositionMode: locationManager.newPositionMode,
    setNewPositionMode: locationManager.setNewPositionMode,
    batchShelfData: locationManager.batchShelfData,
    setBatchShelfData: locationManager.setBatchShelfData,
    directZoneData: locationManager.directZoneData,
    setDirectZoneData: locationManager.setDirectZoneData,
    handleCreateBatchShelf: locationManager.handleCreateBatchShelf,
    handleCreateDirectZone: locationManager.handleCreateDirectZone,
    handleAddFloorToShelf: locationManager.handleAddFloorToShelf,
    isSubmittingLocation: locationManager.isSubmitting,
    locationFormError: locationManager.formError,
    clearLocationFormError: locationManager.clearFormError,

    editingPosition: locationManager.editingPosition,
    setEditingPosition: locationManager.setEditingPosition,
    handleUpdatePosition: locationManager.handleUpdatePosition,
    handleDeletePosition: locationManager.handleDeletePosition,

    isGestorModalOpen,
    setIsGestorModalOpen,
    isMatrizModalOpen,
    setIsMatrizModalOpen,
    isKardexModalOpen,
    setIsKardexModalOpen,

    selectedThermalPkg,
    setSelectedThermalPkg,
    selectedPackageForAction,

    // Estados de transición fluida
    deliveringIds,
    recentlyDeliveredIds,

    // Acciones de paquetes
    handleDeletePackage,
    handleQuickDeliver,
    handleUpdateDeliveryMethod,
    handleQuickStatusChange,
    handleQuickStatusAmexChange,
    handleExportExcel,
    handleExportKardexExcel
  };
}
