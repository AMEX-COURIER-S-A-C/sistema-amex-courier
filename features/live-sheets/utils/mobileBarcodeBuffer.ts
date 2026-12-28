import { SheetTemplateMode } from '../types';

export const BURST_KEY_INTERVAL_MS = 75;
export const BURST_MIN_STREAK_FOR_SPACE_COMMIT = 4;
export const BURST_MIN_STREAK_FOR_AUTO_COMMIT = 5;
export const BURST_AUTO_COMMIT_DELAY_MS = 180;
export const POST_AUTO_COMMIT_ABSORB_MS = 160;

export type CellMoveDirection = 'DOWN' | 'UP' | 'RIGHT' | 'LEFT' | 'NONE';

export interface BurstTrackerState {
  lastKeyAt: number;
  streak: number;
  lastAutoCommitAt: number;
}

export function createBurstTrackerState(): BurstTrackerState {
  return {
    lastKeyAt: 0,
    streak: 0,
    lastAutoCommitAt: 0
  };
}

export function resetBurstStreak(state: BurstTrackerState): void {
  state.streak = 0;
  state.lastKeyAt = 0;
}

export function recordPrintableKey(state: BurstTrackerState, nowMs: number): number {
  const dt = state.lastKeyAt > 0 ? nowMs - state.lastKeyAt : Infinity;
  state.lastKeyAt = nowMs;
  if (dt < BURST_KEY_INTERVAL_MS) {
    state.streak += 1;
  } else {
    state.streak = 1;
  }
  return state.streak;
}

export function markAutoCommit(state: BurstTrackerState, nowMs: number): void {
  state.lastAutoCommitAt = nowMs;
  resetBurstStreak(state);
}

/**
 * Distingue el "Espacio" de sufijo emitido por una pistola de código de barras
 * (ráfaga rápida de >= 4 teclas seguidas) de un espacio normal escrito a mano.
 */
export function shouldCommitOnSpace(
  state: BurstTrackerState,
  buffer: string,
  nowMs: number
): boolean {
  if (!buffer || !buffer.trim()) return false;
  if (state.streak < BURST_MIN_STREAK_FOR_SPACE_COMMIT) return false;
  const elapsed = state.lastKeyAt > 0 ? nowMs - state.lastKeyAt : Infinity;
  return elapsed < BURST_AUTO_COMMIT_DELAY_MS;
}

export function shouldScheduleAutoBurstCommit(state: BurstTrackerState): boolean {
  return state.streak >= BURST_MIN_STREAK_FOR_AUTO_COMMIT;
}

/**
 * Absorbe un Enter, Tab o Espacio rezagado de la pistola justo después
 * de un auto-commit de ráfaga para evitar abrir edición o meter un espacio en la fila siguiente.
 */
export function shouldAbsorbTrailingTerminator(
  state: BurstTrackerState,
  key: string,
  nowMs: number
): boolean {
  if (key !== 'Enter' && key !== 'Tab' && key !== ' ') return false;
  if (state.lastAutoCommitAt <= 0) return false;
  return nowMs - state.lastAutoCommitAt < POST_AUTO_COMMIT_ABSORB_MS;
}

export function extractBarcodeFromInputBurst(rawValue: string): string {
  return rawValue.replace(/[\r\n\t]+/g, '').trim();
}

export interface MobileScanTarget {
  targetCol: string;
  targetRow: number;
  redirectedFromReadOnly: boolean;
}

const COMPUTED_WR_LOOKUP_COLS = new Set(['B', 'C', 'D', 'E', 'F']);

/**
 * Resuelve la celda destino cuando el operador pistolea en móvil.
 * En Consulta WR, si el usuario dejó seleccionada una columna calculada (B..F),
 * redirige automáticamente a la Columna A de esa misma fila para no perder el escaneo.
 */
export function resolveMobileScanTarget(
  col: string,
  row: number,
  templateMode: SheetTemplateMode
): MobileScanTarget {
  const minRow = templateMode === 'BLANK' ? 1 : 2;
  const safeRow = Math.max(minRow, row);

  if (templateMode === 'WR_LOOKUP' && COMPUTED_WR_LOOKUP_COLS.has(col)) {
    return {
      targetCol: 'A',
      targetRow: safeRow,
      redirectedFromReadOnly: true
    };
  }

  return {
    targetCol: col,
    targetRow: safeRow,
    redirectedFromReadOnly: false
  };
}

export function computeNextCellAfterMove(
  col: string,
  row: number,
  direction: CellMoveDirection,
  templateMode: SheetTemplateMode,
  visibleColumns: readonly string[],
  maxRow = 5000
): { col: string; row: number } {
  const minRow = templateMode === 'BLANK' ? 1 : 2;
  const safeRow = Math.max(minRow, row);

  if (direction === 'DOWN') {
    return { col, row: Math.min(maxRow, safeRow + 1) };
  }
  if (direction === 'UP') {
    return { col, row: Math.max(minRow, safeRow - 1) };
  }

  const colIdx = visibleColumns.indexOf(col);
  if (colIdx !== -1) {
    if (direction === 'RIGHT') {
      const nextIdx = Math.min(visibleColumns.length - 1, colIdx + 1);
      return { col: visibleColumns[nextIdx], row: safeRow };
    }
    if (direction === 'LEFT') {
      const nextIdx = Math.max(0, colIdx - 1);
      return { col: visibleColumns[nextIdx], row: safeRow };
    }
  }

  return { col, row: safeRow };
}
