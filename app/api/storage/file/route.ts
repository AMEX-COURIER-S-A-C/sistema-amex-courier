import { NextRequest, NextResponse } from 'next/server';
import { getR2Client, R2_BUCKET_NAME, R2_ROOT_FOLDER } from '@/lib/r2/client';
import { GetObjectCommand, HeadObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { authorizeUser } from '@/lib/auth/guards';

export const dynamic = 'force-dynamic';

const PRESIGNED_URL_TTL_SECONDS = 300; // 5 minutos
const REDIRECT_CACHE_MAX_AGE_SECONDS = 240; // 4 minutos (< TTL de la URL firmada)

function isNotFoundError(err: unknown): boolean {
  const errorObj = err as { name?: string; Code?: string; $metadata?: { httpStatusCode?: number } };
  return (
    errorObj?.name === 'NotFound' ||
    errorObj?.name === 'NoSuchKey' ||
    errorObj?.Code === 'NoSuchKey' ||
    errorObj?.$metadata?.httpStatusCode === 404
  );
}

async function resolveExistingR2Key(
  client: ReturnType<typeof getR2Client>,
  key: string
): Promise<string> {
  try {
    await client.send(
      new HeadObjectCommand({
        Bucket: R2_BUCKET_NAME,
        Key: key,
      })
    );
    return key;
  } catch (firstErr: unknown) {
    if (!key.startsWith(R2_ROOT_FOLDER) && isNotFoundError(firstErr)) {
      const prefixedKey = `${R2_ROOT_FOLDER}/${key}`;
      try {
        await client.send(
          new HeadObjectCommand({
            Bucket: R2_BUCKET_NAME,
            Key: prefixedKey,
          })
        );
        return prefixedKey;
      } catch {
        throw firstErr;
      }
    }
    throw firstErr;
  }
}

export async function GET(req: NextRequest) {
  try {
    const auth = await authorizeUser();
    if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

    const { searchParams } = new URL(req.url);
    let key = searchParams.get('key');
    const download = searchParams.get('download') === 'true';
    const forceProxy = searchParams.get('proxy') === '1';

    if (!key) {
      return NextResponse.json({ error: 'Falta el parámetro "key".' }, { status: 400 });
    }

    // Limpiar y decodificar key
    key = decodeURIComponent(key).trim().replace(/^\/+/, '');

    if (!key || key.includes('\0') || key.split('/').some((segment) => segment === '..')) {
      return NextResponse.json({ error: 'Clave de archivo inválida.' }, { status: 400 });
    }

    const client = getR2Client();
    const finalKey = await resolveExistingR2Key(client, key);
    const fileName = finalKey.split('/').pop() || 'archivo';
    const contentDisposition = download
      ? `attachment; filename="${encodeURIComponent(fileName)}"`
      : `inline; filename="${encodeURIComponent(fileName)}"`;

    // Modo por defecto: Redirección 302 a URL prefirmada directa de Cloudflare R2
    // Evita que los bytes de imágenes/PDFs atraviesen Vercel Functions (0 Fast Origin Transfer saliente)
    if (!forceProxy) {
      const signedUrl = await getSignedUrl(
        client,
        new GetObjectCommand({
          Bucket: R2_BUCKET_NAME,
          Key: finalKey,
          ResponseContentDisposition: contentDisposition,
        }),
        { expiresIn: PRESIGNED_URL_TTL_SECONDS }
      );

      const redirectRes = NextResponse.redirect(signedUrl, 302);
      redirectRes.headers.set('Cache-Control', `private, max-age=${REDIRECT_CACHE_MAX_AGE_SECONDS}`);
      return redirectRes;
    }

    // Escape hatch explícito (?proxy=1) para consumidores same-origin (ej. canvas sin CORS)
    const response = await client.send(
      new GetObjectCommand({
        Bucket: R2_BUCKET_NAME,
        Key: finalKey,
      })
    );

    if (!response || !response.Body) {
      return NextResponse.json({ error: 'Archivo no encontrado en R2.' }, { status: 404 });
    }

    const byteArray = await response.Body.transformToByteArray();
    const contentType = response.ContentType || 'application/octet-stream';

    const headers = new Headers();
    headers.set('Content-Type', contentType);
    if (response.ContentLength) {
      headers.set('Content-Length', String(response.ContentLength));
    }
    headers.set('Cache-Control', 'private, max-age=300');
    headers.set('Content-Disposition', contentDisposition);
    headers.set('Accept-Ranges', 'bytes');

    return new NextResponse(Buffer.from(byteArray), {
      status: 200,
      headers,
    });
  } catch (err: unknown) {
    const errorObj = err as { name?: string; message?: string; $metadata?: { httpStatusCode?: number } };
    console.error('[R2 File Serve Error]', err);
    if (isNotFoundError(err)) {
      return NextResponse.json({ error: 'Archivo no encontrado en Cloudflare R2.' }, { status: 404 });
    }
    return NextResponse.json(
      { error: errorObj?.message || 'Error al recuperar archivo desde Cloudflare R2.' },
      { status: 500 }
    );
  }
}
