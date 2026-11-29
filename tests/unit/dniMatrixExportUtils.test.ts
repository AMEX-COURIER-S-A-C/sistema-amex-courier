import { describe, it, expect } from 'vitest';
import {
  buildUniqueExportFilename,
  getLimaDateString,
  isUsableSlotImage,
  sanitizeExportSegment,
} from '@/lib/dni-matrix/export-utils';
import {
  detectMediaImageFormat,
  sortDocxMediaKeys,
} from '@/lib/dni-matrix/pdf-converter';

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
});
