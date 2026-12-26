'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Cliente,
  CobroVoucher,
  OrdenEntrega,
  Paquete,
  ScannedLog,
  TipoEstadoTib,
  TipoEstadoEntrega,
  TipoEstadoAmex,
  TipoUbicacion
} from '@/types';
import { supabase } from '@/lib/supabase/client';
import { ScannerQueueCloudService } from '@/features/scanner/services/scannerQueueCloud.service';
import { loadScannerQueueStorage, saveScannerQueueStorage } from '@/lib/storage/scannerQueueStorage';
import { parseWarehouseLocation } from '@/lib/validations/locations';
import {
  buildSafeDeltaSinceIso,
  consumeMutatedScopes,
  emitModuleResyncEvent,
  hasPendingMutations,
  isOverlayBlockingSync,
  mergeDeltaRecords,
  shouldTriggerSync,
  type SyncDecision,
  type SyncScope,
  type SyncTriggerReason,
} from '@/lib/sync/dataSyncBus';

const PAQUETES_COLUMNS =
  'id, numero_recibo_bodega, tracking, tipo_empaque, nombre_consignatario, descripcion, peso_kg, ubicacion_actual, anaquel, piso, posicion_estante, estado_tib, estado_amex, tib_imagen_url, tib_ticket_pdf_url, tipo_entrega, detalle_entrega, usuario_email, creado_por, creado_en, actualizado_en, eliminado_en';

const CONSIGNATARIOS_TIB_COLUMNS =
  'id, nombre, iclient, total_paquetes, recibidos, enviados, entregados, creado_en, actualizado_en';

const ENTREGAS_COLUMNS =
  'id, codigo_entrega, tipo_entrega, cliente_id, cliente_nombre, cliente_documento, receptor_nombre, receptor_documento, receptor_parentesco, operador_asignado, estado, total_paquetes, paquetes_data, fotos_evidencia, notas, creado_en, entregado_en';

const COBROS_COLUMNS =
  'id, codigo_cobro, cliente_id, cliente_nombre, cliente_telefono, monto, moneda, metodo_pago, numero_operacion, fecha_operacion, voucher_url, voucher_key, paquetes_wrs, estado, registrado_por, validado_por, notas, creado_en, validado_en, eliminado_en';

function mapCliente(row: Record<string, unknown>): Cliente {
  const iclient = row.iclient ? String(row.iclient).trim() : '';
  const docLegacy = row.documento_identidad ? String(row.documento_identidad).trim() : '';
  return {
    id: String(row.id),
    nombre: String(row.nombre || ''),
    apellido: String(row.apellido || ''),
    documentoIdentidad: docLegacy || (iclient ? `#${iclient}` : ''),
    telefono: String(row.telefono || ''),
    email: String(row.email || ''),
    departamento: String(row.departamento || 'LIMA'),
    provincia: String(row.provincia || 'LIMA'),
    distrito: String(row.distrito || 'LINCE'),
    direccionEntrega: String(row.direccion_entrega || ''),
    creadoEn: String(row.creado_en || '')
  };
}

function mapPaquete(row: Record<string, unknown>): Paquete {
  const rawPos = String(
    row.posicion_estante ||
      (row.anaquel && row.piso ? `${row.anaquel}-${row.piso}` : (row.anaquel || 'OFI'))
  );
  const parsed = parseWarehouseLocation(rawPos);
  const anaquel = String(row.anaquel || parsed.anaquel);
  const piso = String(row.piso ?? (parsed.piso || ''));
  const posicion = parsed.posicionEstante;

  return {
    id: String(row.id),
    numeroReciboBodega: String(row.numero_recibo_bodega || ''),
    tracking: String(row.tracking || ''),
    tipoEmpaque: String(row.tipo_empaque || ''),
    numeroFactura: '',
    nombreConsignatario: String(row.nombre_consignatario || ''),
    descripcion: String(row.descripcion || ''),
    pesoKg: row.peso_kg !== null && row.peso_kg !== undefined ? Number(row.peso_kg) : 0,
    ubicacionActual: (row.ubicacion_actual as TipoUbicacion) || 'AmexLince',
    anaquel: String(row.anaquel || anaquel),
    piso: String(row.piso || piso),
    posicionEstante: posicion,
    metodoEntrega: 'CarroAmexDomicilio',
    estadoTib: (row.estado_tib as TipoEstadoTib) || 'EnAlmacen',
    estadoEntrega: (row.estado_tib as TipoEstadoEntrega) || 'EnAlmacen',
    estadoAmex: (row.estado_amex === 'recibido' ? 'en_almacen' : ((row.estado_amex as TipoEstadoAmex) || 'en_almacen')),
    facturaPdfUrl: '',
    tibImagenUrl: row.tib_imagen_url ? String(row.tib_imagen_url) : undefined,
    tibTicketPdfUrl: row.tib_ticket_pdf_url ? String(row.tib_ticket_pdf_url) : undefined,
    tipoEntrega: (row.tipo_entrega as Paquete['tipoEntrega']) || (row.estado_amex === 'entregado' ? 'Presencial' : undefined),
    detalleEntrega: row.detalle_entrega ? String(row.detalle_entrega) : undefined,
    usuarioEmail: String(row.usuario_email || ''),
    creadoPor: row.creado_por ? String(row.creado_por) : undefined,
    creadoEn: String(row.creado_en || ''),
    actualizadoEn: String(row.actualizado_en || row.creado_en || '')
  };
}

function mapRealtimeCliente(row: Record<string, unknown>): Cliente {
  return mapCliente(row);
}

function mapRealtimePaquete(row: Record<string, unknown>): Paquete {
  return mapPaquete(row);
}

export function useDashboardData(
  currentUser?: { nombre?: string; email?: string; rol?: string; id?: string } | null,
  activeTab?: string
) {
  const [clientes, setClientes] = useState<Cliente[]>([]);
  const [paquetes, setPaquetes] = useState<Paquete[]>([]);
  const [entregas, setEntregas] = useState<OrdenEntrega[]>([]);
  const [cobros, setCobros] = useState<CobroVoucher[]>([]);
  const [scannedLogs, setScannedLogs] = useState<ScannedLog[]>([]);
  const [isLoadingInitialData, setIsLoadingInitialData] = useState(true);
  const [isGlobalRefreshing, setIsGlobalRefreshing] = useState(false);

  const hasLoadedOnceRef = useRef(false);
  const inFlightSyncRef = useRef<Promise<void> | null>(null);
  const lastSyncedAtRef = useRef<number>(0);
  const realtimeHealthyRef = useRef<boolean>(false);
  const realtimeHadDropRef = useRef<boolean>(false);
  const hiddenSinceRef = useRef<number | null>(null);
  const prevActiveTabRef = useRef<string | undefined>(activeTab);
  const deferredSyncRef = useRef<{ decision: Exclude<SyncDecision, 'skip'>; reason: SyncTriggerReason } | null>(null);

  useEffect(() => {
    let isMounted = true;
    async function loadQueue() {
      if (currentUser?.email) {
        const cloudQueue = await ScannerQueueCloudService.loadStagingQueueFromCloud(currentUser.email);
        if (isMounted && cloudQueue && Array.isArray(cloudQueue)) {
          setScannedLogs(cloudQueue);
          saveScannerQueueStorage(cloudQueue);
          return;
        }
      }

      const storedQueue = loadScannerQueueStorage();
      if (isMounted && storedQueue.length > 0) {
        setScannedLogs(storedQueue);
      }
    }

    loadQueue();
    return () => {
      isMounted = false;
    };
  }, [currentUser?.email]);

  async function fetchAllPaquetesChunks(): Promise<Record<string, unknown>[]> {
    const PAGE_SIZE = 1000;
    let offset = 0;
    const allRows: Record<string, unknown>[] = [];
    while (true) {
      const { data, error } = await supabase
        .from('paquetes')
        .select(PAQUETES_COLUMNS)
        .is('eliminado_en', null)
        .order('creado_en', { ascending: false })
        .range(offset, offset + PAGE_SIZE - 1);

      if (error) {
        console.warn('Error en paginación de paquetes Supabase:', error);
        break;
      }
      if (!data || data.length === 0) break;
      allRows.push(...(data as Record<string, unknown>[]));
      if (data.length < PAGE_SIZE) break;
      offset += PAGE_SIZE;
    }
    return allRows;
  }

  async function fetchAllConsignatariosTibChunks(): Promise<Record<string, unknown>[]> {
    const PAGE_SIZE = 1000;
    let offset = 0;
    const allRows: Record<string, unknown>[] = [];
    while (true) {
      const { data, error } = await supabase
        .from('amex_consignatarios_tib')
        .select(CONSIGNATARIOS_TIB_COLUMNS)
        .order('total_paquetes', { ascending: false })
        .order('nombre', { ascending: true })
        .range(offset, offset + PAGE_SIZE - 1);

      if (error) {
        console.warn('Error en paginación de amex_consignatarios_tib:', error);
        break;
      }
      if (!data || data.length === 0) break;
      allRows.push(...(data as Record<string, unknown>[]));
      if (data.length < PAGE_SIZE) break;
      offset += PAGE_SIZE;
    }
    return allRows;
  }

  /**
   * Sincronización completa (carga inicial, botón manual o ausencia >= 15 min).
   * Deduplicada para evitar consultas simultáneas duplicadas.
   */
  const fetchSupabaseData = useCallback(async () => {
    if (inFlightSyncRef.current) {
      return inFlightSyncRef.current;
    }

    const run = (async () => {
      try {
        setIsGlobalRefreshing(true);
        const [clientesRows, paquetesRows, entregasRes, cobrosRes] = await Promise.all([
          fetchAllConsignatariosTibChunks(),
          fetchAllPaquetesChunks(),
          supabase.from('entregas_ordenes').select(ENTREGAS_COLUMNS).order('creado_en', { ascending: false }),
          supabase
            .from('cobros_vouchers')
            .select(COBROS_COLUMNS)
            .is('eliminado_en', null)
            .order('creado_en', { ascending: false })
        ]);

        let clientesData: Record<string, unknown>[] = clientesRows;
        if (clientesData.length === 0) {
          try {
            const apiRes = await fetch('/api/clientes', { cache: 'no-store' });
            if (apiRes.ok) {
              const json = await apiRes.json();
              if (Array.isArray(json.clientes) && json.clientes.length > 0) {
                clientesData = json.clientes;
              }
            }
          } catch (e) {
            console.warn('Fallback a /api/clientes:', e);
          }
        }

        setClientes(clientesData.map((row) => mapCliente(row)));
        setPaquetes(paquetesRows.map((row) => mapPaquete(row as Record<string, unknown>)));
        if (entregasRes.data) setEntregas(entregasRes.data as OrdenEntrega[]);
        if (cobrosRes.data) setCobros(cobrosRes.data as CobroVoucher[]);

        lastSyncedAtRef.current = Date.now();
        consumeMutatedScopes();
      } catch (error) {
        console.warn('Supabase initial fetch sync:', error);
      } finally {
        setIsLoadingInitialData(false);
        window.setTimeout(() => setIsGlobalRefreshing(false), 350);
        inFlightSyncRef.current = null;
      }
    })();

    inFlightSyncRef.current = run;
    return run;
  }, []);

  /**
   * Delta Sync incremental de mínimo consumo (baja solo registros creados/actualizados/eliminados
   * desde `lastSyncedAtRef - 5s`, evitando descargar miles de filas intactas).
   */
  const fetchDeltaSupabaseData = useCallback(
    async (reason: SyncTriggerReason, scopes: SyncScope[]) => {
      if (inFlightSyncRef.current) {
        return inFlightSyncRef.current;
      }

      if (lastSyncedAtRef.current <= 0) {
        return fetchSupabaseData();
      }

      const run = (async () => {
        try {
          setIsGlobalRefreshing(true);
          const sinceIso = buildSafeDeltaSinceIso(lastSyncedAtRef.current);
          const isFullRecovery =
            reason === 'visibility-return' ||
            reason === 'online' ||
            reason === 'realtime-recovered';

          const needPaquetes = isFullRecovery || scopes.length === 0 || scopes.includes('paquetes');
          const needClientes = isFullRecovery || scopes.includes('clientes');
          const needEntregas = isFullRecovery || scopes.includes('entregas');
          const needCobros = isFullRecovery || scopes.includes('cobros');

          const tasks: Promise<void>[] = [];

          if (needPaquetes) {
            tasks.push(
              (async () => {
                const { data, error } = await supabase
                  .from('paquetes')
                  .select(PAQUETES_COLUMNS)
                  .or(
                    `actualizado_en.gte.${sinceIso},creado_en.gte.${sinceIso},eliminado_en.gte.${sinceIso}`
                  )
                  .order('actualizado_en', { ascending: false })
                  .limit(1000);

                if (error) {
                  throw error;
                }

                if (data && data.length > 0) {
                  const mappedDelta = (data as Record<string, unknown>[]).map((raw) => ({
                    item: mapPaquete(raw),
                    isDeleted: Boolean(raw.eliminado_en),
                  }));
                  setPaquetes((prev) => mergeDeltaRecords(prev, mappedDelta));
                }
              })()
            );
          }

          if (needClientes) {
            tasks.push(
              (async () => {
                const { data, error } = await supabase
                  .from('amex_consignatarios_tib')
                  .select(CONSIGNATARIOS_TIB_COLUMNS)
                  .or(`actualizado_en.gte.${sinceIso},creado_en.gte.${sinceIso}`)
                  .order('total_paquetes', { ascending: false })
                  .limit(500);

                if (error) {
                  throw error;
                }

                if (data && data.length > 0) {
                  const mappedDelta = (data as Record<string, unknown>[]).map((raw) => ({
                    item: mapCliente(raw),
                    isDeleted: false,
                  }));
                  setClientes((prev) => mergeDeltaRecords(prev, mappedDelta));
                }
              })()
            );
          }

          if (needEntregas) {
            tasks.push(
              (async () => {
                const { data } = await supabase
                  .from('entregas_ordenes')
                  .select(ENTREGAS_COLUMNS)
                  .gte('creado_en', sinceIso)
                  .order('creado_en', { ascending: false })
                  .limit(300);

                if (data && data.length > 0) {
                  const mappedDelta = (data as OrdenEntrega[]).map((item) => ({
                    item,
                    isDeleted: false,
                  }));
                  setEntregas((prev) => mergeDeltaRecords(prev, mappedDelta));
                }
              })()
            );
          }

          if (needCobros) {
            tasks.push(
              (async () => {
                const { data } = await supabase
                  .from('cobros_vouchers')
                  .select(COBROS_COLUMNS)
                  .or(`creado_en.gte.${sinceIso},eliminado_en.gte.${sinceIso}`)
                  .order('creado_en', { ascending: false })
                  .limit(300);

                if (data && data.length > 0) {
                  const mappedDelta = (data as Array<CobroVoucher & { eliminado_en?: string | null }>).map(
                    (raw) => ({
                      item: raw,
                      isDeleted: Boolean(raw.eliminado_en),
                    })
                  );
                  setCobros((prev) => mergeDeltaRecords(prev, mappedDelta));
                }
              })()
            );
          }

          await Promise.all(tasks);
          lastSyncedAtRef.current = Date.now();

          if (isFullRecovery) {
            emitModuleResyncEvent(reason);
          }
        } catch (error) {
          console.warn('Delta sync fallback a full sync:', error);
          inFlightSyncRef.current = null;
          await fetchSupabaseData();
          return;
        } finally {
          window.setTimeout(() => setIsGlobalRefreshing(false), 280);
          inFlightSyncRef.current = null;
        }
      })();

      inFlightSyncRef.current = run;
      return run;
    },
    [fetchSupabaseData]
  );

  /**
   * Evalúa si corresponde sincronizar y aplica pausa segura si hay un modal abierto.
   */
  const requestSmartSync = useCallback(
    (reason: SyncTriggerReason, hiddenDurationMs = 0) => {
      if (!currentUser?.email || !hasLoadedOnceRef.current) return;

      const decision = shouldTriggerSync({
        reason,
        realtimeHealthy: realtimeHealthyRef.current,
        hiddenDurationMs,
        msSinceLastSync: lastSyncedAtRef.current > 0 ? Date.now() - lastSyncedAtRef.current : Infinity,
        hasPendingMutation: hasPendingMutations(),
      });

      if (decision === 'skip') return;

      // Pausa segura: si hay un modal/formulario abierto, diferir hasta cerrarlo
      if (reason !== 'manual' && isOverlayBlockingSync()) {
        const existing = deferredSyncRef.current;
        if (!existing || decision === 'full') {
          deferredSyncRef.current = { decision, reason };
        }
        return;
      }

      const scopes = consumeMutatedScopes();
      if (decision === 'full') {
        void fetchSupabaseData().then(() => {
          if (reason === 'visibility-return' || reason === 'online') {
            emitModuleResyncEvent(reason);
          }
        });
      } else {
        void fetchDeltaSupabaseData(reason, scopes);
      }
    },
    [currentUser?.email, fetchDeltaSupabaseData, fetchSupabaseData]
  );

  // Al cambiar de módulo: 0 queries si Realtime está sano y no hubo mutaciones; delta inmediato si sí hubo cambios
  useEffect(() => {
    if (!activeTab) return;
    if (prevActiveTabRef.current === activeTab) return;
    prevActiveTabRef.current = activeTab;
    requestSmartSync('tab-switch');
  }, [activeTab, requestSmartSync]);

  // Listeners de visibilidad de pestaña, reconexión de red y descarga diferida al cerrar modales
  useEffect(() => {
    if (!currentUser?.email || typeof window === 'undefined' || typeof document === 'undefined') {
      return;
    }

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        hiddenSinceRef.current = Date.now();
        return;
      }
      const hiddenDurationMs = hiddenSinceRef.current ? Date.now() - hiddenSinceRef.current : 0;
      hiddenSinceRef.current = null;
      requestSmartSync('visibility-return', hiddenDurationMs);
    };

    const handleOnline = () => {
      requestSmartSync('online');
    };

    // Si un refresco se pausó por modal abierto, ejecutarlo apenas se cierre el modal
    const modalObserver =
      typeof MutationObserver !== 'undefined'
        ? new MutationObserver(() => {
            if (!deferredSyncRef.current) return;
            if (isOverlayBlockingSync()) return;
            const pending = deferredSyncRef.current;
            deferredSyncRef.current = null;
            const scopes = consumeMutatedScopes();
            if (pending.decision === 'full') {
              void fetchSupabaseData();
            } else {
              void fetchDeltaSupabaseData(pending.reason, scopes);
            }
          })
        : null;

    if (modalObserver && document.body) {
      modalObserver.observe(document.body, { childList: true, subtree: true });
    }

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('online', handleOnline);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('online', handleOnline);
      modalObserver?.disconnect();
    };
  }, [currentUser?.email, fetchDeltaSupabaseData, fetchSupabaseData, requestSmartSync]);

  // Carga inicial + suscripción Realtime con monitoreo real de salud del WebSocket
  useEffect(() => {
    if (!currentUser?.email) return;

    if (!hasLoadedOnceRef.current) {
      hasLoadedOnceRef.current = true;
      void fetchSupabaseData();
    }

    const realtimeChannel = supabase
      .channel('amex-erp-realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'paquetes' }, (payload) => {
        if (payload.eventType === 'INSERT') {
          const raw = payload.new as Record<string, unknown>;
          if (raw.eliminado_en) return;
          const paquete = mapRealtimePaquete(raw);
          setPaquetes((previous) => {
            if (previous.some((item) => item.id === paquete.id)) {
              return previous;
            }
            return [paquete, ...previous];
          });
        } else if (payload.eventType === 'UPDATE') {
          const raw = payload.new as Record<string, unknown>;
          if (raw.eliminado_en) {
            setPaquetes((previous) => previous.filter((item) => item.id !== raw.id));
            return;
          }
          const paquete = mapRealtimePaquete(raw);
          setPaquetes((previous) => {
            const exists = previous.some((item) => item.id === paquete.id);
            if (exists) {
              return previous.map((item) => (item.id === paquete.id ? { ...item, ...paquete } : item));
            }
            return [paquete, ...previous];
          });
        } else if (payload.eventType === 'DELETE') {
          const oldRecord = payload.old as Record<string, unknown>;
          setPaquetes((previous) => previous.filter((item) => item.id !== oldRecord.id));
        }
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'amex_consignatarios_tib' }, (payload) => {
        if (payload.eventType === 'INSERT') {
          const cliente = mapRealtimeCliente(payload.new as Record<string, unknown>);
          setClientes((previous) =>
            previous.some((item) => item.id === cliente.id)
              ? previous
              : [cliente, ...previous]
          );
        } else if (payload.eventType === 'UPDATE') {
          const cliente = mapRealtimeCliente(payload.new as Record<string, unknown>);
          setClientes((previous) =>
            previous.map((item) => (item.id === cliente.id ? { ...item, ...cliente } : item))
          );
        } else if (payload.eventType === 'DELETE') {
          const oldRecord = payload.old as Record<string, unknown>;
          setClientes((previous) => previous.filter((item) => item.id !== String(oldRecord.id)));
        }
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'entregas_ordenes' }, async () => {
        const { data } = await supabase
          .from('entregas_ordenes')
          .select(ENTREGAS_COLUMNS)
          .order('creado_en', { ascending: false });
        if (data) setEntregas(data as OrdenEntrega[]);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'cobros_vouchers' }, async () => {
        const { data } = await supabase
          .from('cobros_vouchers')
          .select(COBROS_COLUMNS)
          .is('eliminado_en', null)
          .order('creado_en', { ascending: false });
        if (data) setCobros(data as CobroVoucher[]);
      })
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          const recoveringFromDrop = realtimeHadDropRef.current;
          realtimeHealthyRef.current = true;
          realtimeHadDropRef.current = false;
          if (recoveringFromDrop) {
            requestSmartSync('realtime-recovered');
          }
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          realtimeHealthyRef.current = false;
          realtimeHadDropRef.current = true;
        }
      });

    return () => {
      realtimeHealthyRef.current = false;
      supabase.removeChannel(realtimeChannel);
    };
  }, [currentUser?.email, fetchSupabaseData, requestSmartSync]);

  return {
    clientes,
    paquetes,
    entregas,
    cobros,
    scannedLogs,
    setClientes,
    setPaquetes,
    setScannedLogs,
    fetchSupabaseData,
    isLoadingInitialData,
    isGlobalRefreshing
  };
}
