import { describe, expect, it, vi, beforeEach } from 'vitest';
import type { EstanteriaPosicion, Paquete } from '@/types';

const { mockUpdateIn, mockKardexInsert, mockFrom } = vi.hoisted(() => {
  const updateIn = vi.fn();
  const kardexInsert = vi.fn();
  const from = vi.fn((table: string) => {
    if (table === 'paquetes') {
      return {
        update: vi.fn(() => ({
          in: updateIn,
        })),
      };
    }
    if (table === 'movimientos_kardex') {
      return {
        insert: kardexInsert,
      };
    }
    return {
      select: vi.fn(() => ({
        is: vi.fn(async () => ({ data: [], error: null })),
      })),
    };
  });
  return { mockUpdateIn: updateIn, mockKardexInsert: kardexInsert, mockFrom: from };
});

vi.mock('@/lib/supabase/client', () => ({
  supabase: {
    from: mockFrom,
  },
}));

import { inventoryService } from '@/features/inventory/services/inventory.service';

const CATALOG_POSITIONS: EstanteriaPosicion[] = [
  {
    id: 'pos-pas-z3',
    almacenId: '',
    codigoEstante: 'PAS-Z3',
    nivelPiso: 'N/A',
    codigoPosicion: 'PAS-Z3',
    zonaTipo: 'PASADIZO',
    descripcion: 'Pasadizo Z3',
  },
  {
    id: 'pos-a3-p2',
    almacenId: '',
    codigoEstante: 'A3',
    nivelPiso: 'P2',
    codigoPosicion: 'A3-P2',
    zonaTipo: 'ALMACENAJE',
    descripcion: 'Anaquel A3 Piso 2',
  },
];

function makePkg(id: string, wr: string): Paquete {
  return {
    id,
    numeroReciboBodega: wr,
    tracking: `TRK-${wr}`,
    tipoEmpaque: 'CAJA',
    numeroFactura: '',
    nombreConsignatario: 'CLIENTE PRUEBA',
    descripcion: 'Mercadería',
    pesoKg: 2.5,
    ubicacionActual: 'AmexLince',
    anaquel: 'PAS-Z1',
    piso: '',
    posicionEstante: 'PAS-Z1',
    estadoTib: 'Enviado',
    estadoEntrega: 'Enviado',
    estadoAmex: 'en_almacen',
    usuarioEmail: 'ops@amex.pe',
    creadoEn: '2026-12-30T10:00:00Z',
    actualizadoEn: '2026-12-30T10:00:00Z',
  };
}

describe('Resiliencia de Traslado Masivo en Inventario (executeTransfer)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('retorna updatedPackages y kardexWarning (sin falso error) si paquetes sí se movieron pero falla Kardex', async () => {
    mockUpdateIn.mockResolvedValueOnce({ error: null });
    mockKardexInsert.mockResolvedValueOnce({ error: { message: 'timeout kardex' } });

    const pkgs = [makePkg('id-1', 'WR000100001'), makePkg('id-2', 'WR000100002')];
    const result = await inventoryService.executeTransfer(
      ['id-1', 'id-2'],
      {
        targetUbicacion: 'AmexLince',
        targetAnaquel: 'PAS-Z3',
        targetPiso: 'N/A',
        motivo: 'Reubicación WMS',
        operador: 'Operador',
      },
      pkgs,
      CATALOG_POSITIONS
    );

    expect(result.updatedPackages).toHaveLength(2);
    expect(result.updatedPackages[0].posicionEstante).toBe('PAS-Z3');
    expect(result.updatedPackages[1].anaquel).toBe('PAS-Z3');
    expect(result.kardexWarning).toBeTruthy();
    // No hizo consulta extra a estanterias_posiciones porque ya recibió CATALOG_POSITIONS
    expect(mockFrom).not.toHaveBeenCalledWith('estanterias_posiciones');
  });

  it('rechaza ubicaciones no registradas en el catálogo sin tocar la tabla paquetes', async () => {
    const pkgs = [makePkg('id-1', 'WR000100001')];
    await expect(
      inventoryService.executeTransfer(
        ['id-1'],
        {
          targetUbicacion: 'AmexLince',
          targetAnaquel: 'ZONA-FANTASMA',
          targetPiso: 'N/A',
          motivo: 'Reubicación WMS',
          operador: 'Operador',
        },
        pkgs,
        CATALOG_POSITIONS
      )
    ).rejects.toThrow(/no está registrada/i);

    expect(mockUpdateIn).not.toHaveBeenCalled();
  });
});
