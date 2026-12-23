import { describe, expect, it, afterEach } from 'vitest';
import { getManifestEngineApiKey, getManifestEngineHeaders, getManifestEngineUrl } from '@/lib/manifiestos-tib/vpsEngine';

describe('VPS Manifest Engine v3 helpers', () => {
  const savedEnv = {
    VPS_HOST: process.env.VPS_HOST,
    MANIFEST_ENGINE_URL: process.env.MANIFEST_ENGINE_URL,
    MANIFEST_ENGINE_API_KEY: process.env.MANIFEST_ENGINE_API_KEY,
    CLOUDFLARE_R2_SECRET_ACCESS_KEY: process.env.CLOUDFLARE_R2_SECRET_ACCESS_KEY,
  };

  afterEach(() => {
    for (const [k, v] of Object.entries(savedEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  it('deriva una clave determinística HMAC-SHA256 cuando MANIFEST_ENGINE_API_KEY no está definida', () => {
    delete process.env.MANIFEST_ENGINE_API_KEY;
    process.env.CLOUDFLARE_R2_SECRET_ACCESS_KEY = 'secret-demo-r2';

    const key1 = getManifestEngineApiKey();
    const key2 = getManifestEngineApiKey();

    expect(key1).toHaveLength(64);
    expect(key1).toBe(key2);
    expect(key1).not.toContain('secret-demo-r2');
    expect(getManifestEngineHeaders()['X-Engine-Key']).toBe(key1);
  });

  it('prioriza MANIFEST_ENGINE_API_KEY explícita cuando está configurada', () => {
    process.env.MANIFEST_ENGINE_API_KEY = 'custom-key-123';
    process.env.CLOUDFLARE_R2_SECRET_ACCESS_KEY = 'secret-demo-r2';

    expect(getManifestEngineApiKey()).toBe('custom-key-123');
    expect(getManifestEngineHeaders({ 'Content-Type': 'application/json' })).toEqual({
      'Content-Type': 'application/json',
      'X-Engine-Key': 'custom-key-123',
    });
  });

  it('normaliza la URL del motor sin barra final', () => {
    process.env.MANIFEST_ENGINE_URL = 'http://2.25.89.222:8000/';
    expect(getManifestEngineUrl()).toBe('http://2.25.89.222:8000');
  });
});
