import { describe, it, expect } from 'vitest';
import { RotulosService } from '@/features/rotulos/services/rotulos.service';
import {
  generarTextoBulto,
  getAgencyClass,
  DEFAULT_REMITENTE,
  SLOTS_PER_SHEET,
  MAX_SHEETS,
  MAX_ROTULO_SLOTS
} from '@/features/rotulos/types';
import { resolveRotulosKeyboardNavigation } from '@/features/rotulos/utils/keyboardNav';
import type { RotuloSlotData } from '@/lib/rotulos/rotulos-pdf';

describe('Módulo 8: Rótulos A4 — Utilidades y Persistencia', () => {
  describe('Límites de hojas A4', () => {
    it('debe soportar hasta 10 hojas A4 (50 rótulos en bloques de 5)', () => {
      expect(SLOTS_PER_SHEET).toBe(5);
      expect(MAX_SHEETS).toBe(10);
      expect(MAX_ROTULO_SLOTS).toBe(50);
    });
  });

  describe('Navegación por teclado (resolveRotulosKeyboardNavigation)', () => {
    const twoSheetSlots = Array.from({ length: 10 }, (_, idx) => ({ id: idx + 1 }));

    it('debe bajar y subir entre espacios con ArrowDown y ArrowUp', () => {
      const down = resolveRotulosKeyboardNavigation({
        key: 'ArrowDown',
        altKey: false,
        ctrlKey: false,
        metaKey: false,
        shiftKey: false,
        slots: twoSheetSlots,
        activeSlotId: 1,
        currentSheet: 1
      });
      expect(down).toEqual({ handled: true, moved: true, nextSlotId: 2, nextSheet: 1 });

      const up = resolveRotulosKeyboardNavigation({
        key: 'ArrowUp',
        altKey: false,
        ctrlKey: false,
        metaKey: false,
        shiftKey: false,
        slots: twoSheetSlots,
        activeSlotId: 3,
        currentSheet: 1
      });
      expect(up).toEqual({ handled: true, moved: true, nextSlotId: 2, nextSheet: 1 });
    });

    it('debe cruzar automáticamente entre hojas existentes al pasar de #5 a #1 y viceversa', () => {
      const toSheet2 = resolveRotulosKeyboardNavigation({
        key: 'ArrowDown',
        altKey: false,
        ctrlKey: false,
        metaKey: false,
        shiftKey: false,
        slots: twoSheetSlots,
        activeSlotId: 5,
        currentSheet: 1
      });
      expect(toSheet2).toEqual({ handled: true, moved: true, nextSlotId: 6, nextSheet: 2 });

      const backToSheet1 = resolveRotulosKeyboardNavigation({
        key: 'ArrowUp',
        altKey: false,
        ctrlKey: false,
        metaKey: false,
        shiftKey: false,
        slots: twoSheetSlots,
        activeSlotId: 6,
        currentSheet: 2
      });
      expect(backToSheet1).toEqual({ handled: true, moved: true, nextSlotId: 5, nextSheet: 1 });
    });

    it('debe detenerse en los extremos sin crear hojas nuevas', () => {
      const atStart = resolveRotulosKeyboardNavigation({
        key: 'ArrowUp',
        altKey: false,
        ctrlKey: false,
        metaKey: false,
        shiftKey: false,
        slots: twoSheetSlots,
        activeSlotId: 1,
        currentSheet: 1
      });
      expect(atStart).toEqual({ handled: true, moved: false, nextSlotId: 1, nextSheet: 1 });

      const atEnd = resolveRotulosKeyboardNavigation({
        key: 'ArrowDown',
        altKey: false,
        ctrlKey: false,
        metaKey: false,
        shiftKey: false,
        slots: twoSheetSlots,
        activeSlotId: 10,
        currentSheet: 2
      });
      expect(atEnd).toEqual({ handled: true, moved: false, nextSlotId: 10, nextSheet: 2 });
    });

    it('debe cambiar de hoja con PageDown/PageUp y Alt + ArrowRight/ArrowLeft', () => {
      const nextByPageDown = resolveRotulosKeyboardNavigation({
        key: 'PageDown',
        altKey: false,
        ctrlKey: false,
        metaKey: false,
        shiftKey: false,
        slots: twoSheetSlots,
        activeSlotId: 2,
        currentSheet: 1
      });
      expect(nextByPageDown).toEqual({ handled: true, moved: true, nextSlotId: 6, nextSheet: 2 });

      const prevByAltLeft = resolveRotulosKeyboardNavigation({
        key: 'ArrowLeft',
        altKey: true,
        ctrlKey: false,
        metaKey: false,
        shiftKey: false,
        slots: twoSheetSlots,
        activeSlotId: 8,
        currentSheet: 2
      });
      expect(prevByAltLeft).toEqual({ handled: true, moved: true, nextSlotId: 1, nextSheet: 1 });
    });

    it('debe ignorar combinaciones con Ctrl, Meta o Shift', () => {
      const ignored = resolveRotulosKeyboardNavigation({
        key: 'ArrowDown',
        altKey: false,
        ctrlKey: true,
        metaKey: false,
        shiftKey: false,
        slots: twoSheetSlots,
        activeSlotId: 1,
        currentSheet: 1
      });
      expect(ignored.handled).toBe(false);
    });
  });

  describe('generarTextoBulto', () => {
    it('debe generar texto de bulto individual correctamente', () => {
      expect(generarTextoBulto(1, 1, '1')).toBe('RÓTULO 1 DE 1 • TOTAL: 1 CAJA');
    });

    it('debe usar plural cuando hay más de 1 caja', () => {
      expect(generarTextoBulto(2, 3, '5')).toBe('RÓTULO 2 DE 3 • TOTAL: 5 CAJAS');
    });

    it('debe manejar número de rótulo superior al total limitándolo con seguridad', () => {
      expect(generarTextoBulto(10, 2, '2')).toBe('RÓTULO 2 DE 2 • TOTAL: 2 CAJAS');
    });
  });

  describe('getAgencyClass', () => {
    it('debe retornar las clases oficiales según la agencia seleccionada', () => {
      expect(getAgencyClass('SHALOM')).toBe('shalom');
      expect(getAgencyClass('OLVA')).toBe('olva');
      expect(getAgencyClass('CRUZ DEL SUR')).toBe('cruz');
      expect(getAgencyClass('OTRA')).toBe('otra');
      expect(getAgencyClass('')).toBe('unselected');
      expect(getAgencyClass(undefined)).toBe('unselected');
    });
  });

  describe('RotulosService - recordPrintEvent', () => {
    it('debe ignorar slots completamente vacíos y no generar lote si no hay datos', async () => {
      const emptySlots: RotuloSlotData[] = [
        {
          id: 1,
          nombre: '',
          dni: '',
          celular: '',
          agencia: 'SHALOM',
          destino: '',
          remitente: DEFAULT_REMITENTE,
          observacion: '',
          totalRotulos: 1,
          totalCajas: '1',
          numeroRotulo: 1
        }
      ];

      const res = await RotulosService.recordPrintEvent({
        slots: emptySlots,
        tipoAccion: 'IMPRESION_DIRECTA',
        currentUser: { nombre: 'Kenneth', email: 'kenneth@amex.pe' }
      });

      expect(res.success).toBe(true);
      expect(res.count).toBe(0);
      expect(res.loteId).toBe('');
    });
  });
});
