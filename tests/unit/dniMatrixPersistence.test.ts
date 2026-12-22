import { describe, it, expect } from 'vitest';
import type { DniSlotData } from '@/lib/dni-matrix/db';
import { slotHasSideImage } from '@/lib/dni-matrix/export-utils';
import {
  DNI_RAM_IMAGE_CACHE_LIMIT,
  evictExcessSlotImagesFromState,
  parseLocalBackup,
  sanitizeLocalSlot,
  serializeLocalBackup,
} from '@/lib/dni-matrix/validators';
import {
  DNI_PASTE_COMPRESS_THRESHOLD_CHARS,
  DNI_PASTE_MAX_WIDTH,
} from '@/features/dni-matrix/hooks/useDniMatrixState';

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

  it('comprime al pegar desde ~250 KB y libera Base64 de cupos antiguos en RAM conservando metadatos y estado', () => {
    expect(DNI_PASTE_COMPRESS_THRESHOLD_CHARS).toBe(340_000);
    expect(DNI_PASTE_MAX_WIDTH).toBe(1280);
    expect(DNI_RAM_IMAGE_CACHE_LIMIT).toBe(16);

    const slots: Record<number, DniSlotData> = {};
    for (let id = 1; id <= 30; id++) {
      slots[id] = {
        id,
        label: `CLIENTE ${id}`,
        dni: String(10000000 + id),
        anverso: `data:image/jpeg;base64,ANV_${id}`,
        reverso: `data:image/jpeg;base64,REV_${id}`,
        hasAnverso: true,
        hasReverso: true,
        updatedAt: id * 1000,
      };
    }

    // Proteger el cupo #1 (más antiguo) con límite de 16 en caché RAM
    const evicted = evictExcessSlotImagesFromState(slots, [1], 16);

    const inRamIds = Object.values(evicted)
      .filter((s) => typeof s.anverso === 'string')
      .map((s) => s.id);

    expect(inRamIds).toHaveLength(16);
    expect(inRamIds).toContain(1); // cupo activo protegido
    expect(inRamIds).toContain(30); // más reciente
    expect(inRamIds).toContain(16); // borde de los 15 más recientes

    // Cupo #5 fue liberado de RAM pero conserva metadatos y banderas para rehidratar de IndexedDB
    expect(evicted[5].anverso).toBeUndefined();
    expect(evicted[5].reverso).toBeUndefined();
    expect(evicted[5].hasAnverso).toBe(true);
    expect(evicted[5].hasReverso).toBe(true);
    expect(evicted[5].label).toBe('CLIENTE 5');
    expect(evicted[5].dni).toBe('10000005');
    expect(slotHasSideImage(evicted[5], 'anverso')).toBe(true);
    expect(slotHasSideImage(evicted[5], 'reverso')).toBe(true);
  });
});
