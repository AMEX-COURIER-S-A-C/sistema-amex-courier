import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  callOpenAiResponsesUltrafast,
  computeIcaoCheckDigit,
  extractDniBatchFromImages,
  normalizeExtractedDocumentNumber,
  verifyAndReconcileDniWithMrz,
} from '@/lib/openai/analyzer';
import {
  buildBalancedChunks,
  fetchWithLinkedTimeout,
} from '@/features/dni-matrix/hooks/useDniBatchAi';

describe('DNI Matrix AI Document Normalization, MRZ ICAO 9303 & Batch Extraction', () => {
  const originalFetch = global.fetch;
  const originalKey = process.env.OPENAI_API_KEY;

  beforeEach(() => {
    process.env.OPENAI_API_KEY = 'sk-test-dni-analyzer';
  });

  afterEach(() => {
    global.fetch = originalFetch;
    process.env.OPENAI_API_KEY = originalKey;
    vi.restoreAllMocks();
  });

  it('strips explicit check digit after hyphen/space on 8-digit Peruvian DNI', () => {
    expect(normalizeExtractedDocumentNumber('76219579-3')).toBe('76219579');
    expect(normalizeExtractedDocumentNumber('CUI 76219579-3')).toBe('76219579');
    expect(normalizeExtractedDocumentNumber('DNI: 45879632 1')).toBe('45879632');
    expect(normalizeExtractedDocumentNumber('73674972')).toBe('73674972');
  });

  it('preserves 9-digit Carnet de Extranjería (CE) even when it does not start with 00', () => {
    expect(normalizeExtractedDocumentNumber('001234567')).toBe('001234567');
    expect(normalizeExtractedDocumentNumber('123456789')).toBe('123456789');
    expect(normalizeExtractedDocumentNumber('CE 987654321')).toBe('987654321');
  });

  it('discards 6-digit ubigeo/emission codes', () => {
    expect(normalizeExtractedDocumentNumber('873517')).toBe('');
    expect(normalizeExtractedDocumentNumber('')).toBe('');
    expect(normalizeExtractedDocumentNumber(null)).toBe('');
  });

  it('computes ICAO 9303 Modulo-10 check digits accurately on real Peruvian DNIs', () => {
    expect(computeIcaoCheckDigit('08797206')).toBe(5);
    expect(computeIcaoCheckDigit('10332777')).toBe(4);
    expect(computeIcaoCheckDigit('08797206<')).toBe(5);
  });

  it('reconciles visual DNI with verified MRZ (auto-correcting glare errors) and flags corrupted check digits', () => {
    // 1. Coincidencia exacta verificada por MRZ
    const exact = verifyAndReconcileDniWithMrz('08797206', 'I<PER08797206<5<<<<<<<<<<<<<<<');
    expect(exact.dni).toBe('08797206');
    expect(exact.mrzVerified).toBe(true);
    expect(exact.needsReview).toBe(false);

    // 2. Reflejo en parte superior (leyó mal un dígito) pero MRZ es matemáticamente válido -> auto-corrige
    const glared = verifyAndReconcileDniWithMrz('10332779', 'I<PER10332777<4<<<<<<<<<<<<<<<');
    expect(glared.dni).toBe('10332777');
    expect(glared.mrzVerified).toBe(true);
    expect(glared.needsReview).toBe(false);

    // 3. Ubigeo de 6 dígitos en campo visual, pero MRZ válido -> rescata el DNI de 8 dígitos
    const ubigeoRescued = verifyAndReconcileDniWithMrz('140101', 'I<PER08797206<5');
    expect(ubigeoRescued.dni).toBe('08797206');
    expect(ubigeoRescued.mrzVerified).toBe(true);
    expect(ubigeoRescued.needsReview).toBe(false);

    // 4. Dígito verificador MRZ inválido (error OCR en MRZ) -> marca para revisión / reintento
    const badCheck = verifyAndReconcileDniWithMrz('08797208', 'I<PER08797208<5<<<<<<<<<<<<<<<');
    expect(badCheck.mrzVerified).toBe(false);
    expect(badCheck.needsReview).toBe(true);

    // 5. CE de 9 dígitos sin MRZ -> válido sin falsos positivos
    const ceNoMrz = verifyAndReconcileDniWithMrz('001234567', '');
    expect(ceNoMrz.dni).toBe('001234567');
    expect(ceNoMrz.mrzVerified).toBe(false);
    expect(ceNoMrz.needsReview).toBe(false);

    // 6. DNI incompleto sin MRZ -> requiere revisión
    const incomplete = verifyAndReconcileDniWithMrz('12345', '');
    expect(incomplete.needsReview).toBe(true);
  });

  it('extracts a multi-image batch in a single GPT-6.1 Sol Ultrafast request with slot_id mapping and MRZ verification', async () => {
    const fetchSpy = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        status: 'completed',
        model: 'gpt-6.1-sol',
        service_tier: 'ultrafast',
        usage: { input_tokens: 820, output_tokens: 340, total_tokens: 1160 },
        output: [
          {
            type: 'message',
            content: [
              {
                type: 'output_text',
                text: JSON.stringify({
                  items: [
                    {
                      slot_id: 1,
                      dni: '08797206',
                      mrz_line1: 'I<PER08797206<5<<<<<<<<<<<<<<<',
                      nombres: 'JUAN RAFAEL',
                      apellidos: 'SIERRA HERRERA',
                      nombre_completo: 'JUAN RAFAEL SIERRA HERRERA',
                    },
                    {
                      slot_id: 4,
                      dni: '10332779', // error visual por reflejo
                      mrz_line1: 'I<PER10332777<4<<<<<<<<<<<<<<<', // MRZ válido -> auto-corrige a 10332777
                      nombres: 'HERMELINDA',
                      apellidos: 'MENDOZA SIFUENTES',
                      nombre_completo: 'HERMELINDA MENDOZA SIFUENTES',
                    },
                  ],
                }),
              },
            ],
          },
        ],
      }),
    });
    global.fetch = fetchSpy as unknown as typeof fetch;

    const batchRes = await extractDniBatchFromImages([
      { slotId: 1, imageBase64: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==' },
      { slotId: 4, imageBase64: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==' },
    ]);

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const body = JSON.parse(fetchSpy.mock.calls[0][1].body);
    expect(body.model).toBe('gpt-6.1-sol');
    expect(body.service_tier).toBe('ultrafast');
    expect(body.reasoning).toEqual({ effort: 'low' });
    expect(body.store).toBe(false);
    expect(typeof body.instructions).toBe('string');
    expect(body.text.format.name).toBe('dni_batch_extraction');

    expect(batchRes.items).toHaveLength(2);
    expect(batchRes.items[0]).toMatchObject({
      slotId: 1,
      dni: '08797206',
      nombre_completo: 'JUAN RAFAEL SIERRA HERRERA',
      mrz_verified: true,
      needs_review: false,
    });
    expect(batchRes.items[1]).toMatchObject({
      slotId: 4,
      dni: '10332777',
      nombre_completo: 'HERMELINDA MENDOZA SIFUENTES',
      mrz_verified: true,
      needs_review: false,
    });
  });

  it('flags missing second surname on 8-digit Peruvian DNI for high-res rescue, without flagging 9-digit CE', async () => {
    const fetchSpy = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        status: 'completed',
        model: 'gpt-6.1-sol',
        service_tier: 'ultrafast',
        usage: { input_tokens: 500, output_tokens: 180, total_tokens: 680 },
        output: [
          {
            type: 'message',
            content: [
              {
                type: 'output_text',
                text: JSON.stringify({
                  items: [
                    {
                      slot_id: 1,
                      dni: '10332777',
                      mrz_line1: 'I<PER10332777<4<<<<<<<<<<<<<<<',
                      nombres: 'HERMELINDA',
                      apellidos: 'MENDOZA',
                      nombre_completo: 'HERMELINDA MENDOZA',
                    },
                    {
                      slot_id: 2,
                      dni: '001234567',
                      mrz_line1: '',
                      nombres: 'JOHN',
                      apellidos: 'SMITH',
                      nombre_completo: 'JOHN SMITH',
                    },
                  ],
                }),
              },
            ],
          },
        ],
      }),
    });
    global.fetch = fetchSpy as unknown as typeof fetch;

    const res = await extractDniBatchFromImages([
      { slotId: 1, imageBase64: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==' },
      { slotId: 2, imageBase64: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==' },
    ]);

    expect(res.items[0].needs_review).toBe(true);
    expect(res.items[0].review_reason).toMatch(/segundo apellido/i);
    expect(res.items[1].needs_review).toBe(false);
  });

  it('recovers via staged retry when the first OpenAI attempt times out', async () => {
    const fetchSpy = vi
      .fn()
      .mockRejectedValueOnce(new DOMException('The operation was aborted due to timeout', 'TimeoutError'))
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          status: 'completed',
          model: 'gpt-6.1-sol',
          service_tier: 'ultrafast',
          usage: { input_tokens: 400, output_tokens: 120, total_tokens: 520 },
          output: [
            {
              type: 'message',
              content: [
                {
                  type: 'output_text',
                  text: JSON.stringify({
                    items: [
                      {
                        slot_id: 3,
                        dni: '08797206',
                        mrz_line1: 'I<PER08797206<5<<<<<<<<<<<<<<<',
                        nombres: 'JUAN RAFAEL',
                        apellidos: 'SIERRA HERRERA',
                        nombre_completo: 'JUAN RAFAEL SIERRA HERRERA',
                      },
                    ],
                  }),
                },
              ],
            },
          ],
        }),
      });
    global.fetch = fetchSpy as unknown as typeof fetch;

    const res = await extractDniBatchFromImages([
      { slotId: 3, imageBase64: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==' },
    ]);

    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(res.items[0].dni).toBe('08797206');
    expect(res.items[0].mrz_verified).toBe(true);
  });

  it('distinguishes local fetch TimeoutError from manual parent AbortError in fetchWithLinkedTimeout', async () => {
    const hangingFetch = vi.fn().mockImplementation((_url: string, init?: RequestInit) => {
      return new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(new DOMException('Aborted', 'AbortError'));
        });
      });
    });
    global.fetch = hangingFetch as unknown as typeof fetch;

    const userController = new AbortController();
    await expect(
      fetchWithLinkedTimeout('/api/ai/extract-dni-batch', { items: [] }, userController.signal, 20)
    ).rejects.toMatchObject({ name: 'TimeoutError' });
    expect(userController.signal.aborted).toBe(false);

    const cancelController = new AbortController();
    const cancelPromise = fetchWithLinkedTimeout(
      '/api/ai/extract-dni-batch',
      { items: [] },
      cancelController.signal,
      5000
    );
    cancelController.abort();
    await expect(cancelPromise).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('balances batch chunks evenly up to 4 items per call and 1 per call in retry mode', () => {
    expect(buildBalancedChunks([1, 2, 3, 4, 5, 6, 7, 8])).toEqual([
      [1, 2, 3, 4],
      [5, 6, 7, 8],
    ]);
    expect(buildBalancedChunks([1, 2, 3, 4, 5])).toEqual([
      [1, 2, 3],
      [4, 5],
    ]);
    expect(buildBalancedChunks([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])).toEqual([
      [1, 2, 3, 4],
      [5, 6, 7],
      [8, 9, 10],
    ]);
    expect(buildBalancedChunks([2, 7, 9], true)).toEqual([[2], [7], [9]]);
  });

  it('hedges a stalled primary OpenAI request after hedgeAfterMs and aborts the slow loser', async () => {
    let firstAborted = false;
    let callCount = 0;

    const fetchSpy = vi.fn().mockImplementation((_url: string, init?: RequestInit) => {
      callCount++;
      if (callCount === 1) {
        return new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            firstAborted = true;
            reject(new DOMException('Aborted', 'AbortError'));
          });
        });
      }
      return Promise.resolve({
        ok: true,
        json: async () => ({
          status: 'completed',
          model: 'gpt-6.1-sol',
          service_tier: 'ultrafast',
          usage: { input_tokens: 100, output_tokens: 30, total_tokens: 130 },
          output: [
            {
              type: 'message',
              content: [{ type: 'output_text', text: '{"ok":true}' }],
            },
          ],
        }),
      });
    });
    global.fetch = fetchSpy as unknown as typeof fetch;

    const result = await callOpenAiResponsesUltrafast({
      prompt: 'test hedge',
      hedgeAfterMs: 25,
      attemptTimeoutsMs: [5_000, 5_000],
    });

    expect(result.text).toBe('{"ok":true}');
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(firstAborted).toBe(true);
  });
});
