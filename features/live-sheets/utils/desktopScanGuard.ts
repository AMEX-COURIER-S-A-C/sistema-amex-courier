import { SheetTemplateMode } from '../types';

export const DESKTOP_BURST_KEY_INTERVAL_MS = 70;
export const DESKTOP_BURST_MIN_STREAK_FOR_SPACE_COMMIT = 4;
export const DESKTOP_BURST_MIN_STREAK_FOR_AUTO_COMMIT = 5;
export const DESKTOP_BURST_AUTO_COMMIT_DELAY_MS = 180;
/**
 * Ventana de absorción para terminadores rezagados (CR+LF, Enter+ArrowDown,
 * Space+Enter o Enter retrasado por Bluetooth tras un AUTO_BURST).
 * Solo se aplica a terminadores huérfanos cuando el buffer está vacío, por lo
 * que no introduce latencia para iniciar el siguiente escaneo (que empieza con
 * un carácter imprimible no-espacio).
 */
export const DESKTOP_POST_BURST_ABSORB_MS = 380;

const TRAILING_TERMINATOR_KEYS = new Set(['Enter', 'Tab', 'ArrowDown', ' ']);

/**
 * Indica si la columna indicada es exclusivamente una columna de escaneo
 * de códigos (WR/tracking, nunca texto con espacios libres).
 */
export function isDesktopScanColumn(
  templateMode: SheetTemplateMode,
  colIndex: number
): boolean {
  if (templateMode === 'COTEJO') return colIndex === 3; // Columna D
  if (templateMode === 'WR_LOOKUP') return colIndex === 0; // Columna A
  return false;
}

/**
 * Decide si un espacio (' ') en desktop debe confirmar la celda y bajar 1 fila
 * (pistola configurada con sufijo Espacio) en lugar de insertarse como carácter.
 * Solo aplica en columnas de escaneo y tras una ráfaga de hardware.
 */
export function shouldDesktopCommitOnSpace(params: {
  templateMode: SheetTemplateMode;
  colIndex: number;
  bufferText: string;
  peakBurstStreak: number;
}): boolean {
  const { templateMode, colIndex, bufferText, peakBurstStreak } = params;
  if (!isDesktopScanColumn(templateMode, colIndex)) return false;
  if (!bufferText.trim()) return false;
  return peakBurstStreak >= DESKTOP_BURST_MIN_STREAK_FOR_SPACE_COMMIT;
}

/**
 * Indica si el commit recién ejecutado corresponde a una ráfaga de pistola
 * (para activar la absorción de terminadores duplicados/rezagados).
 */
export function shouldArmDesktopPostBurstAbsorb(
  source: 'MANUAL' | 'AUTO_BURST' | 'SPACE',
  peakBurstStreak: number
): boolean {
  if (source === 'AUTO_BURST' || source === 'SPACE') return true;
  return peakBurstStreak >= DESKTOP_BURST_MIN_STREAK_FOR_SPACE_COMMIT;
}

/**
 * Absorbe terminadores rezagados o duplicados de pistola (Enter, Tab, ArrowDown,
 * o Espacio) justo después de un commit de ráfaga para evitar saltar 1 fila extra.
 */
export function shouldAbsorbDesktopTrailingTerminator(params: {
  key: string;
  isBufferEditing: boolean;
  lastBurstCommitAt: number;
  nowMs: number;
}): boolean {
  const { key, isBufferEditing, lastBurstCommitAt, nowMs } = params;
  if (isBufferEditing) return false;
  if (lastBurstCommitAt <= 0) return false;
  if (!TRAILING_TERMINATOR_KEYS.has(key)) return false;
  const elapsed = nowMs - lastBurstCommitAt;
  return elapsed >= 0 && elapsed < DESKTOP_POST_BURST_ABSORB_MS;
}
