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
import { pathToTab } from '@/lib/navigation/routes';
import { navigateBackOrFallback, pushAppUrl, replaceAppUrl } from '@/lib/navigation/history';
import { formatDocumentTitle, useDocumentTitle } from '@/lib/navigation/documentTitle';

export type ViewModeDespacho = 'tablero' | 'detalle' | 'chofer';

function buildDespachoUrl(rutaId?: string | null, modo?: ViewModeDespacho): string {
  if (!rutaId) return '/despacho-rutas';
  const params = new URLSearchParams();
  params.set('rutaId', rutaId);
  if (modo === 'chofer') {
    params.set('modo', 'chofer');
  }
  return `/despacho-rutas?${params.toString()}`;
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

  // Título dinámico de pestaña según la ruta abierta
  const despachoTitle = useMemo(() => {
    if (viewMode === 'tablero' || !selectedRuta) {
      return formatDocumentTitle({ tab: 'despacho-rutas' });
    }
    const routeLabel = selectedRuta.nombreRuta || selectedRuta.codigoRuta || 'Ruta';
    const modeSuffix = viewMode === 'chofer' ? ' (Chofer)' : '';
    return formatDocumentTitle({ tab: 'despacho-rutas', detail: `${routeLabel}${modeSuffix}` });
  }, [selectedRuta, viewMode]);
  useDocumentTitle(despachoTitle);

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

  // 2. Seleccionar y cargar ruta activa con paradas (soporta push/replace/none en historial)
  const selectRuta = useCallback(
    async (
      rutaId: string,
      targetMode: ViewModeDespacho = 'detalle',
      historyMode: 'push' | 'replace' | 'none' = 'push'
    ) => {
      setIsLoading(true);
      try {
        const fullRuta = await despachoService.getRutaById(rutaId);
        if (fullRuta) {
          setSelectedRuta(fullRuta);
          setViewMode(targetMode);
          const nextUrl = buildDespachoUrl(rutaId, targetMode);
          if (historyMode === 'push') {
            pushAppUrl(nextUrl, { amexFromParent: true, amexRutaId: rutaId });
          } else if (historyMode === 'replace') {
            replaceAppUrl(nextUrl, { amexRutaId: rutaId });
          }
        }
      } catch (err) {
        console.error('Error seleccionando ruta:', err);
      } finally {
        setIsLoading(false);
      }
    },
    []
  );

  // Cambiar entre vista detalle y vista chofer de la misma ruta sin duplicar entradas en historial
  const changeViewMode = useCallback(
    (nextMode: ViewModeDespacho | ((prev: ViewModeDespacho) => ViewModeDespacho)) => {
      setViewMode(prev => {
        const resolved = typeof nextMode === 'function' ? nextMode(prev) : nextMode;
        if (resolved === 'tablero') {
          replaceAppUrl('/despacho-rutas', { amexFromParent: false });
        } else if (selectedRutaIdRef.current) {
          replaceAppUrl(buildDespachoUrl(selectedRutaIdRef.current, resolved), {
            amexRutaId: selectedRutaIdRef.current
          });
        }
        return resolved;
      });
    },
    []
  );

  // Volver al tablero principal usando history.back() si se entró desde el tablero
  const goBackToTablero = useCallback(() => {
    const mode = navigateBackOrFallback('/despacho-rutas');
    setOpenedFromUrl(false);
    if (mode === 'replace') {
      setSelectedRuta(null);
      setViewMode('tablero');
    }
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

        const updated: DespachoRutaConParadas = {
          ...prev,
          paradas: updatedParadas,
          totalParadas: total,
          paradasEntregadas: entregadas,
          paradasProblema: problema,
          paradasEnCamino: enCamino,
          resumenCobros,
          estado: nextEstadoRuta
        };
        queueMicrotask(() => {
          setRutas(prevRutas =>
            prevRutas.map(r =>
              r.id === updated.id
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
        });
        return updated;
      });

      try {
        await despachoService.actualizarEstadoParada(paradaId, nuevoEstado, opts);
      } catch (err) {
        console.error('Error actualizando parada:', err);
        if (rutaActualId) {
          const fresh = await despachoService.getRutaById(rutaActualId);
          if (fresh && selectedRutaIdRef.current === rutaActualId) {
            setSelectedRuta(fresh);
          }
        }
        void loadRutas(filtroFechaRef.current || undefined, true);
        throw err;
      }
    },
    [loadRutas]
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

        queueMicrotask(() => {
          setRutas(prevRutas =>
            prevRutas.map(r => (r.id === prev.id ? { ...r, resumenCobros } : r))
          );
        });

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
          if (fresh && selectedRutaIdRef.current === rutaActualId) {
            setSelectedRuta(fresh);
          }
        }
        void loadRutas(filtroFechaRef.current || undefined, true);
        throw err;
      }
    },
    [loadRutas]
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
          replaceAppUrl('/despacho-rutas', { amexFromParent: false });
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
      void selectRuta(urlRutaId, targetMode, 'none');
    }
  }, [selectRuta]);

  // 6b-bis. Navegación Atrás / Adelante dentro de Despacho y Rutas
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const handlePopState = () => {
      const { tab } = pathToTab(window.location.pathname);
      if (tab !== 'despacho-rutas') return;

      const params = new URLSearchParams(window.location.search);
      const urlRutaId = params.get('rutaId');
      const urlModo = params.get('modo');

      if (!urlRutaId) {
        setOpenedFromUrl(false);
        setSelectedRuta(null);
        setViewMode('tablero');
        return;
      }

      const isSmallScreen = window.innerWidth <= 768;
      const targetMode: ViewModeDespacho =
        urlModo === 'chofer' || isSmallScreen ? 'chofer' : 'detalle';
      void selectRuta(urlRutaId, targetMode, 'none');
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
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
    setViewMode: changeViewMode,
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
