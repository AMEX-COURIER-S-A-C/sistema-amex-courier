import { describe, it, expect } from 'vitest';
import {
  DEFAULT_PREVIEW_ZOOM,
  findDuplicateDnis,
  matchesSlotSearch,
  normalizePreviewZoomSetting,
  normalizePrintSizeSetting,
  parseLocalBackup,
  sanitizeLocalSlot,
  serializeLocalBackup,
  validateDniNumber,
} from '@/lib/dni-matrix/validators';
import {
  clampCropRect,
  detectDocumentCropRectFromPixels,
} from '@/lib/dni-matrix/image-crop';
import type { DniSlotData } from '@/lib/dni-matrix/db';

describe('DNI Matrix Validators, Search & Auto-Crop', () => {
  it('validates 8-digit DNI, 9-digit CE, 6-digit ubigeo warning, and invalid lengths', () => {
    expect(validateDniNumber('76219579').status).toBe('valid_dni');
    expect(validateDniNumber('001234567').status).toBe('valid_ce');
    expect(validateDniNumber('123456789').status).toBe('valid_ce');
    expect(validateDniNumber('873517').status).toBe('suspicious_ubigeo');
    expect(validateDniNumber('12345').status).toBe('invalid_length');
    expect(validateDniNumber('').status).toBe('empty');
  });

  it('preserves large/xlarge/standard print size settings without overriding large', () => {
    expect(normalizePrintSizeSetting('large')).toBe('large');
    expect(normalizePrintSizeSetting('xlarge')).toBe('xlarge');
    expect(normalizePrintSizeSetting('standard')).toBe('standard');
    expect(normalizePrintSizeSetting('medium')).toBe('standard');
    expect(normalizePrintSizeSetting(null)).toBe('xlarge');
    expect(normalizePrintSizeSetting(undefined)).toBe('xlarge');
  });

  it('normalizes previewZoom to 100% default while migrating legacy auto-defaults once and keeping manual values', () => {
    expect(DEFAULT_PREVIEW_ZOOM).toBe(1);
    expect(normalizePreviewZoomSetting(null, false)).toBe(1);
    expect(normalizePreviewZoomSetting(undefined, false)).toBe(1);
    expect(normalizePreviewZoomSetting(1.78, false)).toBe(1);
    expect(normalizePreviewZoomSetting(1.14, false)).toBe(1);
    expect(normalizePreviewZoomSetting(1.2, false)).toBe(1);
    expect(normalizePreviewZoomSetting(1.2, true)).toBe(1.2);
    expect(normalizePreviewZoomSetting(1.45, false)).toBe(1.45);
    expect(normalizePreviewZoomSetting(0.2, true)).toBe(0.6);
    expect(normalizePreviewZoomSetting(4.0, true)).toBe(2.5);
  });

  it('detects duplicate DNIs within active totalSlots range', () => {
    const slots: Record<number, DniSlotData> = {
      1: { id: 1, dni: '12345678', label: 'JUAN' },
      2: { id: 2, dni: '87654321', label: 'MARIA' },
      5: { id: 5, dni: '12345678', label: 'JUAN DUPLICADO' },
      120: { id: 120, dni: '87654321', label: 'FUERA DE RANGO' },
    };

    const result = findDuplicateDnis(slots, 100);
    expect(result.duplicatesByDni.get('12345678')).toEqual([1, 5]);
    expect(result.duplicatesByDni.has('87654321')).toBe(false);
    expect(result.duplicateSlotIds.has(1)).toBe(true);
    expect(result.duplicateSlotIds.has(5)).toBe(true);
    expect(result.duplicateSlotIds.has(2)).toBe(false);
  });

  it('matches search queries by slot number, accent-insensitive name, and DNI', () => {
    const slot: DniSlotData = { id: 14, label: 'JOSÉ MARTÍN PÉREZ', dni: '73674972' };
    expect(matchesSlotSearch(slot, 14, '#14')).toBe(true);
    expect(matchesSlotSearch(slot, 14, '014')).toBe(true);
    expect(matchesSlotSearch(slot, 14, 'jose perez'.split(' ')[0])).toBe(true);
    expect(matchesSlotSearch(slot, 14, 'martin perez')).toBe(true);
    expect(matchesSlotSearch(slot, 14, '7367')).toBe(true);
    expect(matchesSlotSearch(slot, 14, '99999999')).toBe(false);
  });

  it('auto-detects document bounds against a uniform dark desk background', () => {
    const width = 100;
    const height = 80;
    const rgba = new Uint8ClampedArray(width * height * 4);

    // Fill dark desk background (rgb 25, 25, 30)
    for (let i = 0; i < width * height; i++) {
      rgba[i * 4] = 25;
      rgba[i * 4 + 1] = 25;
      rgba[i * 4 + 2] = 30;
      rgba[i * 4 + 3] = 255;
    }

    // Draw bright white/cyan ID card centered from x:[20..80], y:[20..60]
    for (let y = 20; y < 60; y++) {
      for (let x = 20; x < 80; x++) {
        const idx = (y * width + x) * 4;
        rgba[idx] = 235;
        rgba[idx + 1] = 240;
        rgba[idx + 2] = 245;
        rgba[idx + 3] = 255;
      }
    }

    const rect = detectDocumentCropRectFromPixels(rgba, width, height);
    expect(rect.x).toBeGreaterThan(0.15);
    expect(rect.x).toBeLessThan(0.22);
    expect(rect.y).toBeGreaterThan(0.2);
    expect(rect.y).toBeLessThan(0.27);
    expect(rect.width).toBeGreaterThan(0.58);
    expect(rect.width).toBeLessThan(0.66);
    expect(rect.height).toBeGreaterThan(0.48);
    expect(rect.height).toBeLessThan(0.56);
  });

  it('clamps crop rect coordinates safely into [0..1]', () => {
    const clamped = clampCropRect({ x: -0.2, y: 0.95, width: 1.5, height: 0.01 }, 0.1);
    expect(clamped.x).toBe(0);
    expect(clamped.width).toBe(1);
    expect(clamped.height).toBe(0.1);
    expect(clamped.y).toBeCloseTo(0.9, 4);
  });

  it('sanitizes local slots stripping corrupt [local_only] markers while preserving usable images', () => {
    const cleaned = sanitizeLocalSlot({
      id: 4,
      label: 'ANA GOMEZ',
      dni: '44556677',
      anverso: 'data:image/jpeg;base64,VALIDDATA',
      reverso: 'data:image/jpeg;base64,/9j/...[local_only]',
      anversoKey: 'old/key',
      reversoKey: 'stale/key',
      anversoRotation: 90,
      reversoRotation: 180,
    });

    expect(cleaned.anverso).toBe('data:image/jpeg;base64,VALIDDATA');
    expect(cleaned.reverso).toBeNull();
    expect(cleaned.reversoKey).toBeNull();
    expect(cleaned.anversoRotation).toBe(90);
    expect(cleaned.reversoRotation).toBe(0);
  });

  it('serializes and parses portable local JSON backups safely, rejecting unsafe image payloads', () => {
    const raw = serializeLocalBackup({
      totalSlots: 200,
      printSize: 'large',
      slots: {
        1: {
          id: 1,
          label: 'JUAN PEREZ',
          dni: '12345678',
          anverso: 'data:image/jpeg;base64,AAAA',
          reverso: 'data:image/png;base64,BBBB',
          anversoRotation: 90,
          reversoRotation: 0,
        },
        2: { id: 2 }, // vacío: no debe incluirse
      },
    });

    const parsed = parseLocalBackup(raw);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.data.totalSlots).toBe(200);
      expect(parsed.data.printSize).toBe('large');
      expect(parsed.data.slots).toHaveLength(1);
      expect(parsed.data.slots[0].id).toBe(1);
      expect(parsed.data.slots[0].anverso).toBe('data:image/jpeg;base64,AAAA');
      expect(parsed.data.slots[0].reverso).toBe('data:image/png;base64,BBBB');
      expect(parsed.data.slots[0].anversoRotation).toBe(90);
    }

    // Rechaza JSON inválido y filtra esquemas peligrosos (svg/javascript)
    expect(parseLocalBackup('{bad json').ok).toBe(false);
    expect(parseLocalBackup(JSON.stringify({ version: 1, slots: 'nope' })).ok).toBe(false);

    const malicious = JSON.stringify({
      version: 1,
      totalSlots: 100,
      slots: [
        {
          id: 3,
          label: 'TEST',
          anverso: 'data:image/svg+xml;base64,PHNjcmlwdD4=',
          reverso: 'javascript:alert(1)',
        },
      ],
    });
    const parsedMalicious = parseLocalBackup(malicious);
    expect(parsedMalicious.ok).toBe(true);
    if (parsedMalicious.ok) {
      expect(parsedMalicious.data.slots).toHaveLength(1);
      expect(parsedMalicious.data.slots[0].anverso).toBeNull();
      expect(parsedMalicious.data.slots[0].reverso).toBeNull();
    }
  });
});
