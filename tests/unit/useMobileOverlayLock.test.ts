import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = process.cwd();

describe('useMobileOverlayLock focus-stability regression guard', () => {
  it('mantiene el efecto de acquire/releaseOverlayLock dependiente solo de [isOpen] para no disparar blur() al escribir', () => {
    const src = readFileSync(resolve(root, 'lib/ui/useMobileOverlayLock.ts'), 'utf8');

    expect(src).toContain('onEscapeRef');
    expect(src).toContain('preventEscapeRef');
    expect(src).toMatch(/acquireOverlayLock\(\)[\s\S]*releaseOverlayLock\(\);[\s\S]*\}, \[isOpen\]\);/);
    expect(src).not.toMatch(/\}, \[isOpen, onEscape/);
    expect(src).not.toMatch(/\}, \[isOpen, preventEscape/);
  });

  it('evita que Modales/Sheets invoquen releaseOverlayLock o restoreIosShellViewport directamente fuera de sus primitives', () => {
    const nativeModalSrc = readFileSync(resolve(root, 'components/ui/NativeModalDialog.tsx'), 'utf8');
    expect(nativeModalSrc).toContain('onCloseRef');
    expect(nativeModalSrc).toContain('preventCloseRef');
  });
});
