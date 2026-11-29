import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { authorizeUser } from '@/lib/auth/guards';
import {
  uploadFileToR2,
  deleteFileFromR2,
  deletePrefixFromR2,
  R2_ROOT_FOLDER,
} from '@/lib/r2/client';

export const dynamic = 'force-dynamic';

const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB por cara optimizada
const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

const JsonUploadSchema = z.object({
  slotId: z.number().int().min(1).max(1000),
  side: z.enum(['anverso', 'reverso']),
  imageDataUrl: z
    .string()
    .min(20)
    .max(8_000_000, 'La imagen supera el tamaño máximo permitido.'),
  previousKey: z.string().max(500).nullable().optional(),
});

function buildUserScope(email: string): string {
  return crypto
    .createHash('sha256')
    .update(email.toLowerCase().trim())
    .digest('hex')
    .slice(0, 16);
}

function getUserDraftPrefix(email: string): string {
  const scope = buildUserScope(email);
  return `${R2_ROOT_FOLDER}/dni-matrix-borradores/${scope}/`;
}

function isKeyOwnedByUser(key: string | null | undefined, email: string): key is string {
  if (!key || typeof key !== 'string') return false;
  const cleaned = key.trim().replace(/^\/+/, '');
  if (!cleaned || cleaned.includes('\0') || cleaned.split('/').some((seg) => seg === '..')) {
    return false;
  }
  return cleaned.startsWith(getUserDraftPrefix(email));
}

function parseDataUrlImage(dataUrl: string): { buffer: Buffer; mimeType: string; ext: string } {
  const match = dataUrl.match(/^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/i);
  if (!match) {
    throw new Error('Formato de imagen inválido. Solo se aceptan JPEG, PNG o WEBP.');
  }

  const normalizedMime = match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase();
  if (!ALLOWED_MIME_TYPES.has(normalizedMime)) {
    throw new Error('Tipo MIME de imagen no permitido.');
  }

  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.byteLength === 0) {
    throw new Error('La imagen enviada está vacía.');
  }
  if (buffer.byteLength > MAX_IMAGE_BYTES) {
    throw new Error('La imagen supera el límite permitido de 5 MB.');
  }

  const ext = normalizedMime === 'image/png' ? 'png' : normalizedMime === 'image/webp' ? 'webp' : 'jpg';
  return { buffer, mimeType: normalizedMime, ext };
}

export async function POST(req: NextRequest) {
  try {
    const auth = await authorizeUser();
    if (!auth.ok) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }
    if (!auth.user?.email) {
      return NextResponse.json({ error: 'Usuario sin correo autenticado.' }, { status: 401 });
    }

    const userEmail = auth.user.email;
    const rawBody = await req.json().catch(() => null);
    const parsed = JsonUploadSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Parámetros de imagen inválidos.', details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const { slotId, side, imageDataUrl, previousKey } = parsed.data;
    const { buffer, mimeType, ext } = parseDataUrlImage(imageDataUrl);

    const userScope = buildUserScope(userEmail);
    const padSlot = String(slotId).padStart(3, '0');
    const contentHash = crypto.createHash('sha1').update(buffer).digest('hex').slice(0, 10);
    const subPath = `dni-matrix-borradores/${userScope}/slot-${padSlot}-${side}-${contentHash}.${ext}`;

    const { url, key } = await uploadFileToR2(buffer, subPath, mimeType);

    if (previousKey && previousKey !== key && isKeyOwnedByUser(previousKey, userEmail)) {
      deleteFileFromR2(previousKey).catch(() => {});
    }

    return NextResponse.json({
      success: true,
      key,
      url,
      sizeBytes: buffer.byteLength,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Error al subir imagen de borrador a Cloudflare R2.';
    console.error('[DNI Draft Media Upload Error]', message);
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const auth = await authorizeUser();
    if (!auth.ok) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }
    if (!auth.user?.email) {
      return NextResponse.json({ error: 'Usuario sin correo autenticado.' }, { status: 401 });
    }

    const userEmail = auth.user.email;
    const { searchParams } = new URL(req.url);
    const deleteAll = searchParams.get('all') === 'true';
    const keyParam = searchParams.get('key');

    if (deleteAll) {
      const prefix = getUserDraftPrefix(userEmail);
      const deletedCount = await deletePrefixFromR2(prefix);
      return NextResponse.json({ success: true, deletedCount });
    }

    if (!keyParam) {
      return NextResponse.json({ error: 'Debes indicar "key" o "all=true".' }, { status: 400 });
    }

    const decodedKey = decodeURIComponent(keyParam).trim().replace(/^\/+/, '');
    if (!isKeyOwnedByUser(decodedKey, userEmail)) {
      return NextResponse.json(
        { error: 'No tienes permiso para eliminar este archivo de borrador.' },
        { status: 403 }
      );
    }

    await deleteFileFromR2(decodedKey);
    return NextResponse.json({ success: true, deletedKey: decodedKey });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Error al eliminar archivo de borrador en R2.';
    console.error('[DNI Draft Media Delete Error]', message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
