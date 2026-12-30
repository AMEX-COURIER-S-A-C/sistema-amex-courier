import { describe, expect, it } from 'vitest';
import {
  calculateActaTotals,
  createEmptyActaItem,
  createManualActaItem,
  deserializeHistorialPaquetes,
  formatPesoKg,
  mergeTibMatchResults,
  normalizeActaWrCode,
  parseRawWrInput,
  resolveActaCargoText,
  sanitizeActaRecibidoDni,
  sortActaItemsByConsignatario,
  syncPaquetesDetalle,
} from '@/features/formato-entrega/utils/actaPackages';
import { DEFAULT_ACTA_DATA, MAX_ACTA_PAQUETES, type ActaPaqueteItem } from '@/features/formato-entrega/types';

describe('Módulo 10 Formato de Entrega — Cruce TIB (VPS RAM) y Tabla en Columnas', () => {
  it('normaliza códigos cortos y extrae listas pegadas respetando orden y duplicados', () => {
    expect(normalizeActaWrCode('492027')).toBe('WR000492027');
    expect(normalizeActaWrCode('wr492030')).toBe('WR000492030');
    expect(normalizeActaWrCode('WR000512831')).toBe('WR000512831');

    const parsed = parseRawWrInput('492027\nWR000492030, 492027;\twr492049  ');
    expect(parsed).toEqual([
      'WR000492027',
      'WR000492030',
      'WR000492027',
      'WR000492049',
    ]);
  });

  it('cruza la respuesta de /api/cobros/cruzar-planilla respetando el orden pegado y reportando sin_match', () => {
    const initial: ActaPaqueteItem[] = [
      createEmptyActaItem('WR000512831'),
      createEmptyActaItem('WR000999999'),
      createEmptyActaItem('WR000491681'),
      createEmptyActaItem('WR000512831'), // repetido multibulto
    ];

    const apiFilas = [
      {
        wr: 'WR000512831',
        cliente: 'AMEX CARLOS GAMBOA',
        tracking: '9D29',
        tipo: 'CAJA',
        pesoTotal: 2.82,
        encontrado: true,
        detalles: [
          {
            wr: 'WR000512831',
            cliente: 'AMEX CARLOS GAMBOA',
            tracking: '9D29',
            tipo: 'CAJA',
            peso: 2.82,
            encontrado: true,
          },
        ],
      },
      {
        wr: 'WR000999999',
        cliente: 'SIN CLIENTE',
        tracking: '',
        tipo: 'CAJA',
        pesoTotal: null,
        encontrado: false,
        detalles: [
          {
            wr: 'WR000999999',
            cliente: '',
            tracking: '',
            tipo: '',
            peso: null,
            encontrado: false,
          },
        ],
      },
      {
        wr: 'WR000491681',
        cliente: 'AMEX MICHAEL NIETO',
        tracking: 'MICHAEL14',
        tipo: 'SOBRE',
        pesoTotal: 1.12,
        encontrado: true,
        detalles: [
          {
            wr: 'WR000491681',
            cliente: 'AMEX MICHAEL NIETO',
            tracking: 'MICHAEL14',
            tipo: 'SOBRE',
            peso: 1.12,
            encontrado: true,
          },
        ],
      },
    ];

    const result = mergeTibMatchResults(initial, apiFilas);

    expect(result.matchedCount).toBe(3);
    expect(result.notFoundWrs).toEqual(['WR000999999']);
    expect(result.items.map((i) => i.wr)).toEqual([
      'WR000512831',
      'WR000999999',
      'WR000491681',
      'WR000512831',
    ]);

    expect(result.items[0]).toEqual({
      wr: 'WR000512831',
      consignatario: 'AMEX CARLOS GAMBOA',
      tracking: '9D29',
      tipo: 'CAJA',
      pesoKg: 2.82,
      matchStatus: 'matched',
    });

    expect(result.items[1]).toEqual({
      wr: 'WR000999999',
      consignatario: '',
      tracking: '',
      tipo: '',
      pesoKg: null,
      matchStatus: 'not_found',
    });

    expect(result.items[2].tipo).toBe('SOBRE');
    expect(result.items[3].consignatario).toBe('AMEX CARLOS GAMBOA');

    const totals = calculateActaTotals(result.items);
    expect(totals.totalPaquetes).toBe(4);
    expect(totals.totalPesoKg).toBe(6.76);
    expect(totals.conPesoCount).toBe(3);
    expect(totals.matchedCount).toBe(3);
    expect(totals.notFoundCount).toBe(1);
    expect(formatPesoKg(2.8)).toBe('2.80');
    expect(formatPesoKg(null)).toBe('—');
  });

  it('preserva ediciones manuales en WRs que no se encuentran en TIB', () => {
    const manualItem: ActaPaqueteItem = {
      wr: 'WR000888777',
      consignatario: 'CLIENTE MANUAL',
      tracking: 'TRK-01',
      tipo: 'BOLSA',
      pesoKg: 1.5,
      matchStatus: 'manual',
    };

    const result = mergeTibMatchResults([manualItem], [
      {
        wr: 'WR000888777',
        encontrado: false,
        detalles: [{ wr: 'WR000888777', encontrado: false }],
      },
    ]);

    expect(result.items[0]).toEqual(manualItem);
  });

  it('ordena alfabéticamente por Consignatario dejando vacíos al final', () => {
    const sorted = sortActaItemsByConsignatario([
      { wr: 'WR000000003', consignatario: '', tracking: '', tipo: '', pesoKg: null, matchStatus: 'not_found' },
      { wr: 'WR000000002', consignatario: 'ZULEMA PEREZ', tracking: '', tipo: 'CAJA', pesoKg: 1, matchStatus: 'matched' },
      { wr: 'WR000000001', consignatario: 'AMEX ANA', tracking: '', tipo: 'CAJA', pesoKg: 2, matchStatus: 'matched' },
    ]);

    expect(sorted.map((i) => i.wr)).toEqual([
      'WR000000001',
      'WR000000002',
      'WR000000003',
    ]);
  });

  it('mantiene compatibilidad hacia atrás con historial legacy string[] y formato nuevo de objetos', () => {
    const legacy = deserializeHistorialPaquetes(['459980', 'WR000459791']);
    expect(legacy.paquetes).toEqual(['WR000459980', 'WR000459791']);
    expect(legacy.paquetesDetalle).toHaveLength(2);
    expect(legacy.paquetesDetalle[0].matchStatus).toBe('pending');

    const modern = deserializeHistorialPaquetes([
      {
        wr: 'WR000512831',
        consignatario: 'AMEX CARLOS GAMBOA',
        tracking: '9D29',
        tipo: 'CAJA',
        pesoKg: 2.82,
        matchStatus: 'matched',
      },
    ]);
    expect(modern.paquetes).toEqual(['WR000512831']);
    expect(modern.paquetesDetalle[0].consignatario).toBe('AMEX CARLOS GAMBOA');
    expect(modern.paquetesDetalle[0].pesoKg).toBe(2.82);

    const synced = syncPaquetesDetalle(['WR000512831', 'WR000512839'], modern.paquetesDetalle);
    expect(synced).toHaveLength(2);
    expect(synced[0].consignatario).toBe('AMEX CARLOS GAMBOA');
    expect(synced[1].matchStatus).toBe('pending');
    expect(MAX_ACTA_PAQUETES).toBe(500);
  });

  it('limpia IDs internos de TIB y placeholders del campo DNI/CE dejando documentos reales intactos', () => {
    expect(sanitizeActaRecibidoDni('#14874')).toBe('');
    expect(sanitizeActaRecibidoDni(' #31147 ')).toBe('');
    expect(sanitizeActaRecibidoDni('POR_REGISTRAR')).toBe('');
    expect(sanitizeActaRecibidoDni('')).toBe('');
    expect(sanitizeActaRecibidoDni('45891234')).toBe('45891234');
    expect(sanitizeActaRecibidoDni('CE 001234567')).toBe('CE 001234567');
  });

  it('crea filas manuales editables preservando espacios en vivo y resuelve cargoTexto editable', () => {
    const manual = createManualActaItem();
    expect(manual).toEqual({
      wr: '',
      consignatario: '',
      tracking: '',
      tipo: 'CAJA',
      pesoKg: null,
      matchStatus: 'manual',
    });

    const editingItem: ActaPaqueteItem = {
      wr: 'WR000123',
      consignatario: 'JUAN ',
      tracking: 'TRK ',
      tipo: 'SOBRE',
      pesoKg: 1.25,
      matchStatus: 'manual',
    };
    const synced = syncPaquetesDetalle(['WR000123', ''], [editingItem, manual]);
    expect(synced).toHaveLength(2);
    expect(synced[0].consignatario).toBe('JUAN ');
    expect(synced[1].wr).toBe('');

    const merged = mergeTibMatchResults([manual], []);
    expect(merged.notFoundWrs).toEqual([]);
    expect(merged.items[0].matchStatus).toBe('manual');

    expect(resolveActaCargoText(undefined)).toBe(DEFAULT_ACTA_DATA.cargoTexto);
    expect(resolveActaCargoText('')).toBe('');
    expect(resolveActaCargoText('Texto personalizado de cargo')).toBe('Texto personalizado de cargo');
  });
});
