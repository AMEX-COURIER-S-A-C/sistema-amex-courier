import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import type { Cliente, Paquete } from '@/types';
import { computeDashboardMetrics } from '@/features/dashboard/hooks/useDashboardMetrics';

const NOW = new Date('2026-12-25T15:00:00.000Z');

function makePkg(overrides: Partial<Paquete>): Paquete {
  return {
    id: overrides.id ?? 'pkg-1',
    numeroReciboBodega: overrides.numeroReciboBodega ?? 'WR0001',
    tracking: overrides.tracking ?? 'TRK-1',
    tipoEmpaque: overrides.tipoEmpaque ?? 'CAJA',
    numeroFactura: '',
    nombreConsignatario: overrides.nombreConsignatario ?? 'AMEX CLIENTE TEST',
    descripcion: overrides.descripcion ?? 'Mercadería',
    pesoKg: overrides.pesoKg ?? 2.5,
    ubicacionActual: overrides.ubicacionActual ?? 'AmexLince',
    anaquel: overrides.anaquel ?? 'DSP-Z2',
    piso: overrides.piso ?? '',
    posicionEstante: overrides.posicionEstante ?? 'DSP-Z2',
    estadoTib: overrides.estadoTib ?? 'Enviado',
    estadoEntrega: overrides.estadoEntrega ?? 'Enviado',
    estadoAmex: overrides.estadoAmex ?? 'en_almacen',
    tipoEntrega: overrides.tipoEntrega,
    usuarioEmail: 'ops@amex.pe',
    creadoEn: overrides.creadoEn ?? '2026-12-23T12:00:00.000Z',
    actualizadoEn: overrides.actualizadoEn ?? '2026-12-23T12:00:00.000Z',
  };
}

function makeCliente(id: string, nombre: string): Cliente {
  return {
    id,
    nombre,
    apellido: '',
    documentoIdentidad: `#${id}`,
    telefono: '',
    email: '',
    departamento: 'LIMA',
    provincia: 'LIMA',
    distrito: 'LINCE',
    direccionEntrega: '',
    creadoEn: '2026-12-20T00:00:00.000Z',
  };
}

describe('Panel Operativo — Métricas Reales y Consulta Supabase', () => {
  it('no debe incluir la columna inexistente estado_entrega en PAQUETES_COLUMNS', () => {
    const filePath = path.resolve(
      process.cwd(),
      'features/dashboard/hooks/useDashboardData.ts'
    );
    const content = fs.readFileSync(filePath, 'utf8');
    const match = content.match(/const PAQUETES_COLUMNS\s*=\s*[\s\S]*?;/);
    expect(match).not.toBeNull();
    expect(match?.[0]).not.toContain('estado_entrega');
    expect(match?.[0]).toContain('estado_tib');
    expect(match?.[0]).toContain('estado_amex');
    expect(match?.[0]).toContain('tipo_entrega');
  });

  it('calcula KPIs reales, WMS por zona, canales de entrega y prioridades sin bancos ni capacidades falsas', () => {
    const paquetes: Paquete[] = [
      // En almacén reciente (DSP-Z2)
      makePkg({
        id: '1',
        numeroReciboBodega: 'WR1001',
        nombreConsignatario: 'ANA PEREZ',
        anaquel: 'DSP-Z2',
        posicionEstante: 'DSP-Z2',
        pesoKg: 4.0,
        tipoEmpaque: 'CAJA',
        estadoAmex: 'en_almacen',
        estadoTib: 'Enviado',
        creadoEn: '2026-12-23T10:00:00.000Z',
      }),
      // En almacén rezagado (> 7 días) aunque estadoTib diga Entregado (no debe generar alerta de discrepancia)
      makePkg({
        id: '2',
        numeroReciboBodega: 'WR1002',
        nombreConsignatario: 'CARLOS RUIZ',
        anaquel: 'OFI',
        posicionEstante: 'OFI',
        pesoKg: 6.5,
        tipoEmpaque: 'BOLSA',
        estadoAmex: 'en_almacen',
        estadoTib: 'Entregado',
        creadoEn: '2026-12-10T10:00:00.000Z',
      }),
      // En almacén en PAS-Z1 (verifica pasadizo incluido)
      makePkg({
        id: '3',
        numeroReciboBodega: 'WR1003',
        nombreConsignatario: 'ANA PEREZ',
        anaquel: 'PAS-Z1',
        posicionEstante: 'PAS-Z1',
        pesoKg: 1.5,
        tipoEmpaque: 'SOBRE',
        estadoAmex: 'en_almacen',
        estadoTib: 'Recibido',
        creadoEn: '2026-12-24T10:00:00.000Z',
      }),
      // Entregado Presencial
      makePkg({
        id: '4',
        numeroReciboBodega: 'WR1004',
        nombreConsignatario: 'LUIS GOMEZ',
        pesoKg: 3.0,
        tipoEmpaque: 'BOX',
        estadoAmex: 'entregado',
        estadoTib: 'Entregado',
        tipoEntrega: 'Presencial',
        creadoEn: '2026-12-20T10:00:00.000Z',
        actualizadoEn: '2026-12-24T14:00:00.000Z',
      }),
      // Entregado Agencia
      makePkg({
        id: '5',
        numeroReciboBodega: 'WR1005',
        nombreConsignatario: 'MARIA LOPEZ',
        pesoKg: 5.0,
        tipoEmpaque: 'BOLSA',
        estadoAmex: 'entregado',
        estadoTib: 'Entregado',
        tipoEntrega: 'Agencia',
        creadoEn: '2026-12-19T10:00:00.000Z',
        actualizadoEn: '2026-12-23T14:00:00.000Z',
      }),
    ];

    const clientes: Cliente[] = [
      makeCliente('1', 'ANA PEREZ'),
      makeCliente('2', 'CARLOS RUIZ'),
      makeCliente('3', 'LUIS GOMEZ'),
      makeCliente('4', 'MARIA LOPEZ'),
    ];

    const result = computeDashboardMetrics(paquetes, clientes, 'ALL', NOW);

    // 4 KPIs reales
    expect(result.kpis.paquetesEnLince).toBe(3);
    expect(result.kpis.totalPesoKgLince).toBe(12.0);
    expect(result.kpis.pesoPromedioKg).toBe(4.0);
    expect(result.kpis.paquetesEntregados).toBe(2);
    expect(result.kpis.tasaEntregaPorcentaje).toBe(40);
    expect(result.kpis.paquetesRezagadosCount).toBe(1);
    expect(result.kpis.pesoRezagadosKg).toBe(6.5);
    expect(result.kpis.totalClientes).toBe(4);
    expect(result.kpis.clientesConPaquetesActivos).toBe(2);

    // Flujo operativo: 3 bloques limpios (En Almacén Lince, Rezagados, Entregados)
    expect(result.pipelineStages.map((s) => s.id)).toEqual([
      'lince',
      'rezagados',
      'entregado',
    ]);

    // WMS incluye PAS-Z1, suma peso real y no usa capacidades ficticias
    const dspZ2 = result.shelfStats.find((s) => s.code === 'DSP-Z2');
    const pasZ1 = result.shelfStats.find((s) => s.code === 'PAS-Z1');
    expect(dspZ2?.count).toBe(1);
    expect(dspZ2?.weightKg).toBe(4.0);
    expect(pasZ1?.count).toBe(1);
    expect(pasZ1?.weightKg).toBe(1.5);

    // Canales de entrega reales desde tipoEntrega
    const presencial = result.deliveryChannels.find((c) => c.channel === 'Presencial');
    const agencia = result.deliveryChannels.find((c) => c.channel === 'Agencia');
    expect(presencial?.count).toBe(1);
    expect(presencial?.percentage).toBe(50);
    expect(agencia?.count).toBe(1);
    expect(agencia?.percentage).toBe(50);

    // Tipos de empaque (BOX suma en Cajas, BOLSA en Bolsas/Sacas, SOBRE en Sobres)
    const cajas = result.packageTypes.find((p) => p.type === 'CAJA');
    const bolsas = result.packageTypes.find((p) => p.type === 'BOLSA');
    const sobres = result.packageTypes.find((p) => p.type === 'SOBRE');
    expect(cajas?.count).toBe(2);
    expect(bolsas?.count).toBe(2);
    expect(sobres?.count).toBe(1);

    // Prioridades del turno: solo rezagados (sin discrepancias TIB, vouchers ni mostrador)
    const taskIds = result.dailyTasks.map((t) => t.id);
    expect(taskIds).toEqual(['task-rezagados']);
  });
});
