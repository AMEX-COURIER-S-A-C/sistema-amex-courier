import { describe, expect, it } from 'vitest';
import {
  DESKTOP_POST_BURST_ABSORB_MS,
  isDesktopScanColumn,
  shouldAbsorbDesktopTrailingTerminator,
  shouldArmDesktopPostBurstAbsorb,
  shouldDesktopCommitOnSpace
} from '@/features/live-sheets/utils/desktopScanGuard';

describe('Desktop Univer barcode scan guard (prevent double row skip)', () => {
  it('identifies scan columns accurately per template mode', () => {
    expect(isDesktopScanColumn('COTEJO', 3)).toBe(true); // Col D
    expect(isDesktopScanColumn('COTEJO', 0)).toBe(false); // Col A (NOMBRE)
    expect(isDesktopScanColumn('COTEJO', 5)).toBe(false); // Col F
    expect(isDesktopScanColumn('WR_LOOKUP', 0)).toBe(true); // Col A
    expect(isDesktopScanColumn('WR_LOOKUP', 3)).toBe(false);
    expect(isDesktopScanColumn('BLANK', 0)).toBe(false);
    expect(isDesktopScanColumn('BLANK', 3)).toBe(false);
  });

  it('commits on Space only for hardware bursts inside scan columns', () => {
    expect(
      shouldDesktopCommitOnSpace({
        templateMode: 'COTEJO',
        colIndex: 3,
        bufferText: 'WR000514120',
        peakBurstStreak: 11
      })
    ).toBe(true);

    // Fast human typing in text columns must keep typing spaces normally
    expect(
      shouldDesktopCommitOnSpace({
        templateMode: 'COTEJO',
        colIndex: 0,
        bufferText: 'JUAN',
        peakBurstStreak: 4
      })
    ).toBe(false);

    expect(
      shouldDesktopCommitOnSpace({
        templateMode: 'BLANK',
        colIndex: 3,
        bufferText: 'NOTA',
        peakBurstStreak: 6
      })
    ).toBe(false);

    // Slow manual typing in scan column must not commit on Space
    expect(
      shouldDesktopCommitOnSpace({
        templateMode: 'COTEJO',
        colIndex: 3,
        bufferText: 'WR00',
        peakBurstStreak: 2
      })
    ).toBe(false);

    // Empty buffer must not commit on Space
    expect(
      shouldDesktopCommitOnSpace({
        templateMode: 'COTEJO',
        colIndex: 3,
        bufferText: '   ',
        peakBurstStreak: 5
      })
    ).toBe(false);
  });

  it('arms trailing-terminator guard for AUTO_BURST, SPACE, and fast-burst MANUAL Enter', () => {
    expect(shouldArmDesktopPostBurstAbsorb('AUTO_BURST', 0)).toBe(true);
    expect(shouldArmDesktopPostBurstAbsorb('SPACE', 4)).toBe(true);
    expect(shouldArmDesktopPostBurstAbsorb('MANUAL', 11)).toBe(true);
    expect(shouldArmDesktopPostBurstAbsorb('MANUAL', 4)).toBe(true);
    // Slow human typing followed by Enter must NOT arm terminator absorb
    expect(shouldArmDesktopPostBurstAbsorb('MANUAL', 1)).toBe(false);
    expect(shouldArmDesktopPostBurstAbsorb('MANUAL', 3)).toBe(false);
  });

  it('absorbs duplicate/lagging Enter, Tab, ArrowDown, and Space right after a burst commit', () => {
    const commitAt = 1000;
    for (const key of ['Enter', 'Tab', 'ArrowDown', ' ']) {
      expect(
        shouldAbsorbDesktopTrailingTerminator({
          key,
          isBufferEditing: false,
          lastBurstCommitAt: commitAt,
          nowMs: commitAt + 5
        })
      ).toBe(true);

      expect(
        shouldAbsorbDesktopTrailingTerminator({
          key,
          isBufferEditing: false,
          lastBurstCommitAt: commitAt,
          nowMs: commitAt + DESKTOP_POST_BURST_ABSORB_MS - 1
        })
      ).toBe(true);

      expect(
        shouldAbsorbDesktopTrailingTerminator({
          key,
          isBufferEditing: false,
          lastBurstCommitAt: commitAt,
          nowMs: commitAt + DESKTOP_POST_BURST_ABSORB_MS
        })
      ).toBe(false);
    }
  });

  it('never blocks the next back-to-back barcode scan or its Enter', () => {
    const commitAt = 1000;
    // First character of next scan starts immediately at +10ms
    expect(
      shouldAbsorbDesktopTrailingTerminator({
        key: 'W',
        isBufferEditing: false,
        lastBurstCommitAt: commitAt,
        nowMs: commitAt + 10
      })
    ).toBe(false);

    // Enter ending the next scan (while buffer is active) is never absorbed
    expect(
      shouldAbsorbDesktopTrailingTerminator({
        key: 'Enter',
        isBufferEditing: true,
        lastBurstCommitAt: commitAt,
        nowMs: commitAt + 120
      })
    ).toBe(false);

    // Disabled when no burst commit is armed
    expect(
      shouldAbsorbDesktopTrailingTerminator({
        key: 'Enter',
        isBufferEditing: false,
        lastBurstCommitAt: 0,
        nowMs: 1050
      })
    ).toBe(false);
  });
});
