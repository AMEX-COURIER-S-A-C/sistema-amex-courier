import type { PortalBridgeRotuloItem } from '@/lib/rotulos/portalBridge';

export type { PortalBridgeRotuloItem };

export const PortalBridgeService = {
  async fetchPendingFromPortal(params?: {
    onlyUnimported?: boolean;
    limit?: number;
  }): Promise<{
    source: 'bridge' | 'direct';
    total: number;
    items: PortalBridgeRotuloItem[];
  }> {
    const qs = new URLSearchParams();
    if (params?.onlyUnimported) qs.set('onlyUnimported', '1');
    if (params?.limit) qs.set('limit', String(params.limit));

    const res = await fetch(`/api/rotulos/portal-pendientes?${qs.toString()}`, {
      method: 'GET',
      cache: 'no-store',
    });

    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json?.ok) {
      throw new Error(json?.error || 'No se pudieron consultar los avisos del Portal.');
    }

    return {
      source: json.source === 'bridge' ? 'bridge' : 'direct',
      total: Number(json.total || 0),
      items: Array.isArray(json.items) ? json.items : [],
    };
  },

  async markImportedInPortal(params: {
    solicitudIds: string[];
    erpLoteId?: string;
  }): Promise<{
    markedIds: string[];
    failedIds: string[];
  }> {
    const res = await fetch('/api/rotulos/portal-pendientes/importar', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        solicitudIds: params.solicitudIds,
        erpLoteId: params.erpLoteId,
      }),
    });

    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json?.ok) {
      throw new Error(json?.error || 'No se pudo marcar como importados en el Portal.');
    }

    return {
      markedIds: Array.isArray(json.markedIds) ? json.markedIds : [],
      failedIds: Array.isArray(json.failedIds) ? json.failedIds : [],
    };
  },
};
