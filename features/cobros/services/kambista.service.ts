import type { TipoCambioConfig, CotizacionKambista } from '../types';
import { z } from 'zod';
import { readVersionedStorage, writeVersionedStorage } from '@/lib/storage/versionedStorage';

const STORAGE_KEY = 'amex_tipo_cambio_config';

const TipoCambioConfigSchema: z.ZodType<TipoCambioConfig> = z.object({
  compra: z.number().positive(),
  venta: z.number().positive(),
  actualizadoEn: z.string(),
  origen: z.enum(['KAMBISTA_LIVE', 'MANUAL_OPERADOR', 'DEFAULT', 'MANUAL']),
});

const TIPO_CAMBIO_STORAGE_CONFIG = {
  key: STORAGE_KEY,
  version: 1,
  schema: TipoCambioConfigSchema,
};

const DEFAULT_COTIZACION: TipoCambioConfig = {
  compra: 3.750,
  venta: 3.800,
  actualizadoEn: new Date().toISOString(),
  origen: 'DEFAULT'
};

export const TipoCambioService = {
  /**
   * Obtiene la cotización actual guardada en memoria/localStorage o por defecto
   */
  getCotizacionActual(): TipoCambioConfig {
    return readVersionedStorage(TIPO_CAMBIO_STORAGE_CONFIG, DEFAULT_COTIZACION);
  },

  /**
   * Guarda una cotización personalizada fijada por el operador para el turno
   */
  setCotizacionManual(compra: number, venta: number): TipoCambioConfig {
    const updated: TipoCambioConfig = {
      compra: Number(compra) || DEFAULT_COTIZACION.compra,
      venta: Number(venta) || DEFAULT_COTIZACION.venta,
      actualizadoEn: new Date().toISOString(),
      origen: 'MANUAL_OPERADOR'
    };
    writeVersionedStorage(TIPO_CAMBIO_STORAGE_CONFIG, updated);
    return updated;
  },

  /**
   * Retorna la cotización actual sin llamadas externas fallidas
   */
  async fetchLiveExchangeRate(): Promise<TipoCambioConfig> {
    return this.getCotizacionActual();
  },

  /**
   * Convierte un monto en dólares (USD) a soles peruanos (PEN) usando el tipo de cambio venta
   */
  convertUsdToPen(amountUsd: number, tc?: number): number {
    if (typeof tc === 'number' && tc <= 0) return 0;
    const activeTc = typeof tc === 'number' && tc > 0 ? tc : this.getCotizacionActual().venta;
    return Math.round(amountUsd * activeTc * 100) / 100;
  },

  /**
   * Convierte un monto en soles (PEN) a dólares (USD) usando el tipo de cambio
   */
  convertPenToUsd(amountPen: number, tc?: number): number {
    if (typeof tc === 'number' && tc <= 0) return 0;
    const activeTc = typeof tc === 'number' && tc > 0 ? tc : this.getCotizacionActual().venta;
    if (!activeTc || activeTc <= 0) return 0;
    return Math.round((amountPen / activeTc) * 100) / 100;
  },

  /**
   * Formatea un valor monetario en Dólares ($ 0.00)
   */
  formatUsd(amount: number): string {
    const val = typeof amount === 'number' && !isNaN(amount) ? amount : 0;
    return `$ ${val.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  },

  /**
   * Formatea un valor monetario en Soles (S/ 0.00)
   */
  formatPen(amount: number): string {
    const val = typeof amount === 'number' && !isNaN(amount) ? amount : 0;
    return `S/ ${val.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
};

// Alias de retrocompatibilidad
export const KambistaService = TipoCambioService;
