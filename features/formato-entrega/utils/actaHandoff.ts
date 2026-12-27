export const FORMATO_ENTREGA_HANDOFF_KEY = 'amex_formato_entrega_handoff_v1';
const HANDOFF_TTL_MS = 5 * 60 * 1000; // 5 minutos

export interface FormatoEntregaHandoffPayload {
  wrs: string[];
  sourceTitle?: string;
  autoCrossTib: boolean;
  createdAt: number;
}

/**
 * Guarda una lista de WRs en localStorage para abrir Módulo 10 (Formato de Entrega)
 * en una nueva pestaña con precarga + cruce automático con TIB (VPS RAM).
 */
export function writeFormatoEntregaHandoff(params: {
  wrs: string[];
  sourceTitle?: string;
  autoCrossTib?: boolean;
}): boolean {
  if (typeof window === 'undefined' || !params.wrs || params.wrs.length === 0) return false;
  try {
    const payload: FormatoEntregaHandoffPayload = {
      wrs: params.wrs,
      sourceTitle: params.sourceTitle,
      autoCrossTib: params.autoCrossTib ?? true,
      createdAt: Date.now(),
    };
    window.localStorage.setItem(FORMATO_ENTREGA_HANDOFF_KEY, JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

/**
 * Lee y consume (borra inmediatamente) el handoff pendiente si no ha expirado.
 */
export function consumeFormatoEntregaHandoff(): FormatoEntregaHandoffPayload | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(FORMATO_ENTREGA_HANDOFF_KEY);
    if (!raw) return null;
    window.localStorage.removeItem(FORMATO_ENTREGA_HANDOFF_KEY);

    const parsed = JSON.parse(raw) as Partial<FormatoEntregaHandoffPayload>;
    if (!Array.isArray(parsed.wrs) || parsed.wrs.length === 0) return null;
    if (typeof parsed.createdAt !== 'number' || Date.now() - parsed.createdAt > HANDOFF_TTL_MS) {
      return null;
    }

    return {
      wrs: parsed.wrs.map((w) => String(w || '').trim()).filter(Boolean),
      sourceTitle: typeof parsed.sourceTitle === 'string' ? parsed.sourceTitle : undefined,
      autoCrossTib: Boolean(parsed.autoCrossTib),
      createdAt: parsed.createdAt,
    };
  } catch {
    try {
      window.localStorage.removeItem(FORMATO_ENTREGA_HANDOFF_KEY);
    } catch {}
    return null;
  }
}
