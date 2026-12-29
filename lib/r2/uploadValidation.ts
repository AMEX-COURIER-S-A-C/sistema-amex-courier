export type UploadProfile = 'general' | 'image' | 'pdf_or_image';

export interface ValidatedUpload {
  ok: true;
  ext: string;
  contentType: string;
}

export interface InvalidUpload {
  ok: false;
  error: string;
}

const IMAGE_MIME_BY_EXT: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

const DOC_MIME_BY_EXT: Record<string, string> = {
  pdf: 'application/pdf',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  xls: 'application/vnd.ms-excel',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  csv: 'text/csv',
  txt: 'text/plain',
};

const ALLOWED_EXTENSIONS_BY_PROFILE: Record<UploadProfile, ReadonlySet<string>> = {
  image: new Set(['jpg', 'jpeg', 'png', 'webp']),
  pdf_or_image: new Set(['pdf', 'jpg', 'jpeg', 'png', 'webp']),
  general: new Set(['pdf', 'jpg', 'jpeg', 'png', 'webp', 'xlsx', 'xls', 'docx', 'csv', 'txt']),
};

const SAFE_INLINE_CONTENT_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
]);

function startsWithBytes(buf: Buffer, sig: number[]): boolean {
  if (buf.length < sig.length) return false;
  for (let i = 0; i < sig.length; i++) {
    if (buf[i] !== sig[i]) return false;
  }
  return true;
}

export function detectSafeFileMagic(buf: Buffer): string | null {
  if (startsWithBytes(buf, [0xff, 0xd8, 0xff])) return 'jpeg';
  if (startsWithBytes(buf, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'png';
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'webp';
  }
  if (buf.subarray(0, 5).toString('ascii') === '%PDF-') return 'pdf';
  if (
    startsWithBytes(buf, [0x50, 0x4b, 0x03, 0x04]) ||
    startsWithBytes(buf, [0x50, 0x4b, 0x05, 0x06]) ||
    startsWithBytes(buf, [0x50, 0x4b, 0x07, 0x08])
  ) {
    return 'zip';
  }
  if (startsWithBytes(buf, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) return 'ole';
  return null;
}

function looksLikeActiveMarkup(buf: Buffer): boolean {
  const head = buf.subarray(0, 512).toString('utf8').toLowerCase();
  return (
    head.includes('<svg') ||
    head.includes('<html') ||
    head.includes('<!doctype html') ||
    head.includes('<script') ||
    head.includes('<?xml')
  );
}

export function extractSafeExtension(filename: string): string {
  const trimmed = String(filename || '').trim();
  const idx = trimmed.lastIndexOf('.');
  if (idx <= 0 || idx === trimmed.length - 1) return '';
  return trimmed
    .slice(idx + 1)
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

/**
 * Valida estrictamente un archivo subido (extensión, MIME y magic bytes) para
 * bloquear SVG, HTML, scripts y archivos disfrazados.
 */
export function validateUploadBuffer(params: {
  filename: string;
  declaredMime?: string;
  buffer: Buffer;
  profile: UploadProfile;
}): ValidatedUpload | InvalidUpload {
  const { filename, declaredMime, buffer, profile } = params;
  if (!buffer || buffer.length === 0) {
    return { ok: false, error: 'El archivo está vacío.' };
  }

  const ext = extractSafeExtension(filename);
  const mime = String(declaredMime || '').trim().toLowerCase().split(';')[0];

  if (mime === 'image/svg+xml' || mime === 'text/html' || mime === 'application/xhtml+xml') {
    return { ok: false, error: 'Tipo de archivo no permitido por seguridad.' };
  }

  const allowed = ALLOWED_EXTENSIONS_BY_PROFILE[profile];
  if (!ext || !allowed.has(ext)) {
    return {
      ok: false,
      error:
        profile === 'image'
          ? 'Formato no permitido. Solo se aceptan imágenes JPG, PNG o WEBP.'
          : profile === 'pdf_or_image'
          ? 'Formato no permitido. Solo se aceptan archivos PDF, JPG, PNG o WEBP.'
          : 'Extensión de archivo no permitida.',
    };
  }

  const magic = detectSafeFileMagic(buffer);

  if (ext === 'jpg' || ext === 'jpeg') {
    if (magic !== 'jpeg') return { ok: false, error: 'El contenido no corresponde a un archivo JPEG válido.' };
    return { ok: true, ext: 'jpg', contentType: IMAGE_MIME_BY_EXT.jpg };
  }
  if (ext === 'png') {
    if (magic !== 'png') return { ok: false, error: 'El contenido no corresponde a un archivo PNG válido.' };
    return { ok: true, ext: 'png', contentType: IMAGE_MIME_BY_EXT.png };
  }
  if (ext === 'webp') {
    if (magic !== 'webp') return { ok: false, error: 'El contenido no corresponde a un archivo WEBP válido.' };
    return { ok: true, ext: 'webp', contentType: IMAGE_MIME_BY_EXT.webp };
  }
  if (ext === 'pdf') {
    if (magic !== 'pdf') return { ok: false, error: 'El contenido no corresponde a un archivo PDF válido.' };
    return { ok: true, ext: 'pdf', contentType: DOC_MIME_BY_EXT.pdf };
  }
  if (ext === 'xlsx' || ext === 'docx') {
    if (magic !== 'zip') return { ok: false, error: 'El contenido no corresponde a un documento Office válido.' };
    return { ok: true, ext, contentType: DOC_MIME_BY_EXT[ext] };
  }
  if (ext === 'xls') {
    if (magic !== 'ole') return { ok: false, error: 'El contenido no corresponde a un archivo XLS válido.' };
    return { ok: true, ext: 'xls', contentType: DOC_MIME_BY_EXT.xls };
  }
  if (ext === 'csv' || ext === 'txt') {
    if (looksLikeActiveMarkup(buffer)) {
      return { ok: false, error: 'Contenido HTML/SVG/XML no permitido en archivos de texto.' };
    }
    return { ok: true, ext, contentType: DOC_MIME_BY_EXT[ext] };
  }

  return { ok: false, error: 'Tipo de archivo no soportado.' };
}

export function isSafeInlineContentType(contentType: string): boolean {
  const clean = String(contentType || '').trim().toLowerCase().split(';')[0];
  return SAFE_INLINE_CONTENT_TYPES.has(clean);
}
