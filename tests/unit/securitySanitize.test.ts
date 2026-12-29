import { describe, expect, it } from 'vitest';
import {
  escapeHtml,
  isSafeInternalPath,
  isSafeStorageFileApiUrl,
  sanitizePostgrestSearch,
} from '@/lib/security/sanitize';

describe('Security sanitization helpers', () => {
  it('escapes HTML special characters in email/template inputs', () => {
    expect(escapeHtml('<script>alert("x")</script> & \'y\'')).toBe(
      '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;y&#39;'
    );
    expect(escapeHtml(null)).toBe('');
  });

  it('strips PostgREST .or() injection metacharacters', () => {
    expect(sanitizePostgrestSearch('WR001,estado.eq.entregado)')).toBe('WR001 estado eq entregado');
    expect(sanitizePostgrestSearch('a(b)*"c\'\\d%')).toBe('a b c d');
  });

  it('allows only same-origin internal paths and blocks open redirects', () => {
    expect(isSafeInternalPath('/dashboard')).toBe(true);
    expect(isSafeInternalPath('/amex-excel/d/ABC123')).toBe(true);
    expect(isSafeInternalPath('//evil.com')).toBe(false);
    expect(isSafeInternalPath('/\\evil.com')).toBe(false);
    expect(isSafeInternalPath('https://evil.com')).toBe(false);
    expect(isSafeInternalPath('javascript:alert(1)')).toBe(false);
    expect(isSafeInternalPath(null)).toBe(false);
  });

  it('restricts stored file URLs to internal storage proxy', () => {
    expect(isSafeStorageFileApiUrl('/api/storage/file?key=abc')).toBe(true);
    expect(isSafeStorageFileApiUrl('https://evil.com/phish.pdf')).toBe(false);
    expect(isSafeStorageFileApiUrl('//evil.com/phish.pdf')).toBe(false);
  });
});
