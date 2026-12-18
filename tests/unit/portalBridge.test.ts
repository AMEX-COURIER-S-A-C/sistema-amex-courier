import { describe, it, expect } from 'vitest';
import {
  formatPortalDestinoForModulo8,
  mapPortalRowToBridgeItem,
  type PortalSolicitudRow,
} from '@/lib/rotulos/portalBridge';
import { formatCelularDisplay } from '@/lib/rotulos/rotulos-pdf';
import {
  DEFAULT_SLOTS,
  generarTextoBulto,
  getDestinoSizeTier,
  validateSlotsForPrint,
} from '@/features/rotulos/types';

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
      direccion_agencia: 'AV. EVITAMIENTO S/N, REFERENCIA: FRENTE AL GRIFO PRINCIPAL',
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
    expect(mapped.slotData.modalidad).toBe('AEREO');
    expect(mapped.slotData.destino).not.toContain('[AÉREO]');
    expect(mapped.slotData.destino).toContain('REFERENCIA: FRENTE AL GRIFO PRINCIPAL');
    expect(mapped.slotData.destino).toBe(
      'CUSCO / CUSCO / SAN SEBASTIAN - CUSCO CO VIA EVITAMIENTO (AV. EVITAMIENTO S/N, REFERENCIA: FRENTE AL GRIFO PRINCIPAL)'
    );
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
      'Arequipa / Arequipa / Yanahuara - TERMINAL TERRESTRE AREQUIPA'
    );
    const cruzMapped = mapPortalRowToBridgeItem(cruzRow);
    expect(cruzMapped.slotData.agencia).toBe('CRUZ DEL SUR');
    expect(cruzMapped.slotData.modalidad).toBe('TERRESTRE');
    const otraMapped = mapPortalRowToBridgeItem(otraRow);
    expect(otraMapped.slotData.agencia).toBe('OTRA');
    expect(otraMapped.slotData.agenciaOtra).toBe('MOVIL BUS CARGO');
    expect(otraMapped.slotData.modalidad).toBe('AEREO');
    expect(otraMapped.slotData.destino).toBe(
      'Arequipa / Arequipa / Yanahuara - TERMINAL TERRESTRE AREQUIPA'
    );

    const shalomLongRef = formatPortalDestinoForModulo8({
      agencia_carrier: 'SHALOM',
      shalom_agencia_nombre: 'AV. 13 DE ENERO',
      modalidad_envio: 'TERRESTRE',
      departamento: 'LIMA',
      provincia: 'LIMA',
      distrito: 'SAN JUAN DE LURIGANCHO',
      direccion_agencia:
        'AV. 13 DE ENERO N°2057, URB. SAN HILARIÓN, REFERENCIA: CERCA A LA ESTACIÓN LOS POSTES DEL TREN ELÉCTRICO',
    });
    expect(shalomLongRef).toBe(
      'LIMA / LIMA / SAN JUAN DE LURIGANCHO - AV. 13 DE ENERO (AV. 13 DE ENERO N°2057, URB. SAN HILARIÓN, REFERENCIA: CERCA A LA ESTACIÓN LOS POSTES DEL TREN ELÉCTRICO)'
    );
    expect(shalomLongRef.length).toBeLessThanOrEqual(220);

    expect(getDestinoSizeTier('LIMA / LIMA / MIRAFLORES - LARCOMAR')).toBe('short');
    expect(getDestinoSizeTier('A'.repeat(90))).toBe('medium');
    expect(getDestinoSizeTier('A'.repeat(150))).toBe('long');
    expect(getDestinoSizeTier('A'.repeat(208))).toBe('xl');
  });

  it('formatea celular peruano en bloques de 3 dígitos para impresión/PDF sin alterar otros formatos', () => {
    expect(formatCelularDisplay('959445566')).toBe('959 445 566');
    expect(formatCelularDisplay('959-445-566')).toBe('959 445 566');
    expect(formatCelularDisplay('01445566')).toBe('01445566');
    expect(formatCelularDisplay('')).toBe('');
  });

  it('inicializa espacios libres con totalCajas en 0 y modalidad vacía, y bloquea impresión/PDF indicando Hoja, Espacio y faltantes', () => {
    expect(DEFAULT_SLOTS.every((s) => s.totalCajas === '0')).toBe(true);
    expect(DEFAULT_SLOTS.every((s) => s.modalidad === '')).toBe(true);
    expect(generarTextoBulto(1, 1, '0')).toBe('RÓTULO 1 DE 1 • TOTAL: 0 CAJAS');

    // Hoja vacía completa
    const emptyCheck = validateSlotsForPrint(DEFAULT_SLOTS);
    expect(emptyCheck.ok).toBe(false);
    expect(emptyCheck.hasAnyData).toBe(false);
    expect(emptyCheck.invalidSlots).toHaveLength(0);

    // 2 hojas con casos mixtos:
    // Hoja 1 #1 OK (3 cajas + TERRESTRE)
    // Hoja 1 #2 falta solo cajas (0 cajas + AEREO)
    // Hoja 1 #3 falta solo modalidad (3 cajas + '' en OLVA)
    // Hoja 2 #1 (id 6) falta ambos ('' cajas + '' modalidad en OTRA)
    const mixedSlots = [
      { ...DEFAULT_SLOTS[0], id: 1, nombre: 'MARIA TORRES', agencia: 'SHALOM', totalCajas: '3', modalidad: 'TERRESTRE' as const },
      { ...DEFAULT_SLOTS[1], id: 2, nombre: 'CARLOS RUIZ', agencia: 'SHALOM', totalCajas: '0', modalidad: 'AEREO' as const },
      { ...DEFAULT_SLOTS[2], id: 3, nombre: 'BRUNO SALAZAR', agencia: 'OLVA', totalCajas: '3', modalidad: '' as const },
      { ...DEFAULT_SLOTS[3], id: 4 },
      { ...DEFAULT_SLOTS[4], id: 5 },
      { ...DEFAULT_SLOTS[0], id: 6, nombre: 'LUCIA QUISPE', agencia: 'OTRA', totalCajas: '', modalidad: '' as const },
    ];

    const invalidCheck = validateSlotsForPrint(mixedSlots);
    expect(invalidCheck.ok).toBe(false);
    expect(invalidCheck.hasAnyData).toBe(true);
    expect(invalidCheck.invalidCajasSlots).toEqual([
      { slotId: 2, sheetNum: 1, slotInSheet: 2, nombre: 'CARLOS RUIZ' },
      { slotId: 6, sheetNum: 2, slotInSheet: 1, nombre: 'LUCIA QUISPE' },
    ]);
    expect(invalidCheck.invalidModalidadSlots).toEqual([
      { slotId: 3, sheetNum: 1, slotInSheet: 3, nombre: 'BRUNO SALAZAR' },
      { slotId: 6, sheetNum: 2, slotInSheet: 1, nombre: 'LUCIA QUISPE' },
    ]);
    expect(invalidCheck.invalidSlots).toEqual([
      { slotId: 2, sheetNum: 1, slotInSheet: 2, nombre: 'CARLOS RUIZ', missingCajas: true, missingModalidad: false },
      { slotId: 3, sheetNum: 1, slotInSheet: 3, nombre: 'BRUNO SALAZAR', missingCajas: false, missingModalidad: true },
      { slotId: 6, sheetNum: 2, slotInSheet: 1, nombre: 'LUCIA QUISPE', missingCajas: true, missingModalidad: true },
    ]);

    // Corregidos todos (cajas >= 1 y modalidad TERRESTRE o AEREO)
    const fixedSlots = mixedSlots.map((s) => {
      if (s.id === 2) return { ...s, totalCajas: '2' };
      if (s.id === 3) return { ...s, modalidad: 'TERRESTRE' as const };
      if (s.id === 6) return { ...s, totalCajas: '2', modalidad: 'AEREO' as const };
      return s;
    });
    const okCheck = validateSlotsForPrint(fixedSlots);
    expect(okCheck.ok).toBe(true);
    expect(okCheck.invalidCajasSlots).toHaveLength(0);
    expect(okCheck.invalidModalidadSlots).toHaveLength(0);
    expect(okCheck.invalidSlots).toHaveLength(0);
  });
});
