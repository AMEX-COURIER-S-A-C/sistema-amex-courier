import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('@sentry/nextjs', () => ({
  setUser: vi.fn(),
  captureException: vi.fn(),
  captureMessage: vi.fn()
}));

vi.mock('@/lib/auth/guards', () => ({
  authorizeUser: vi.fn().mockResolvedValue({
    ok: true,
    user: { id: 'user-1', email: 'operador@amex.pe' }
  }),
  authorizeAdmin: vi.fn().mockResolvedValue({
    ok: true,
    user: { id: 'admin-1', email: 'admin@amex.pe' }
  })
}));

import { POST } from '@/app/api/ai/tts/route';

describe('/api/ai/tts route', () => {
  const originalFetch = global.fetch;
  const originalKey = process.env.OPENAI_API_KEY;

  beforeEach(() => {
    process.env.OPENAI_API_KEY = 'sk-test-tts-key';
    vi.clearAllMocks();
  });

  afterEach(() => {
    global.fetch = originalFetch;
    process.env.OPENAI_API_KEY = originalKey;
  });

  it('devuelve 503 cuando OPENAI_API_KEY no está configurada', async () => {
    process.env.OPENAI_API_KEY = '';

    const req = new NextRequest('http://localhost:3000/api/ai/tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'RUTAALESKA' })
    });

    const res = await POST(req);
    expect(res.status).toBe(503);
  });

  it('genera audio MP3 con gpt-4o-mini-tts (voz marin, rápido 1.32x por defecto) y sirve caché en memoria en la 2da llamada', async () => {
    const fakeMp3 = new Uint8Array([0x49, 0x44, 0x33, 0x03, 0x00, 0x00]).buffer;
    const fetchSpy = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      arrayBuffer: async () => fakeMp3
    });
    global.fetch = fetchSpy as unknown as typeof fetch;

    const uniqueName = `AMEX / CLIENTE PRUEBA ${Date.now()}`;
    const req1 = new NextRequest('http://localhost:3000/api/ai/tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: uniqueName })
    });

    const res1 = await POST(req1);
    expect(res1.status).toBe(200);
    expect(res1.headers.get('Content-Type')).toBe('audio/mpeg');
    expect(res1.headers.get('X-TTS-Cache')).toBe('MISS');
    expect(res1.headers.get('X-TTS-Model')).toBe('gpt-4o-mini-tts');
    expect(res1.headers.get('X-TTS-Voice')).toBe('marin');
    expect(res1.headers.get('X-TTS-Speed')).toBe('rapido');

    const [, openAiInit] = fetchSpy.mock.calls[0];
    const sentPayload = JSON.parse(openAiInit.body);
    expect(sentPayload.model).toBe('gpt-4o-mini-tts');
    expect(sentPayload.voice).toBe('marin');
    expect(sentPayload.speed).toBe(1.32);
    expect(sentPayload.input).toContain('Amex Cliente Prueba');

    // Segunda solicitud con el mismo nombre y velocidad sale de caché LRU del servidor
    const req2 = new NextRequest('http://localhost:3000/api/ai/tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: uniqueName, speedPreset: 'rapido' })
    });
    const res2 = await POST(req2);
    expect(res2.status).toBe(200);
    expect(res2.headers.get('X-TTS-Cache')).toBe('HIT');
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    // Mismo nombre con preset turbo usa llave independiente y speed 1.48
    const req3 = new NextRequest('http://localhost:3000/api/ai/tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: uniqueName, speedPreset: 'turbo' })
    });
    const res3 = await POST(req3);
    expect(res3.status).toBe(200);
    expect(res3.headers.get('X-TTS-Speed')).toBe('turbo');
    expect(JSON.parse(fetchSpy.mock.calls[1][1].body).speed).toBe(1.48);
  });

  it('hace fallback automático marin -> shimmer (gpt-4o-mini-tts) -> shimmer (tts-1) si falla la voz primaria', async () => {
    const fakeMp3 = new Uint8Array([0xff, 0xfb, 0x90, 0x64]).buffer;
    const fetchSpy = vi
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        status: 400,
        statusText: 'Bad Request',
        text: async () => 'voice marin unavailable'
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 500,
        statusText: 'Internal Server Error',
        text: async () => 'upstream error'
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        arrayBuffer: async () => fakeMp3
      });
    global.fetch = fetchSpy as unknown as typeof fetch;

    const req = new NextRequest('http://localhost:3000/api/ai/tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: `FALLBACK TEST ${Date.now()}` })
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    expect(res.headers.get('X-TTS-Model')).toBe('tts-1');
    expect(res.headers.get('X-TTS-Voice')).toBe('shimmer');
    expect(fetchSpy).toHaveBeenCalledTimes(3);
  });
});
