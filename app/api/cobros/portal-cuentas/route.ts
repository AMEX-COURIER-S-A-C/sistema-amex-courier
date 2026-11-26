import { NextResponse } from 'next/server';
import { authorizeUser } from '@/lib/auth/guards';
import { getPortalAdmin } from '@/lib/supabase/portal-admin';
import {
  cleanPortalText,
  isPortalSuperadminEmail,
  normalizePortalMatchingRules,
  type PortalCuentaRule,
} from '@/features/cobros/services/portal-matching';

export const dynamic = 'force-dynamic';

interface RawPortalClienteRow {
  id: string;
  nombre_completo?: string | null;
  email?: string | null;
  alias_palabras_clave?: unknown;
  palabras_clave_grupo?: unknown;
  activo?: boolean | null;
}

export interface PortalCuentasApiResponse {
  ok: boolean;
  available: boolean;
  total_cuentas: number;
  total_reglas_exactas: number;
  total_reglas_grupo: number;
  cuentas: PortalCuentaRule[];
  warning?: string;
}

/**
 * GET /api/cobros/portal-cuentas
 * Lectura segura (solo lectura) de las cuentas activas del Portal de Clientes (clientes_portal)
 * con sus alias exactos y siglas de agencia para agrupar en Módulo 4.2 Armar Planilla.
 * Si el Supabase del Portal no está configurado o no responde, degrada limpiamente sin romper 4.2.
 */
export async function GET() {
  const auth = await authorizeUser();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  let portalAdmin;
  try {
    portalAdmin = getPortalAdmin();
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Portal no configurado';
    return NextResponse.json<PortalCuentasApiResponse>({
      ok: true,
      available: false,
      total_cuentas: 0,
      total_reglas_exactas: 0,
      total_reglas_grupo: 0,
      cuentas: [],
      warning: msg,
    });
  }

  try {
    const fetchAllActive = async (includeGroupCol: boolean): Promise<RawPortalClienteRow[]> => {
      const selectCols = includeGroupCol
        ? 'id, nombre_completo, email, alias_palabras_clave, palabras_clave_grupo, activo'
        : 'id, nombre_completo, email, alias_palabras_clave, activo';

      const all: RawPortalClienteRow[] = [];
      const pageSize = 1000;
      let from = 0;

      while (true) {
        const { data, error } = await portalAdmin
          .from('clientes_portal')
          .select(selectCols)
          .eq('activo', true)
          .order('nombre_completo', { ascending: true })
          .range(from, from + pageSize - 1);

        if (error) throw error;
        if (!data || data.length === 0) break;
        all.push(...(data as unknown as RawPortalClienteRow[]));
        if (data.length < pageSize) break;
        from += pageSize;
      }

      return all;
    };

    let rows: RawPortalClienteRow[];
    try {
      rows = await fetchAllActive(true);
    } catch (firstErr: unknown) {
      const msg = firstErr instanceof Error ? firstErr.message : String(firstErr);
      if (/palabras_clave_grupo/i.test(msg)) {
        rows = await fetchAllActive(false);
      } else {
        throw firstErr;
      }
    }

    const cuentas: PortalCuentaRule[] = [];
    let totalReglasExactas = 0;
    let totalReglasGrupo = 0;

    for (const row of rows) {
      const email = String(row.email || '').trim().toLowerCase();
      if (isPortalSuperadminEmail(email)) continue;

      const nombreCuenta = cleanPortalText(row.nombre_completo);
      if (!nombreCuenta) continue;

      const { exactConsignees, groupKeywords } = normalizePortalMatchingRules({
        exactConsignees: row.alias_palabras_clave,
        groupKeywords: row.palabras_clave_grupo,
        fallbackNombre: nombreCuenta,
        applyFallbackWhenEmpty: true,
      });

      if (exactConsignees.length === 0 && groupKeywords.length === 0) continue;

      totalReglasExactas += exactConsignees.length;
      totalReglasGrupo += groupKeywords.length;

      cuentas.push({
        id: String(row.id),
        nombreCuenta,
        email,
        exactConsignees,
        groupKeywords,
      });
    }

    return NextResponse.json<PortalCuentasApiResponse>({
      ok: true,
      available: true,
      total_cuentas: cuentas.length,
      total_reglas_exactas: totalReglasExactas,
      total_reglas_grupo: totalReglasGrupo,
      cuentas,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'No se pudo consultar clientes_portal';
    console.warn('[api/cobros/portal-cuentas] Aviso degradación:', msg);
    return NextResponse.json<PortalCuentasApiResponse>({
      ok: true,
      available: false,
      total_cuentas: 0,
      total_reglas_exactas: 0,
      total_reglas_grupo: 0,
      cuentas: [],
      warning: msg,
    });
  }
}
