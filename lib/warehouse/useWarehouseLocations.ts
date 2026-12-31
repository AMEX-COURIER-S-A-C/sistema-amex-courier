'use client';

import { useState, useEffect, useMemo, useCallback } from 'react';
import { EstanteriaPosicion } from '@/types';
import { supabase } from '@/lib/supabase/client';
import {
  buildWarehouseLocationCatalog,
  formatWarehouseLocationLabel,
  isLevelLessPisoValue,
  resolveLocationWithCatalog,
  sanitizeLocationCode,
  type ResolvedWarehouseLocation,
  type WarehouseLocationCatalog,
  type WarehouseLocationCatalogEntry,
} from '@/lib/validations/locations';
import { subscribeModuleResync } from '@/lib/sync/dataSyncBus';

export interface WarehouseRackGroup {
  shelfCode: string;
  floors: string[];
  zonaTipo: string;
  descripcion: string;
  positions: EstanteriaPosicion[];
}

const WAREHOUSE_CATALOG_UPDATED_EVENT = 'amex:warehouse-locations-updated';

let sharedPositionsCache: EstanteriaPosicion[] | null = null;
let inflightPromise: Promise<EstanteriaPosicion[]> | null = null;

function mapPositionRow(row: Record<string, unknown>): EstanteriaPosicion {
  return {
    id: String(row.id),
    almacenId: String(row.almacen_id || ''),
    codigoEstante: String(row.codigo_estante || '').toUpperCase(),
    nivelPiso: String(row.nivel_piso || 'N/A').toUpperCase(),
    codigoPosicion: String(row.codigo_posicion || '').toUpperCase(),
    zonaTipo: String(row.zona_tipo || 'ALMACENAJE').toUpperCase(),
    descripcion: String(row.descripcion || ''),
    creadoEn: String(row.creado_en || ''),
  };
}

async function fetchWarehousePositionsFromDb(force = false): Promise<EstanteriaPosicion[]> {
  if (!force && sharedPositionsCache) {
    return sharedPositionsCache;
  }
  if (!force && inflightPromise) {
    return inflightPromise;
  }

  inflightPromise = (async () => {
    const { data, error } = await supabase
      .from('estanterias_posiciones')
      .select('*')
      .is('eliminado_en', null)
      .order('codigo_posicion', { ascending: true });

    if (error) {
      console.warn('[useWarehouseLocations] Error cargando estanterias_posiciones:', error);
      return sharedPositionsCache || [];
    }

    const mapped = (data || []).map((row) => mapPositionRow(row as Record<string, unknown>));
    sharedPositionsCache = mapped;
    return mapped;
  })();

  try {
    return await inflightPromise;
  } finally {
    inflightPromise = null;
  }
}

/**
 * Notifica a todos los módulos montados que el catálogo de ubicaciones cambió
 * (tras crear, renombrar o eliminar en Configuración) para actualizar sin recargar página.
 */
export function notifyWarehouseLocationsChanged(): void {
  sharedPositionsCache = null;
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(WAREHOUSE_CATALOG_UPDATED_EVENT));
  }
}

export function useWarehouseLocations(initialPositions?: EstanteriaPosicion[]) {
  const [positions, setPositions] = useState<EstanteriaPosicion[]>(
    () => initialPositions ?? sharedPositionsCache ?? []
  );
  const [isLoading, setIsLoading] = useState<boolean>(
    () => !initialPositions && !sharedPositionsCache
  );

  const refresh = useCallback(async (force = true) => {
    setIsLoading(true);
    try {
      const next = await fetchWarehousePositionsFromDb(force);
      setPositions(next);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (initialPositions && initialPositions.length > 0) {
      sharedPositionsCache = initialPositions;
      return;
    }

    let cancelled = false;
    fetchWarehousePositionsFromDb(false).then((next) => {
      if (!cancelled) {
        setPositions(next);
        setIsLoading(false);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [initialPositions]);

  useEffect(() => {
    let realtimeTimer: ReturnType<typeof setTimeout> | null = null;
    const scheduleRefresh = () => {
      if (realtimeTimer) clearTimeout(realtimeTimer);
      realtimeTimer = setTimeout(() => {
        sharedPositionsCache = null;
        void fetchWarehousePositionsFromDb(true).then(setPositions);
      }, 300);
    };

    const handleLocalUpdate = () => {
      scheduleRefresh();
    };

    if (typeof window !== 'undefined') {
      window.addEventListener(WAREHOUSE_CATALOG_UPDATED_EVENT, handleLocalUpdate);
    }

    const channel = supabase
      .channel(`warehouse_locations_${Math.random().toString(36).slice(2, 8)}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'estanterias_posiciones' },
        () => {
          scheduleRefresh();
        }
      )
      .subscribe();

    const unsubResync = subscribeModuleResync(() => {
      scheduleRefresh();
    });

    return () => {
      if (realtimeTimer) clearTimeout(realtimeTimer);
      if (typeof window !== 'undefined') {
        window.removeEventListener(WAREHOUSE_CATALOG_UPDATED_EVENT, handleLocalUpdate);
      }
      supabase.removeChannel(channel);
      unsubResync();
    };
  }, []);

  const catalog: WarehouseLocationCatalog = useMemo(
    () => buildWarehouseLocationCatalog(positions),
    [positions]
  );

  const { directZones, rackGroups, shelfGroups } = useMemo(() => {
    const zones: WarehouseLocationCatalogEntry[] = [];
    const racksMap = new Map<string, EstanteriaPosicion[]>();
    const allGroups: Record<string, EstanteriaPosicion[]> = {};

    for (const pos of positions) {
      const shelfKey = sanitizeLocationCode(pos.codigoEstante || pos.codigoPosicion);
      if (!shelfKey) continue;

      if (!allGroups[shelfKey]) allGroups[shelfKey] = [];
      allGroups[shelfKey].push(pos);

      if (isLevelLessPisoValue(pos.nivelPiso)) {
        const entry = catalog.get(sanitizeLocationCode(pos.codigoPosicion));
        if (entry) zones.push(entry);
      } else {
        const list = racksMap.get(shelfKey) || [];
        list.push(pos);
        racksMap.set(shelfKey, list);
      }
    }

    const racks: WarehouseRackGroup[] = Array.from(racksMap.entries())
      .sort(([a], [b]) => a.localeCompare(b, 'es', { numeric: true, sensitivity: 'base' }))
      .map(([shelfCode, posList]) => {
        const sortedPositions = [...posList].sort((a, b) =>
          a.nivelPiso.localeCompare(b.nivelPiso, 'es', { numeric: true, sensitivity: 'base' })
        );
        const floors = Array.from(
          new Set(sortedPositions.map((p) => p.nivelPiso).filter((f) => !isLevelLessPisoValue(f)))
        );
        return {
          shelfCode,
          floors,
          zonaTipo: sortedPositions[0]?.zonaTipo || 'ALMACENAJE',
          descripcion: sortedPositions[0]?.descripcion || '',
          positions: sortedPositions,
        };
      });

    zones.sort((a, b) =>
      a.codigoPosicion.localeCompare(b.codigoPosicion, 'es', { numeric: true, sensitivity: 'base' })
    );

    return {
      directZones: zones,
      rackGroups: racks,
      shelfGroups: allGroups,
    };
  }, [positions, catalog]);

  const isLevelLess = useCallback(
    (code: string | null | undefined): boolean => {
      if (!code) return false;
      const norm = sanitizeLocationCode(code);
      const entry = catalog.get(norm);
      if (entry) return entry.isLevelLess;
      // Si es código de anaquel con pisos en rackGroups, tiene niveles
      if (rackGroups.some((r) => r.shelfCode === norm)) return false;
      return directZones.some((z) => z.codigoPosicion === norm);
    },
    [catalog, rackGroups, directZones]
  );

  const formatLocationLabel = useCallback(
    (code: string): string => formatWarehouseLocationLabel(code, catalog, positions),
    [catalog, positions]
  );

  const validateLocation = useCallback(
    (code: string | null | undefined): ResolvedWarehouseLocation =>
      resolveLocationWithCatalog(code, catalog),
    [catalog]
  );

  return {
    positions,
    catalog,
    directZones,
    rackGroups,
    shelfGroups,
    isLoading,
    refresh,
    isLevelLess,
    formatLocationLabel,
    validateLocation,
  };
}
