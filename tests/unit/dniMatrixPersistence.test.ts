import { describe, it, expect } from 'vitest';
import type { DniSlotData } from '@/lib/dni-matrix/db';
import {
  parseLocalBackup,
  sanitizeLocalSlot,
  serializeLocalBackup,
} from '@/lib/dni-matrix/validators';

describe('DNI Matrix Local-Only Persistence & Portable Backup (IndexedDB)', () => {
  it('conserva todos los cupos locales válidos y sanea marcadores legacy [local_only]', () => {
    const rawSlots: DniSlotData[] = [
      {
        id: 1,
        label: 'JUAN PEREZ',
        dni: '12345678',
        anverso: 'data:image/jpeg;base64,local1',
        reverso: 'data:image/jpeg;base64,rev1',
        anversoRotation: 90,
        reversoRotation: 180,
        updatedAt: 1000,
      },
      {
        id: 3,
        label: 'LEGACY TRUNCADO',
        dni: '33333333',
        anverso: 'data:image/jpeg;base64,/9j/4AA...[local_only]',
        reverso: 'data:image/jpeg;base64,/9j/4AA...[local_only]',
        anversoKey: 'FOLDER AMEX/stale.jpg',
        reversoKey: 'FOLDER AMEX/stale2.jpg',
        anversoRotation: 270,
        reversoRotation: 90,
      },
    ];

    const sanitized = rawSlots.map(sanitizeLocalSlot);

    expect(sanitized[0].anverso).toBe('data:image/jpeg;base64,local1');
    expect(sanitized[0].reverso).toBe('data:image/jpeg;base64,rev1');
    expect(sanitized[0].anversoRotation).toBe(90);
    expect(sanitized[0].reversoRotation).toBe(180);

    expect(sanitized[1].anverso).toBeNull();
    expect(sanitized[1].reverso).toBeNull();
    expect(sanitized[1].anversoKey).toBeNull();
    expect(sanitized[1].reversoKey).toBeNull();
    expect(sanitized[1].anversoRotation).toBe(0);
    expect(sanitized[1].reversoRotation).toBe(0);
    expect(sanitized[1].label).toBe('LEGACY TRUNCADO');
  });

  it('exporta e importa respaldos locales .json preservando orden, rotaciones y ajustando totalSlots al máximo cupo', () => {
    const localMap: Record<number, DniSlotData> = {
      12: {
        id: 12,
        label: 'MARIA LOPEZ',
        dni: '87654321',
        anverso: 'data:image/jpeg;base64,img12',
        reverso: 'data:image/webp;base64,rev12',
        anversoRotation: 270,
        reversoRotation: 0,
        updatedAt: 2000,
      },
      2: {
        id: 2,
        label: 'ANGELO TEST',
        dni: '99887766',
        anverso: 'data:image/png;base64,img2',
        reverso: null,
        anversoRotation: 0,
        reversoRotation: 0,
        updatedAt: 1500,
      },
      55: {
        id: 55,
        label: '',
        dni: '',
        anverso: null,
        reverso: null,
      },
    };

    const json = serializeLocalBackup({
      slots: localMap,
      totalSlots: 100,
      printSize: 'xlarge',
    });

    const restored = parseLocalBackup(json);
    expect(restored.ok).toBe(true);
    if (restored.ok) {
      expect(restored.data.totalSlots).toBe(100);
      expect(restored.data.printSize).toBe('xlarge');
      expect(restored.data.slots.map((s) => s.id)).toEqual([2, 12]);
      expect(restored.data.slots[1].anversoRotation).toBe(270);
      expect(restored.data.slots[1].anversoKey).toBeNull();
      expect(restored.data.slots[1].reversoKey).toBeNull();
    }
  });

  it('expande automáticamente totalSlots cuando un respaldo importado contiene cupos por encima de 100', () => {
    const raw = JSON.stringify({
      version: 1,
      totalSlots: 50,
      printSize: 'medium',
      slots: [
        {
          id: 145,
          label: 'cliente fuera de 100',
          dni: '1234-5678',
          anverso: 'data:image/jpeg;base64,AAAA',
          anversoRotation: -90,
        },
      ],
    });

    const restored = parseLocalBackup(raw);
    expect(restored.ok).toBe(true);
    if (restored.ok) {
      expect(restored.data.totalSlots).toBe(200);
      expect(restored.data.printSize).toBe('standard');
      expect(restored.data.slots[0].label).toBe('CLIENTE FUERA DE 100');
      expect(restored.data.slots[0].dni).toBe('12345678');
      expect(restored.data.slots[0].anversoRotation).toBe(270);
    }
  });
});
