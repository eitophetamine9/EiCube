/**
 * Visually-hidden aria-live="polite" announcer for timer, scramble, and solve updates.
 */
class LiveAnnouncer {
  private regionEl: HTMLElement | null = null;

  private ensureRegion(): HTMLElement | null {
    if (typeof document === 'undefined') return null;
    if (this.regionEl && document.body.contains(this.regionEl)) return this.regionEl;

    let existing = document.getElementById('eicube-live-announcer');
    if (!existing) {
      existing = document.createElement('div');
      existing.id = 'eicube-live-announcer';
      existing.className = 'sr-only';
      existing.setAttribute('role', 'status');
      existing.setAttribute('aria-live', 'polite');
      existing.setAttribute('aria-atomic', 'true');
      document.body.appendChild(existing);
    }
    this.regionEl = existing;
    return existing;
  }

  public announce(message: string): void {
    const cleaned = message.trim();
    if (!cleaned) return;
    const region = this.ensureRegion();
    if (!region) return;
    // Clear then set on next microtask so repeated messages re-trigger screen readers
    region.textContent = '';
    queueMicrotask(() => {
      region.textContent = cleaned;
    });
  }
}

export const announcer = new LiveAnnouncer();
