export interface StudioToolsActiveInput {
  wcaInspectionEnabled: boolean;
  hintEnabled: boolean;
  hasActiveDrill: boolean;
  dailyModeActive?: boolean;
}

export function hasActiveStudioTool(input: StudioToolsActiveInput): boolean {
  return (
    input.wcaInspectionEnabled ||
    input.hintEnabled ||
    input.hasActiveDrill ||
    Boolean(input.dailyModeActive)
  );
}

/**
 * Traps Tab / Shift+Tab keyboard focus inside an open modal dialog container.
 * Returns a cleanup callback to detach the keydown listener on close.
 */
export function attachModalFocusTrap(dialogEl: HTMLElement): () => void {
  const focusableSelector =
    'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'Tab') return;
    const focusables = Array.from(dialogEl.querySelectorAll<HTMLElement>(focusableSelector)).filter(
      (el) => el.offsetParent !== null
    );
    if (focusables.length === 0) return;

    const first = focusables[0];
    const last = focusables[focusables.length - 1];

    if (e.shiftKey) {
      if (document.activeElement === first || !dialogEl.contains(document.activeElement)) {
        e.preventDefault();
        last.focus();
      }
    } else if (document.activeElement === last || !dialogEl.contains(document.activeElement)) {
      e.preventDefault();
      first.focus();
    }
  };

  dialogEl.addEventListener('keydown', onKeyDown);
  return () => dialogEl.removeEventListener('keydown', onKeyDown);
}
