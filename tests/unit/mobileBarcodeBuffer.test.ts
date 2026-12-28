import { describe, expect, it } from 'vitest';
import {
  computeNextCellAfterMove,
  createBurstTrackerState,
  extractBarcodeFromInputBurst,
  markAutoCommit,
  recordPrintableKey,
  resolveMobileScanTarget,
  shouldAbsorbTrailingTerminator,
  shouldCommitOnSpace,
  shouldScheduleAutoBurstCommit
} from '@/features/live-sheets/utils/mobileBarcodeBuffer';

describe('MobileAmexSheet Barcode Burst & Cell Navigation Utilities', () => {
  it('detects fast hardware barcode gun bursts ending with Space and commits downward', () => {
    const tracker = createBurstTrackerState();
    let t = 1000;
    const code = 'WR000522203';

    for (const _ch of code) {
      expect(_ch.length).toBe(1);
      recordPrintableKey(tracker, t);
      t += 15; // pistola rápida (~15ms entre teclas)
    }

    expect(shouldScheduleAutoBurstCommit(tracker)).toBe(true);
    expect(shouldCommitOnSpace(tracker, code, t)).toBe(true);
  });

  it('does NOT commit on Space during slow human typing (e.g. "JUAN PEREZ")', () => {
    const tracker = createBurstTrackerState();
    let t = 2000;
    for (const _ch of 'JUAN') {
      expect(_ch.length).toBe(1);
      recordPrintableKey(tracker, t);
      t += 180; // escritura humana normal
    }

    expect(shouldScheduleAutoBurstCommit(tracker)).toBe(false);
    expect(shouldCommitOnSpace(tracker, 'JUAN', t)).toBe(false);
  });

  it('absorbs lagging Enter/Tab/Space right after an auto-burst commit', () => {
    const tracker = createBurstTrackerState();
    markAutoCommit(tracker, 5000);

    expect(shouldAbsorbTrailingTerminator(tracker, 'Enter', 5050)).toBe(true);
    expect(shouldAbsorbTrailingTerminator(tracker, ' ', 5100)).toBe(true);
    expect(shouldAbsorbTrailingTerminator(tracker, 'Tab', 5150)).toBe(true);
    expect(shouldAbsorbTrailingTerminator(tracker, 'A', 5050)).toBe(false);
    expect(shouldAbsorbTrailingTerminator(tracker, 'Enter', 5300)).toBe(false);
  });

  it('redirects read-only computed columns in WR_LOOKUP to column A on the same row', () => {
    expect(resolveMobileScanTarget('B', 4, 'WR_LOOKUP')).toEqual({
      targetCol: 'A',
      targetRow: 4,
      redirectedFromReadOnly: true
    });
    expect(resolveMobileScanTarget('A', 4, 'WR_LOOKUP')).toEqual({
      targetCol: 'A',
      targetRow: 4,
      redirectedFromReadOnly: false
    });
    expect(resolveMobileScanTarget('D', 5, 'COTEJO')).toEqual({
      targetCol: 'D',
      targetRow: 5,
      redirectedFromReadOnly: false
    });
    expect(resolveMobileScanTarget('C', 1, 'BLANK')).toEqual({
      targetCol: 'C',
      targetRow: 1,
      redirectedFromReadOnly: false
    });
  });

  it('computes next cell cleanly respecting minRow and column bounds across all directions', () => {
    const cols = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];

    expect(computeNextCellAfterMove('D', 2, 'DOWN', 'COTEJO', cols)).toEqual({ col: 'D', row: 3 });
    expect(computeNextCellAfterMove('D', 2, 'UP', 'COTEJO', cols)).toEqual({ col: 'D', row: 2 });
    expect(computeNextCellAfterMove('A', 1, 'UP', 'BLANK', cols)).toEqual({ col: 'A', row: 1 });
    expect(computeNextCellAfterMove('B', 3, 'DOWN', 'BLANK', cols)).toEqual({ col: 'B', row: 4 });
    expect(computeNextCellAfterMove('D', 3, 'RIGHT', 'COTEJO', cols)).toEqual({ col: 'E', row: 3 });
    expect(computeNextCellAfterMove('A', 3, 'LEFT', 'COTEJO', cols)).toEqual({ col: 'A', row: 3 });
  });

  it('cleans trailing spaces, tabs and newlines from burst input', () => {
    expect(extractBarcodeFromInputBurst('  WR000522203 \t\r\n')).toBe('WR000522203');
  });
});
