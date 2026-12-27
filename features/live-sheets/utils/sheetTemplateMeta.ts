import type { HojaCotejo, TipoProcesoCotejo } from '@/types';
import { resolveSheetTemplateMode } from '../services/sheets.service';
import type { SheetTemplateMode } from '../types';

export type SheetTypeFilter = 'ALL' | SheetTemplateMode;

export interface SheetTemplateMetaInfo {
  mode: SheetTemplateMode;
  label: string;
  shortLabel: string;
  defaultTitle: string;
  badgeBg: string;
  badgeBorder: string;
  badgeColor: string;
  iconColor: string;
}

export const SHEET_TEMPLATE_META: Record<SheetTemplateMode, SheetTemplateMetaInfo> = {
  BLANK: {
    mode: 'BLANK',
    label: 'Hoja en blanco',
    shortLabel: 'En blanco',
    defaultTitle: 'Hoja en blanco',
    badgeBg: '#f1f5f9',
    badgeBorder: '#cbd5e1',
    badgeColor: '#334155',
    iconColor: '#64748b',
  },
  COTEJO: {
    mode: 'COTEJO',
    label: 'Hoja de Cotejo',
    shortLabel: 'Hoja de Cotejo',
    defaultTitle: 'Hoja de Cotejo',
    badgeBg: '#ecfdf5',
    badgeBorder: '#86efac',
    badgeColor: '#166534',
    iconColor: '#0f9d58',
  },
  WR_LOOKUP: {
    mode: 'WR_LOOKUP',
    label: 'Escáner WR Consulta BD',
    shortLabel: 'Escáner WR',
    defaultTitle: 'Escáner WR Consulta BD',
    badgeBg: '#eff6ff',
    badgeBorder: '#93c5fd',
    badgeColor: '#1e40af',
    iconColor: '#1a73e8',
  },
};

export const SHEET_TYPE_FILTER_ORDER: SheetTypeFilter[] = [
  'ALL',
  'COTEJO',
  'WR_LOOKUP',
  'BLANK',
];

/**
 * Resuelve de forma inmutable la plantilla real de un libro/hoja
 * (nunca depende del título que el usuario le ponga).
 */
export function resolveSheetMeta(
  sheet: Pick<HojaCotejo, 'tipoProceso'> & { templateMode?: SheetTemplateMode }
): SheetTemplateMetaInfo {
  const mode = resolveSheetTemplateMode(sheet.tipoProceso, sheet.templateMode);
  return SHEET_TEMPLATE_META[mode];
}

export function filterSheetsByTemplateMode<
  T extends Pick<HojaCotejo, 'tipoProceso'> & { templateMode?: SheetTemplateMode },
>(sheets: T[], filter: SheetTypeFilter): T[] {
  if (filter === 'ALL') return sheets;
  return sheets.filter((s) => resolveSheetMeta(s).mode === filter);
}

export function countSheetsByTemplateMode<
  T extends Pick<HojaCotejo, 'tipoProceso'> & { templateMode?: SheetTemplateMode },
>(sheets: T[]): Record<SheetTypeFilter, number> {
  const counts: Record<SheetTypeFilter, number> = {
    ALL: sheets.length,
    BLANK: 0,
    COTEJO: 0,
    WR_LOOKUP: 0,
  };
  for (const sheet of sheets) {
    const mode = resolveSheetMeta(sheet).mode;
    counts[mode]++;
  }
  return counts;
}

export function getDefaultProcessTypeForMode(mode: SheetTemplateMode): TipoProcesoCotejo {
  if (mode === 'BLANK') return 'OTRO';
  if (mode === 'WR_LOOKUP') return 'AUDITORIA';
  return 'RECEPCION_LINCE';
}
