'use client';

import { useEffect } from 'react';

export const APP_TITLE_BASE = 'SISTEMA AMEX COURIER';
const APP_TITLE_SHORT = 'AMEX';

const TAB_TITLE_LABELS: Record<string, string> = {
  dashboard: 'Inicio',
  'live-sheets': 'AMEX Excel',
  'mm-lince': 'Inventario',
  'mm-inventory': 'Inventario',
  'fico-cobros': 'Cobros',
  'cobros-diario': 'Diario · Cobros',
  'cobros-armar-planilla': 'Armar Planilla · Cobros',
  'cobros-rapidos': 'Cobros Rápidos · Cobros',
  'directorio-clientes': 'Clientes 360',
  'clientes-360': 'Clientes 360',
  'mobile-scanner': 'Escáner',
  'scanner-slotting': 'Asignar · Escáner',
  'scanner-lookup': 'Localizar · Escáner',
  'scanner-delivery': 'Despachar · Escáner',
  'scanner-relocate': 'Reasignar · Escáner',
  'scanner-masivo': 'Masivo · Escáner',
  'dni-matrix': 'Matriz DNI',
  'rotulos-a4': 'Rótulos A4',
  'boletas-shalom': 'Boletas Shalom',
  'formato-entrega': 'Formato de Entrega',
  'invoices-usa': 'Invoices USA',
  invoices: 'Invoices USA',
  'info-amex': 'Info AMEX',
  'completar-inventario': 'Completar Inventario',
  auditoria: 'Auditoría',
  'admin-usuarios': 'Usuarios y Roles',
  'despacho-rutas': 'Despacho y Rutas',
  'manifiestos-tib': 'Manifiestos TIB',
  'manifiestos-tib-historial': 'Historial · Manifiestos TIB',
  'control-miami': 'Control Miami',
  'control-miami-analitica': 'Analítica · Control Miami',
  configuracion: 'Configuración',
  herramientas: 'Herramientas',
  'herramientas-separador': 'Separador de WRs · Herramientas',
  'herramientas-comparador': 'Comparador de WRs · Herramientas',
};

export interface DocumentTitleOptions {
  tab?: string;
  subLabel?: string | null;
  detail?: string | null;
}

export function getTabTitleLabel(tab?: string): string {
  if (!tab) return '';
  return TAB_TITLE_LABELS[tab] || '';
}

/**
 * Genera el título dinámico de la pestaña del navegador.
 * Ejemplos:
 * - { tab: 'live-sheets', detail: 'catalina licas 28 12' } => "catalina licas 28 12 · AMEX Excel"
 * - { tab: 'mm-lince', subLabel: 'Movimientos' } => "Movimientos · Inventario · AMEX"
 * - { tab: 'dashboard' } => "Inicio · SISTEMA AMEX COURIER"
 */
export function formatDocumentTitle({
  tab,
  subLabel,
  detail,
}: DocumentTitleOptions): string {
  const baseLabel = getTabTitleLabel(tab);
  const cleanDetail = (detail || '').trim();
  const cleanSub = (subLabel || '').trim();

  if (cleanDetail && baseLabel) {
    return `${cleanDetail} · ${baseLabel}`;
  }
  if (cleanDetail) {
    return `${cleanDetail} · ${APP_TITLE_SHORT}`;
  }
  if (cleanSub && baseLabel) {
    return `${cleanSub} · ${baseLabel} · ${APP_TITLE_SHORT}`;
  }
  if (baseLabel) {
    return `${baseLabel} · ${APP_TITLE_BASE}`;
  }
  return APP_TITLE_BASE;
}

/**
 * Actualiza `document.title` cuando el contexto de la vista cambia,
 * restaurando `restoreTitle` (o el título previo) al desmontar.
 */
export function useDocumentTitle(title: string | null | undefined, restoreTitle?: string): void {
  useEffect(() => {
    if (typeof document === 'undefined' || !title) return;
    const prev = document.title;
    document.title = title;
    return () => {
      if (restoreTitle) {
        document.title = restoreTitle;
      } else if (document.title === title && prev) {
        document.title = prev;
      }
    };
  }, [title, restoreTitle]);
}
