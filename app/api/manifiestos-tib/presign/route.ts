import { NextRequest, NextResponse } from 'next/server';
import { PutObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { randomUUID } from 'node:crypto';
import { getR2Client, R2_BUCKET_NAME, R2_ROOT_FOLDER } from '@/lib/r2/client';
import { getDateSegments, sanitizeFileName } from '@/lib/r2/datePartitionedUpload';
import { authorizeUser } from '@/lib/auth/guards';

const ALLOWED_EXTENSIONS = new Set(['pdf', 'jpg', 'jpeg', 'png', 'webp']);
const MAX_MANIFEST_FILE_BYTES = 50 * 1024 * 1024; // 50 MB

function resolveManifestContentType(ext: string, requestedType?: string): string {
  if (ext === 'pdf') return 'application/pdf';
  if (ext === 'png') return 'image/png';
  if (ext === 'webp') return 'image/webp';
  if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
  if (requestedType && requestedType.trim()) return requestedType.trim();
  return 'application/octet-stream';
}

/**
 * POST /api/manifiestos-tib/presign
 * Genera URL presignada PUT para subida DIRECTA navegador -> Cloudflare R2.
 * Evita el límite de 4.5 MB de Vercel Serverless Functions para manifiestos PDF multipágina.
 */
export async function POST(req: NextRequest) {
  try {
    const auth = await authorizeUser();
    if (!auth.ok) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }

    const body = (await req.json().catch(() => ({}))) as {
      filename?: string;
      contentType?: string;
      size?: number;
    };

    const filename = String(body.filename || '').trim();
    const size = typeof body.size === 'number' ? body.size : 0;

    if (!filename) {
      return NextResponse.json({ error: 'Falta el nombre del archivo.' }, { status: 400 });
    }

    const ext = (filename.split('.').pop() || '').toLowerCase();
    if (!ALLOWED_EXTENSIONS.has(ext)) {
      return NextResponse.json(
        { error: 'Formato no permitido. Usa archivos PDF, JPG, PNG o WEBP.' },
        { status: 400 }
      );
    }

    if (!Number.isFinite(size) || size <= 0 || size > MAX_MANIFEST_FILE_BYTES) {
      return NextResponse.json(
        { error: 'El archivo debe tener un tamaño válido entre 1 byte y 50 MB.' },
        { status: size > MAX_MANIFEST_FILE_BYTES ? 413 : 400 }
      );
    }

    const { year, month, day } = getDateSegments();
    const cleanBase = sanitizeFileName(filename.replace(/\.[^/.]+$/, '')) || 'MANIFIESTO';
    const shortId = randomUUID().replace(/-/g, '').slice(0, 8);
    const key = `${R2_ROOT_FOLDER}/manifiestos-tib/${year}/${month}/${day}/${cleanBase}_${shortId}.${ext}`;
    const contentType = resolveManifestContentType(ext, body.contentType);

    const client = getR2Client();
    const uploadUrl = await getSignedUrl(
      client,
      new PutObjectCommand({
        Bucket: R2_BUCKET_NAME,
        Key: key,
        ContentType: contentType,
        ContentLength: size,
      }),
      { expiresIn: 900 }
    );

    const archivoUrl = `/api/storage/file?key=${encodeURIComponent(key)}`;

    return NextResponse.json({
      key,
      uploadUrl,
      contentType,
      archivoUrl,
      maxBytes: MAX_MANIFEST_FILE_BYTES,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'No se pudo preparar la subida del manifiesto.';
    console.error('[API Manifiestos TIB Presign]:', err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
