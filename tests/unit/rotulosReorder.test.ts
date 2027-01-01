import { describe, it, expect } from 'vitest';
import type { RotuloSlotData } from '@/lib/rotulos/rotulos-pdf';
import {
  computeCascadeDisplacement,
  moveSlotToSheet,
  remapSlotIdSet,
  reorderSheetSlots,
} from '@/features/rotulos/utils/slotReorder';
import { resolveRotulosKeyboardNavigation } from '@/features/rotulos/utils/keyboardNav';

function makeSlot(id: number, nombre = ''): RotuloSlotData {
  return {
    id,
    nombre,
    dni: nombre ? `1000000${id}` : '',
    celular: nombre ? '987654321' : '',
    destino: nombre ? 'LIMA' : '',
    siglas: nombre ? `CE ${id}` : '',
    agencia: 'SHALOM',
    agenciaOtra: '',
    modalidad: nombre ? 'TERRESTRE' : '',
    remitente: 'AMEX COURIER PERÚ',
    observacion: 'RÓTULO 1 DE 1 • TOTAL: 1 CAJA',
    numeroRotulo: 1,
    totalRotulos: 1,
    totalCajas: nombre ? '1' : '0',
  };
}

describe('Módulo 8 — Reordenamiento fluido estilo iOS (slotReorder)', () => {
  it('mueve en cascada el espacio #5 al #1 conservando IDs 1..5 y moviendo datos de AMEXito IA', () => {
    const slots = [
      makeSlot(1, 'UNO'),
      makeSlot(2, 'DOS'),
      makeSlot(3, 'TRES'),
      makeSlot(4, 'CUATRO'),
      makeSlot(5, 'CINCO'),
    ];
    const aiData = {
      1: { text: 'ai-uno', image: null },
      5: { text: 'ai-cinco', image: 'img5' },
    };

    const res = reorderSheetSlots(slots, 1, 4, 0, aiData);
    expect(res.changed).toBe(true);
    expect(res.movedSlotId).toBe(1);
    expect(res.nextSlots.map((s) => `${s.id}:${s.nombre}`)).toEqual([
      '1:CINCO',
      '2:UNO',
      '3:DOS',
      '4:TRES',
      '5:CUATRO',
    ]);
    expect(res.nextAiData[1]).toEqual({ text: 'ai-cinco', image: 'img5' });
    expect(res.nextAiData[2]).toEqual({ text: 'ai-uno', image: null });
    expect(res.nextAiData[5]).toBeUndefined();
  });

  it('mueve en cascada el espacio #1 al #5 y remapea sets de error', () => {
    const slots = [
      makeSlot(1, 'UNO'),
      makeSlot(2, 'DOS'),
      makeSlot(3, 'TRES'),
      makeSlot(4, 'CUATRO'),
      makeSlot(5, 'CINCO'),
    ];
    const res = reorderSheetSlots(slots, 1, 0, 4);
    expect(res.movedSlotId).toBe(5);
    expect(res.nextSlots.map((s) => s.nombre)).toEqual(['DOS', 'TRES', 'CUATRO', 'CINCO', 'UNO']);
    const remapped = remapSlotIdSet(new Set([1, 3]), res.idRemap);
    expect(Array.from(remapped).sort()).toEqual([2, 5]);
  });

  it('calcula desplazamientos en cascada correctos en ambas direcciones', () => {
    // Moviendo #5 (idx 4) hacia #1 (idx 0) -> índices 0..3 bajan +160px
    expect(computeCascadeDisplacement(0, 4, 0, 160)).toBe(160);
    expect(computeCascadeDisplacement(3, 4, 0, 160)).toBe(160);
    expect(computeCascadeDisplacement(4, 4, 0, 160)).toBe(0);

    // Moviendo #1 (idx 0) hacia #4 (idx 3) -> índices 1..3 suben -160px, índice 4 quieto
    expect(computeCascadeDisplacement(1, 0, 3, 160)).toBe(-160);
    expect(computeCascadeDisplacement(3, 0, 3, 160)).toBe(-160);
    expect(computeCascadeDisplacement(4, 0, 3, 160)).toBe(0);
  });

  it('envía un rótulo a la primera posición libre de otra hoja y detecta hoja llena', () => {
    const slots = [
      makeSlot(1, 'H1-A'),
      makeSlot(2, 'H1-B'),
      makeSlot(3, ''),
      makeSlot(4, ''),
      makeSlot(5, ''),
      makeSlot(6, 'H2-A'),
      makeSlot(7, ''),
      makeSlot(8, ''),
      makeSlot(9, ''),
      makeSlot(10, ''),
    ];
    const aiData = { 2: { text: 'ai-h1b', image: null } };

    const moved = moveSlotToSheet(slots, 2, 2, aiData);
    expect(moved.ok).toBe(true);
    expect(moved.targetSheet).toBe(2);
    expect(moved.targetSlotId).toBe(7);
    expect(moved.nextSlots.find((s) => s.id === 7)?.nombre).toBe('H1-B');
    expect(moved.nextSlots.find((s) => s.id === 2)?.nombre).toBe('');
    expect(moved.nextAiData[7]).toEqual({ text: 'ai-h1b', image: null });
    expect(moved.nextAiData[2]).toBeUndefined();

    // Hoja destino llena
    const fullSheet2 = slots.map((s) => (s.id >= 6 ? makeSlot(s.id, `FULL-${s.id}`) : s));
    const blocked = moveSlotToSheet(fullSheet2, 1, 2);
    expect(blocked.ok).toBe(false);
    expect(blocked.reason).toBe('sheet_full');
  });

  it('reserva Alt + ↑ / ↓ para reordenamiento y mantiene ↑ / ↓ para selección', () => {
    const slots = [1, 2, 3, 4, 5].map((id) => ({ id }));
    const plainDown = resolveRotulosKeyboardNavigation({
      key: 'ArrowDown',
      altKey: false,
      ctrlKey: false,
      metaKey: false,
      shiftKey: false,
      slots,
      activeSlotId: 1,
      currentSheet: 1,
    });
    expect(plainDown.handled).toBe(true);
    expect(plainDown.nextSlotId).toBe(2);

    const altDown = resolveRotulosKeyboardNavigation({
      key: 'ArrowDown',
      altKey: true,
      ctrlKey: false,
      metaKey: false,
      shiftKey: false,
      slots,
      activeSlotId: 1,
      currentSheet: 1,
    });
    expect(altDown.handled).toBe(false);
  });
});
