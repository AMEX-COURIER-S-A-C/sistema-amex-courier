import { describe, it, expect } from 'vitest';
import type { DniSlotData } from '@/lib/dni-matrix/db';
import {
  mergeLocalAndCloudSlots,
  sanitizeCloudSlot,
} from '@/features/dni-matrix/services/dniCloud.service';

describe('DNI Matrix Persistence & Cloud Draft Merge (R2 + IndexedDB)', () => {
  it('nunca debe eliminar cupos locales cuando el borrador en la nube tiene menos cupos', () => {
    const localMap: Record<number, DniSlotData> = {
      1: {
        id: 1,
        label: 'JUAN PEREZ',
        dni: '12345678',
        anverso: 'data:image/jpeg;base64,local1',
        reverso: 'data:image/jpeg;base64,rev1',
        updatedAt: 1000,
      },
      2: {
        id: 2,
        label: 'MARIA LOPEZ',
        dni: '87654321',
        anverso: 'data:image/jpeg;base64,local2',
        reverso: 'data:image/jpeg;base64,rev2',
        updatedAt: 1000,
      },
      5: {
        id: 5,
        label: 'ANGELO TEST',
        dni: '99887766',
        anverso: 'data:image/jpeg;base64,local5',
        reverso: 'data:image/jpeg;base64,rev5',
        updatedAt: 2000,
      },
    };

    const cloudSlots: DniSlotData[] = [
      {
        id: 1,
        label: 'JUAN PEREZ',
        dni: '12345678',
        anverso: '/api/storage/file?key=FOLDER%20AMEX/dni-matrix-borradores/abc/slot-001-anverso.jpg',
        reverso: '/api/storage/file?key=FOLDER%20AMEX/dni-matrix-borradores/abc/slot-001-reverso.jpg',
        anversoKey: 'FOLDER AMEX/dni-matrix-borradores/abc/slot-001-anverso.jpg',
        reversoKey: 'FOLDER AMEX/dni-matrix-borradores/abc/slot-001-reverso.jpg',
        updatedAt: 900,
      },
    ];

    const mergedMap = mergeLocalAndCloudSlots(localMap, cloudSlots);

    expect(Object.keys(mergedMap).length).toBe(3);
    expect(mergedMap[5].label).toBe('ANGELO TEST');
    expect(mergedMap[1].anverso).toBe('data:image/jpeg;base64,local1');
    expect(mergedMap[1].anversoKey).toBe('FOLDER AMEX/dni-matrix-borradores/abc/slot-001-anverso.jpg');
  });

  it('integra cupos R2 remotos de otro dispositivo y sanea marcadores legacy [local_only]', () => {
    const localMap: Record<number, DniSlotData> = {
      1: {
        id: 1,
        label: 'LOCAL 1',
        dni: '11111111',
        anverso: 'data:image/jpeg;base64,img1',
        reverso: 'data:image/jpeg;base64,rev1',
      },
    };

    const cloudSlots: DniSlotData[] = [
      {
        id: 2,
        label: 'REMOTO R2',
        dni: '22222222',
        anverso: '/api/storage/file?key=FOLDER%20AMEX/dni-matrix-borradores/u1/slot-002-anverso.jpg',
        reverso: '/api/storage/file?key=FOLDER%20AMEX/dni-matrix-borradores/u1/slot-002-reverso.jpg',
        anversoKey: 'FOLDER AMEX/dni-matrix-borradores/u1/slot-002-anverso.jpg',
        reversoKey: 'FOLDER AMEX/dni-matrix-borradores/u1/slot-002-reverso.jpg',
      },
      {
        id: 3,
        label: 'LEGACY TRUNCADO',
        dni: '33333333',
        anverso: 'data:image/jpeg;base64,/9j/4AA...[local_only]',
        reverso: 'data:image/jpeg;base64,/9j/4AA...[local_only]',
      },
    ];

    const mergedMap = mergeLocalAndCloudSlots(localMap, cloudSlots);

    expect(mergedMap[2].anverso).toContain('/api/storage/file?key=');
    expect(mergedMap[2].anversoKey).toBe('FOLDER AMEX/dni-matrix-borradores/u1/slot-002-anverso.jpg');
    expect(mergedMap[3].anverso).toBeNull();
    expect(mergedMap[3].reverso).toBeNull();
    expect(mergedMap[3].label).toBe('LEGACY TRUNCADO');
  });

  it('sanitizeCloudSlot limpia llaves R2 cuando la imagen ya no es válida', () => {
    const cleaned = sanitizeCloudSlot({
      id: 9,
      anverso: 'corrupt...[local_only]',
      anversoKey: 'FOLDER AMEX/stale.jpg',
      reverso: '/api/storage/file?key=FOLDER%20AMEX/ok.jpg',
      reversoKey: 'FOLDER AMEX/ok.jpg',
    });

    expect(cleaned.anverso).toBeNull();
    expect(cleaned.anversoKey).toBeNull();
    expect(cleaned.reverso).toBe('/api/storage/file?key=FOLDER%20AMEX/ok.jpg');
    expect(cleaned.reversoKey).toBe('FOLDER AMEX/ok.jpg');
  });
});
