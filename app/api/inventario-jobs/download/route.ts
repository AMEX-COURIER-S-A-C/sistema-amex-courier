import { NextRequest, NextResponse } from 'next/server';
import { getR2Client, R2_BUCKET_NAME, R2_ROOT_FOLDER } from '@/lib/r2/client';
import { GetObjectCommand } from '@aws-sdk/client-s3';
import { authorizeUser, hasAdminRole } from '@/lib/auth/guards';
import { getSupabaseAdmin } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';

const ALLOWED_JOB_PREFIXES = ['inventario-jobs/', `${R2_ROOT_FOLDER}/inventario-jobs/`];

/**
 * GET /api/inventario-jobs/download?key=...
 * Descarga directa y segura de archivos de resultado .xlsx de inventario_jobs desde R2.
 */
export async function GET(req: NextRequest) {
  try {
    const auth = await authorizeUser();
    if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

    const { searchParams } = new URL(req.url);
    let key = searchParams.get('key');
    if (!key) {
      return NextResponse.json({ error: 'Falta el parámetro "key".' }, { status: 400 });
    }

    try {
      key = decodeURIComponent(key).trim().replace(/^\/+/, '');
    } catch {
      return NextResponse.json({ error: 'Clave de archivo inválida.' }, { status: 400 });
    }

    if (
      !key ||
      key.includes('\0') ||
      key.includes('\\') ||
      key.split('/').some((s) => s === '..') ||
      !ALLOWED_JOB_PREFIXES.some((prefix) => key!.startsWith(prefix))
    ) {
      return NextResponse.json({ error: 'Clave de archivo inválida o fuera de inventario-jobs.' }, { status: 403 });
    }

    // Verificar ownership: solo el dueño del job o un administrador puede descargarlo
    const isAdmin = await hasAdminRole(auth.user);
    if (!isAdmin) {
      const normalizedKey = key.startsWith(`${R2_ROOT_FOLDER}/`) ? key : `${R2_ROOT_FOLDER}/${key}`;
      const unprefixedKey = key.startsWith(`${R2_ROOT_FOLDER}/`)
        ? key.slice(R2_ROOT_FOLDER.length + 1)
        : key;
      const admin = getSupabaseAdmin();
      const { data: jobRow } = await admin
        .from('inventario_jobs')
        .select('id, usuario_id')
        .or(
          `resultado_key.eq.${normalizedKey},resultado_key.eq.${unprefixedKey},csv_key.eq.${normalizedKey},csv_key.eq.${unprefixedKey},inventario_key.eq.${normalizedKey},inventario_key.eq.${unprefixedKey}`
        )
        .limit(1)
        .maybeSingle();

      if (!jobRow || jobRow.usuario_id !== auth.user.id) {
        return NextResponse.json({ error: 'No tienes permiso para descargar este archivo.' }, { status: 403 });
      }
    }

    const client = getR2Client();
    let response;
    let finalKey = key;

    try {
      response = await client.send(
        new GetObjectCommand({
          Bucket: R2_BUCKET_NAME,
          Key: finalKey,
        })
      );
    } catch (firstErr: unknown) {
      if (!key.startsWith(R2_ROOT_FOLDER)) {
        finalKey = `${R2_ROOT_FOLDER}/${key}`;
        response = await client.send(
          new GetObjectCommand({
            Bucket: R2_BUCKET_NAME,
            Key: finalKey,
          })
        );
      } else {
        throw firstErr;
      }
    }

    if (!response || !response.Body) {
      return NextResponse.json({ error: 'Archivo no encontrado en R2.' }, { status: 404 });
    }

    const byteArray = await response.Body.transformToByteArray();
    const filename = finalKey.split('/').pop() || 'Inventario_COMPLETADO.xlsx';

    return new NextResponse(Buffer.from(byteArray), {
      status: 200,
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="${encodeURIComponent(filename)}"`,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'no-store, max-age=0',
      },
    });
  } catch (err: unknown) {
    console.error('[API inventario-jobs download]:', err);
    const message =
      process.env.NODE_ENV === 'development' && err instanceof Error
        ? err.message
        : 'Error al descargar archivo.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
