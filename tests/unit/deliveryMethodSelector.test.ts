import { describe, it, expect } from 'vitest';
import {
  OTHER_AGENCY_VALUE,
  createEmptyDeliverySelection,
  createDeliverySelectionFromPackage,
  getDeliveryValidationError,
  resolveDeliveryPayload
} from '@/features/inventory/components/DeliveryMethodSelector';
import { Paquete } from '@/types';

const basePkg: Paquete = {
  id: 'pkg-100',
  numeroReciboBodega: 'WR000506346',
  tracking: 'TRK100',
  nombreConsignatario: 'AMEX TEST',
  estadoAmex: 'en_almacen',
  posicionEstante: 'DSP-Z1',
  tipoEmpaque: 'CAJA',
  pesoKg: 1.5,
  descripcion: 'Paquete',
  ubicacionActual: 'AmexLince',
  estadoTib: 'Recibido',
  creadoEn: '2026-12-01T15:00:00Z'
};

describe('DeliveryMethodSelector helpers (no preselected defaults)', () => {
  it('creates a completely empty selection by default (no Presencial, no Shalom)', () => {
    const empty = createEmptyDeliverySelection();
    expect(empty).toEqual({
      modalidad: '',
      agencia: '',
      otraAgencia: '',
      motorizadoDetalle: ''
    });
    expect(getDeliveryValidationError(empty)).toBeTruthy();
    expect(resolveDeliveryPayload(empty)).toBeNull();
  });

  it('starts empty for non-delivered packages even if tipoEntrega was present', () => {
    const selection = createDeliverySelectionFromPackage({
      ...basePkg,
      estadoAmex: 'en_almacen',
      tipoEntrega: 'Presencial',
      detalleEntrega: 'Shalom'
    });
    expect(selection).toEqual(createEmptyDeliverySelection());
  });

  it('preserves saved delivery data when editing an already-delivered package', () => {
    const olvaSelection = createDeliverySelectionFromPackage({
      ...basePkg,
      estadoAmex: 'entregado',
      tipoEntrega: 'Agencia',
      detalleEntrega: 'Olva Courier'
    });
    expect(olvaSelection).toEqual({
      modalidad: 'Agencia',
      agencia: 'Olva Courier',
      otraAgencia: '',
      motorizadoDetalle: ''
    });

    const customAgencySelection = createDeliverySelectionFromPackage({
      ...basePkg,
      estadoAmex: 'entregado',
      tipoEntrega: 'Agencia',
      detalleEntrega: 'Cruz del Sur'
    });
    expect(customAgencySelection).toEqual({
      modalidad: 'Agencia',
      agencia: OTHER_AGENCY_VALUE,
      otraAgencia: 'Cruz del Sur',
      motorizadoDetalle: ''
    });
  });

  it('never silently defaults to Shalom if an already-delivered Agencia package has no detalleEntrega', () => {
    const selection = createDeliverySelectionFromPackage({
      ...basePkg,
      estadoAmex: 'entregado',
      tipoEntrega: 'Agencia',
      detalleEntrega: ''
    });
    expect(selection.modalidad).toBe('Agencia');
    expect(selection.agencia).toBe('');
    expect(getDeliveryValidationError(selection)).toBeTruthy();
  });

  it('requires explicit agency choice when modalidad is Agencia and agency name for Otra Agencia', () => {
    const noAgency = {
      modalidad: 'Agencia' as const,
      agencia: '',
      otraAgencia: '',
      motorizadoDetalle: ''
    };
    expect(getDeliveryValidationError(noAgency)).toContain('agencia');
    expect(resolveDeliveryPayload(noAgency)).toBeNull();

    const otherEmpty = {
      modalidad: 'Agencia' as const,
      agencia: OTHER_AGENCY_VALUE,
      otraAgencia: '   ',
      motorizadoDetalle: ''
    };
    expect(getDeliveryValidationError(otherEmpty)).toContain('nombre');
    expect(resolveDeliveryPayload(otherEmpty)).toBeNull();

    const otherFilled = {
      modalidad: 'Agencia' as const,
      agencia: OTHER_AGENCY_VALUE,
      otraAgencia: '  Movil Bus  ',
      motorizadoDetalle: ''
    };
    expect(getDeliveryValidationError(otherFilled)).toBeNull();
    expect(resolveDeliveryPayload(otherFilled)).toEqual({
      tipoEntrega: 'Agencia',
      detalleEntrega: 'Movil Bus'
    });
  });

  it('resolves valid Presencial, Domicilio, and Motorizado o Carro payloads cleanly (normalizing legacy Motorizado)', () => {
    expect(
      resolveDeliveryPayload({
        modalidad: 'Presencial',
        agencia: '',
        otraAgencia: '',
        motorizadoDetalle: ''
      })
    ).toEqual({ tipoEntrega: 'Presencial', detalleEntrega: undefined });

    expect(
      resolveDeliveryPayload({
        modalidad: 'Domicilio',
        agencia: '',
        otraAgencia: '',
        motorizadoDetalle: ''
      })
    ).toEqual({ tipoEntrega: 'Domicilio', detalleEntrega: undefined });

    expect(
      resolveDeliveryPayload({
        modalidad: 'Motorizado o Carro',
        agencia: '',
        otraAgencia: '',
        motorizadoDetalle: '  Uber Placa 1234  '
      })
    ).toEqual({ tipoEntrega: 'Motorizado o Carro', detalleEntrega: 'Uber Placa 1234' });

    // Retrocompatibilidad: paquete legado guardado como 'Motorizado' se normaliza a 'Motorizado o Carro'
    const legacySelection = createDeliverySelectionFromPackage({
      ...basePkg,
      estadoAmex: 'entregado',
      tipoEntrega: 'Motorizado',
      detalleEntrega: 'Rappi Placa 1234'
    });
    expect(legacySelection).toEqual({
      modalidad: 'Motorizado o Carro',
      agencia: '',
      otraAgencia: '',
      motorizadoDetalle: 'Rappi Placa 1234'
    });
    expect(resolveDeliveryPayload(legacySelection)).toEqual({
      tipoEntrega: 'Motorizado o Carro',
      detalleEntrega: 'Rappi Placa 1234'
    });
  });
});
