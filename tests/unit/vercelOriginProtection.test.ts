import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const { sendMock, getSignedUrlMock, authorizeUserMock } = vi.hoisted(() => ({
  sendMock: vi.fn(),
  getSignedUrlMock: vi.fn(),
  authorizeUserMock: vi.fn(),
}));

vi.mock('@/lib/r2/client', () => ({
  getR2Client: () => ({ send: sendMock }),
  R2_BUCKET_NAME: 'test-bucket',
  R2_ROOT_FOLDER: 'FOLDER AMEX',
}));

vi.mock('@aws-sdk/s3-request-presigner', () => ({
  getSignedUrl: getSignedUrlMock,
}));

vi.mock('@/lib/auth/guards', () => ({
  authorizeUser: authorizeUserMock,
}));

import { GET as getStorageFile } from '@/app/api/storage/file/route';
import { proxy, config as proxyConfig } from '@/proxy';
import { buildCacheBustedReloadUrl, formatReleaseStamp } from '@/components/providers/VersionGuard';

describe('Vercel Fast Origin Transfer protection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('rejects deleted /api/dni-matrix/draft-media in proxy with 410 Gone immediately', async () => {
    const req = new NextRequest('https://www.sistemaamexcourier.online/api/dni-matrix/draft-media', {
      method: 'POST',
    });
    const res = await proxy(req);
    expect(res.status).toBe(410);
    const body = await res.json();
    expect(body.code).toBe('ENDPOINT_REMOVED');
  });

  it('excludes version.json from proxy matcher so CDN serves it with 0 Compute/FOT', () => {
    expect(proxyConfig.matcher[0]).toContain('version\\.json');
  });

  it('redirects /api/storage/file to a presigned R2 URL (302) instead of proxying bytes through Vercel', async () => {
    authorizeUserMock.mockResolvedValue({
      ok: true,
      user: { id: 'u1', email: 'ops@amex.pe' },
    });
    sendMock.mockResolvedValueOnce({ ContentType: 'application/pdf', ContentLength: 1024 });
    getSignedUrlMock.mockResolvedValueOnce('https://r2.example.com/signed-file?sig=abc');

    const req = new NextRequest(
      'https://www.sistemaamexcourier.online/api/storage/file?key=FOLDER%20AMEX/test.pdf'
    );
    const res = await getStorageFile(req);

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('https://r2.example.com/signed-file?sig=abc');
    expect(res.headers.get('cache-control')).toBe('private, max-age=240');
    expect(sendMock).toHaveBeenCalledTimes(1);
    expect(getSignedUrlMock).toHaveBeenCalledTimes(1);
  });

  it('falls back to R2_ROOT_FOLDER prefix when HeadObject returns NotFound on unprefixed key', async () => {
    authorizeUserMock.mockResolvedValue({
      ok: true,
      user: { id: 'u1', email: 'ops@amex.pe' },
    });
    sendMock
      .mockRejectedValueOnce({ name: 'NotFound', $metadata: { httpStatusCode: 404 } })
      .mockResolvedValueOnce({ ContentType: 'image/jpeg' });
    getSignedUrlMock.mockResolvedValueOnce('https://r2.example.com/signed-prefixed?sig=xyz');

    const req = new NextRequest(
      'https://www.sistemaamexcourier.online/api/storage/file?key=vouchers/123.jpg&download=true'
    );
    const res = await getStorageFile(req);

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('https://r2.example.com/signed-prefixed?sig=xyz');
    expect(sendMock).toHaveBeenCalledTimes(2);
    expect(getSignedUrlMock).toHaveBeenCalledTimes(1);
    const cmdArg = getSignedUrlMock.mock.calls[0][1];
    expect(cmdArg.input.Key).toBe('FOLDER AMEX/vouchers/123.jpg');
    expect(cmdArg.input.ResponseContentDisposition).toContain('attachment;');
  });

  it('returns 404 JSON when file does not exist in R2', async () => {
    authorizeUserMock.mockResolvedValue({
      ok: true,
      user: { id: 'u1', email: 'ops@amex.pe' },
    });
    sendMock.mockRejectedValue({ name: 'NotFound', $metadata: { httpStatusCode: 404 } });

    const req = new NextRequest(
      'https://www.sistemaamexcourier.online/api/storage/file?key=FOLDER%20AMEX/missing.jpg'
    );
    const res = await getStorageFile(req);

    expect(res.status).toBe(404);
    expect(getSignedUrlMock).not.toHaveBeenCalled();
  });

  it('formats VersionGuard release stamp cleanly from builtAt timestamp or fallback buildId', () => {
    const withTimestamp = formatReleaseStamp('2026-12-04T22:20:00.000Z', 'dpl_8kwx2jL2MRUkdd');
    expect(withTimestamp).toContain('·');
    expect(withTimestamp.length).toBeGreaterThanOrEqual(8);

    expect(formatReleaseStamp(null, 'dpl_8kwx2jL2MRUkdd')).toBe('#8kwx2jL');
    expect(formatReleaseStamp(null, 'dev')).toBe('');
  });

  it('builds a clean cache-busted reload URL removing previewUpdate and preserving existing params', () => {
    const nextUrl = buildCacheBustedReloadUrl(
      'https://www.sistemaamexcourier.online/manifiestos-tib?tab=historial&previewUpdate=1#top',
      'dpl_4GhnC1rYgGTfg41'
    );
    const parsed = new URL(nextUrl);
    expect(parsed.pathname).toBe('/manifiestos-tib');
    expect(parsed.searchParams.get('tab')).toBe('historial');
    expect(parsed.searchParams.has('previewUpdate')).toBe(false);
    expect(parsed.searchParams.get('_amex_v')).toMatch(/^4GhnC1rYgGTf-/);
    expect(parsed.hash).toBe('#top');
  });
});
