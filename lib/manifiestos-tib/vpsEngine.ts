import { createHmac } from 'node:crypto';
import { GetObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { getR2Client, R2_BUCKET_NAME } from '@/lib/r2/client';

export const VPS_HEALTH_TIMEOUT_MS = 2_500;
export const VPS_JOB_CREATE_TIMEOUT_MS = 12_000;
export const VPS_JOB_POLL_TIMEOUT_MS = 10_000;

export interface VpsHealthInfo {
  reachable: boolean;
  isV3Async: boolean;
  version: string;
  authEnabled: boolean;
  engine: string;
}

export function getManifestEngineUrl(): string {
  const vpsHost = (process.env.VPS_HOST || '2.25.89.222').trim();
  const raw = (process.env.MANIFEST_ENGINE_URL || `http://${vpsHost}:8000`).trim();
  return raw.replace(/\/+$/, '');
}

/**
 * Obtiene la clave compartida X-Engine-Key entre Next.js (Vercel) y el motor VPS.
 * Si MANIFEST_ENGINE_API_KEY no está definida explícitamente, la deriva determinísticamente
 * con HMAC-SHA256 desde CLOUDFLARE_R2_SECRET_ACCESS_KEY (idéntico a scripts/vps-deploy-ocr.ps1)
 * sin exponer jamás el secreto R2 al VPS.
 */
export function getManifestEngineApiKey(): string {
  const explicit = (process.env.MANIFEST_ENGINE_API_KEY || '').trim();
  if (explicit) return explicit;

  const r2Secret = (process.env.CLOUDFLARE_R2_SECRET_ACCESS_KEY || '').trim();
  if (!r2Secret) return '';

  return createHmac('sha256', r2Secret)
    .update('amex-manifest-engine-v3')
    .digest('hex');
}

export function getManifestEngineHeaders(extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = { ...(extra || {}) };
  const key = getManifestEngineApiKey();
  if (key) {
    headers['X-Engine-Key'] = key;
  }
  return headers;
}

export async function checkVpsEngineHealth(
  engineUrl: string = getManifestEngineUrl(),
  timeoutMs: number = VPS_HEALTH_TIMEOUT_MS
): Promise<VpsHealthInfo> {
  try {
    const res = await fetch(`${engineUrl}/health`, {
      method: 'GET',
      cache: 'no-store',
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) {
      return { reachable: false, isV3Async: false, version: '', authEnabled: false, engine: '' };
    }
    const data = (await res.json().catch(() => ({}))) as {
      version?: string;
      auth_enabled?: boolean;
      engine?: string;
    };
    const version = String(data.version || '');
    return {
      reachable: true,
      isV3Async: version.startsWith('3.'),
      version,
      authEnabled: Boolean(data.auth_enabled),
      engine: String(data.engine || ''),
    };
  } catch {
    return { reachable: false, isV3Async: false, version: '', authEnabled: false, engine: '' };
  }
}

/**
 * Genera una URL presignada GET temporal (15 min) para que el VPS descargue el documento
 * directamente desde Cloudflare R2 sin transferir binarios a través de Vercel.
 */
export async function createR2PresignedReadUrl(r2Key: string, expiresInSeconds: number = 900): Promise<string> {
  const client = getR2Client();
  return await getSignedUrl(
    client,
    new GetObjectCommand({
      Bucket: R2_BUCKET_NAME,
      Key: r2Key,
    }),
    { expiresIn: expiresInSeconds }
  );
}
