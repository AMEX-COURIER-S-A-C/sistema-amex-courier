import { describe, expect, it } from 'vitest';
import {
  countSheetsByTemplateMode,
  filterSheetsByTemplateMode,
  getDefaultProcessTypeForMode,
  resolveSheetMeta,
} from '@/features/live-sheets/utils/sheetTemplateMeta';

describe('Módulo 02 Amex Excel — Separación fija de tipos y renombrado seguro', () => {
  const sampleSheets = [
    { id: '1', titulo: 'Cotejo Rosario Vasquez', tipoProceso: 'RECEPCION_LINCE' as const, templateMode: 'COTEJO' as const },
    { id: '2', titulo: 'Consulta rapida clientes', tipoProceso: 'AUDITORIA' as const, templateMode: 'WR_LOOKUP' as const },
    { id: '3', titulo: 'Gastos oficina diciembre', tipoProceso: 'OTRO' as const, templateMode: 'BLANK' as const },
    { id: '4', titulo: 'Otro libro legado sin meta', tipoProceso: 'RECEPCION_LINCE' as const },
  ];

  it('resuelve el tipo fijo sin depender del título personalizado del archivo', () => {
    expect(resolveSheetMeta(sampleSheets[0]).mode).toBe('COTEJO');
    expect(resolveSheetMeta(sampleSheets[0]).label).toBe('Hoja de Cotejo');

    expect(resolveSheetMeta(sampleSheets[1]).mode).toBe('WR_LOOKUP');
    expect(resolveSheetMeta(sampleSheets[1]).label).toBe('Escáner WR Consulta BD');

    expect(resolveSheetMeta(sampleSheets[2]).mode).toBe('BLANK');
    expect(resolveSheetMeta(sampleSheets[2]).label).toBe('Hoja en blanco');

    expect(resolveSheetMeta(sampleSheets[3]).mode).toBe('COTEJO');
  });

  it('cuenta y filtra libros correctamente por tipo (BLANK, COTEJO, WR_LOOKUP)', () => {
    expect(countSheetsByTemplateMode(sampleSheets)).toEqual({
      ALL: 4,
      COTEJO: 2,
      WR_LOOKUP: 1,
      BLANK: 1,
    });

    expect(filterSheetsByTemplateMode(sampleSheets, 'ALL')).toHaveLength(4);
    expect(filterSheetsByTemplateMode(sampleSheets, 'COTEJO').map((s) => s.id)).toEqual(['1', '4']);
    expect(filterSheetsByTemplateMode(sampleSheets, 'WR_LOOKUP').map((s) => s.id)).toEqual(['2']);
    expect(filterSheetsByTemplateMode(sampleSheets, 'BLANK').map((s) => s.id)).toEqual(['3']);
  });

  it('asigna el tipoProceso por defecto correcto para cada plantilla fija', () => {
    expect(getDefaultProcessTypeForMode('BLANK')).toBe('OTRO');
    expect(getDefaultProcessTypeForMode('WR_LOOKUP')).toBe('AUDITORIA');
    expect(getDefaultProcessTypeForMode('COTEJO')).toBe('RECEPCION_LINCE');
  });
});
