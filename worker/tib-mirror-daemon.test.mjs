import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyExistingPortalPreservation,
  doesRecordMatchExistingDb,
} from './tib-mirror-daemon.mjs';

test('preserva estado_amex, erp_paquete_id, ubicacion_almacen y prioridad TIB al hidratar', () => {
  const entry = {
    statusTib: 'RECIBIDO',
    priority: 1,
    matchedEmail: 'cliente@example.com',
    matchedEmails: new Set(['cliente@example.com']),
    record: {
      numero_recibo_bodega: 'WR000123456',
      estado_tib: 'RECIBIDO',
      estado_amex: 'en_almacen',
      erp_paquete_id: null,
      ubicacion_almacen: null,
      tib_imagen_url: null,
      tib_ticket_pdf_url: null,
      usuario_email: 'cliente@example.com',
      creado_en: '2026-12-29T10:00:00.000Z',
    },
  };

  const existing = {
    numero_recibo_bodega: 'WR000123456',
    estado_tib: 'ENVIADO',
    estado_amex: 'entregado',
    erp_paquete_id: 'pkg-uuid-123',
    ubicacion_almacen: 'A1-P2',
    tib_imagen_url: 'https://example.com/foto.jpg',
    tib_ticket_pdf_url: 'https://example.com/ticket.pdf',
    usuario_email: 'cliente@example.com',
    creado_en: '2026-12-20T09:00:00.000Z',
  };

  applyExistingPortalPreservation(entry, existing);

  assert.equal(entry.record.estado_amex, 'entregado');
  assert.equal(entry.record.erp_paquete_id, 'pkg-uuid-123');
  assert.equal(entry.record.ubicacion_almacen, 'A1-P2');
  assert.equal(entry.record.estado_tib, 'ENVIADO');
  assert.equal(entry.statusTib, 'ENVIADO');
  assert.equal(entry.record.tib_imagen_url, 'https://example.com/foto.jpg');
  assert.equal(entry.record.tib_ticket_pdf_url, 'https://example.com/ticket.pdf');
  assert.equal(entry.record.creado_en, '2026-12-20T09:00:00.000Z');
});

test('doesRecordMatchExistingDb detecta cambios de estado y peso', () => {
  const base = {
    numero_recibo_bodega: 'WR000123456',
    estado_tib: 'RECIBIDO',
    nombre_consignatario: 'JUAN PEREZ',
    tracking: '1Z999',
    peso_kg: 2.5,
    tipo_empaque: 'CAJA',
    tib_imagen_url: null,
    tib_ticket_pdf_url: null,
    ubicacion_almacen: 'R1',
    usuario_email: 'juan@example.com',
  };

  assert.equal(doesRecordMatchExistingDb(base, { ...base }), true);
  assert.equal(doesRecordMatchExistingDb(base, { ...base, estado_tib: 'ENVIADO' }), false);
  assert.equal(doesRecordMatchExistingDb(base, { ...base, peso_kg: 3.0 }), false);
});
