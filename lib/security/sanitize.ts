/**
 * Utilidades puras de sanitización y validación defensiva para el ERP.
 */

export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Elimina metacaracteres de sintaxis PostgREST (`,`, `(`, `)`, `*`, `"`, `'`, `\`, `.`)
 * antes de interpolar un término de búsqueda dentro de `.or(...)`.
 */
export function sanitizePostgrestSearch(raw: unknown, maxLength = 120): string {
  return String(raw ?? '')
    .replace(/[,().%*"'\\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength);
}

/**
 * Acepta únicamente rutas relativas internas del mismo origen (ej. `/dashboard`, `/amex-excel/d/ABC`).
 * Rechaza protocol-relative (`//evil.com`), backslashes (`/\evil.com`) y esquemas (`https://`, `javascript:`).
 */
export function isSafeInternalPath(path: string | null | undefined): boolean {
  if (!path || typeof path !== 'string') return false;
  const trimmed = path.trim();
  if (!trimmed.startsWith('/')) return false;
  if (trimmed.startsWith('//') || trimmed.startsWith('/\\')) return false;
  if (/[\u0000-\u001F\u007F]/.test(trimmed)) return false;
  return true;
}

/**
 * Valida que una URL de archivo almacenada en BD apunte exclusivamente al proxy interno `/api/storage/file?key=...`.
 */
export function isSafeStorageFileApiUrl(url: string | null | undefined): boolean {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  return trimmed.startsWith('/api/storage/file?key=') && !trimmed.includes('\0') && !trimmed.includes('\\');
}
