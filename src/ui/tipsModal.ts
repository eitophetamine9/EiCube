export class TipsModal {
  private modalEl: HTMLElement | null = null;
  private isModalOpen: boolean = false;
  private onJumpToStep?: (stepId: string) => void;
  private previouslyFocusedEl: HTMLElement | null = null;

  constructor(onJumpToStep?: (stepId: string) => void) {
    this.onJumpToStep = onJumpToStep;
    this.createModal();
  }

  isOpen(): boolean {
    return this.isModalOpen;
  }

  open(): void {
    if (!this.modalEl) return;
    this.previouslyFocusedEl = document.activeElement as HTMLElement | null;
    this.isModalOpen = true;
    this.modalEl.classList.add('is-open');
    this.modalEl.setAttribute('aria-hidden', 'false');
    const closeBtn = this.modalEl.querySelector<HTMLButtonElement>('.modal-close');
    closeBtn?.focus();
  }

  close(): void {
    if (!this.modalEl) return;
    this.isModalOpen = false;
    this.modalEl.classList.remove('is-open');
    this.modalEl.setAttribute('aria-hidden', 'true');
    this.previouslyFocusedEl?.focus();
    this.previouslyFocusedEl = null;
  }

  private createModal(): void {
    const modal = document.createElement('div');
    modal.className = 'modal-backdrop';
    modal.setAttribute('aria-hidden', 'true');
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-labelledby', 'tips-modal-title');

    modal.innerHTML = `
      <div class="modal-card tips-card">
        <div class="modal-header">
          <div class="tips-header-left">
            <div class="tips-badge-icon">?</div>
            <div>
              <h2 id="tips-modal-title" class="modal-title">Shortcuts &amp; Solving Quick Reference</h2>
              <p class="modal-subtitle">Essential keybinds and fast fixes when you get stuck</p>
            </div>
          </div>
          <button class="modal-close" aria-label="Close quick reference">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <line x1="18" y1="6" x2="6" y2="18"></line>
              <line x1="6" y1="6" x2="18" y2="18"></line>
            </svg>
          </button>
        </div>

        <div class="modal-body">
          <div class="tips-shortcuts-grid">
            <div class="tips-shortcut-chip"><kbd>U / D / R / L / F / B</kbd><span>Turn face clockwise (hold <kbd>Shift</kbd> for prime)</span></div>
            <div class="tips-shortcut-chip"><kbd>M / E / S</kbd><span>Middle slice turns (3x3)</span></div>
            <div class="tips-shortcut-chip"><kbd>Space</kbd><span>Hold 0.3s to ready timer, release to start, tap to stop</span></div>
            <div class="tips-shortcut-chip"><kbd>Alt+S / Alt+R / Alt+Z</kbd><span>Quick Scramble, Reset, or Undo (press <kbd>?</kbd> for this sheet)</span></div>
            <div class="tips-shortcut-chip"><kbd>Drag Sticker / Space</kbd><span>Turn layer directly or orbit camera in 360°</span></div>
          </div>

          <div class="tips-list">
            <div class="tip-accordion-item">
              <div class="tip-q">
                <span class="tip-num">1</span>
                <span>Flipped white cross edge?</span>
              </div>
              <div class="tip-a">
                <p>Run <code>F' U' R U</code> so the white sticker faces white and its side color aligns with the adjacent center.</p>
                <button class="btn btn-sm btn-outline btn-tip-jump" data-step="step-1">Step 1 Guide</button>
              </div>
            </div>

            <div class="tip-accordion-item">
              <div class="tip-q">
                <span class="tip-num">2</span>
                <span>Corner or middle edge trapped in wrong orientation?</span>
              </div>
              <div class="tip-a">
                <p>Pop a corner with <code>R U R' U'</code>, or eject a trapped middle edge with <code>U R U' R' U' F' U F</code> before reinserting.</p>
                <button class="btn btn-sm btn-outline btn-tip-jump" data-step="step-3">Step 3 Guide</button>
              </div>
            </div>

            <div class="tip-accordion-item">
              <div class="tip-q">
                <span class="tip-num">3</span>
                <span>Yellow cross &amp; final corner twist reminder</span>
              </div>
              <div class="tip-a">
                <p>Cross: hold line horizontal or 'L' at 9 &amp; 12 o'clock, then <code>F R U R' U' F'</code>. Final corners: always complete all 4 moves of <code>R' D' R D</code> and turn only <code>U</code> between corners.</p>
                <button class="btn btn-sm btn-outline btn-tip-jump" data-step="step-7">Final Step Guide</button>
              </div>
            </div>
          </div>
        </div>

        <div class="modal-footer">
          <button id="btn-open-full-guide" class="btn btn-primary">Open Full Solving Guide</button>
        </div>
      </div>
    `;

    document.body.appendChild(modal);
    this.modalEl = modal;

    modal.querySelector('.modal-close')?.addEventListener('click', () => this.close());
    modal.addEventListener('click', (e) => {
      if (e.target === modal) this.close();
    });

    modal.querySelectorAll<HTMLButtonElement>('.btn-tip-jump').forEach((btn) => {
      btn.addEventListener('click', () => {
        const step = btn.getAttribute('data-step');
        if (step) {
          this.close();
          this.onJumpToStep?.(step);
        }
      });
    });

    modal.querySelector('#btn-open-full-guide')?.addEventListener('click', () => {
      this.close();
      this.onJumpToStep?.('step-1');
    });

    window.addEventListener('keydown', (e) => {
      if (this.isModalOpen && e.key === 'Escape') {
        this.close();
      }
    });
  }
}
