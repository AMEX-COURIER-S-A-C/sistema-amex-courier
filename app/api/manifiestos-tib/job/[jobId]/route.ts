import { NextRequest, NextResponse } from 'next/server';
import { authorizeUser } from '@/lib/auth/guards';
import { recordAiUsage } from '@/lib/ai/cost-tracker';
import {
  normalizeAndGroupManifestRows,
  reconcileManifestCuadre,
  type ManifestRowLike,
} from '@/lib/manifiestos-tib/reconcile';
import {
  getManifestEngineHeaders,
  getManifestEngineUrl,
  VPS_JOB_POLL_TIMEOUT_MS,
} from '@/lib/manifiestos-tib/vpsEngine';

const JOB_ID_REGEX = /^[a-f0-9]{16,64}$/i;
const loggedVpsJobIds = new Set<string>();
const MAX_LOGGED_JOB_IDS = 500;

function markVpsJobLogged(jobId: string): boolean {
  if (loggedVpsJobIds.has(jobId)) return false;
  if (loggedVpsJobIds.size >= MAX_LOGGED_JOB_IDS) {
    const oldest = loggedVpsJobIds.values().next().value;
    if (oldest) loggedVpsJobIds.delete(oldest);
  }
  loggedVpsJobIds.add(jobId);
  return true;
}

/**
 * GET /api/manifiestos-tib/job/[jobId]
 * Proxy autenticado para consultar en tiempo real el progreso página por página
 * del VPS Hybrid Manifest Engine v3 y entregar el resultado conciliado al terminar.
 */
export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ jobId: string }> }
) {
  try {
    const auth = await authorizeUser();
    if (!auth.ok) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }

    const { jobId } = await context.params;
    const cleanJobId = String(jobId || '').trim();
    if (!JOB_ID_REGEX.test(cleanJobId)) {
      return NextResponse.json({ error: 'Identificador de job inválido.' }, { status: 400 });
    }

    const engineUrl = getManifestEngineUrl();
    const res = await fetch(`${engineUrl}/jobs/${encodeURIComponent(cleanJobId)}`, {
      method: 'GET',
      headers: getManifestEngineHeaders(),
      cache: 'no-store',
      signal: AbortSignal.timeout(VPS_JOB_POLL_TIMEOUT_MS),
    });

    const rawText = await res.text();
    let payload: Record<string, unknown> = {};
    try {
      payload = JSON.parse(rawText) as Record<string, unknown>;
    } catch {
      payload = { detail: rawText.slice(0, 200) };
    }

    if (!res.ok) {
      const detail =
        typeof payload.detail === 'string'
          ? payload.detail
          : typeof payload.error === 'string'
            ? payload.error
            : `Error al consultar estado del motor VPS (HTTP ${res.status})`;
      return NextResponse.json({ error: detail }, { status: res.status === 404 ? 404 : 502 });
    }

    // Si terminó con éxito, normalizamos el cuadre con reconcileManifestCuadre para paridad total
    if (payload.status === 'completed' && payload.result && typeof payload.result === 'object') {
      const resultObj = payload.result as Record<string, unknown>;
      const encabezado = (resultObj.encabezado || {}) as Record<string, unknown>;
      const rawFilas = Array.isArray(resultObj.filas) ? (resultObj.filas as ManifestRowLike[]) : [];
      const filas = normalizeAndGroupManifestRows(encabezado, rawFilas);
      const telemetria = (resultObj.telemetria || null) as Record<string, unknown> | null;

      const ocrLocalPages = Number(telemetria?.paginas_ocr_local || 0);
      const aiPages =
        Number(telemetria?.paginas_rescate_openai || 0) + Number(telemetria?.paginas_rescate_gemini || 0);
      const suffix =
        aiPages === 0
          ? `con VPS OCR Local (${ocrLocalPages} pág. $0)`
          : `con VPS Híbrido (${ocrLocalPages} OCR local + ${aiPages} Rescate IA)`;

      const cuadre = reconcileManifestCuadre(encabezado, filas, { engineSuffix: suffix });
      const vpsCuadre = resultObj.cuadre as { auditoria?: { total_wrs_duplicados?: number; wrs_duplicados?: unknown[] } } | undefined;

      // Registrar consumo real de OpenAI reportado por el VPS (una sola vez por job)
      const openaiUsage = telemetria?.openai_usage as
        | {
            model?: string;
            prompt_tokens?: number;
            completion_tokens?: number;
            total_tokens?: number;
            cached_tokens?: number;
          }
        | undefined;
      if (
        openaiUsage &&
        (Number(openaiUsage.prompt_tokens || 0) > 0 || Number(openaiUsage.completion_tokens || 0) > 0) &&
        markVpsJobLogged(cleanJobId)
      ) {
        void recordAiUsage({
          feature: 'manifest-tib',
          model: String(openaiUsage.model || 'gpt-6.1-terra'),
          promptTokens: Number(openaiUsage.prompt_tokens || 0),
          completionTokens: Number(openaiUsage.completion_tokens || 0),
          totalTokens:
            Number(openaiUsage.total_tokens || 0) ||
            Number(openaiUsage.prompt_tokens || 0) + Number(openaiUsage.completion_tokens || 0),
          usuarioId: auth.user.id,
          usuarioEmail: auth.user.email,
          metadata: {
            jobId: cleanJobId,
            fileName: resultObj.archivo,
            totalPages: resultObj.total_paginas,
            openaiRescuePages: Number(telemetria?.paginas_rescate_openai || 0),
            cachedTokens: Number(openaiUsage.cached_tokens || 0),
            motor: resultObj.motor || 'vps_hybrid_rapidocr_plus_ai_rescue',
          },
        });
      }

      return NextResponse.json({
        ...payload,
        result: {
          ...resultObj,
          filas,
          cuadre: {
            ...cuadre,
            auditoria: {
              ...cuadre.auditoria,
              total_wrs_duplicados: vpsCuadre?.auditoria?.total_wrs_duplicados ?? 0,
              wrs_duplicados: vpsCuadre?.auditoria?.wrs_duplicados ?? [],
            },
          },
        },
      });
    }

    return NextResponse.json(payload);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'No se pudo consultar el estado del procesamiento.';
    console.error('[API Manifiestos TIB Job Status]:', err);
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
