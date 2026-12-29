import { describe, expect, it } from 'vitest';
import {
  isSafeInlineContentType,
  validateUploadBuffer,
} from '@/lib/r2/uploadValidation';

describe('R2 upload validation & XSS prevention', () => {
  const jpegBuf = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
  const pngBuf = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
  const pdfBuf = Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj');
  const svgBuf = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
  const htmlBuf = Buffer.from('<!doctype html><html><script>alert(1)</script></html>');

  it('accepts valid JPEG, PNG, and PDF matching magic bytes', () => {
    expect(validateUploadBuffer({ filename: 'foto.jpg', declaredMime: 'image/jpeg', buffer: jpegBuf, profile: 'image' })).toEqual({
      ok: true,
      ext: 'jpg',
      contentType: 'image/jpeg',
    });
    expect(validateUploadBuffer({ filename: 'dni.png', declaredMime: 'image/png', buffer: pngBuf, profile: 'pdf_or_image' })).toEqual({
      ok: true,
      ext: 'png',
      contentType: 'image/png',
    });
    expect(validateUploadBuffer({ filename: 'manifiesto.pdf', declaredMime: 'application/pdf', buffer: pdfBuf, profile: 'pdf_or_image' })).toEqual({
      ok: true,
      ext: 'pdf',
      contentType: 'application/pdf',
    });
  });

  it('rejects SVG, HTML, and spoofed extensions', () => {
    expect(validateUploadBuffer({ filename: 'xss.svg', declaredMime: 'image/svg+xml', buffer: svgBuf, profile: 'image' }).ok).toBe(false);
    expect(validateUploadBuffer({ filename: 'xss.html', declaredMime: 'text/html', buffer: htmlBuf, profile: 'general' }).ok).toBe(false);
    expect(validateUploadBuffer({ filename: 'fake.jpg', declaredMime: 'image/jpeg', buffer: htmlBuf, profile: 'image' }).ok).toBe(false);
    expect(validateUploadBuffer({ filename: 'sneaky.txt', declaredMime: 'text/plain', buffer: svgBuf, profile: 'general' }).ok).toBe(false);
    expect(validateUploadBuffer({ filename: 'shell.exe', declaredMime: 'application/octet-stream', buffer: jpegBuf, profile: 'general' }).ok).toBe(false);
  });

  it('only allows safe raster images and PDFs to be rendered inline', () => {
    expect(isSafeInlineContentType('image/jpeg')).toBe(true);
    expect(isSafeInlineContentType('application/pdf')).toBe(true);
    expect(isSafeInlineContentType('image/svg+xml')).toBe(false);
    expect(isSafeInlineContentType('text/html; charset=utf-8')).toBe(false);
    expect(isSafeInlineContentType('application/octet-stream')).toBe(false);
  });
});
