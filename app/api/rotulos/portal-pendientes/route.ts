import { NextResponse } from 'next/server';
import { z } from 'zod';
import { withApi } from '@/lib/api/withApi';
import { fetchPendingRotulosFromPortal } from '@/lib/rotulos/portalBridge';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const QuerySchema = z.object({
  onlyUnimported: z.enum(['0', '1']).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

export const GET = withApi(
  {
    auth: true,
    querySchema: QuerySchema,
    rateLimit: {
      limit: 60,
      windowMs: 60_000,
      prefix: 'rotulos-portal-pendientes',
    },
  },
  async ({ query }) => {
    const result = await fetchPendingRotulosFromPortal({
      onlyUnimported: query.onlyUnimported === '1',
      limit: query.limit || 80,
    });

    return NextResponse.json(
      {
        ok: true,
        source: result.source,
        total: result.items.length,
        items: result.items,
      },
      {
        headers: {
          'Cache-Control': 'no-store, no-cache, must-revalidate',
        },
      }
    );
  }
);
