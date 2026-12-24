import { describe, expect, it } from 'vitest';
import { formatModuleName } from '@/lib/audit/activityTracker';

describe('Gobernanza 360° & Activity Tracker', () => {
  it('normaliza correctamente los tabIds de los 18 módulos al nombre canónico de auditoría', () => {
    expect(formatModuleName('dashboard')).toBe('PANEL_OPERATIVO');
    expect(formatModuleName('live-sheets')).toBe('AMEX_EXCEL');
    expect(formatModuleName('mm-lince')).toBe('INVENTARIO');
    expect(formatModuleName('cobros-armar-planilla')).toBe('COBROS');
    expect(formatModuleName('scanner-slotting')).toBe('ESCANER');
    expect(formatModuleName('manifiestos-tib-historial')).toBe('MANIFIESTOS_TIB');
    expect(formatModuleName('despacho-rutas')).toBe('DESPACHO_RUTAS');
    expect(formatModuleName('invoices-usa')).toBe('INVOICES_USA');
    expect(formatModuleName('formato-entrega')).toBe('FORMATO_ENTREGA');
    expect(formatModuleName('admin-usuarios')).toBe('USUARIOS');
    expect(formatModuleName('auditoria')).toBe('AUDITORIA');
  });
});
