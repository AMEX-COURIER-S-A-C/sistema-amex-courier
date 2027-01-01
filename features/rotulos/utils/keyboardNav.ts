import { SLOTS_PER_SHEET, type RotuloSlotData } from '../types';

export interface KeyboardNavInput {
  key: string;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  slots: Pick<RotuloSlotData, 'id'>[];
  activeSlotId: number;
  currentSheet: number;
}

export interface KeyboardNavResult {
  handled: boolean;
  moved: boolean;
  nextSlotId: number;
  nextSheet: number;
}

export function isKeyboardNavigationLocked(
  target: EventTarget | null,
  flags: {
    isHistoryModalOpen: boolean;
    isAgencyDropdownOpen: boolean;
    isMasterActionsOpen: boolean;
  }
): boolean {
  if (flags.isHistoryModalOpen || flags.isAgencyDropdownOpen || flags.isMasterActionsOpen) {
    return true;
  }

  if (typeof document !== 'undefined') {
    const activeOverlay = document.querySelector(
      '[data-rotulos-keyboard-lock="true"], [role="dialog"], [aria-modal="true"]'
    );
    if (activeOverlay) {
      return true;
    }
  }

  if (target && typeof HTMLElement !== 'undefined' && target instanceof HTMLElement) {
    const tag = target.tagName;
    if (tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable) {
      return true;
    }
  }

  return false;
}

export function resolveRotulosKeyboardNavigation(input: KeyboardNavInput): KeyboardNavResult {
  const { key, altKey, ctrlKey, metaKey, shiftKey, slots, activeSlotId, currentSheet } = input;
  const noop: KeyboardNavResult = {
    handled: false,
    moved: false,
    nextSlotId: activeSlotId,
    nextSheet: currentSheet
  };

  if (slots.length === 0 || ctrlKey || metaKey || shiftKey) {
    return noop;
  }

  const totalSheets = Math.max(1, Math.ceil(slots.length / SLOTS_PER_SHEET));

  // Navegación entre espacios con ↑ / ↓ sin Alt (Alt + ↑ / ↓ se reserva para reordenar)
  if ((key === 'ArrowUp' || key === 'ArrowDown') && !altKey) {
    const currentIdx = slots.findIndex((s) => s.id === activeSlotId);
    if (currentIdx === -1) return noop;

    const delta = key === 'ArrowDown' ? 1 : -1;
    const targetIdx = currentIdx + delta;

    if (targetIdx < 0 || targetIdx >= slots.length) {
      return {
        handled: true,
        moved: false,
        nextSlotId: activeSlotId,
        nextSheet: currentSheet
      };
    }

    const targetSlot = slots[targetIdx];
    const targetSheet = Math.max(1, Math.ceil(targetSlot.id / SLOTS_PER_SHEET));
    return {
      handled: true,
      moved: targetSlot.id !== activeSlotId || targetSheet !== currentSheet,
      nextSlotId: targetSlot.id,
      nextSheet: targetSheet
    };
  }

  // Navegación rápida entre hojas con PageUp/PageDown o Alt + ←/→
  const isPrevSheet = (key === 'PageUp' && !altKey) || (altKey && key === 'ArrowLeft');
  const isNextSheet = (key === 'PageDown' && !altKey) || (altKey && key === 'ArrowRight');

  if (isPrevSheet || isNextSheet) {
    if (totalSheets <= 1) {
      return noop;
    }

    const targetSheet = isNextSheet
      ? Math.min(totalSheets, currentSheet + 1)
      : Math.max(1, currentSheet - 1);

    if (targetSheet === currentSheet) {
      return {
        handled: true,
        moved: false,
        nextSlotId: activeSlotId,
        nextSheet: currentSheet
      };
    }

    const firstSlotOfSheet = slots[(targetSheet - 1) * SLOTS_PER_SHEET];
    const targetSlotId = firstSlotOfSheet ? firstSlotOfSheet.id : (targetSheet - 1) * SLOTS_PER_SHEET + 1;

    return {
      handled: true,
      moved: true,
      nextSlotId: targetSlotId,
      nextSheet: targetSheet
    };
  }

  return noop;
}
