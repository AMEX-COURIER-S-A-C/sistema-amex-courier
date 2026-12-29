import { useState, useEffect, useMemo, useCallback } from 'react';
import {
  ClienteCobroLote,
  ItemCobroWR,
  TransaccionPago,
  CotizacionKambista,
  FiltrosCobrosLote,
  ResumenCliente360,
  MetodoPagoCobro,
  TipoRetirante,
  RegistroEntrega,
  VoucherCobroItem
} from '../types';
import { KambistaService } from '../services/kambista.service';
import { INITIAL_COBROS_LOTES } from '../data/initial-data';
import { z } from 'zod';
import {
  readVersionedStorage,
  writeVersionedStorage,
  removeVersionedStorage,
} from '@/lib/storage/versionedStorage';

const STORAGE_LOTES_KEY = 'amex_cobros_lotes_v3';
const STORAGE_PAGOS_KEY = 'amex_cobros_pagos_v3';
const STORAGE_TARIFAS_KEY = 'amex_clientes_tarifas_v2';

const LEGACY_COBROS_KEYS = [
  'amex_cobros_lotes_v2',
  'amex_cobros_pagos_v2',
  'amex_cobros_lotes_v1',
  'amex_cobros_pagos_v1',
  'amex_clientes_tarifas_v1',
] as const;

const MetodoPagoCobroSchema = z.enum(['YAPE', 'PLIN', 'BCP', 'BBVA', 'INTERBANK', 'EFECTIVO', 'OTRO']);

const RegistroEntregaSchema: z.ZodType<RegistroEntrega> = z.object({
  tipoRetirante: z.enum(['TITULAR', 'FAMILIAR', 'MOTORIZADO', 'OTRO']),
  nombreRetirante: z.string(),
  dniRetirante: z.string().optional(),
  tipoMotorizado: z.enum(['DIDI', 'UBER', 'PEDIDOSYA', 'PROPIO', 'OTRO']).optional(),
  placaVehiculo: z.string().optional(),
  fechaHoraEntrega: z.string(),
  registradoPor: z.string().optional(),
  observaciones: z.string().optional(),
});

const ItemCobroWRSchema: z.ZodType<ItemCobroWR> = z.object({
  id: z.string(),
  wr: z.string(),
  tracking: z.string().optional(),
  cajaNumero: z.string().optional(),
  pesoKg: z.number(),
  precioUsd: z.number(),
  estadoPago: z.enum(['PAGADO', 'FALTA']),
  pagadoEn: z.string().optional(),
  pagoId: z.string().optional(),
  montoPagadoUsd: z.number().optional(),
  montoPagadoPen: z.number().optional(),
  tipoCambioAplicado: z.number().optional(),
  metodoPago: MetodoPagoCobroSchema.optional(),
  numeroOperacion: z.string().optional(),
  comprobanteUrl: z.string().optional(),
  voucherCodigo: z.string().optional(),
  estadoEntrega: z.enum(['EN_ALMACEN', 'RECOGIDO', 'ENTREGADO']),
  entregaInfo: RegistroEntregaSchema.optional(),
  consignatarioNombre: z.string().optional(),
  notas: z.string().optional(),
});

const VoucherCobroItemSchema: z.ZodType<VoucherCobroItem> = z.object({
  id: z.string(),
  codigoCobro: z.string(),
  voucherUrl: z.string(),
  voucherKey: z.string().optional(),
  metodoPago: MetodoPagoCobroSchema,
  moneda: z.enum(['USD', 'PEN']),
  monto: z.number(),
  numeroOperacion: z.string().optional(),
  fecha: z.string(),
  wrsLiquidados: z.array(z.string()),
  registradoPor: z.string().optional(),
  notas: z.string().optional(),
});

const ClienteCobroLoteSchema: z.ZodType<ClienteCobroLote> = z.object({
  id: z.string(),
  clienteNombre: z.string(),
  esCorporativo: z.boolean().optional(),
  subConsignatarios: z.array(z.string()).optional(),
  fechaLote: z.string(),
  hojaExcelOrigen: z.string().optional(),
  itemsWR: z.array(ItemCobroWRSchema),
  totalPesoKg: z.number(),
  totalPrecioUsd: z.number(),
  totalPagadoUsd: z.number(),
  totalPagadoPen: z.number().optional(),
  monedaPago: z.enum(['USD', 'PEN']).optional(),
  montoPagado: z.number().optional(),
  totalPendienteUsd: z.number(),
  estadoGlobalPago: z.enum(['PAGADO', 'FALTA', 'PARCIAL']),
  estadoGlobalEntrega: z.enum(['EN_ALMACEN', 'ENTREGADO', 'PARCIAL']),
  observacionesLote: z.string().optional(),
  comprobanteUrl: z.string().optional(),
  metodoPago: MetodoPagoCobroSchema.optional(),
  numeroOperacion: z.string().optional(),
  vouchersList: z.array(VoucherCobroItemSchema).optional(),
  actualizadoEn: z.string(),
});

const TransaccionPagoSchema: z.ZodType<TransaccionPago> = z.object({
  id: z.string(),
  codigoPago: z.string(),
  clienteNombre: z.string(),
  fechaPago: z.string(),
  monedaCobrada: z.enum(['USD', 'PEN']),
  tipoCambioKambista: z.number().optional(),
  tipoCambio: z.number().optional(),
  montoUsdTotal: z.number(),
  montoPenTotal: z.number(),
  metodoPago: MetodoPagoCobroSchema,
  numeroOperacion: z.string().optional(),
  comprobanteUrl: z.string().optional(),
  wrsLiquidados: z.array(z.string()),
  registradoPor: z.string(),
  notas: z.string().optional(),
  creadoEn: z.string(),
});

const TARIFAS_STORAGE_CONFIG = {
  key: STORAGE_TARIFAS_KEY,
  version: 2,
  schema: z.record(z.string(), z.number()),
};

const LOTES_STORAGE_CONFIG = {
  key: STORAGE_LOTES_KEY,
  version: 3,
  shouldAcceptRaw: (raw: string) => !raw.includes('JANIRA AMEX') && !raw.includes('NORA GUADIAMUS'),
  schema: z.array(ClienteCobroLoteSchema),
};

const PAGOS_STORAGE_CONFIG = {
  key: STORAGE_PAGOS_KEY,
  version: 3,
  schema: z.array(TransaccionPagoSchema),
};

// Limpieza proactiva de claves de pruebas anteriores en el navegador del usuario
if (typeof window !== 'undefined') {
  for (const legacyKey of LEGACY_COBROS_KEYS) {
    removeVersionedStorage(legacyKey);
  }
}

export function useCobrosOperaciones() {
  const [tarifasPorCliente, setTarifasPorCliente] = useState<Record<string, number>>(() =>
    readVersionedStorage(TARIFAS_STORAGE_CONFIG, {})
  );

  const [lotes, setLotes] = useState<ClienteCobroLote[]>(() =>
    readVersionedStorage(LOTES_STORAGE_CONFIG, [])
  );

  const [pagos, setPagos] = useState<TransaccionPago[]>(() =>
    readVersionedStorage(PAGOS_STORAGE_CONFIG, [])
  );

  const [cotizacionKambista, setCotizacionKambista] = useState<CotizacionKambista>(() =>
    KambistaService.getCotizacionActual()
  );

  // Sync tarifas a localStorage
  useEffect(() => {
    writeVersionedStorage(TARIFAS_STORAGE_CONFIG, tarifasPorCliente);
  }, [tarifasPorCliente]);

  // Sync to localStorage
  useEffect(() => {
    writeVersionedStorage(LOTES_STORAGE_CONFIG, lotes);
  }, [lotes]);

  useEffect(() => {
    writeVersionedStorage(PAGOS_STORAGE_CONFIG, pagos);
  }, [pagos]);

  // Lista de fechas/hojas disponibles en orden cronológico inverso
  const availableFechas = useMemo(() => {
    const set = new Set<string>();
    lotes.forEach((l) => {
      if (l.fechaLote) set.add(l.fechaLote);
    });
    return Array.from(set);
  }, [lotes]);

  const [filtros, setFiltros] = useState<FiltrosCobrosLote>(() => ({
    fechaLote: 'TODOS',
    mes: 'TODOS',
    tipoPersona: 'TODOS',
    rangoMonto: 'TODOS',
    filtroVoucher: 'TODOS',
    busqueda: '',
    estadoPago: 'TODOS',
    estadoEntrega: 'TODOS',
    soloCorporativos: false
  }));

  // Asegurar que si availableFechas cambia y no hay fecha seleccionada válida, maneje correctamente
  useEffect(() => {
    if (
      filtros.fechaLote !== 'TODOS' &&
      !/^\d{4}-\d{2}-\d{2}$/.test(filtros.fechaLote) &&
      availableFechas.length > 0 &&
      !availableFechas.includes(filtros.fechaLote)
    ) {
      setFiltros((prev) => ({ ...prev, fechaLote: 'TODOS' }));
    }
  }, [availableFechas, filtros.fechaLote]);

  const updateCotizacionManual = useCallback((compra: number, venta: number) => {
    const updated = KambistaService.setCotizacionManual(compra, venta);
    setCotizacionKambista(updated);
  }, []);

  const refreshKambistaLive = useCallback(async () => {
    const current = KambistaService.getCotizacionActual();
    setCotizacionKambista(current);
    return current;
  }, []);

  // Lotes filtrados para la vista operativa
  const lotesFiltrados = useMemo(() => {
    return lotes.filter((lote) => {
      // 1. Filtro fecha / día específico (soporta coincidencia directa o fecha ISO YYYY-MM-DD tipo calendario)
      if (filtros.fechaLote && filtros.fechaLote !== 'TODOS') {
        if (lote.fechaLote !== filtros.fechaLote) {
          const isoMatch = filtros.fechaLote.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
          if (isoMatch) {
            const fMes = isoMatch[2].padStart(2, '0');
            const fDia = isoMatch[3].padStart(2, '0');
            const loteM = (lote.fechaLote || '').match(/(\d{1,2})[.\/-](\d{1,2})/);
            if (loteM) {
              const lDia = loteM[1].padStart(2, '0');
              const lMes = loteM[2].padStart(2, '0');
              if (lDia !== fDia || lMes !== fMes) return false;
            } else {
              const lSingle = (lote.fechaLote || '').match(/(\d{1,2})/);
              if (lSingle) {
                const lDia = lSingle[1].padStart(2, '0');
                const activeMes =
                  filtros.mes && filtros.mes !== 'TODOS' ? filtros.mes.padStart(2, '0') : fMes;
                if (lDia !== fDia || fMes !== activeMes) return false;
              } else {
                return false;
              }
            }
          } else {
            return false;
          }
        }
      }

      // 2. Filtro por mes (ej. "08" Agosto, "09" Septiembre)
      if (filtros.mes && filtros.mes !== 'TODOS') {
        const fechaUpper = (lote.fechaLote || '').toUpperCase();
        const matchMes =
          fechaUpper.includes(`.${filtros.mes}`) ||
          fechaUpper.includes(`/${filtros.mes}`) ||
          fechaUpper.includes(`-${filtros.mes}-`) ||
          (filtros.mes === '08' && fechaUpper.includes('AGO')) ||
          (filtros.mes === '09' && fechaUpper.includes('SEP'));
        if (!matchMes) return false;
      }

      // 3. Filtro tipo de persona (Particular vs Corporativo)
      if (filtros.tipoPersona === 'PARTICULAR' && lote.esCorporativo) {
        return false;
      }
      if (filtros.tipoPersona === 'CORPORATIVO' && !lote.esCorporativo) {
        return false;
      }

      // 4. Filtro por rango de monto ($ USD)
      if (filtros.rangoMonto === 'MENOR_20' && lote.totalPrecioUsd >= 20) {
        return false;
      }
      if (filtros.rangoMonto === 'ENTRE_20_100' && (lote.totalPrecioUsd < 20 || lote.totalPrecioUsd > 100)) {
        return false;
      }
      if (filtros.rangoMonto === 'MAYOR_100' && lote.totalPrecioUsd <= 100) {
        return false;
      }

      // 5. Filtro comprobante / voucher
      if (filtros.filtroVoucher === 'CON_VOUCHER') {
        const hasVoucher = Boolean(lote.comprobanteUrl || (lote.vouchersList && lote.vouchersList.length > 0));
        if (!hasVoucher) return false;
      }
      if (filtros.filtroVoucher === 'SIN_VOUCHER') {
        const hasVoucher = Boolean(lote.comprobanteUrl || (lote.vouchersList && lote.vouchersList.length > 0));
        if (hasVoucher) return false;
      }

      // 6. Filtro estado pago
      if (filtros.estadoPago !== 'TODOS' && lote.estadoGlobalPago !== filtros.estadoPago) {
        return false;
      }

      // 7. Filtro estado entrega
      if (filtros.estadoEntrega !== 'TODOS' && lote.estadoGlobalEntrega !== filtros.estadoEntrega) {
        return false;
      }

      // 8. Filtro corporativo toggle legado
      if (filtros.soloCorporativos && !lote.esCorporativo) {
        return false;
      }

      // 9. Filtro búsqueda de texto
      if (filtros.busqueda.trim()) {
        const q = filtros.busqueda.trim().toUpperCase();
        const matchCliente = lote.clienteNombre.toUpperCase().includes(q);
        const matchSub = lote.subConsignatarios?.some((s) => s.toUpperCase().includes(q));
        const matchObs = lote.observacionesLote?.toUpperCase().includes(q);
        const matchWR = lote.itemsWR.some(
          (w) =>
            w.wr.toUpperCase().includes(q) ||
            w.tracking?.toUpperCase().includes(q) ||
            w.consignatarioNombre?.toUpperCase().includes(q) ||
            w.notas?.toUpperCase().includes(q)
        );

        if (!matchCliente && !matchSub && !matchObs && !matchWR) {
          return false;
        }
      }

      return true;
    });
  }, [lotes, filtros]);

  // Estadísticas del lote / hoja activa (montos en USD y PEN por separado, sin tipo de cambio)
  const statsActivas = useMemo(() => {
    let totalUsd = 0;
    let pagadoUsd = 0;
    let pagadoPenReal = 0;
    let pendienteUsd = 0;
    let totalWrs = 0;
    let wrsEntregados = 0;
    let wrsEnAlmacen = 0;
    let clientesPagados = 0;
    let clientesParciales = 0;
    let clientesPendientes = 0;
    const totalClientes = lotesFiltrados.length;
    let totalCorporativos = 0;

    lotesFiltrados.forEach((l) => {
      totalUsd += l.totalPrecioUsd;

      if (l.estadoGlobalPago === 'PAGADO') clientesPagados++;
      else if (l.estadoGlobalPago === 'PARCIAL') clientesParciales++;
      else clientesPendientes++;

      if (l.monedaPago === 'PEN' && (l.montoPagado || l.totalPagadoPen || 0) > 0) {
        pagadoPenReal += l.montoPagado ?? l.totalPagadoPen ?? 0;
      } else {
        pagadoUsd += l.totalPagadoUsd || 0;
        if (l.totalPagadoPen && l.totalPagadoPen > 0) {
          pagadoPenReal += l.totalPagadoPen;
        }
      }

      pendienteUsd += l.totalPendienteUsd;
      if (l.esCorporativo) totalCorporativos++;

      l.itemsWR.forEach((w) => {
        totalWrs++;
        if (w.estadoEntrega === 'ENTREGADO' || w.estadoEntrega === 'RECOGIDO') {
          wrsEntregados++;
        } else {
          wrsEnAlmacen++;
        }
      });
    });

    const totalPen = KambistaService.convertUsdToPen(totalUsd, cotizacionKambista.venta);
    const pagadoPen = Math.round(pagadoPenReal * 100) / 100;
    const pendientePen = KambistaService.convertUsdToPen(pendienteUsd, cotizacionKambista.venta);

    return {
      totalClientes,
      totalCorporativos,
      clientesPagados,
      clientesParciales,
      clientesPendientes,
      totalWrs,
      wrsEntregados,
      wrsEnAlmacen,
      totalUsd: Math.round(totalUsd * 100) / 100,
      pagadoUsd: Math.round(pagadoUsd * 100) / 100,
      pagadoPenReal: pagadoPen,
      pendienteUsd: Math.round(pendienteUsd * 100) / 100,
      totalPen,
      pagadoPen,
      pendientePen,
      porcentajeCobrado: totalClientes > 0 ? Math.round((clientesPagados / totalClientes) * 100) : 0
    };
  }, [lotesFiltrados, cotizacionKambista.venta]);

  /**
   * Registrar Pago simplificado: Estado (Pagado / Parcial / No pagado), Moneda (USD o PEN),
   * Cantidad exacta (sin conversión de tipo de cambio), Checklist de WRs y Nota opcional.
   */
  const registrarPago = useCallback(
    (params: {
      loteId: string;
      estadoPago?: 'PAGADO' | 'PARCIAL' | 'FALTA';
      wrIdsSeleccionados: string[];
      moneda: 'USD' | 'PEN';
      montoTotalPagado: number;
      metodoPago?: MetodoPagoCobro;
      numeroOperacion?: string;
      comprobanteUrl?: string;
      voucherKey?: string;
      tipoCambioUsado?: number;
      notas?: string;
      registradoPor?: string;
      voucherItem?: VoucherCobroItem;
    }) => {
      const fechaNow = new Date().toLocaleString('es-PE', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      });

      const montoClean = Math.max(0, Math.round((Number(params.montoTotalPagado) || 0) * 100) / 100);
      const notaLimpia = params.notas?.trim() || undefined;

      setLotes((prevLotes) => {
        return prevLotes.map((lote) => {
          if (lote.id !== params.loteId) return lote;

          // Determinar estado final
          const estadoSolicitado: 'PAGADO' | 'PARCIAL' | 'FALTA' =
            params.estadoPago ||
            (params.wrIdsSeleccionados.length >= lote.itemsWR.length
              ? 'PAGADO'
              : params.wrIdsSeleccionados.length === 0
              ? 'FALTA'
              : 'PARCIAL');

          if (estadoSolicitado === 'FALTA') {
            const resetWRs: ItemCobroWR[] = lote.itemsWR.map((item) => ({
              ...item,
              estadoPago: 'FALTA' as const,
              pagadoEn: undefined,
              montoPagadoUsd: undefined,
              montoPagadoPen: undefined,
            }));

            return {
              ...lote,
              itemsWR: resetWRs,
              totalPagadoUsd: 0,
              totalPagadoPen: 0,
              monedaPago: undefined,
              montoPagado: 0,
              totalPendienteUsd: Math.round(lote.totalPrecioUsd * 100) / 100,
              estadoGlobalPago: 'FALTA' as const,
              observacionesLote: notaLimpia ?? lote.observacionesLote,
              actualizadoEn: new Date().toISOString()
            };
          }

          const selectedSet = new Set(
            params.wrIdsSeleccionados.length > 0
              ? params.wrIdsSeleccionados
              : estadoSolicitado === 'PAGADO'
              ? lote.itemsWR.map((w) => w.id)
              : []
          );

          const isReplacingFullPayment = estadoSolicitado === 'PAGADO' && params.wrIdsSeleccionados.length === lote.itemsWR.length;
          const pagoRefId = `PAG-${Date.now()}`;
          const selectedCount = Math.max(1, selectedSet.size);
          const perWrPenShare = params.moneda === 'PEN' ? Math.round((montoClean / selectedCount) * 100) / 100 : undefined;

          const updatedWRs: ItemCobroWR[] = lote.itemsWR.map((item) => {
            const isSelected = selectedSet.has(item.id);
            if (!isSelected) {
              // En pagos parciales conservar WRs que ya estaban pagados previamente
              if (estadoSolicitado === 'PARCIAL' && item.estadoPago === 'PAGADO') {
                return item;
              }
              return {
                ...item,
                estadoPago: 'FALTA' as const,
                pagadoEn: undefined,
              };
            }
            return {
              ...item,
              estadoPago: 'PAGADO' as const,
              pagadoEn: fechaNow,
              pagoId: pagoRefId,
              montoPagadoUsd: params.moneda === 'USD' ? item.precioUsd : item.montoPagadoUsd,
              montoPagadoPen: params.moneda === 'PEN' ? perWrPenShare : item.montoPagadoPen,
            };
          });

          const sumaNoMarcadosUsd = updatedWRs.reduce(
            (acc, w) => (w.estadoPago === 'PAGADO' ? acc : acc + w.precioUsd),
            0
          );

          // Acumular pagos sin borrar abonos previos realizados en la otra moneda
          const prevPaidUsd = isReplacingFullPayment ? 0 : lote.totalPagadoUsd || 0;
          const prevPaidPen = isReplacingFullPayment ? 0 : lote.totalPagadoPen || 0;
          const totalPagadoUsd =
            params.moneda === 'USD'
              ? Math.round((prevPaidUsd + montoClean) * 100) / 100
              : prevPaidUsd;
          const totalPagadoPen =
            params.moneda === 'PEN'
              ? Math.round((prevPaidPen + montoClean) * 100) / 100
              : prevPaidPen;

          let totalPendienteUsd = 0;
          if (estadoSolicitado === 'PAGADO') {
            totalPendienteUsd = 0;
          } else if (params.moneda === 'USD') {
            totalPendienteUsd = Math.max(
              0,
              Math.round((lote.totalPrecioUsd - totalPagadoUsd) * 100) / 100
            );
          } else {
            totalPendienteUsd =
              sumaNoMarcadosUsd > 0 && sumaNoMarcadosUsd < lote.totalPrecioUsd
                ? Math.round(sumaNoMarcadosUsd * 100) / 100
                : Math.max(0, Math.round((lote.totalPrecioUsd - totalPagadoUsd) * 100) / 100);
          }

          return {
            ...lote,
            itemsWR: updatedWRs,
            totalPagadoUsd,
            totalPagadoPen,
            monedaPago: params.moneda,
            montoPagado: params.moneda === 'USD' ? totalPagadoUsd : totalPagadoPen,
            totalPendienteUsd,
            estadoGlobalPago: estadoSolicitado,
            observacionesLote: notaLimpia !== undefined ? notaLimpia : lote.observacionesLote,
            actualizadoEn: new Date().toISOString()
          };
        });
      });

      const targetLote = lotes.find((l) => l.id === params.loteId);
      const resolvedEstadoPago =
        params.estadoPago ||
        (targetLote && params.wrIdsSeleccionados.length >= targetLote.itemsWR.length
          ? 'PAGADO'
          : params.wrIdsSeleccionados.length === 0
          ? 'FALTA'
          : 'PARCIAL');
      const resolvedSelectedIds =
        params.wrIdsSeleccionados.length > 0
          ? params.wrIdsSeleccionados
          : resolvedEstadoPago === 'PAGADO' && targetLote
          ? targetLote.itemsWR.map((w) => w.id)
          : [];
      const wrsCodes = targetLote
        ? targetLote.itemsWR
            .filter((w) => resolvedSelectedIds.includes(w.id))
            .map((w) => w.wr)
        : [];

      const nuevoPago: TransaccionPago = {
        id: `pag_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        codigoPago: `PAG-${Date.now().toString().slice(-6)}`,
        clienteNombre: targetLote ? targetLote.clienteNombre : 'CLIENTE',
        fechaPago: fechaNow,
        monedaCobrada: params.moneda,
        montoUsdTotal: params.moneda === 'USD' ? montoClean : 0,
        montoPenTotal: params.moneda === 'PEN' ? montoClean : 0,
        metodoPago: params.metodoPago || 'OTRO',
        wrsLiquidados: wrsCodes,
        registradoPor: params.registradoPor || 'Operador',
        notas: notaLimpia,
        creadoEn: new Date().toISOString()
      };

      setPagos((prev) => [nuevoPago, ...prev]);
      return nuevoPago;
    },
    [lotes]
  );

  /**
   * Registrar Entrega Física / Despacho (Titular, Familiar, Motorizado Didi/Uber/Particular)
   */
  const registrarEntrega = useCallback(
    (params: {
      loteId: string;
      wrIdsSeleccionados: string[];
      tipoRetirante: TipoRetirante;
      nombreRetirante: string;
      dniRetirante?: string;
      tipoMotorizado?: 'DIDI' | 'UBER' | 'PEDIDOSYA' | 'PROPIO' | 'OTRO';
      placaVehiculo?: string;
      observaciones?: string;
      registradoPor?: string;
    }) => {
      const fechaHoraEntrega = new Date().toLocaleString('es-PE', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      });

      const registroEntrega: RegistroEntrega = {
        tipoRetirante: params.tipoRetirante,
        nombreRetirante: params.nombreRetirante,
        dniRetirante: params.dniRetirante,
        tipoMotorizado: params.tipoMotorizado,
        placaVehiculo: params.placaVehiculo,
        fechaHoraEntrega,
        registradoPor: params.registradoPor || 'Operador',
        observaciones: params.observaciones
      };

      setLotes((prevLotes) => {
        return prevLotes.map((lote) => {
          if (lote.id !== params.loteId) return lote;

          const updatedWRs: ItemCobroWR[] = lote.itemsWR.map((item) => {
            if (!params.wrIdsSeleccionados.includes(item.id)) {
              return item;
            }

            return {
              ...item,
              estadoEntrega: 'ENTREGADO' as const,
              entregaInfo: registroEntrega,
              notas: params.observaciones
                ? `${item.notas ? item.notas + ' | ' : ''}Entrega: ${params.observaciones}`
                : item.notas
            };
          });

          let countEntregados = 0;
          updatedWRs.forEach((w) => {
            if (w.estadoEntrega === 'ENTREGADO' || w.estadoEntrega === 'RECOGIDO') {
              countEntregados++;
            }
          });

          const estadoGlobalEntrega: 'EN_ALMACEN' | 'ENTREGADO' | 'PARCIAL' =
            countEntregados === updatedWRs.length
              ? 'ENTREGADO'
              : countEntregados === 0
              ? 'EN_ALMACEN'
              : 'PARCIAL';

          return {
            ...lote,
            itemsWR: updatedWRs,
            estadoGlobalEntrega,
            actualizadoEn: new Date().toISOString()
          };
        });
      });
    },
    []
  );

  /**
   * Toggle rápido de estado de pago para un WR individual (1 solo clic, como en Excel)
   */
  const togglePagoRapidoWR = useCallback(
    (loteId: string, wrId: string) => {
      setLotes((prev) => {
        return prev.map((lote) => {
          if (lote.id !== loteId) return lote;

          const updatedWRs = lote.itemsWR.map((w) => {
            if (w.id !== wrId) return w;
            const nuevoEstado = w.estadoPago === 'PAGADO' ? 'FALTA' : 'PAGADO';
            return {
              ...w,
              estadoPago: nuevoEstado as 'PAGADO' | 'FALTA',
              pagadoEn: nuevoEstado === 'PAGADO' ? new Date().toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' }) : undefined
            };
          });

          let pagadoUsd = 0;
          let pendienteUsd = 0;
          let countPagados = 0;
          updatedWRs.forEach((w) => {
            if (w.estadoPago === 'PAGADO') {
              pagadoUsd += w.precioUsd;
              countPagados++;
            } else {
              pendienteUsd += w.precioUsd;
            }
          });

          const estadoGlobalPago: 'PAGADO' | 'FALTA' | 'PARCIAL' =
            countPagados === updatedWRs.length
              ? 'PAGADO'
              : countPagados === 0
              ? 'FALTA'
              : 'PARCIAL';

          return {
            ...lote,
            itemsWR: updatedWRs,
            totalPagadoUsd: Math.round(pagadoUsd * 100) / 100,
            totalPendienteUsd: Math.round(pendienteUsd * 100) / 100,
            estadoGlobalPago,
            actualizadoEn: new Date().toISOString()
          };
        });
      });
    },
    []
  );

  /**
   * Toggle rápido de estado de entrega para un WR individual
   */
  const toggleEntregaRapidaWR = useCallback(
    (loteId: string, wrId: string) => {
      setLotes((prev) => {
        return prev.map((lote) => {
          if (lote.id !== loteId) return lote;

          const updatedWRs = lote.itemsWR.map((w) => {
            if (w.id !== wrId) return w;
            const nuevoEstado = w.estadoEntrega === 'ENTREGADO' ? 'EN_ALMACEN' : 'ENTREGADO';
            return {
              ...w,
              estadoEntrega: nuevoEstado as 'ENTREGADO' | 'EN_ALMACEN'
            };
          });

          let countEntregados = 0;
          updatedWRs.forEach((w) => {
            if (w.estadoEntrega === 'ENTREGADO' || w.estadoEntrega === 'RECOGIDO') {
              countEntregados++;
            }
          });

          const estadoGlobalEntrega: 'EN_ALMACEN' | 'ENTREGADO' | 'PARCIAL' =
            countEntregados === updatedWRs.length
              ? 'ENTREGADO'
              : countEntregados === 0
              ? 'EN_ALMACEN'
              : 'PARCIAL';

          return {
            ...lote,
            itemsWR: updatedWRs,
            estadoGlobalEntrega,
            actualizadoEn: new Date().toISOString()
          };
        });
      });
    },
    []
  );

  /**
   * Toggle global de pago para toda la persona (1 clic para marcar todos sus WRs como PAGADO o FALTA)
   */
  const toggleGlobalPagoPersona = useCallback((loteId: string) => {
    setLotes((prev) => {
      return prev.map((lote) => {
        if (lote.id !== loteId) return lote;
        const nuevoEstado = lote.estadoGlobalPago === 'PAGADO' ? 'FALTA' : 'PAGADO';
        const isPaid = nuevoEstado === 'PAGADO';
        const hora = new Date().toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' });

        const updatedWRs = lote.itemsWR.map((w) => ({
          ...w,
          estadoPago: nuevoEstado as 'PAGADO' | 'FALTA',
          pagadoEn: isPaid ? hora : undefined
        }));

        return {
          ...lote,
          itemsWR: updatedWRs,
          totalPagadoUsd: isPaid ? lote.totalPrecioUsd : 0,
          totalPagadoPen: 0,
          monedaPago: isPaid ? 'USD' : undefined,
          montoPagado: isPaid ? lote.totalPrecioUsd : 0,
          totalPendienteUsd: isPaid ? 0 : lote.totalPrecioUsd,
          estadoGlobalPago: nuevoEstado as 'PAGADO' | 'FALTA',
          actualizadoEn: new Date().toISOString()
        };
      });
    });
  }, []);

  /**
   * Toggle global de entrega para toda la persona (1 clic para marcar todos sus WRs como ENTREGADO o EN_ALMACEN)
   */
  const toggleGlobalEntregaPersona = useCallback((loteId: string) => {
    setLotes((prev) => {
      return prev.map((lote) => {
        if (lote.id !== loteId) return lote;
        const nuevoEstado = lote.estadoGlobalEntrega === 'ENTREGADO' ? 'EN_ALMACEN' : 'ENTREGADO';

        const updatedWRs = lote.itemsWR.map((w) => ({
          ...w,
          estadoEntrega: nuevoEstado as 'ENTREGADO' | 'EN_ALMACEN'
        }));

        return {
          ...lote,
          itemsWR: updatedWRs,
          estadoGlobalEntrega: nuevoEstado as 'ENTREGADO' | 'EN_ALMACEN',
          actualizadoEn: new Date().toISOString()
        };
      });
    });
  }, []);

  /**
   * Eliminar lote / registro de cobro de una persona
   */
  const eliminarLotePersona = useCallback((loteId: string) => {
    setLotes((prev) => prev.filter((l) => l.id !== loteId));
  }, []);

  /**
   * Registrar nuevo cobro diario asignando una persona y sus WRs de warehouse
   */
  const registrarNuevoCobroPersona = useCallback(
    (params: {
      fechaLote?: string;
      clienteNombre: string;
      esCorporativo?: boolean;
      observaciones?: string;
      itemsWR: Array<{
        wr: string;
        pesoKg: number;
        precioUsd: number;
        cajaNumero?: string;
        tracking?: string;
        consignatarioNombre?: string;
        notas?: string;
      }>;
      estadoInicialPago?: 'PAGADO' | 'FALTA';
      estadoInicialEntrega?: 'EN_ALMACEN' | 'ENTREGADO';
    }) => {
      const fechaLoteNorm = params.fechaLote?.trim() || new Date().toLocaleDateString('es-PE');
      const clienteNombreNorm = params.clienteNombre.trim().toUpperCase();
      const estadoPago = params.estadoInicialPago || 'FALTA';
      const estadoEntrega = params.estadoInicialEntrega || 'EN_ALMACEN';
      const isPaid = estadoPago === 'PAGADO';

      const wrs: ItemCobroWR[] = params.itemsWR.map((item, idx) => ({
        id: `wr_${Date.now()}_${idx}_${Math.random().toString(36).substr(2, 4)}`,
        wr: item.wr.trim().toUpperCase() || `WR-${Date.now().toString().slice(-6)}`,
        cajaNumero: item.cajaNumero?.trim() || undefined,
        tracking: item.tracking?.trim() || undefined,
        pesoKg: Number(item.pesoKg) || 0,
        precioUsd: Number(item.precioUsd) || 0,
        estadoPago,
        estadoEntrega,
        consignatarioNombre: item.consignatarioNombre?.trim() || undefined,
        notas: item.notas?.trim() || undefined
      }));

      let totalPeso = 0;
      let totalUsd = 0;
      wrs.forEach((w) => {
        totalPeso += w.pesoKg;
        totalUsd += w.precioUsd;
      });

      const nuevoLote: ClienteCobroLote = {
        id: `lote_${fechaLoteNorm.replace(/[^a-zA-Z0-9]/g, '_')}_${clienteNombreNorm.replace(/[^a-zA-Z0-9]/g, '_')}_${Date.now()}`,
        clienteNombre: clienteNombreNorm,
        esCorporativo: Boolean(params.esCorporativo),
        subConsignatarios: params.esCorporativo
          ? Array.from(new Set(wrs.map((w) => w.consignatarioNombre).filter(Boolean) as string[]))
          : [],
        fechaLote: fechaLoteNorm,
        hojaExcelOrigen: fechaLoteNorm,
        itemsWR: wrs,
        totalPesoKg: Math.round(totalPeso * 100) / 100,
        totalPrecioUsd: Math.round(totalUsd * 100) / 100,
        totalPagadoUsd: isPaid ? Math.round(totalUsd * 100) / 100 : 0,
        totalPendienteUsd: isPaid ? 0 : Math.round(totalUsd * 100) / 100,
        estadoGlobalPago: estadoPago,
        estadoGlobalEntrega: estadoEntrega,
        observacionesLote: params.observaciones?.trim() || undefined,
        actualizadoEn: new Date().toISOString()
      };

      setLotes((prev) => [nuevoLote, ...prev]);

      return nuevoLote;
    },
    []
  );

  /**
   * Importar Lotes masivamente desde el parser de Excel
   */
  const importarLotesDesdeExcel = useCallback(
    (nuevosLotes: ClienteCobroLote[], modo: 'reemplazar' | 'combinar' = 'combinar') => {
      setLotes((prev) => {
        if (modo === 'reemplazar') {
          return nuevosLotes;
        }

        // Combinar evitando duplicados por id
        const map = new Map<string, ClienteCobroLote>();
        nuevosLotes.forEach((l) => map.set(l.id, l));
        prev.forEach((l) => {
          if (!map.has(l.id)) {
            map.set(l.id, l);
          }
        });
        return Array.from(map.values());
      });

      // Si hay nuevos lotes, seleccionar la fecha del primer lote importado
      if (nuevosLotes.length > 0 && nuevosLotes[0].fechaLote) {
        setFiltros((prev) => ({ ...prev, fechaLote: nuevosLotes[0].fechaLote }));
      }
    },
    []
  );

  /**
   * Obtener vista 360° histórica de cualquier cliente o corporación
   */
  /**
   * Obtiene la tarifa por kilo ($/kg) asignada o calculada para un cliente
   */
  const getTarifaCliente = useCallback(
    (clienteNombre: string): { tarifa: number; personalizada: boolean } => {
      if (!clienteNombre) return { tarifa: 7.0, personalizada: false };
      const key = clienteNombre.toUpperCase().trim();

      // 1. Si existe tarifa explícitamente configurada en el directorio 360
      if (tarifasPorCliente[key] !== undefined && tarifasPorCliente[key] > 0) {
        return { tarifa: tarifasPorCliente[key], personalizada: true };
      }

      // 2. Si no, calcular promedio histórico a partir de sus paquetes previos
      const norm = key;
      const clientLotes = lotes.filter((l) => l.clienteNombre.toUpperCase().trim() === norm);
      let totalPeso = 0;
      let totalUsd = 0;
      const esCorp = clientLotes.some((l) => l.esCorporativo);

      clientLotes.forEach((l) => {
        l.itemsWR.forEach((w) => {
          if (w.pesoKg > 0 && w.precioUsd > 0) {
            totalPeso += w.pesoKg;
            totalUsd += w.precioUsd;
          }
        });
      });

      if (totalPeso > 0 && totalUsd > 0) {
        const calculated = Math.round((totalUsd / totalPeso) * 100) / 100;
        if (calculated >= 3 && calculated <= 30) {
          return { tarifa: calculated, personalizada: false };
        }
      }

      // 3. Tarifa por defecto de mercado: $6.00/kg para corporativos, $7.00/kg para particulares
      const defaultTarifa = esCorp ? 6.0 : 7.0;
      return { tarifa: defaultTarifa, personalizada: false };
    },
    [tarifasPorCliente, lotes]
  );

  /**
   * Guarda y persiste en localStorage la tarifa personalizada por kilo ($/kg) para un cliente
   */
  const guardarTarifaCliente = useCallback(
    (clienteNombre: string, tarifa: number) => {
      if (!clienteNombre) return;
      const key = clienteNombre.toUpperCase().trim();
      setTarifasPorCliente((prev) => ({
        ...prev,
        [key]: Math.round(tarifa * 100) / 100
      }));
    },
    []
  );

  /**
   * Resumen analítico 360 de un cliente específico
   */
  const getResumenCliente360 = useCallback(
    (clienteNombre: string, paquetes?: import('@/types').Paquete[]): ResumenCliente360 | null => {
      if (!clienteNombre) return null;

      const norm = clienteNombre.trim().toUpperCase();
      const matchingLotes = lotes.filter((l) => {
        const isClient = l.clienteNombre.toUpperCase() === norm;
        const isSub = l.subConsignatarios?.some((s) => s.toUpperCase() === norm);
        return isClient || isSub;
      });

      if (matchingLotes.length === 0) {
        const { tarifa: tarifaPorKgUsd, personalizada: tarifaPersonalizada } = getTarifaCliente(clienteNombre);

        // Directorio puramente informativo: sin facturación ficticia ni tarifas arbitrarias
        return {
          clienteNombre,
          esCorporativo: false,
          totalWrsHistoricos: 0,
          totalFacturadoUsd: 0,
          totalPagadoUsd: 0,
          deudaPendienteUsd: 0,
          totalEntregados: 0,
          totalEnAlmacen: 0,
          totalPesoHistoricoKg: 0,
          tarifaPorKgUsd: tarifaPersonalizada ? tarifaPorKgUsd : 0,
          tarifaPersonalizada,
          lotesHistoricos: [],
          subConsignatarios: [],
          historialWRs: [],
          historialPagos: []
        };
      }

      const esCorporativo = matchingLotes.some((l) => l.esCorporativo);
      let totalWrsHistoricos = 0;
      let totalFacturadoUsd = 0;
      let totalPagadoUsd = 0;
      let totalPendienteUsd = 0;
      let totalEntregados = 0;
      let totalEnAlmacen = 0;
      let totalPesoHistoricoKg = 0;
      const lotesSet = new Set<string>();
      const subsSet = new Set<string>();
      const allWRs: ItemCobroWR[] = [];

      matchingLotes.forEach((l) => {
        lotesSet.add(l.fechaLote);
        l.subConsignatarios?.forEach((s) => subsSet.add(s));

        l.itemsWR.forEach((w) => {
          // Si buscamos un sub-consignatario dentro de un corporativo
          if (!l.esCorporativo || !w.consignatarioNombre || w.consignatarioNombre.toUpperCase() === norm || l.clienteNombre.toUpperCase() === norm) {
            allWRs.push(w);
            totalWrsHistoricos++;
            totalFacturadoUsd += w.precioUsd;
            totalPesoHistoricoKg += w.pesoKg || 0;

            if (w.estadoPago === 'PAGADO') {
              totalPagadoUsd += w.precioUsd;
            } else {
              totalPendienteUsd += w.precioUsd;
            }

            if (w.estadoEntrega === 'ENTREGADO' || w.estadoEntrega === 'RECOGIDO') {
              totalEntregados++;
            } else {
              totalEnAlmacen++;
            }
          }
        });
      });

      // Coincidencia exacta normalizada (evita que "JOSE" sume pagos de "JOSE PEREZ")
      const clientPagos = pagos.filter(
        (p) => p.clienteNombre.trim().toUpperCase() === norm
      );

      const { tarifa: tarifaPorKgUsd, personalizada: tarifaPersonalizada } = getTarifaCliente(clienteNombre);

      return {
        clienteNombre,
        esCorporativo,
        totalWrsHistoricos,
        totalFacturadoUsd: Math.round(totalFacturadoUsd * 100) / 100,
        totalPagadoUsd: Math.round(totalPagadoUsd * 100) / 100,
        deudaPendienteUsd: Math.round(totalPendienteUsd * 100) / 100,
        totalEntregados,
        totalEnAlmacen,
        totalPesoHistoricoKg: Math.round(totalPesoHistoricoKg * 100) / 100,
        tarifaPorKgUsd,
        tarifaPersonalizada,
        lotesHistoricos: Array.from(lotesSet),
        subConsignatarios: Array.from(subsSet),
        historialWRs: allWRs,
        historialPagos: clientPagos
      };
    },
    [lotes, pagos, getTarifaCliente]
  );

  /**
   * Resetear a datos iniciales de la empresa si es necesario
   */
  const restaurarDatosEjemplo = useCallback(() => {
    setLotes([]);
    setPagos([]);
    setTarifasPorCliente({});
    removeVersionedStorage(STORAGE_LOTES_KEY, LEGACY_COBROS_KEYS);
    removeVersionedStorage(STORAGE_PAGOS_KEY);
    removeVersionedStorage(STORAGE_TARIFAS_KEY);
  }, []);

  return {
    lotes,
    lotesFiltrados,
    pagos,
    availableFechas,
    filtros,
    setFiltros,
    cotizacionKambista,
    updateCotizacionManual,
    refreshKambistaLive,
    statsActivas,
    registrarPago,
    registrarEntrega,
    togglePagoRapidoWR,
    toggleEntregaRapidaWR,
    toggleGlobalPagoPersona,
    toggleGlobalEntregaPersona,
    eliminarLotePersona,
    registrarNuevoCobroPersona,
    importarLotesDesdeExcel,
    getResumenCliente360,
    getTarifaCliente,
    guardarTarifaCliente,
    tarifasPorCliente,
    restaurarDatosEjemplo
  };
}
