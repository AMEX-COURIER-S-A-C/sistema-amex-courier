import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  buildUniqueExportFilename,
  getLimaDateString,
  isUsableSlotImage,
  sanitizeExportSegment,
} from '@/lib/dni-matrix/export-utils';
import {
  MAX_EXPORT_CANVAS_DIMENSION,
  computeCappedCanvasDimensions,
  releaseCanvas,
} from '@/lib/dni-matrix/docx-exporter';
import {
  detectMediaImageFormat,
  sortDocxMediaKeys,
  uint8ArrayToBase64,
} from '@/lib/dni-matrix/pdf-converter';
import { DniMatrixErrorBoundary } from '@/features/dni-matrix/components/DniMatrixErrorBoundary';

describe('DNI Matrix Export Utils', () => {
  it('generates unique filenames case-insensitively when duplicate names or DNIs exist', () => {
    const used = new Set<string>();

    const first = buildUniqueExportFilename(
      { id: 1, label: 'JUAN PEREZ', dni: '12345678' },
      'docx',
      used
    );
    const second = buildUniqueExportFilename(
      { id: 7, label: 'juan perez', dni: '12345678' },
      'docx',
      used
    );
    const third = buildUniqueExportFilename(
      { id: 7, label: 'JUAN PEREZ', dni: '12345678' },
      'docx',
      used
    );

    expect(first).toBe('JUAN PEREZ_12345678.docx');
    expect(second).toBe('JUAN PEREZ_12345678_(007).docx');
    expect(third).toBe('JUAN PEREZ_12345678_(007_2).docx');
  });

  it('handles fallback filenames and strips Windows-illegal characters', () => {
    const used = new Set<string>();
    expect(sanitizeExportSegment('PEREZ/ROJAS: *?')).toBe('PEREZ_ROJAS_ __');
    expect(buildUniqueExportFilename({ id: 5, label: '', dni: '76543210' }, 'pdf', used)).toBe(
      'DNI_76543210.pdf'
    );
    expect(buildUniqueExportFilename({ id: 12, label: '', dni: '' }, 'pdf', used)).toBe(
      'Expediente_012.pdf'
    );
  });

  it('computes Peru local date (America/Lima) even after 19:00 Lima / 00:00 UTC', () => {
    // 2026-11-29T02:30:00Z is 2026-11-28 21:30 in Lima (UTC-5)
    const lateEveningLima = new Date('2026-11-29T02:30:00.000Z');
    expect(getLimaDateString(lateEveningLima)).toBe('2026-11-28');
  });

  it('validates usable slot images and rejects legacy [local_only] markers', () => {
    expect(isUsableSlotImage('data:image/jpeg;base64,abc')).toBe(true);
    expect(isUsableSlotImage('/api/storage/file?key=FOLDER%20AMEX/test.jpg')).toBe(true);
    expect(isUsableSlotImage('https://example.com/a.jpg')).toBe(true);
    expect(isUsableSlotImage('data:image/jpeg;base64,abc...[local_only]')).toBe(false);
    expect(isUsableSlotImage('')).toBe(false);
    expect(isUsableSlotImage(null)).toBe(false);
  });

  it('sorts docx word/media keys numerically and detects PNG/JPEG/WEBP formats', () => {
    const sorted = sortDocxMediaKeys([
      'word/media/image10.jpeg',
      'word/media/image2.png',
      'word/media/image1.jpeg',
      'word/media/image3.webp',
    ]);
    expect(sorted).toEqual([
      'word/media/image1.jpeg',
      'word/media/image2.png',
      'word/media/image3.webp',
      'word/media/image10.jpeg',
    ]);

    expect(detectMediaImageFormat('word/media/image2.png')).toEqual({
      mime: 'image/png',
      pdfFormat: 'PNG',
    });
    expect(detectMediaImageFormat('word/media/image3.webp')).toEqual({
      mime: 'image/webp',
      pdfFormat: 'WEBP',
    });
    expect(detectMediaImageFormat('word/media/image1.jpeg')).toEqual({
      mime: 'image/jpeg',
      pdfFormat: 'JPEG',
    });
  });

  it('caps oversized 4K/rotated canvas dimensions and releases canvas buffers explicitly', () => {
    // Imagen 4K horizontal -> acotada a 1600px de lado largo preservando proporción
    const capped = computeCappedCanvasDimensions(4000, 2500, 0);
    expect(capped.canvasW).toBe(MAX_EXPORT_CANVAS_DIMENSION);
    expect(capped.canvasH).toBe(1000);
    expect(capped.scale).toBeCloseTo(0.4, 5);

    // Imagen rotada 90° -> intercambia ancho y alto y aplica tope
    const rotated = computeCappedCanvasDimensions(3200, 2000, 90);
    expect(rotated.boundW).toBe(2000);
    expect(rotated.boundH).toBe(3200);
    expect(rotated.canvasW).toBe(1000);
    expect(rotated.canvasH).toBe(MAX_EXPORT_CANVAS_DIMENSION);

    // Imagen pequeña -> no escala hacia arriba
    const small = computeCappedCanvasDimensions(1000, 620, 0);
    expect(small.scale).toBe(1);
    expect(small.canvasW).toBe(1000);
    expect(small.canvasH).toBe(620);

    // Liberación explícita de canvas
    const mockCanvas = { width: 1600, height: 1000 } as unknown as HTMLCanvasElement;
    releaseCanvas(mockCanvas);
    expect(mockCanvas.width).toBe(0);
    expect(mockCanvas.height).toBe(0);
  });

  it('encodes empty, small, and large (>100 KB) Uint8Arrays to Base64 via chunking without stack overflow', () => {
    expect(uint8ArrayToBase64(new Uint8Array(0))).toBe('');

    const hello = new TextEncoder().encode('AMEX DNI MATRIX 2026');
    expect(uint8ArrayToBase64(hello)).toBe(Buffer.from(hello).toString('base64'));

    // 110 KB (> 3 bloques de 32 KB)
    const large = new Uint8Array(110_000);
    for (let i = 0; i < large.length; i++) {
      large[i] = i & 0xff;
    }
    expect(uint8ArrayToBase64(large)).toBe(Buffer.from(large).toString('base64'));
  });

  it('wires role="dialog" across all Module 7 modals and isolates DniMatrixTab with DniMatrixErrorBoundary', () => {
    const root = process.cwd();
    const modalFiles = [
      'features/dni-matrix/modals/DniConfigModal.tsx',
      'features/dni-matrix/modals/DniCropModal.tsx',
      'features/dni-matrix/modals/DniLinkClientModal.tsx',
      'features/dni-matrix/modals/DniPdfConverterModal.tsx',
      'features/dni-matrix/modals/DniPreviewModal.tsx',
      'features/dni-matrix/modals/DniZoomModal.tsx',
    ];
    for (const rel of modalFiles) {
      const src = readFileSync(path.join(root, rel), 'utf8');
      expect(src).toContain('dni-modal-overlay');
      expect(src).toContain('role="dialog"');
      expect(src).toContain('aria-modal="true"');
    }

    const tabContentSrc = readFileSync(
      path.join(root, 'features/dashboard/components/DashboardTabContent.tsx'),
      'utf8'
    );
    expect(tabContentSrc).toContain('DniMatrixErrorBoundary');

    const err = new Error('Simulated canvas OOM');
    expect(DniMatrixErrorBoundary.getDerivedStateFromError(err)).toEqual({
      hasError: true,
      error: err,
    });
  });
});
