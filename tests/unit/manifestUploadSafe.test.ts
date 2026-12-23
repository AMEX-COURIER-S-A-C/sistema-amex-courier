import { describe, expect, it } from 'vitest';
import { parseApiResponseSafe } from '@/features/manifiestos-tib/services/manifestUpload';

describe('Módulo 17: parseApiResponseSafe (manejo de 413/504 y JSON)', () => {
  it('traduce HTTP 413 "Request Entity Too Large" sin lanzar SyntaxError de JSON', async () => {
    const res = new Response('Request Entity Too Large', {
      status: 413,
      headers: { 'Content-Type': 'text/plain' },
    });

    const parsed = await parseApiResponseSafe(res);
    expect(parsed.data).toBeNull();
    expect(parsed.errorMessage).toContain('4.5 MB');
  });

  it('traduce HTTP 504 Gateway Timeout a un mensaje legible', async () => {
    const res = new Response('FUNCTION_INVOCATION_TIMEOUT', {
      status: 504,
      headers: { 'Content-Type': 'text/plain' },
    });

    const parsed = await parseApiResponseSafe(res);
    expect(parsed.data).toBeNull();
    expect(parsed.errorMessage).toContain('tiempo límite');
  });

  it('retorna el JSON correctamente cuando la respuesta es 200 válida', async () => {
    const res = new Response(JSON.stringify({ success: true, total_paginas: 17 }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });

    const parsed = await parseApiResponseSafe<{ success: boolean; total_paginas: number }>(res);
    expect(parsed.errorMessage).toBeNull();
    expect(parsed.data).toEqual({ success: true, total_paginas: 17 });
  });

  it('extrae el campo error cuando el backend devuelve JSON 400/500', async () => {
    const res = new Response(JSON.stringify({ error: 'Clave R2 inválida' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });

    const parsed = await parseApiResponseSafe(res);
    expect(parsed.errorMessage).toBe('Clave R2 inválida');
  });
});
