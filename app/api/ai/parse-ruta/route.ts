import { NextResponse } from 'next/server';
import { z } from 'zod';
import { withApi } from '@/lib/api/withApi';
import { parseRutaWithAi, RUTA_AI_MODEL } from '@/lib/openai/analyzer';
import { recordAiUsage } from '@/lib/ai/cost-tracker';
import { consolidateRutaParadas } from '@/lib/utils/rutaAiMerge';

const ParseRutaSchema = z
  .object({
    text: z.string().max(30_000, 'El texto supera el límite permitido.').optional(),
    images: z
      .array(z.string().min(10).max(15_000_000, 'Cada imagen supera el límite permitido.'))
      .max(8, 'Puedes enviar hasta 8 imágenes por extracción.')
      .optional(),
    imageBase64: z.string().max(15_000_000, 'La imagen supera el límite permitido.').optional(),
  })
  .refine(
    (data) =>
      Boolean(data.text && data.text.trim()) ||
      Boolean(data.imageBase64) ||
      Boolean(data.images && data.images.length > 0),
    {
      message: 'Debes proporcionar al menos una imagen o texto con las rutas y WRs.',
    }
  );

export const POST = withApi(
  {
    auth: true,
    rateLimit: {
      limit: 30,
      windowMs: 60_000,
      prefix: 'ai-parse-ruta',
    },
    bodySchema: ParseRutaSchema,
  },
  async ({ body, user }) => {
    const rawImages: string[] = [];
    if (body.images && body.images.length > 0) {
      rawImages.push(...body.images);
    } else if (body.imageBase64) {
      rawImages.push(body.imageBase64);
    }

    const aiResult = await parseRutaWithAi({
      text: body.text,
      images: rawImages.map((imageBase64) => ({ imageBase64 })),
    });

    const { paradas, mergedCount, totalWrCount } = consolidateRutaParadas(aiResult.paradas);

    recordAiUsage({
      feature: 'ruta-parsing',
      model: aiResult.usage?.model || RUTA_AI_MODEL,
      promptTokens: aiResult.usage?.prompt_tokens || 0,
      completionTokens: aiResult.usage?.completion_tokens || 0,
      totalTokens: aiResult.usage?.total_tokens,
      usuarioId: user?.id,
      usuarioEmail: user?.email,
      metadata: {
        imageCount: rawImages.length,
        hasText: Boolean(body.text?.trim()),
        paradasExtracted: aiResult.paradas.length,
        paradasConsolidated: paradas.length,
        mergedCount,
        totalWrCount,
        cachedTokens: aiResult.usage?.cached_tokens ?? 0,
        attemptCount: aiResult.usage?.attempt_count ?? 1,
      },
    }).catch((e) => console.warn('[AI Usage Logging Warning]:', e));

    return NextResponse.json({
      success: true,
      data: {
        paradas,
        stats: {
          rawCount: aiResult.paradas.length,
          paradasCount: paradas.length,
          mergedCount,
          totalWrCount,
          imageCount: rawImages.length,
        },
      },
    });
  }
);
