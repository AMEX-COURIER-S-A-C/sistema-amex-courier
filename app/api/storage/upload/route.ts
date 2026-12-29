import { NextRequest, NextResponse } from 'next/server';
import { uploadFileToR2 } from '@/lib/r2/client';
import { authorizeUser } from '@/lib/auth/guards';
import {
  buildEntregaPath,
  buildInvoicePath,
  buildDniPath,
  buildManifiestoPath,
  buildVoucherPath,
  getDateSegments,
  sanitizeFileName
} from '@/lib/r2/datePartitionedUpload';
import { UploadMetadataSchema } from '@/lib/validations/storage.schema';
import { formatZodError } from '@/lib/api/validate';
import { validateUploadBuffer } from '@/lib/r2/uploadValidation';

const MAX_FILE_SIZE = 25 * 1024 * 1024; // 25 MB

export async function POST(req: NextRequest) {
  try {
    const auth = await authorizeUser();
    if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

    const formData = await req.formData();
    const file = formData.get('file') as File | null;
    const rawFolder = ((formData.get('folder') as string) || 'entregas').toLowerCase().replace(/^\/+|\/+$/g, '');

    const metaParsed = UploadMetadataSchema.safeParse({
      folder: rawFolder,
      codigoEntrega: formData.get('codigoEntrega') || '',
      codigoCobro: formData.get('codigoCobro') || '',
      clienteNombre: formData.get('clienteNombre') || '',
      receptorNombre: formData.get('receptorNombre') || '',
      wrNumero: formData.get('wrNumero') || '',
      casillero: formData.get('casillero') || '',
      tienda: formData.get('tienda') || '',
      metodoPago: formData.get('metodoPago') || 'YAPE',
      tipoDni: formData.get('tipoDni') || 'ANVERSO',
    });

    if (!metaParsed.success) {
      return NextResponse.json(
        { error: 'Metadatos de subida inválidos.', details: formatZodError(metaParsed.error) },
        { status: 400 }
      );
    }

    const {
      folder,
      codigoEntrega,
      codigoCobro,
      clienteNombre,
      receptorNombre,
      wrNumero,
      casillero,
      tienda,
      metodoPago,
      tipoDni
    } = metaParsed.data;

    if (!file) {
      return NextResponse.json({ error: 'No se envió ningún archivo.' }, { status: 400 });
    }

    if (file.size > MAX_FILE_SIZE) {
      return NextResponse.json({ error: 'El archivo supera el límite permitido de 25 MB.' }, { status: 400 });
    }

    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    const validated = validateUploadBuffer({
      filename: file.name,
      declaredMime: file.type,
      buffer,
      profile: 'general',
    });
    if (!validated.ok) {
      return NextResponse.json({ error: validated.error }, { status: 400 });
    }

    const safeFileName = `${sanitizeFileName(file.name.replace(/\.[^/.]+$/, '')) || 'archivo'}.${validated.ext}`;
    let subPath = '';

    // Generar ruta inteligente según el módulo
    if (folder === 'entregas' || folder === 'expedientes' || folder === 'fotos') {
      const clienteOReceptor = receptorNombre || clienteNombre || 'CLIENTE';
      subPath = buildEntregaPath(codigoEntrega || '', clienteOReceptor, safeFileName);
    } else if (folder === 'vouchers' || folder === 'vouchers-pagos') {
      subPath = buildVoucherPath(codigoCobro || 'VOU', clienteNombre || 'CLIENTE', metodoPago, validated.ext);
    } else if (folder === 'facturas' || folder === 'facturas-invoices') {
      subPath = buildInvoicePath(wrNumero || '', clienteNombre || '', tienda || '', safeFileName);
    } else if (folder === 'dnis' || folder === 'documentos-dni') {
      subPath = buildDniPath(casillero || '', clienteNombre || '', tipoDni, validated.ext);
    } else if (folder === 'manifiestos' || folder === 'manifiestos-despacho') {
      subPath = buildManifiestoPath('CARRO_AMEX', codigoEntrega || 'RUTA', validated.ext);
    } else {
      const { year, month, day } = getDateSegments();
      subPath = `documentos/${year}/${month}/${day}/${safeFileName}`;
    }

    const { url, publicUrl, key } = await uploadFileToR2(buffer, subPath, validated.contentType);

    return NextResponse.json({
      success: true,
      url,
      publicUrl,
      key,
      path: subPath,
      fileName: safeFileName,
      sizeBytes: file.size
    });
  } catch (err: unknown) {
    console.error('[R2 Upload Error]', err);
    const message =
      process.env.NODE_ENV === 'development' && err instanceof Error
        ? err.message
        : 'Error al subir archivo a Cloudflare R2';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
