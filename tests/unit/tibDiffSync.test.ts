import { describe, expect, it } from 'vitest';
import {
  mergeTibItems,
  normalizeCargoWarehouseItem,
  normalizeTibWarehouseItem,
  parseTibTimestampRank,
  pickMostRecentTibItem,
} from '@/lib/tib/apiClient';
import {
  buildSelectiveTibUpdatePayload,
  computeTibPackageDiff,
  type DbPackageSnapshot,
} from '@/lib/tib/tibDiff';

describe('TIB Diff Sync (v1 + v2 por fecModify más reciente)', () => {
  it('normaliza fechas Lima sin zona horaria en TIB v1 para compararlas justamente con ISO UTC de TIB v2', () => {
    const v1Lima = parseTibTimestampRank('2026-12-07 15:55:55', null); // 20:55:55Z
    const v2Utc = parseTibTimestampRank('2026-12-07T18:00:00.000Z', null); // 18:00:00Z
    expect(v1Lima).toBeGreaterThan(v2Utc);
  });

  it('elige el registro con fecModify más reciente entre TIB v1 y TIB v2 sin perder media faltante', () => {
    const v2Older = normalizeCargoWarehouseItem({
      id: 455753,
      tracking: '1224JA0',
      nameClient: 'AMEX ANDRE SANDOVAL',
      container: 'CAJA',
      weight: '1.76',
      status: 'IN_TRANSIT',
      dateRegister: '2026-09-01T15:30:20.000Z',
      dateModify: '2026-12-01T17:16:53.000Z',
      photoUrl: null,
    })!;

    const v1Newer = normalizeTibWarehouseItem(
      {
        wr: '000455753',
        seqwr: '455753',
        tracking: '55040',
        nclient: 'AMEX JORGE ANGULO',
        container: 'CAJA',
        weight: '1.76',
        status: 'ENTREGADO',
        fecRegister: '2026-09-01 10:30:20',
        fecModify: '2026-12-07 15:55:55',
        img: 'files/packageimg/foto_6a96ef8c4a4e04.43877182.png',
      },
      'ENTREGADO'
    )!;

    const winner = pickMostRecentTibItem(v2Older, v1Newer);
    expect(winner.source).toBe('tib_v1');
    expect(winner.cliente).toBe('AMEX JORGE ANGULO');
    expect(winner.tracking).toBe('55040');

    const merged = mergeTibItems([v2Older], [v1Newer], 'latest_timestamp');
    expect(merged).toHaveLength(1);
    expect(merged[0].cliente).toBe('AMEX JORGE ANGULO');
    expect(merged[0].ticketUrl).toBe('tibv2://receipt/455753');
  });

  it('detecta diferencias reales Antes -> Después (incluyendo cliente/tracking) y retorna null si no hay cambios', () => {
    const dbPkg: DbPackageSnapshot = {
      id: 'pkg-1',
      numero_recibo_bodega: 'WR000455753',
      tracking: '1224JA0',
      nombre_consignatario: 'AMEX ANDRE SANDOVAL',
      peso_kg: 1.76,
      tipo_empaque: 'CAJA',
      estado_tib: 'Entregado',
      tib_imagen_url: 'https://www.tibcourier.com/global-courier/ajax/files/packageimg/foto_6a96ef8c4a4e04.43877182.png',
      tib_ticket_pdf_url: 'https://www.tibcourier.com/global-courier/ajax/files/packageimg/ticket_45575307122026_205555000000.pdf',
      ubicacion_actual: 'AmexLince',
      posicion_estante: 'A1-P3',
      estado_amex: 'en_almacen',
    };

    const freshTib = normalizeTibWarehouseItem(
      {
        wr: '000455753',
        seqwr: '455753',
        tracking: '55040',
        nclient: 'AMEX JORGE ANGULO',
        container: 'CAJA',
        weight: '1.76',
        status: 'ENTREGADO',
        fecModify: '2026-12-07 15:55:55',
        img: 'files/packageimg/foto_6a96ef8c4a4e04.43877182.png',
        ticket: 'files/packageimg/ticket_45575307122026_205555000000.pdf',
      },
      'ENTREGADO'
    )!;

    const diff = computeTibPackageDiff(dbPkg, freshTib)!;
    expect(diff).not.toBeNull();
    expect(diff.changedFields).toEqual(['cliente', 'tracking']);
    expect(diff.diffs).toEqual([
      {
        field: 'cliente',
        label: 'Consignatario',
        before: 'AMEX ANDRE SANDOVAL',
        after: 'AMEX JORGE ANGULO',
      },
      {
        field: 'tracking',
        label: 'Tracking',
        before: '1224JA0',
        after: '55040',
      },
    ]);

    const noDiff = computeTibPackageDiff(
      { ...dbPkg, nombre_consignatario: 'AMEX JORGE ANGULO', tracking: '55040' },
      freshTib
    );
    expect(noDiff).toBeNull();
  });

  it('construye payload selectivo respetando checkboxes y sin tocar estado_amex ni ubicación', () => {
    const dbPkg: DbPackageSnapshot = {
      id: 'pkg-1',
      numero_recibo_bodega: 'WR000455753',
      tracking: '1224JA0',
      nombre_consignatario: 'AMEX ANDRE SANDOVAL',
      peso_kg: 1.76,
      tipo_empaque: 'CAJA',
      estado_tib: 'Enviado',
      tib_imagen_url: null,
      tib_ticket_pdf_url: null,
      ubicacion_actual: 'AmexLince',
      posicion_estante: 'A1-P3',
      estado_amex: 'en_almacen',
    };

    const freshTib = normalizeTibWarehouseItem(
      {
        wr: '000455753',
        seqwr: '455753',
        tracking: '55040',
        nclient: 'AMEX JORGE ANGULO',
        container: 'BOLSA',
        weight: '2.10',
        status: 'ENTREGADO',
        fecModify: '2026-12-07 15:55:55',
      },
      'ENTREGADO'
    )!;

    const diff = computeTibPackageDiff(dbPkg, freshTib)!;
    const { payload, appliedLabels } = buildSelectiveTibUpdatePayload(
      diff,
      {
        cliente: true,
        tracking: true,
        peso: false,
        empaque: false,
        estadoTib: false,
        imagenes: false,
      },
      '2026-12-07T22:00:00.000Z'
    );

    expect(payload).toEqual({
      actualizado_en: '2026-12-07T22:00:00.000Z',
      nombre_consignatario: 'AMEX JORGE ANGULO',
      tracking: '55040',
    });
    expect(payload).not.toHaveProperty('estado_amex');
    expect(payload).not.toHaveProperty('ubicacion_actual');
    expect(payload).not.toHaveProperty('posicion_estante');
    expect(appliedLabels).toEqual(['Cliente=AMEX JORGE ANGULO', 'Tracking=55040']);
  });
});
