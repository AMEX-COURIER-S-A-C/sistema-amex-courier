import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import type { Paquete } from '@/types';
import {
  detectPackageConflict,
  formatAmexStatusLabel,
  formatConflictDialogMessage,
  type PackageConflictDetails,
} from '@/lib/inventory/optimisticLock';

function makeBasePackage(overrides: Partial<Paquete> = {}): Paquete {
  return {
    id: 'pkg-1',
    numeroReciboBodega: 'WR-100250',
    tracking: 'TRK-001',
    tipoEmpaque: 'CAJA',
    numeroFactura: '',
    nombreConsignatario: 'JUAN PEREZ',
    descripcion: 'ELECTRONICOS',
    pesoKg: 4.5,
    ubicacionActual: 'AmexLince',
    anaquel: 'A1',
    piso: 'P1',
    posicionEstante: 'A1-P1',
    metodoEntrega: 'CarroAmexDomicilio',
    estadoTib: 'EnAlmacen',
    estadoEntrega: 'EnAlmacen',
    estadoAmex: 'en_almacen',
    facturaPdfUrl: '',
    usuarioEmail: 'ops@amex.pe',
    creadoEn: '2026-04-10T10:00:00.000Z',
    actualizadoEn: '2026-04-10T12:00:00.000Z',
    ...overrides,
  };
}

function mapTestRow(row: Record<string, unknown>): Paquete {
  return makeBasePackage({
    id: String(row.id || 'pkg-1'),
    numeroReciboBodega: String(row.numero_recibo_bodega || 'WR-100250'),
    estadoAmex: (row.estado_amex as Paquete['estadoAmex']) || 'en_almacen',
    posicionEstante: String(row.posicion_estante || 'A1-P1'),
    ubicacionActual: (row.ubicacion_actual as Paquete['ubicacionActual']) || 'AmexLince',
    tipoEntrega: row.tipo_entrega as Paquete['tipoEntrega'],
    detalleEntrega: row.detalle_entrega ? String(row.detalle_entrega) : undefined,
    actualizadoEn: String(row.actualizado_en || '2026-04-10T12:00:00.000Z'),
  });
}

describe('Inventario — Bloqueo Optimista (Optimistic Locking al Guardar)', () => {
  describe('formatAmexStatusLabel', () => {
    it('formatea los estados operativos AMEX a etiquetas legibles', () => {
      expect(formatAmexStatusLabel('en_almacen')).toBe('En Almacén');
      expect(formatAmexStatusLabel('recibido')).toBe('En Almacén');
      expect(formatAmexStatusLabel('listo_recojo')).toBe('En Almacén');
      expect(formatAmexStatusLabel('en_ruta')).toBe('En Ruta');
      expect(formatAmexStatusLabel('entregado')).toBe('Entregado');
    });
  });

  describe('detectPackageConflict', () => {
    it('retorna null cuando la fila en BD coincide con la versión abierta en el modal', () => {
      const expected = makeBasePackage();
      const freshRow = {
        id: 'pkg-1',
        numero_recibo_bodega: 'WR-100250',
        estado_amex: 'en_almacen',
        posicion_estante: 'A1-P1',
        ubicacion_actual: 'AmexLince',
        actualizado_en: '2026-04-10T12:00:00.300Z', // dentro del margen de 500ms
        eliminado_en: null,
      };

      expect(detectPackageConflict(expected, freshRow, mapTestRow)).toBeNull();
    });

    it('normaliza alias legados (recibido / listo_recojo) equivalentes a en_almacen sin falso conflicto', () => {
      const expected = makeBasePackage({ estadoAmex: 'recibido' });
      const freshRow = {
        id: 'pkg-1',
        numero_recibo_bodega: 'WR-100250',
        estado_amex: 'en_almacen',
        posicion_estante: 'A1-P1',
        ubicacion_actual: 'AmexLince',
        actualizado_en: '2026-04-10T12:00:00.000Z',
        eliminado_en: null,
      };

      expect(detectPackageConflict(expected, freshRow, mapTestRow)).toBeNull();
    });

    it('detecta conflicto cuando otro usuario marcó el WR como Entregado con modalidad', () => {
      const expected = makeBasePackage({ estadoAmex: 'en_almacen' });
      const freshRow = {
        id: 'pkg-1',
        numero_recibo_bodega: 'WR-100250',
        estado_amex: 'entregado',
        posicion_estante: 'A1-P1',
        ubicacion_actual: 'Entregado',
        tipo_entrega: 'Agencia',
        detalle_entrega: 'SHALOM',
        actualizado_en: '2026-04-10T12:05:00.000Z',
        eliminado_en: null,
      };

      const conflict = detectPackageConflict(expected, freshRow, mapTestRow);
      expect(conflict).not.toBeNull();
      expect(conflict?.deleted).toBe(false);
      expect(conflict?.freshPackage?.estadoAmex).toBe('entregado');
      expect(conflict?.changedFields).toContain('Estado AMEX: En Almacén → Entregado');
      expect(conflict?.changedFields).toContain('Sede/Destino: AmexLince → Entregado');
      expect(conflict?.changedFields).toContain('Modalidad de entrega: Agencia (SHALOM)');
    });

    it('detecta conflicto cuando otro usuario trasladó el WR a otro anaquel/piso', () => {
      const expected = makeBasePackage({ posicionEstante: 'A1-P1' });
      const freshRow = {
        id: 'pkg-1',
        numero_recibo_bodega: 'WR-100250',
        estado_amex: 'en_almacen',
        posicion_estante: 'B3-P2',
        ubicacion_actual: 'AmexLince',
        actualizado_en: '2026-04-10T12:02:00.000Z',
        eliminado_en: null,
      };

      const conflict = detectPackageConflict(expected, freshRow, mapTestRow);
      expect(conflict).not.toBeNull();
      expect(conflict?.changedFields).toContain('Ubicación física: A1-P1 → B3-P2');
      expect(conflict?.freshPackage?.posicionEstante).toBe('B3-P2');
    });

    it('detecta conflicto por actualizado_en más reciente aunque otros campos secundarios hayan cambiado', () => {
      const expected = makeBasePackage({ actualizadoEn: '2026-04-10T12:00:00.000Z' });
      const freshRow = {
        id: 'pkg-1',
        numero_recibo_bodega: 'WR-100250',
        estado_amex: 'en_almacen',
        posicion_estante: 'A1-P1',
        ubicacion_actual: 'AmexLince',
        actualizado_en: '2026-04-10T12:00:05.000Z',
        eliminado_en: null,
      };

      const conflict = detectPackageConflict(expected, freshRow, mapTestRow);
      expect(conflict).not.toBeNull();
      expect(conflict?.changedFields).toEqual([
        'Otro usuario actualizó los datos de este WR recientemente',
      ]);
    });

    it('detecta conflicto cuando el WR fue enviado a la papelera (soft delete) o no existe', () => {
      const expected = makeBasePackage();

      const softDeleted = detectPackageConflict(
        expected,
        {
          id: 'pkg-1',
          eliminado_en: '2026-04-10T12:10:00.000Z',
        },
        mapTestRow
      );
      expect(softDeleted?.deleted).toBe(true);
      expect(softDeleted?.freshPackage).toBeNull();
      expect(softDeleted?.changedFields[0]).toMatch(/papelera/i);

      const missingRow = detectPackageConflict(expected, null, mapTestRow);
      expect(missingRow?.deleted).toBe(true);
      expect(missingRow?.freshPackage).toBeNull();
    });
  });

  describe('formatConflictDialogMessage', () => {
    it('formatea un mensaje claro para un único WR modificado', () => {
      const conflict: PackageConflictDetails = {
        packageId: 'pkg-1',
        wr: 'WR-100250',
        expectedPackage: makeBasePackage(),
        freshPackage: makeBasePackage({ estadoAmex: 'entregado' }),
        deleted: false,
        changedFields: ['Estado AMEX: En Almacén → Entregado'],
        updatedAtLabel: '10/04, 12:05:00',
      };

      const msg = formatConflictDialogMessage([conflict]);
      expect(msg).toContain('WR #WR-100250');
      expect(msg).toContain('Estado AMEX: En Almacén → Entregado');
      expect(msg).toContain('guardado se canceló por seguridad');
    });

    it('formatea un mensaje claro para un WR eliminado', () => {
      const conflict: PackageConflictDetails = {
        packageId: 'pkg-1',
        wr: 'WR-100250',
        expectedPackage: makeBasePackage(),
        freshPackage: null,
        deleted: true,
        changedFields: ['El paquete fue enviado a la papelera (eliminado) por otro usuario'],
      };

      const msg = formatConflictDialogMessage([conflict]);
      expect(msg).toContain('ya no está activo en inventario');
      expect(msg).toContain('No se aplicó tu cambio');
    });

    it('resume y trunca correctamente cuando hay más de 5 WRs en conflicto (traslado en lote)', () => {
      const conflicts: PackageConflictDetails[] = Array.from({ length: 7 }, (_, i) => ({
        packageId: `pkg-${i}`,
        wr: `WR-200${i}`,
        expectedPackage: makeBasePackage({ id: `pkg-${i}`, numeroReciboBodega: `WR-200${i}` }),
        freshPackage: makeBasePackage({ id: `pkg-${i}`, numeroReciboBodega: `WR-200${i}`, estadoAmex: 'entregado' }),
        deleted: false,
        changedFields: ['Estado AMEX: En Almacén → Entregado'],
      }));

      const msg = formatConflictDialogMessage(conflicts);
      expect(msg).toContain('7 paquete(s) fueron modificados');
      expect(msg).toContain('WR #WR-2000');
      expect(msg).toContain('WR #WR-2004');
      expect(msg).not.toContain('WR #WR-2005');
      expect(msg).toContain('… y 2 paquete(s) más.');
    });
  });

  describe('Cobertura en useInventoryData.ts', () => {
    it('verifica frescura optimista en los 4 flujos de escritura de Inventario', () => {
      const hookPath = path.resolve(
        process.cwd(),
        'features/inventory/hooks/useInventoryData.ts'
      );
      const source = fs.readFileSync(hookPath, 'utf-8');

      const occurrences = source.match(/inventoryService\.verifyPackagesFreshness\(/g) || [];
      expect(occurrences.length).toBeGreaterThanOrEqual(4);
      expect(source).toContain('applyConflictFreshPackages(freshness.conflicts)');
      expect(source).toContain('formatConflictDialogMessage(freshness.conflicts)');
    });
  });
});
