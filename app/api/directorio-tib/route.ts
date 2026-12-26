import { NextRequest, NextResponse } from 'next/server';
import { authorizeUser } from '@/lib/auth/guards';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import {
  computePaginationMeta,
  isNumericIdTerm,
  sanitizeSearchTerms,
} from '@/lib/tib/syncConsignatariosCatalog';

export const dynamic = 'force-dynamic';

export interface DirectorioTibRow {
  id: number;
  nombre: string;
  iclient: string | null;
  total_paquetes: number;
  recibidos: number;
  enviados: number;
  entregados: number;
}

export interface DirectorioTibApiResponse {
  ok: true;
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  lastSyncedAt: string | null;
  consignatarios: DirectorioTibRow[];
}

/**
 * GET /api/directorio-tib
 * Consulta paginada en servidor sobre public.amex_consignatarios_tib (Supabase ERP)
 * acelerada por índices GIN (pg_trgm) en nombre e iclient.
 */
export async function GET(req: NextRequest) {
  const auth = await authorizeUser();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  try {
    const { searchParams } = new URL(req.url);
    const rawSearch = (searchParams.get('q') || searchParams.get('search') || '').trim();
    const requestedPage = parseInt(searchParams.get('page') || '1', 10);
    const requestedPageSize = parseInt(searchParams.get('pageSize') || searchParams.get('limit') || '15', 10);

    const safePageSize = Math.min(Math.max(Number.isFinite(requestedPageSize) ? requestedPageSize : 15, 1), 100);
    const safePage = Math.max(Number.isFinite(requestedPage) ? requestedPage : 1, 1);
    const offset = (safePage - 1) * safePageSize;

    const terms = sanitizeSearchTerms(rawSearch);
    const admin = getSupabaseAdmin();

    const applySearchFilters = <T extends { ilike: (col: string, val: string) => T; or: (f: string) => T }>(
      query: T
    ): T => {
      let q = query;
      for (const term of terms) {
        const { isId, digits } = isNumericIdTerm(term);
        if (isId && digits) {
          q = q.or(`nombre.ilike.%${term}%,iclient.ilike.%${digits}%`);
        } else {
          q = q.ilike('nombre', `%${term}%`);
        }
      }
      return q;
    };

    const dataQuery = applySearchFilters(
      admin
        .from('amex_consignatarios_tib')
        .select('id, nombre, iclient, total_paquetes, recibidos, enviados, entregados', { count: 'exact' })
    )
      .order('total_paquetes', { ascending: false })
      .order('nombre', { ascending: true })
      .range(offset, offset + safePageSize - 1);

    const metaQuery = admin
      .from('amex_consignatarios_tib')
      .select('synced_at')
      .order('synced_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    const [{ data, count, error }, { data: metaRow }] = await Promise.all([dataQuery, metaQuery]);

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    const pagination = computePaginationMeta(count || 0, safePage, safePageSize);

    // Si la página pedida quedó fuera de rango (ej. tras filtrar), ajustar devolviendo la última válida
    let rows = (data || []) as DirectorioTibRow[];
    if (safePage > pagination.totalPages && pagination.total > 0) {
      const { data: adjustedData, error: adjustedError } = await applySearchFilters(
        admin
          .from('amex_consignatarios_tib')
          .select('id, nombre, iclient, total_paquetes, recibidos, enviados, entregados')
      )
        .order('total_paquetes', { ascending: false })
        .order('nombre', { ascending: true })
        .range(pagination.offset, pagination.offset + pagination.pageSize - 1);

      if (!adjustedError && adjustedData) {
        rows = adjustedData as DirectorioTibRow[];
      }
    }

    return NextResponse.json<DirectorioTibApiResponse>({
      ok: true,
      total: pagination.total,
      page: pagination.page,
      pageSize: pagination.pageSize,
      totalPages: pagination.totalPages,
      lastSyncedAt: metaRow?.synced_at || null,
      consignatarios: rows,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Error al consultar el catálogo de consignatarios TIB.';
    console.error('[api/directorio-tib] GET error:', err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
