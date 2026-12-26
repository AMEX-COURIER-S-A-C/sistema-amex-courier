import { NextResponse } from 'next/server';
import { authorizeUser } from '@/lib/auth/guards';
import {
  syncConsignatariosFromPortalMirror,
  syncConsignatariosIncrementalFromTib,
  type SyncConsignatariosResult,
} from '@/lib/tib/syncConsignatariosCatalog';
import { fetchAllTibWarehouseLists } from '@/lib/tib/apiClient';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

let activeSyncPromise: Promise<SyncConsignatariosResult> | null = null;

async function runDualCatalogSync(): Promise<SyncConsignatariosResult> {
  try {
    return await syncConsignatariosFromPortalMirror();
  } catch (portalErr) {
    console.warn(
      '[api/directorio-tib/sync] Espejo Portal no disponible, usando respaldo incremental API TIB:',
      portalErr instanceof Error ? portalErr.message : portalErr
    );
    const tibData = await fetchAllTibWarehouseLists();
    return await syncConsignatariosIncrementalFromTib(tibData.byStatus);
  }
}

/**
 * POST /api/directorio-tib/sync
 * Sincroniza public.amex_consignatarios_tib en el Supabase del ERP:
 *   1. Copia completa espejo desde amex_portal_clientes (3,588+ históricos en < 3s).
 *   2. Respaldo automático contra API TIB si el Portal no respondiera.
 */
export async function POST() {
  const auth = await authorizeUser();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  try {
    if (!activeSyncPromise) {
      activeSyncPromise = runDualCatalogSync().finally(() => {
        activeSyncPromise = null;
      });
    }

    const result = await activeSyncPromise;
    return NextResponse.json(result);
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : 'No se pudo sincronizar el catálogo de consignatarios TIB.';
    console.error('[api/directorio-tib/sync] POST error:', err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
