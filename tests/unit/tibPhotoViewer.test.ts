import { describe, it, expect } from 'vitest';
import {
  getPreferredInitialPhotoIndex,
  resolveLegacyTibMediaUrl,
  splitPhotoUrls,
} from '@/lib/tib/cargoSystemHelpers';
import { formatPackageAmexLocation } from '@/features/inventory/modals/TibImageModal';

describe('Visor de Fotos WR en Inventario (Estilo Portal Clientes)', () => {
  it('separa correctamente múltiples URLs de foto válidas separadas por coma y descarta inválidas', () => {
    const raw = [
      'https://www.tibgrupo.com/media/1.webp',
      'https://www.tibgrupo.com/media/2.webp',
      'https://evil.example.com/spoof.jpg',
      'https://www.tibgrupo.com/media/sin_imagen.jpg',
      'https://www.tibgrupo.com/media/3.webp',
    ].join(',');

    expect(splitPhotoUrls(raw)).toEqual([
      'https://www.tibgrupo.com/media/1.webp',
      'https://www.tibgrupo.com/media/2.webp',
      'https://www.tibgrupo.com/media/3.webp',
    ]);
  });

  it('elige índice 1 en capturas multicámara de tibgrupo.com (>= 4 fotos) y 0 en los demás casos', () => {
    const fourCargo = [
      'https://www.tibgrupo.com/media/a1.webp',
      'https://www.tibgrupo.com/media/a2.webp',
      'https://www.tibgrupo.com/media/a3.webp',
      'https://www.tibgrupo.com/media/a4.webp',
    ];
    expect(getPreferredInitialPhotoIndex(fourCargo)).toBe(1);

    const threeCargo = fourCargo.slice(0, 3);
    expect(getPreferredInitialPhotoIndex(threeCargo)).toBe(0);

    const fourLegacy = [
      'https://www.tibcourier.com/media/1.jpg',
      'https://www.tibcourier.com/media/2.jpg',
      'https://www.tibcourier.com/media/3.jpg',
      'https://www.tibcourier.com/media/4.jpg',
    ];
    expect(getPreferredInitialPhotoIndex(fourLegacy)).toBe(0);

    expect(getPreferredInitialPhotoIndex([])).toBe(0);
  });

  it('repara automáticamente URLs corruptas con doble prefijo legado tibcourier + tibgrupo', () => {
    const corrupted =
      'https://www.tibcourier.com/global-courier/ajax/https://www.tibgrupo.com/cargo_system/data/img/warehouse/d447d1e9-823f-470c-988f-77d340f9b6fe.webp';

    expect(splitPhotoUrls(corrupted)).toEqual([
      'https://www.tibgrupo.com/cargo_system/data/img/warehouse/d447d1e9-823f-470c-988f-77d340f9b6fe.webp',
    ]);

    expect(
      resolveLegacyTibMediaUrl(
        'https://www.tibgrupo.com/cargo_system/data/img/warehouse/d447d1e9-823f-470c-988f-77d340f9b6fe.webp'
      )
    ).toBe(
      'https://www.tibgrupo.com/cargo_system/data/img/warehouse/d447d1e9-823f-470c-988f-77d340f9b6fe.webp'
    );

    expect(resolveLegacyTibMediaUrl('files/packageimg/foto_123.png')).toBe(
      'https://www.tibcourier.com/global-courier/ajax/files/packageimg/foto_123.png'
    );
  });

  it('formatea correctamente la Ubicación AMEX para el visor de foto', () => {
    expect(
      formatPackageAmexLocation({
        posicionEstante: 'DSP-Z2',
        anaquel: 'DSP-Z2',
        piso: undefined,
        ubicacionActual: 'AmexLince',
      })
    ).toBe('DSP-Z2');

    expect(
      formatPackageAmexLocation({
        posicionEstante: '',
        anaquel: 'a1',
        piso: 'p3',
        ubicacionActual: 'AmexLince',
      })
    ).toBe('A1-P3');

    expect(
      formatPackageAmexLocation({
        posicionEstante: '',
        anaquel: 'ofi',
        piso: undefined,
        ubicacionActual: 'AmexLince',
      })
    ).toBe('OFI');
  });
});
