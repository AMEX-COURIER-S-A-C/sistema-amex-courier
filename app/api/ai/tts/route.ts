import { z } from 'zod';
import { withApi } from '@/lib/api/withApi';
import { apiError } from '@/lib/contracts/api';
import { normalizeTextForSpeech } from '@/lib/audio/soundEffects';

export const runtime = 'nodejs';

const TtsBodySchema = z.object({
  text: z
    .string()
    .trim()
    .min(1, 'El texto es obligatorio.')
    .max(160, 'El texto supera el máximo permitido (160 caracteres).'),
});

const SPANISH_TTS_INSTRUCTIONS =
  'Habla en español latinoamericano (Perú) con voz femenina clara, natural, ágil y nítida, ' +
  'como operadora de almacén anunciando el nombre de un cliente al escanear un paquete. ' +
  'Pronuncia únicamente el texto exacto recibido sin agregar palabras ni pausas iniciales.';

const MAX_SERVER_CACHE_ENTRIES = 250;
const serverAudioCache = new Map<string, Uint8Array>();

function getServerCachedAudio(key: string): Uint8Array | null {
  const hit = serverAudioCache.get(key);
  if (!hit) return null;
  // Refresh LRU order
  serverAudioCache.delete(key);
  serverAudioCache.set(key, hit);
  return hit;
}

function setServerCachedAudio(key: string, bytes: Uint8Array) {
  if (serverAudioCache.has(key)) {
    serverAudioCache.delete(key);
  } else if (serverAudioCache.size >= MAX_SERVER_CACHE_ENTRIES) {
    const oldestKey = serverAudioCache.keys().next().value;
    if (oldestKey) serverAudioCache.delete(oldestKey);
  }
  serverAudioCache.set(key, bytes);
}

async function synthesizeWithOpenAi(
  apiKey: string,
  text: string
): Promise<{ bytes: Uint8Array; model: string }> {
  const attempts: Array<{
    model: string;
    body: Record<string, unknown>;
  }> = [
    {
      model: 'gpt-4o-mini-tts',
      body: {
        model: 'gpt-4o-mini-tts',
        voice: 'coral',
        input: text,
        instructions: SPANISH_TTS_INSTRUCTIONS,
        response_format: 'mp3',
        speed: 1.1,
      },
    },
    {
      model: 'tts-1',
      body: {
        model: 'tts-1',
        voice: 'nova',
        input: text,
        response_format: 'mp3',
        speed: 1.1,
      },
    },
  ];

  let lastStatus = 502;
  let lastDetail = 'Error al generar voz TTS.';

  for (const attempt of attempts) {
    const res = await fetch('https://api.openai.com/v1/audio/speech', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(attempt.body),
      signal: AbortSignal.timeout(5500),
    });

    if (res.ok) {
      const arrayBuf = await res.arrayBuffer();
      if (arrayBuf.byteLength > 0) {
        return { bytes: new Uint8Array(arrayBuf), model: attempt.model };
      }
    }

    lastStatus = res.status;
    lastDetail = await res.text().catch(() => res.statusText);

    // Si es error de autenticación o cuota, no reintentar otro modelo
    if (res.status === 401 || res.status === 429) {
      break;
    }
  }

  throw new Error(`OpenAI TTS HTTP ${lastStatus}: ${lastDetail.slice(0, 200)}`);
}

export const POST = withApi(
  {
    auth: true,
    rateLimit: {
      limit: 240, // Soporta precarga inicial de hojas completas + escaneos en ráfaga
      windowMs: 60_000,
      prefix: 'ai-tts-voice',
    },
    bodySchema: TtsBodySchema,
  },
  async ({ body, requestId }) => {
    const apiKey = (process.env.OPENAI_API_KEY || '').trim();
    if (!apiKey) {
      return apiError(
        'TTS_UNAVAILABLE',
        'El servicio de voz neural no está configurado en el servidor.',
        requestId,
        503
      );
    }

    const spokenText = normalizeTextForSpeech(body.text);
    if (!spokenText) {
      return apiError('VALIDATION_ERROR', 'El texto normalizado quedó vacío.', requestId, 400);
    }

    const cacheKey = `v1:${spokenText}`;
    const cached = getServerCachedAudio(cacheKey);
    if (cached) {
      const copy = new Uint8Array(cached.byteLength);
      copy.set(cached);
      return new Response(copy.buffer, {
        status: 200,
        headers: {
          'Content-Type': 'audio/mpeg',
          'Cache-Control': 'private, max-age=2592000, immutable',
          'X-TTS-Cache': 'HIT',
        },
      });
    }

    const { bytes, model } = await synthesizeWithOpenAi(apiKey, spokenText);
    setServerCachedAudio(cacheKey, bytes);

    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    return new Response(copy.buffer, {
      status: 200,
      headers: {
        'Content-Type': 'audio/mpeg',
        'Cache-Control': 'private, max-age=2592000, immutable',
        'X-TTS-Cache': 'MISS',
        'X-TTS-Model': model,
      },
    });
  }
);
