import { NextResponse } from 'next/server';
import { z } from 'zod';
import { withApi } from '@/lib/api/withApi';
import { markPortalRotulosImported } from '@/lib/rotulos/portalBridge';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const ImportBodySchema = z.object({
  solicitudIds: z.array(z.string().uuid('ID de solicitud inválido.')).min(1).max(50),
  erpLoteId: z.string().max(80).optional(),
});

export const POST = withApi(
  {
    auth: true,
    bodySchema: ImportBodySchema,
    rateLimit: {
      limit: 60,
      windowMs: 60_000,
      prefix: 'rotulos-portal-importar',
    },
  },
  async ({ body, user }) => {
    const operadorNombre =
      (typeof user?.user_metadata?.nombre === 'string' && user.user_metadata.nombre.trim()) ||
      (typeof user?.user_metadata?.full_name === 'string' && user.user_metadata.full_name.trim()) ||
      user?.email ||
      'Módulo 8 AMEX';

    const result = await markPortalRotulosImported({
      solicitudIds: body.solicitudIds,
      operadorNombre,
      operadorEmail: user?.email,
      erpLoteId: body.erpLoteId,
    });

    return NextResponse.json({
      ok: true,
      source: result.source,
      markedIds: result.markedIds,
      failedIds: result.failedIds,
    });
  }
);
