import { describe, it, expect } from 'vitest';
import {
  formatPortalDestinoForModulo8,
  mapPortalRowToBridgeItem,
  type PortalSolicitudRow,
} from '@/lib/rotulos/portalBridge';

describe('Módulo 8 ↔ Portal Bridge (mapPortalRowToBridgeItem)', () => {
  it('mapea aviso Shalom aéreo con agencia y referencia al formato de slot A4', () => {
    const row: PortalSolicitudRow = {
      id: '11111111-1111-4111-8111-111111111111',
      codigo_solicitud: 'ROT-2026-0001',
      cliente_id: '22222222-2222-4222-8222-222222222222',
      cliente_nombre: 'YANIRA AMEX',
      agencia_carrier: 'SHALOM',
      shalom_agencia_nombre: 'CUSCO CO VIA EVITAMIENTO',
      modalidad_envio: 'AEREO',
      departamento: 'CUSCO',
      provincia: 'CUSCO',
      distrito: 'SAN SEBASTIAN',
      direccion_agencia: 'AV. EVITAMIENTO S/N',
      destinatario_nombre: 'MARIA TORRES QUISPE',
      destinatario_dni: '74829104',
      destinatario_celular: '987654321',
      siglas: 'YA-12',
      cajas_estimadas: 3,
      referencia_cliente: 'Lote Zapatillas',
      preparado_por_nombre: 'Atención AMEX',
      preparado_en: '2026-12-05T08:00:00.000Z',
    };

    const mapped = mapPortalRowToBridgeItem(row);
    expect(mapped.codigoSolicitud).toBe('ROT-2026-0001');
    expect(mapped.slotData.agencia).toBe('SHALOM');
    expect(mapped.slotData.destino).toContain('[AÉREO]');
    expect(mapped.slotData.destino).toContain('CUSCO CO VIA EVITAMIENTO');
    expect(mapped.slotData.totalCajas).toBe('3');
    expect(mapped.slotData.siglas).toBe('YA-12');
    expect(mapped.slotData.totalRotulos).toBe(1);
  });

  it('mapea CRUZ_DEL_SUR y OTRA con deduplicación geográfica sin romper campos', () => {
    const cruzRow: PortalSolicitudRow = {
      id: '33333333-3333-4333-8333-333333333333',
      codigo_solicitud: 'ROT-2026-0002',
      cliente_id: '22222222-2222-4222-8222-222222222222',
      cliente_nombre: 'CORPORACION FRAGMANI',
      agencia_carrier: 'CRUZ_DEL_SUR',
      modalidad_envio: 'TERRESTRE',
      departamento: 'Arequipa',
      provincia: 'Arequipa',
      distrito: 'Yanahuara',
      direccion_agencia: 'TERMINAL TERRESTRE AREQUIPA',
      destinatario_nombre: 'JOSE PEREZ',
      destinatario_dni: '41234567',
      destinatario_celular: '912345678',
      cajas_estimadas: 1,
    };

    const otraRow: PortalSolicitudRow = {
      ...cruzRow,
      id: '44444444-4444-4444-8444-444444444444',
      codigo_solicitud: 'ROT-2026-0003',
      agencia_carrier: 'OTRA',
      agencia_otra: 'MOVIL BUS CARGO',
      modalidad_envio: 'AEREO',
    };

    expect(formatPortalDestinoForModulo8(cruzRow)).toBe(
      'Arequipa - Yanahuara - TERMINAL TERRESTRE AREQUIPA'
    );
    expect(mapPortalRowToBridgeItem(cruzRow).slotData.agencia).toBe('CRUZ DEL SUR');
    const otraMapped = mapPortalRowToBridgeItem(otraRow);
    expect(otraMapped.slotData.agencia).toBe('OTRA');
    expect(otraMapped.slotData.agenciaOtra).toBe('MOVIL BUS CARGO');
    expect(otraMapped.slotData.destino).toBe(
      '[AÉREO] Arequipa - Yanahuara - TERMINAL TERRESTRE AREQUIPA'
    );
  });
});
