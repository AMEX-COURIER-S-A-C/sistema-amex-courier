'use client';

import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { supabase } from '@/lib/supabase/client';
import {
  ActualizarRutaInput,
  CrearParadaInput,
  CrearRutaInput,
  DespachoRuta,
  DespachoRutaConParadas,
  EstadoParada,
  MetodoCobroParada
} from '@/types/despacho';
import {
  ActualizarEstadoParadaOptions,
  despachoService
} from '../services/despacho.service';
import { subscribeModuleResync } from '@/lib/sync/dataSyncBus';
import { calcularResumenCobros } from '../utils/despachoHelpers';

export type ViewModeDespacho = 'tablero' | 'detalle' | 'chofer';

function clearRutaQueryParamsFromUrl() {
  if (typeof window === 'undefined') return;
  try {
    const url = new URL(window.location.href);
    if (url.searchParams.has('rutaId') || url.searchParams.has('modo')) {
      url.searchParams.delete('rutaId');
      url.searchParams.delete('modo');
      const qs = url.searchParams.toString();
      const nextUrl = `${url.pathname}${qs ? `?${qs}` : ''}${url.hash}`;
      window.history.replaceState(null, '', nextUrl);
    }
  } catch {
    // Ignorar en entornos sin history API
  }
}

export function useDespachoRutas() {
  const [rutas, setRutas] = useState<DespachoRuta[]>([]);
  const [selectedRuta, setSelectedRuta] = useState<DespachoRutaConParadas | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [viewMode, setViewMode] = useState<ViewModeDespacho>('tablero');
  const [filtroFecha, setFiltroFecha] = useState<string>('');
  const [busqueda, setBusqueda] = useState<string>('');
  const [openedFromUrl, setOpenedFromUrl] = useState<boolean>(false);

  const selectedRutaIdRef = useRef<string | null>(null);
  const filtroFechaRef = useRef<string>(filtroFecha);
  const hasHandledUrlQueryRef = useRef<boolean>(false);

  useEffect(() => {
    selectedRutaIdRef.current = selectedRuta?.id ?? null;
  }, [selectedRuta?.id]);

  useEffect(() => {
    filtroFechaRef.current = filtroFecha;
  }, [filtroFecha]);

  // 1. Cargar lista de rutas (con soporte de refresh silencioso sin parpadeo)
  const loadRutas = useCallback(async (fecha?: string, silent = false) => {
    if (!silent) setIsLoading(true);
    try {
      const data = await despachoService.getRutas(fecha || undefined);
      setRutas(data);
    } catch (err) {
      console.error('Error cargando rutas:', err);
    } finally {
      if (!silent) setIsLoading(false);
    }
  }, []);

  // Re-sincronización silenciosa tras recuperación de foco/red/Realtime
  useEffect(() => {
    return subscribeModuleResync(() => {
      void loadRutas(filtroFechaRef.current || undefined, true);
      if (selectedRutaIdRef.current) {
        void despachoService.getRutaById(selectedRutaIdRef.current).then(fresh => {
          if (fresh) setSelectedRuta(fresh);
        });
      }
    });
  }, [loadRutas]);

  // 2. Seleccionar y cargar ruta activa con paradas
  const selectRuta = useCallback(async (rutaId: string, targetMode: ViewModeDespacho = 'detalle') => {
    setIsLoading(true);
    try {
      const fullRuta = await despachoService.getRutaById(rutaId);
      if (fullRuta) {
        setSelectedRuta(fullRuta);
        setViewMode(targetMode);
      }
    } catch (err) {
      console.error('Error seleccionando ruta:', err);
    } finally {
      setIsLoading(false);
    }
  }, []);

  // Volver al tablero principal limpiando parámetros de URL para evitar re-apertura
  const goBackToTablero = useCallback(() => {
    clearRutaQueryParamsFromUrl();
    setOpenedFromUrl(false);
    setSelectedRuta(null);
    setViewMode('tablero');
  }, []);

  // 3. Crear y publicar nueva ruta
  const handleCrearRuta = useCallback(
    async (rutaInput: CrearRutaInput, paradasInput: CrearParadaInput[]) => {
      if (paradasInput.length === 0) {
        throw new Error('Debes agregar al menos una parada a la ruta.');
      }
      setIsSubmitting(true);
      try {
        const nuevaRuta = await despachoService.crearRutaConParadas(rutaInput, paradasInput);
        setRutas(prev => [nuevaRuta, ...prev]);
        setSelectedRuta(nuevaRuta);
        setViewMode('tablero');
        return nuevaRuta;
      } catch (err) {
        console.error('Error creando ruta:', err);
        throw err;
      } finally {
        setIsSubmitting(false);
      }
    },
    []
  );

  // 3b. Actualizar una ruta existente (edición desde PC)
  const handleActualizarRuta = useCallback(
    async (rutaId: string, rutaInput: ActualizarRutaInput, paradasInput: CrearParadaInput[]) => {
      if (paradasInput.length === 0) {
        throw new Error('La ruta debe tener al menos una parada.');
      }
      setIsSubmitting(true);
      try {
        const updated = await despachoService.actualizarRutaConParadas(rutaId, rutaInput, paradasInput);
        setSelectedRuta(prev => (prev?.id === rutaId ? updated : prev));
        setRutas(prev => prev.map(r => (r.id === rutaId ? updated : r)));
        return updated;
      } catch (err) {
        console.error('Error actualizando ruta:', err);
        throw err;
      } finally {
        setIsSubmitting(false);
      }
    },
    []
  );

  // 3c. Reordenar paradas de una ruta (PC)
  const handleReordenarParadas = useCallback(
    async (rutaId: string, orderedParadaIds: string[]) => {
      setSelectedRuta(prev => {
        if (!prev || prev.id !== rutaId) return prev;
        const map = new Map(prev.paradas.map(p => [p.id, p]));
        const nextParadas = orderedParadaIds
          .map((id, idx) => {
            const p = map.get(id);
            return p ? { ...p, orden: idx + 1 } : null;
          })
          .filter((p): p is NonNullable<typeof p> => Boolean(p));
        return { ...prev, paradas: nextParadas };
      });

      try {
        await despachoService.reordenarParadas(rutaId, orderedParadaIds);
      } catch (err) {
        console.error('Error reordenando paradas:', err);
        const fresh = await despachoService.getRutaById(rutaId);
        if (fresh) setSelectedRuta(fresh);
        throw err;
      }
    },
    []
  );

  // 4. Cambiar estado de una parada (Chofer o Operador), con reversión COMPLETADO -> EN_RUTA
  const handleActualizarEstadoParada = useCallback(
    async (
      paradaId: string,
      nuevoEstado: EstadoParada,
      motivoOrOptions?: string | ActualizarEstadoParadaOptions
    ) => {
      const opts: ActualizarEstadoParadaOptions =
        typeof motivoOrOptions === 'string'
          ? { motivo: motivoOrOptions }
          : (motivoOrOptions || {});

      const nowIso = new Date().toISOString();
      const rutaActualId = selectedRutaIdRef.current;

      setSelectedRuta(prev => {
        if (!prev) return prev;
        const updatedParadas = prev.paradas.map(p => {
          if (p.id !== paradaId) return p;
          const nextMotivo =
            nuevoEstado === 'NO_ENTREGADO' || nuevoEstado === 'REPROGRAMADO'
              ? (opts.motivo || null)
              : null;
          const nextMetodo =
            nuevoEstado === 'ENTREGADO' && opts.metodoCobro !== undefined
              ? opts.metodoCobro
              : nuevoEstado === 'PENDIENTE'
                ? null
                : p.metodoCobro ?? null;
          const nextCobradoEn =
            nuevoEstado === 'ENTREGADO' && opts.metodoCobro !== undefined
              ? (opts.metodoCobro ? nowIso : null)
              : nuevoEstado === 'PENDIENTE'
                ? null
                : p.cobradoEn ?? null;

          return {
            ...p,
            estado: nuevoEstado,
            motivoNoEntrega: nextMotivo,
            entregadoEn: nuevoEstado === 'ENTREGADO' ? nowIso : null,
            metodoCobro: nextMetodo,
            cobradoEn: nextCobradoEn
          };
        });

        const entregadas = updatedParadas.filter(p => p.estado === 'ENTREGADO').length;
        const problema = updatedParadas.filter(
          p => p.estado === 'NO_ENTREGADO' || p.estado === 'REPROGRAMADO'
        ).length;
        const enCamino = updatedParadas.filter(p => p.estado === 'EN_CAMINO').length;
        const resumenCobros = calcularResumenCobros(updatedParadas);
        const total = updatedParadas.length;

        const nextEstadoRuta =
          prev.estado === 'CANCELADO'
            ? 'CANCELADO'
            : total > 0 && entregadas === total
              ? 'COMPLETADO'
              : prev.estado === 'COMPLETADO' && entregadas < total
                ? 'EN_RUTA'
                : prev.estado;

        // Sincronizar también en la lista general
        setRutas(prevRutas =>
          prevRutas.map(r =>
            r.id === prev.id
              ? {
                  ...r,
                  totalParadas: total,
                  paradasEntregadas: entregadas,
                  paradasProblema: problema,
                  paradasEnCamino: enCamino,
                  resumenCobros,
                  estado: nextEstadoRuta
                }
              : r
          )
        );

        return {
          ...prev,
          paradas: updatedParadas,
          totalParadas: total,
          paradasEntregadas: entregadas,
          paradasProblema: problema,
          paradasEnCamino: enCamino,
          resumenCobros,
          estado: nextEstadoRuta
        };
      });

      try {
        await despachoService.actualizarEstadoParada(paradaId, nuevoEstado, opts);
      } catch (err) {
        console.error('Error actualizando parada:', err);
        if (rutaActualId) {
          const fresh = await despachoService.getRutaById(rutaActualId);
          if (fresh) setSelectedRuta(fresh);
        }
        throw err;
      }
    },
    []
  );

  // 4b. Registrar o corregir el método de cobro de una parada
  const handleActualizarMetodoCobro = useCallback(
    async (paradaId: string, metodoCobro: MetodoCobroParada | null) => {
      const nowIso = new Date().toISOString();
      const rutaActualId = selectedRutaIdRef.current;

      setSelectedRuta(prev => {
        if (!prev) return prev;
        const updatedParadas = prev.paradas.map(p =>
          p.id === paradaId
            ? {
                ...p,
                metodoCobro,
                cobradoEn: metodoCobro ? nowIso : null
              }
            : p
        );
        const resumenCobros = calcularResumenCobros(updatedParadas);

        setRutas(prevRutas =>
          prevRutas.map(r => (r.id === prev.id ? { ...r, resumenCobros } : r))
        );

        return {
          ...prev,
          paradas: updatedParadas,
          resumenCobros
        };
      });

      try {
        await despachoService.actualizarMetodoCobroParada(paradaId, metodoCobro);
      } catch (err) {
        console.error('Error actualizando método de cobro:', err);
        if (rutaActualId) {
          const fresh = await despachoService.getRutaById(rutaActualId);
          if (fresh) setSelectedRuta(fresh);
        }
        throw err;
      }
    },
    []
  );

  // 5. Eliminar ruta
  const handleEliminarRuta = useCallback(
    async (rutaId: string, operatorName?: string) => {
      try {
        await despachoService.eliminarRuta(rutaId, operatorName);
        setRutas(prev => prev.filter(r => r.id !== rutaId));
        if (selectedRutaIdRef.current === rutaId) {
          setSelectedRuta(null);
          setViewMode('tablero');
        }
      } catch (err) {
        console.error('Error al eliminar ruta:', err);
        throw err;
      }
    },
    []
  );

  // 5b. Subir fotografía para una parada
  const handleSubirFotoParada = useCallback(
    async (paradaId: string, file: File, destinatario?: string): Promise<string> => {
      try {
        const result = await despachoService.subirFotoParada(paradaId, file, destinatario);
        setSelectedRuta(prev => {
          if (!prev) return prev;
          return {
            ...prev,
            paradas: prev.paradas.map(p =>
              p.id === paradaId
                ? { ...p, fotos: result.fotos }
                : p
            )
          };
        });
        return result.url;
      } catch (err) {
        console.error('Error subiendo foto de parada:', err);
        throw err;
      }
    },
    []
  );

  // 5c. Eliminar fotografía de una parada
  const handleEliminarFotoParada = useCallback(
    async (paradaId: string, fotoUrl: string): Promise<void> => {
      try {
        const updatedFotos = await despachoService.eliminarFotoParada(paradaId, fotoUrl);
        setSelectedRuta(prev => {
          if (!prev) return prev;
          return {
            ...prev,
            paradas: prev.paradas.map(p =>
              p.id === paradaId
                ? { ...p, fotos: updatedFotos }
                : p
            )
          };
        });
      } catch (err) {
        console.error('Error eliminando foto de parada:', err);
        throw err;
      }
    },
    []
  );

  // 5d. Subir fotografía general para la ruta completa
  const handleSubirFotoRuta = useCallback(
    async (rutaId: string, file: File, nombreRuta?: string): Promise<string> => {
      try {
        const result = await despachoService.subirFotoRuta(rutaId, file, nombreRuta);
        setSelectedRuta(prev => {
          if (!prev || prev.id !== rutaId) return prev;
          return {
            ...prev,
            fotos: result.fotos
          };
        });
        setRutas(prev =>
          prev.map(r => (r.id === rutaId ? { ...r, fotos: result.fotos } : r))
        );
        return result.url;
      } catch (err) {
        console.error('Error subiendo foto de ruta:', err);
        throw err;
      }
    },
    []
  );

  // 5e. Eliminar fotografía de una ruta
  const handleEliminarFotoRuta = useCallback(
    async (rutaId: string, fotoUrl: string): Promise<void> => {
      try {
        const updatedFotos = await despachoService.eliminarFotoRuta(rutaId, fotoUrl);
        setSelectedRuta(prev => {
          if (!prev || prev.id !== rutaId) return prev;
          return {
            ...prev,
            fotos: updatedFotos
          };
        });
        setRutas(prev =>
          prev.map(r => (r.id === rutaId ? { ...r, fotos: updatedFotos } : r))
        );
      } catch (err) {
        console.error('Error eliminando foto de ruta:', err);
        throw err;
      }
    },
    []
  );

  // 6a. Carga inicial y cuando cambia el filtro de fecha
  useEffect(() => {
    void loadRutas(filtroFecha);
  }, [loadRutas, filtroFecha]);

  // 6b. Detección única de parámetro URL (?rutaId=...) al montar
  useEffect(() => {
    if (hasHandledUrlQueryRef.current || typeof window === 'undefined') return;
    hasHandledUrlQueryRef.current = true;

    const params = new URLSearchParams(window.location.search);
    const urlRutaId = params.get('rutaId');
    const urlModo = params.get('modo');
    if (urlRutaId) {
      setOpenedFromUrl(true);
      const isSmallScreen = window.innerWidth <= 768;
      const targetMode: ViewModeDespacho =
        urlModo === 'chofer' || isSmallScreen ? 'chofer' : 'detalle';
      void selectRuta(urlRutaId, targetMode);
    }
  }, [selectRuta]);

  // 6c. Suscripción Realtime estable (una sola vez, sin re-suscribir al cambiar selectedRuta)
  useEffect(() => {
    const channel = supabase
      .channel('despachos_rutas_realtime')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'despachos_rutas' },
        () => {
          void loadRutas(filtroFechaRef.current || undefined, true);
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'despacho_paradas' },
        payload => {
          const changedRutaId =
            (payload.new as { ruta_id?: string } | null)?.ruta_id ||
            (payload.old as { ruta_id?: string } | null)?.ruta_id;
          const activeId = selectedRutaIdRef.current;

          void loadRutas(filtroFechaRef.current || undefined, true);
          if (activeId && (!changedRutaId || changedRutaId === activeId)) {
            void despachoService.getRutaById(activeId).then(fresh => {
              if (fresh) setSelectedRuta(fresh);
            });
          }
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [loadRutas]);

  // 7. Filtro de búsqueda y ordenamiento (la más actual siempre arriba)
  const rutasFiltradas = useMemo(() => {
    let list = [...rutas];
    if (busqueda.trim()) {
      const q = busqueda.toLowerCase().trim();
      list = list.filter(
        r =>
          r.nombreRuta.toLowerCase().includes(q) ||
          r.codigoRuta.toLowerCase().includes(q) ||
          r.choferNombre.toLowerCase().includes(q) ||
          (r.vehiculoPlaca && r.vehiculoPlaca.toLowerCase().includes(q))
      );
    }
    return list.sort((a, b) => {
      const dateA = a.creadoEn ? new Date(a.creadoEn).getTime() : 0;
      const dateB = b.creadoEn ? new Date(b.creadoEn).getTime() : 0;
      return dateB - dateA;
    });
  }, [rutas, busqueda]);

  return {
    rutas: rutasFiltradas,
    allRutas: rutas,
    selectedRuta,
    setSelectedRuta,
    isLoading,
    isSubmitting,
    viewMode,
    setViewMode,
    openedFromUrl,
    filtroFecha,
    setFiltroFecha,
    busqueda,
    setBusqueda,
    loadRutas,
    selectRuta,
    goBackToTablero,
    handleCrearRuta,
    handleActualizarRuta,
    handleReordenarParadas,
    handleActualizarEstadoParada,
    handleActualizarMetodoCobro,
    handleSubirFotoParada,
    handleEliminarFotoParada,
    handleSubirFotoRuta,
    handleEliminarFotoRuta,
    handleEliminarRuta
  };
}
