import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('@sentry/nextjs', () => ({
  setUser: vi.fn(),
  captureException: vi.fn(),
  captureMessage: vi.fn(),
}));

vi.mock('@/lib/auth/guards', () => ({
  authorizeUser: vi.fn().mockResolvedValue({
    ok: true,
    user: { id: 'user-1', email: 'operador@amex.pe' },
  }),
  authorizeAdmin: vi.fn().mockResolvedValue({
    ok: true,
    user: { id: 'admin-1', email: 'admin@amex.pe' },
  }),
}));

const parseRutaWithAiMock = vi.fn();
vi.mock('@/lib/openai/analyzer', async () => {
  const actual = await vi.importActual<typeof import('@/lib/openai/analyzer')>('@/lib/openai/analyzer');
  return {
    ...actual,
    parseRutaWithAi: (...args: unknown[]) => parseRutaWithAiMock(...args),
  };
});

const recordAiUsageMock = vi.fn().mockResolvedValue(undefined);
vi.mock('@/lib/ai/cost-tracker', () => ({
  recordAiUsage: (...args: unknown[]) => recordAiUsageMock(...args),
}));

import { POST } from '@/app/api/ai/parse-ruta/route';

describe('/api/ai/parse-ruta route', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('rechaza solicitud vacía sin imágenes ni texto', async () => {
    const req = new NextRequest('http://localhost:3000/api/ai/parse-ruta', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });

    const res = await POST(req);
    expect(res.status).toBe(400);
    expect(parseRutaWithAiMock).not.toHaveBeenCalled();
  });

  it('procesa múltiples imágenes, consolida paradas y registra uso en ai_usage_logs', async () => {
    parseRutaWithAiMock.mockResolvedValueOnce({
      paradas: [
        {
          destinatario: 'RUTA ALESKA',
          wrCodesRaw: '518032-517958',
          bultos: '',
          direccion: 'Direccion de envio es Javier prado oeste 1975 dpto 102',
          distrito: 'SAN ISIDRO',
          telefono: '908860149',
          montoCobro: 20,
          monedaCobro: 'PEN',
        },
        {
          destinatario: 'RUTA ALESKA',
          wrCodesRaw: '517958-517959',
          bultos: '',
          direccion: '',
          distrito: '',
          telefono: '',
          montoCobro: 0,
          monedaCobro: 'PEN',
        },
      ],
      usage: {
        prompt_tokens: 1200,
        completion_tokens: 250,
        total_tokens: 1450,
        cached_tokens: 800,
        model: 'gpt-6.1-terra',
        attempt_count: 1,
      },
    });

    const req = new NextRequest('http://localhost:3000/api/ai/parse-ruta', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        images: ['data:image/jpeg;base64,/9j/4AAQSkZJRg==', 'data:image/png;base64,iVBORw0KGgo='],
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    const json = await res.json();

    expect(json.success).toBe(true);
    expect(json.data.paradas).toHaveLength(1);
    expect(json.data.paradas[0].wrCodes).toBe('WR000518032 / WR000517958 / WR000517959');
    expect(json.data.paradas[0].bultos).toBe('3 CJS');
    expect(json.data.paradas[0].direccion).toBe('Javier prado oeste 1975 dpto 102');
    expect(json.data.paradas[0].montoCobro).toBe(20);
    expect(json.data.paradas[0].monedaCobro).toBe('PEN');
    expect(json.data.stats.mergedCount).toBe(1);
    expect(json.data.stats.totalWrCount).toBe(3);

    expect(recordAiUsageMock).toHaveBeenCalledTimes(1);
    expect(recordAiUsageMock).toHaveBeenCalledWith(
      expect.objectContaining({
        feature: 'ruta-parsing',
        model: 'gpt-6.1-terra',
        promptTokens: 1200,
        completionTokens: 250,
        totalTokens: 1450,
      })
    );
  });
});
