import { extractPrimerNombre } from '@/lib/auth/userUtils';

export interface ActaPrintMeta {
  operatorName: string;
  timestamp: string;
}

const limaFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'America/Lima',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
});

/**
 * Formatea fecha y hora exacta en zona horaria de Perú (`America/Lima`)
 * como `DD/MM/AAAA HH:mm:ss`.
 */
export function formatLimaTimestampWithSeconds(date: Date = new Date()): string {
  const parts = limaFormatter.formatToParts(date);
  const pick = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value || '00';
  return `${pick('day')}/${pick('month')}/${pick('year')} ${pick('hour')}:${pick('minute')}:${pick('second')}`;
}

export function buildActaPrintMeta(
  user?: { nombre?: string | null; email?: string | null } | null,
  date: Date = new Date()
): ActaPrintMeta {
  return {
    operatorName: extractPrimerNombre(user?.nombre, user?.email),
    timestamp: formatLimaTimestampWithSeconds(date),
  };
}
