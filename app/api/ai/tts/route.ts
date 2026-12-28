import { z } from 'zod';
import { withApi } from '@/lib/api/withApi';
import { apiError } from '@/lib/contracts/api';
import { normalizeTextForSpeech, type VoiceSpeedPreset } from '@/lib/audio/soundEffects';
import { recordAiUsage } from '@/lib/ai/cost-tracker';

export const runtime = 'nodejs';

const SPEED_BY_PRESET: Record<VoiceSpeedPreset, number> = {
  normal: 1.15,
  rapido: 1.32,
  turbo: 1.48,
};

const TtsBodySchema = z.object({
  text: z
    .string()
    .trim()
    .min(1, 'El texto es obligatorio.')
    .max(160, 'El texto supera el máximo permitido (160 caracteres).'),
  speedPreset: z.enum(['normal', 'rapido', 'turbo']).optional().default('rapido'),
});

const SPANISH_TTS_INSTRUCTIONS =
  'Habla en español latinoamericano (Perú) con voz femenina directa, seca, nítida y muy bien articulada, ' +
  'como operadora profesional de logística anunciando el destinatario al pistolear paquetes en ráfaga. ' +
  'Empieza sin silencio inicial, sin pausas entre nombre y apellido, sin alargar vocales y con ritmo ágil y firme. ' +
  'Pronuncia únicamente el texto exacto recibido sin agregar palabras extra.';

const SERVER_CACHE_VERSION = 'v2';
const MAX_SERVER_CACHE_ENTRIES = 250;
const OPENAI_QUOTA_COOLDOWN_MS = 5 * 60_000;
const serverAudioCache = new Map<string, Uint8Array>();
let openAiUnavailableUntil = 0;
let openAiUnavailableStatus: 429 | 503 = 503;

class OpenAiTtsUpstreamError extends Error {
  status: number;
  detail: string;
  constructor(status: number, detail: string) {
    super(`OpenAI TTS HTTP ${status}: ${detail.slice(0, 200)}`);
    this.status = status;
    this.detail = detail;
  }
}

function getServerCachedAudio(key: string): Uint8Array | null {
  const hit = serverAudioCache.get(key);
  if (!hit) return null;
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
  text: string,
  speed: number
): Promise<{ bytes: Uint8Array; model: string; voice: string }> {
  const attempts: Array<{
    model: string;
    voice: string;
    body: Record<string, unknown>;
  }> = [
    {
      model: 'gpt-4o-mini-tts',
      voice: 'marin',
      body: {
        model: 'gpt-4o-mini-tts',
        voice: 'marin',
        input: text,
        instructions: SPANISH_TTS_INSTRUCTIONS,
        response_format: 'mp3',
        speed,
      },
    },
    {
      model: 'gpt-4o-mini-tts',
      voice: 'shimmer',
      body: {
        model: 'gpt-4o-mini-tts',
        voice: 'shimmer',
        input: text,
        instructions: SPANISH_TTS_INSTRUCTIONS,
        response_format: 'mp3',
        speed,
      },
    },
    {
      model: 'tts-1',
      voice: 'shimmer',
      body: {
        model: 'tts-1',
        voice: 'shimmer',
        input: text,
        response_format: 'mp3',
        speed,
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
        return { bytes: new Uint8Array(arrayBuf), model: attempt.model, voice: attempt.voice };
      }
    }

    lastStatus = res.status;
    lastDetail = await res.text().catch(() => res.statusText);

    if (res.status === 401 || res.status === 429) {
      break;
    }
  }

  throw new OpenAiTtsUpstreamError(lastStatus, lastDetail);
}

export const POST = withApi(
  {
    auth: true,
    rateLimit: {
      limit: 240,
      windowMs: 60_000,
      prefix: 'ai-tts-voice',
    },
    bodySchema: TtsBodySchema,
  },
  async ({ body, requestId, user }) => {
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

    const speedPreset: VoiceSpeedPreset = body.speedPreset || 'rapido';
    const speed = SPEED_BY_PRESET[speedPreset] ?? SPEED_BY_PRESET.rapido;
    const cacheKey = `${SERVER_CACHE_VERSION}:${speedPreset}:${spokenText}`;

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
          'X-TTS-Speed': speedPreset,
        },
      });
    }

    if (Date.now() < openAiUnavailableUntil) {
      return apiError(
        openAiUnavailableStatus === 429 ? 'TTS_QUOTA_EXCEEDED' : 'TTS_UNAVAILABLE',
        'El servicio de voz neural no está disponible temporalmente. Usando voz local.',
        requestId,
        openAiUnavailableStatus
      );
    }

    try {
      const { bytes, model, voice } = await synthesizeWithOpenAi(apiKey, spokenText, speed);
      setServerCachedAudio(cacheKey, bytes);

      // Registrar consumo estimado de TTS en ai_usage_logs (evita punto ciego en costos)
      const estimatedInputTokens = Math.max(
        1,
        Math.ceil((spokenText.length + SPANISH_TTS_INSTRUCTIONS.length) / 4)
      );
      void recordAiUsage({
        feature: 'tts-voice',
        model,
        promptTokens: estimatedInputTokens,
        completionTokens: 0,
        totalTokens: estimatedInputTokens,
        usuarioId: user?.id,
        usuarioEmail: user?.email,
        metadata: {
          voice,
          speedPreset,
          inputChars: spokenText.length,
          audioBytes: bytes.byteLength,
          cache: 'MISS',
        },
      });

      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      return new Response(copy.buffer, {
        status: 200,
        headers: {
          'Content-Type': 'audio/mpeg',
          'Cache-Control': 'private, max-age=2592000, immutable',
          'X-TTS-Cache': 'MISS',
          'X-TTS-Model': model,
          'X-TTS-Voice': voice,
          'X-TTS-Speed': speedPreset,
        },
      });
    } catch (err) {
      if (err instanceof OpenAiTtsUpstreamError) {
        if (err.status === 429 || err.status === 402) {
          openAiUnavailableStatus = 429;
          openAiUnavailableUntil = Date.now() + OPENAI_QUOTA_COOLDOWN_MS;
          return apiError(
            'TTS_QUOTA_EXCEEDED',
            'Sin créditos o límite alcanzado en OpenAI TTS. Usa voz local.',
            requestId,
            429
          );
        }
        if (err.status === 401 || err.status === 403) {
          openAiUnavailableStatus = 503;
          openAiUnavailableUntil = Date.now() + OPENAI_QUOTA_COOLDOWN_MS;
          return apiError(
            'TTS_UNAVAILABLE',
            'Credenciales de OpenAI TTS inválidas. Usa voz local.',
            requestId,
            503
          );
        }
        return apiError(
          'TTS_UPSTREAM_ERROR',
          'No se pudo sintetizar la voz neural en este momento.',
          requestId,
          503
        );
      }
      throw err;
    }
  }
);
