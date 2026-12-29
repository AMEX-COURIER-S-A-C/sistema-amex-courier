import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { authorizeUser } from '@/lib/auth/guards';
import { R2_ROOT_FOLDER, uploadFileToR2 } from '@/lib/r2/client';
import { randomUUID } from 'node:crypto';
import { getDateSegments, sanitizeFileName } from '@/lib/r2/datePartitionedUpload';
import { validateUploadBuffer } from '@/lib/r2/uploadValidation';

const ALLOWED_R2_PREFIX = `${R2_ROOT_FOLDER}/manifiestos-tib/`;

export async function POST(req: NextRequest) {
  try {
    const auth = await authorizeUser();
    if (!auth.ok) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }

    const reqContentType = req.headers.get('content-type') || '';
    const admin = getSupabaseAdmin();

    let id: string | null = null;
    let r2Key: string | null = null;
    let fileName: string | null = null;
    let file: File | null = null;

    if (reqContentType.includes('application/json')) {
      const body = (await req.json().catch(() => ({}))) as {
        id?: string;
        r2Key?: string;
        filename?: string;
      };
      id = body.id ? String(body.id).trim() : null;
      r2Key = body.r2Key ? String(body.r2Key).trim() : null;
      fileName = body.filename ? String(body.filename).trim() : null;

      if (!id || !r2Key) {
        return NextResponse.json({ error: 'Faltan parámetros id o clave del archivo en R2.' }, { status: 400 });
      }
      if (!r2Key.startsWith(ALLOWED_R2_PREFIX) || r2Key.includes('..')) {
        return NextResponse.json({ error: 'Clave R2 inválida o fuera del directorio permitido.' }, { status: 400 });
      }
    } else {
      const formData = await req.formData();
      id = formData.get('id') as string | null;
      file = formData.get('file') as File | null;
      fileName = file?.name || null;

      if (!id || !file) {
        return NextResponse.json({ error: 'Faltan parámetros id o archivo PDF.' }, { status: 400 });
      }
    }

    // 1. Verificar existencia del manifiesto
    const { data: manifiesto, error: manErr } = await admin
      .from('manifiestos_tib')
      .select('id, fecha_vuelo')
      .eq('id', id)
      .single();

    if (manErr || !manifiesto) {
      return NextResponse.json({ error: 'Manifiesto no encontrado.' }, { status: 404 });
    }

    // 2. Resolver URL en Cloudflare R2 (ya subido directamente o subir ahora si vino por FormData)
    let archivoUrl: string;
    const finalFileName = fileName || `MANIFIESTO_${manifiesto.fecha_vuelo}.pdf`;

    if (r2Key) {
      archivoUrl = `/api/storage/file?key=${encodeURIComponent(r2Key)}`;
    } else if (file) {
      if (file.size > 50 * 1024 * 1024) {
        return NextResponse.json({ error: 'El archivo supera el límite de 50 MB.' }, { status: 413 });
      }
      const arrayBuffer = await file.arrayBuffer();
      const fileBuffer = Buffer.from(arrayBuffer);
      const validated = validateUploadBuffer({
        filename: finalFileName,
        declaredMime: file.type,
        buffer: fileBuffer,
        profile: 'pdf_or_image',
      });
      if (!validated.ok) {
        return NextResponse.json({ error: validated.error }, { status: 400 });
      }
      const { year, month, day } = getDateSegments();
      const cleanBase =
        sanitizeFileName(finalFileName.replace(/\.[^/.]+$/, '')) || `MANIFIESTO_${manifiesto.fecha_vuelo}`;
      const suffix = randomUUID().replace(/-/g, '').slice(0, 8);
      const subPath = `manifiestos-tib/${year}/${month}/${day}/${cleanBase}_${suffix}.${validated.ext}`;

      const r2Upload = await uploadFileToR2(fileBuffer, subPath, validated.contentType);
      archivoUrl = r2Upload.url;
    } else {
      return NextResponse.json({ error: 'No se recibió ningún archivo.' }, { status: 400 });
    }

    // 3. Actualizar registro en base de datos
    const { error: updErr } = await admin
      .from('manifiestos_tib')
      .update({
        archivo_url: archivoUrl,
        archivo_nombre: finalFileName,
      })
      .eq('id', id);

    if (updErr) {
      return NextResponse.json({ error: updErr.message }, { status: 500 });
    }

    return NextResponse.json({
      success: true,
      archivo_url: archivoUrl,
      archivo_nombre: finalFileName,
      mensaje: 'PDF original adjuntado correctamente al manifiesto.',
    });
  } catch (err: unknown) {
    console.error('[API Manifiestos TIB Adjuntar PDF]:', err);
    const message =
      process.env.NODE_ENV === 'development' && err instanceof Error
        ? err.message
        : 'Error al adjuntar archivo PDF';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
