import { NextResponse } from 'next/server';
import { z } from 'zod';
import { withApi } from '@/lib/api/withApi';
import { extractDniBatchFromImages } from '@/lib/openai/analyzer';
import { recordAiUsage } from '@/lib/ai/cost-tracker';

const BatchItemSchema = z.object({
  slotId: z.number().int().min(1).max(1000),
  imageBase64: z
    .string()
    .min(20, 'La imagen del anverso es inválida.')
    .max(3_500_000, 'Una imagen del paquete supera el límite permitido.'),
});

const ExtractDniBatchSchema = z.object({
  items: z
    .array(BatchItemSchema)
    .min(1, 'Debes enviar al menos 1 expediente en el paquete.')
    .max(6, 'Máximo 6 expedientes por paquete multi-imagen.'),
  detail: z.enum(['auto', 'high']).optional(),
});

export const POST = withApi(
  {
    auth: true,
    rateLimit: {
      limit: 60, // Hasta 300-360 DNIs/min en paquetes de 5-6 con una sola auth por paquete
      windowMs: 60_000,
      prefix: 'ai-dni-batch-extraction',
    },
    bodySchema: ExtractDniBatchSchema,
  },
  async ({ body, user }) => {
    const { items, detail } = body;
    const result = await extractDniBatchFromImages(items, { detail });

    if (result.usage) {
      recordAiUsage({
        feature: 'dni-extraction',
        model: result.usage.model,
        promptTokens: result.usage.prompt_tokens,
        completionTokens: result.usage.completion_tokens,
        totalTokens: result.usage.total_tokens,
        usuarioId: user?.id,
        usuarioEmail: user?.email,
        metadata: { batchSize: items.length },
      }).catch((e) => console.warn('[AI Batch Usage Logging Warning]:', e));
    }

    const formattedItems = result.items.map((item) => ({
      slotId: item.slotId,
      nombre_completo: item.nombre_completo || '',
      dni: item.dni || '',
      nombres: item.nombres || '',
      apellidos: item.apellidos || '',
      mrz_verified: Boolean(item.mrz_verified),
      needs_review: Boolean(item.needs_review),
      review_reason: item.review_reason || '',
    }));

    const succeededCount = formattedItems.filter((it) => Boolean(it.nombre_completo || it.dni)).length;

    console.info('[API DNI Batch Extraction Success]:', {
      batchSize: items.length,
      succeededCount,
      mrzVerifiedCount: formattedItems.filter((it) => it.mrz_verified).length,
      needsReviewCount: formattedItems.filter((it) => it.needs_review).length,
    });

    return NextResponse.json({
      success: true,
      items: formattedItems,
    });
  }
);
