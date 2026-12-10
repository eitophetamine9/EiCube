const TUTORIAL_STORAGE_KEY = 'eicube_tutorial_dismissed_v1';

export interface TutorialStep {
  title: string;
  badge: string;
  description: string;
  actionHint: string;
  targetSelector?: string;
  /** Frame the central 3D cube stage instead of the full-viewport canvas box */
  centerStageFocus?: boolean;
  /** Preferred side for the floating coachmark relative to the spotlight */
  preferredSide?: 'right' | 'left' | 'bottom' | 'top';
  /** Optional interactive button inside the step */
  demoButtonLabel?: string;
  demoAction?: 'demo-turn' | 'scramble' | 'open-tools';
}

export interface TutorialOptions {
  onEnsureStudioTab?: () => void;
  onDemoTurn?: () => void;
}

interface SpotlightRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

export class TutorialOverlay {
  private rootEl: HTMLElement | null = null;
  private spotlightEl: HTMLElement | null = null;
  private cardEl: HTMLElement | null = null;
  private currentStep: number = 0;
  private isOpenState: boolean = false;
  private isTransitioning: boolean = false;
  private lastViewportMobile: boolean = false;
  private options: TutorialOptions;
  private repositionRaf: number | null = null;

  private desktopSteps: TutorialStep[] = [
    {
      title: 'Turn, Orbit & Zoom in 3D',
      badge: 'Step 1 of 6 · 3D Stage',
      description:
        'Drag directly on any colored sticker to turn that layer. Drag empty space to freely orbit the camera in 360°, and scroll to zoom.',
      actionHint: 'Try dragging the cube right now, or run a live demo turn below.',
      targetSelector: '#cube-viewport-container',
      centerStageFocus: true,
      preferredSide: 'right',
      demoButtonLabel: "Demo Turn (R U R' U')",
      demoAction: 'demo-turn',
    },
    {
      title: 'Switch Puzzles Anytime',
      badge: 'Step 2 of 6 · Puzzles',
      description:
        'Click the puzzle selector to swap between 3x3 Rubik’s Cube, 2x2 Pocket Cube, 4x4 Rubik’s Revenge, and Pyraminx.',
      actionHint: 'Click the highlighted dropdown to preview all 4 puzzles.',
      targetSelector: '#btn-puzzle-dropdown',
      preferredSide: 'bottom',
    },
    {
      title: 'Scramble, Reset & Undo',
      badge: 'Step 3 of 6 · Session Bar',
      description:
        'Generate a WCA scramble to start a timed solve, reset back to solved, or step backward with Undo. Your timer and PB update automatically.',
      actionHint: 'Try clicking Scramble in the top bar or press Space to time a solve.',
      targetSelector: '.top-action-buttons',
      preferredSide: 'bottom',
      demoButtonLabel: 'Scramble Cube',
      demoAction: 'scramble',
    },
    {
      title: 'Move Pad & Custom Keybinds',
      badge: 'Step 4 of 6 · Controls',
      description:
        'Click any move button for face, slice (M/E/S), wide, or cube rotation turns. Click a key chip to rebind keyboard shortcuts.',
      actionHint: 'Tap R, U, or F on the left pad — or press R / U / F on your keyboard.',
      targetSelector: '.controls-sidebar-left',
      preferredSide: 'right',
    },
    {
      title: 'Tools, Drills & Custom SFX',
      badge: 'Step 5 of 6 · Studio Tools',
      description:
        'Open Tools for OLL/PLL Algorithm Drills, Session Ao5/Ao12 Stats, WCA 15s Inspection, Turn Speed, Custom Turn SFX, and Cube Themes.',
      actionHint: 'Click Tools to explore drills, sound settings, and themes.',
      targetSelector: '#btn-tools-menu',
      preferredSide: 'bottom',
      demoButtonLabel: 'Toggle Tools Panel',
      demoAction: 'open-tools',
    },
    {
      title: 'Learn & Assist with Puzzle',
      badge: 'Step 6 of 6 · Guides & Solver',
      description:
        'Use Learn Puzzles for HD video guides & 1-click algorithms, or Assist with Puzzle to scan/paint a physical cube for step-by-step solving.',
      actionHint: 'You can relaunch this tour anytime from the ? menu in the header.',
      targetSelector: '.nav-tabs',
      preferredSide: 'bottom',
    },
  ];

  private mobileSteps: TutorialStep[] = [
    {
      title: 'Swipe to Turn & Orbit',
      badge: 'Step 1 of 4 · 3D Stage',
      description:
        'Swipe directly on any piece to turn that layer. Swipe empty background space to orbit, and pinch with two fingers to zoom.',
      actionHint: 'Try swiping the cube or tap Demo Turn below.',
      targetSelector: '#cube-viewport-container',
      centerStageFocus: true,
      preferredSide: 'bottom',
      demoButtonLabel: "Demo Turn (R U R' U')",
      demoAction: 'demo-turn',
    },
    {
      title: 'Puzzle Switcher & Timer Bar',
      badge: 'Step 2 of 4 · Top Bar',
      description:
        'Switch between 3x3, 2x2, 4x4, and Pyraminx, track your solve timer and move count, or open Tools for drills and SFX.',
      actionHint: 'Tap the puzzle badge or Tools button right inside the highlight.',
      targetSelector: '.floating-top-bar',
      preferredSide: 'bottom',
    },
    {
      title: 'Bottom Thumb Dock',
      badge: 'Step 3 of 4 · Quick Controls',
      description:
        'Use the thumb dock for one-tap Scramble, Undo, full Move Pad drawer, and Move History without leaving the 3D stage.',
      actionHint: 'Try tapping Scramble or Moves in the bottom dock.',
      targetSelector: '.mobile-bottom-dock',
      preferredSide: 'top',
    },
    {
      title: 'Guides, Solver & Settings',
      badge: 'Step 4 of 4 · Menu',
      description:
        'Open the menu up top to access Learn Puzzles video tutorials, Assist with Puzzle solver, Move Notation GIFs, and Settings.',
      actionHint: 'Tap the menu icon anytime to switch views.',
      targetSelector: '#btn-mobile-menu-toggle',
      preferredSide: 'bottom',
    },
  ];

  private boundReposition = () => {
    if (!this.isOpenState) return;
    if (this.repositionRaf !== null) cancelAnimationFrame(this.repositionRaf);
    this.repositionRaf = requestAnimationFrame(() => {
      this.repositionRaf = null;
      const nowMobile = this.isMobileView();
      if (nowMobile !== this.lastViewportMobile) {
        this.lastViewportMobile = nowMobile;
        this.renderStep(false);
        return;
      }
      this.positionSpotlightAndCard();
    });
  };

  constructor(options: TutorialOptions = {}) {
    this.options = options;
    this.createOverlay();
  }

  private isMobileView(): boolean {
    return typeof window !== 'undefined' && window.innerWidth <= 768;
  }

  private getActiveSteps(): TutorialStep[] {
    return this.isMobileView() ? this.mobileSteps : this.desktopSteps;
  }

  open(): void {
    if (!this.rootEl) return;

    // Ensure the user is on the live 3D Puzzle Studio tab so all spotlight targets are visible
    this.options.onEnsureStudioTab?.();

    this.currentStep = 0;
    this.lastViewportMobile = this.isMobileView();
    this.isOpenState = true;
    this.rootEl.classList.add('is-open');
    this.rootEl.setAttribute('aria-hidden', 'false');

    // Wait one frame after tab switch so layout rects are accurate
    requestAnimationFrame(() => {
      this.renderStep(false);
    });
  }

  close(): void {
    this.isOpenState = false;
    if (this.repositionRaf !== null) {
      cancelAnimationFrame(this.repositionRaf);
      this.repositionRaf = null;
    }
    if (!this.rootEl) return;
    this.rootEl.classList.remove('is-open');
    this.rootEl.setAttribute('aria-hidden', 'true');
  }

  private setDontShowAgain(val: boolean): void {
    try {
      if (val) {
        localStorage.setItem(TUTORIAL_STORAGE_KEY, 'true');
      } else {
        localStorage.removeItem(TUTORIAL_STORAGE_KEY);
      }
    } catch {
      // Ignore storage errors
    }
  }

  private createOverlay(): void {
    const root = document.createElement('div');
    root.className = 'tutorial-tour-root';
    root.setAttribute('aria-hidden', 'true');

    root.innerHTML = `
      <div class="tutorial-spotlight-ring" id="tutorial-spotlight-ring" aria-hidden="true"></div>
      <div class="tutorial-coachmark" id="tutorial-coachmark" role="dialog" aria-modal="false" aria-labelledby="tutorial-title">
        <div class="tutorial-coachmark-top">
          <div class="tutorial-badge" id="tutorial-badge">Step 1 of 6</div>
          <button type="button" class="tutorial-skip" id="tutorial-skip-btn" aria-label="Close Interactive Tour">Skip</button>
        </div>

        <div class="tutorial-progress-track" aria-hidden="true">
          <div class="tutorial-progress-fill" id="tutorial-progress-fill"></div>
        </div>

        <div class="tutorial-step-body" id="tutorial-step-body">
          <h2 class="tutorial-title" id="tutorial-title">Tutorial Title</h2>
          <p class="tutorial-desc" id="tutorial-desc">Tutorial text</p>
          <div class="tutorial-action-hint" id="tutorial-action-hint"></div>
          <button type="button" class="btn btn-sm btn-secondary tutorial-demo-btn" id="tutorial-demo-btn" style="display: none;"></button>
        </div>

        <div class="tutorial-dots" id="tutorial-dots"></div>

        <div class="tutorial-footer">
          <label class="tutorial-checkbox-label">
            <input type="checkbox" id="tutorial-dont-show" />
            <span>Don't show again</span>
          </label>
          <div class="tutorial-buttons">
            <button type="button" id="tutorial-prev-btn" class="btn btn-sm btn-secondary">Back</button>
            <button type="button" id="tutorial-next-btn" class="btn btn-sm btn-primary">Next</button>
          </div>
        </div>
      </div>
    `;

    document.body.appendChild(root);
    this.rootEl = root;
    this.spotlightEl = root.querySelector<HTMLElement>('#tutorial-spotlight-ring');
    this.cardEl = root.querySelector<HTMLElement>('#tutorial-coachmark');

    // Sync checkbox state
    const checkbox = root.querySelector<HTMLInputElement>('#tutorial-dont-show');
    try {
      if (checkbox && localStorage.getItem(TUTORIAL_STORAGE_KEY) === 'true') {
        checkbox.checked = true;
      }
    } catch {
      // Ignore
    }

    // Navigation listeners
    root.querySelector('#tutorial-prev-btn')?.addEventListener('click', () => {
      if (this.currentStep > 0) {
        this.currentStep--;
        this.renderStep(true);
      }
    });

    root.querySelector('#tutorial-next-btn')?.addEventListener('click', () => {
      const steps = this.getActiveSteps();
      if (this.currentStep < steps.length - 1) {
        this.currentStep++;
        this.renderStep(true);
      } else {
        if (checkbox?.checked) {
          this.setDontShowAgain(true);
        }
        this.close();
      }
    });

    root.querySelector('#tutorial-skip-btn')?.addEventListener('click', () => {
      if (checkbox?.checked) {
        this.setDontShowAgain(true);
      }
      this.close();
    });

    checkbox?.addEventListener('change', (e) => {
      this.setDontShowAgain((e.target as HTMLInputElement).checked);
    });

    root.querySelector('#tutorial-demo-btn')?.addEventListener('click', () => {
      const steps = this.getActiveSteps();
      const step = steps[this.currentStep];
      if (!step?.demoAction) return;

      if (step.demoAction === 'demo-turn') {
        this.options.onDemoTurn?.();
      } else if (step.demoAction === 'scramble') {
        document.getElementById('btn-scramble')?.click();
      } else if (step.demoAction === 'open-tools') {
        document.getElementById('btn-tools-menu')?.click();
        setTimeout(() => this.positionSpotlightAndCard(), 60);
      }
    });

    // Keyboard navigation
    window.addEventListener('keydown', (e) => {
      if (!this.isOpenState) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;

      const steps = this.getActiveSteps();
      if (e.key === 'Escape') {
        this.close();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        if (this.currentStep < steps.length - 1) {
          this.currentStep++;
          this.renderStep(true);
        } else {
          this.close();
        }
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        if (this.currentStep > 0) {
          this.currentStep--;
          this.renderStep(true);
        }
      }
    });

    window.addEventListener('resize', this.boundReposition, { passive: true });
    window.addEventListener('scroll', this.boundReposition, { passive: true, capture: true });
  }

  private renderStep(animate: boolean = false): void {
    if (!this.rootEl) return;
    const steps = this.getActiveSteps();
    if (this.currentStep >= steps.length) {
      this.currentStep = steps.length - 1;
    }
    const step = steps[this.currentStep];
    const bodyEl = this.rootEl.querySelector<HTMLElement>('#tutorial-step-body');

    if (animate && bodyEl) {
      if (this.isTransitioning) return;
      this.isTransitioning = true;
      bodyEl.classList.add('is-fading-out');

      setTimeout(() => {
        this.updateStepDOM(steps, step);
        bodyEl.classList.remove('is-fading-out');
        bodyEl.classList.add('is-entering');

        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            bodyEl.classList.remove('is-entering');
            this.isTransitioning = false;
          });
        });
      }, 130);
    } else {
      this.updateStepDOM(steps, step);
    }
  }

  private updateStepDOM(steps: TutorialStep[], step: TutorialStep): void {
    if (!this.rootEl) return;

    const badge = this.rootEl.querySelector<HTMLElement>('#tutorial-badge');
    const title = this.rootEl.querySelector<HTMLElement>('#tutorial-title');
    const desc = this.rootEl.querySelector<HTMLElement>('#tutorial-desc');
    const hint = this.rootEl.querySelector<HTMLElement>('#tutorial-action-hint');
    const demoBtn = this.rootEl.querySelector<HTMLButtonElement>('#tutorial-demo-btn');
    const progressFill = this.rootEl.querySelector<HTMLElement>('#tutorial-progress-fill');
    const prevBtn = this.rootEl.querySelector<HTMLButtonElement>('#tutorial-prev-btn');
    const nextBtn = this.rootEl.querySelector<HTMLButtonElement>('#tutorial-next-btn');
    const dots = this.rootEl.querySelector<HTMLElement>('#tutorial-dots');

    if (badge) badge.textContent = step.badge;
    if (title) title.textContent = step.title;
    if (desc) desc.textContent = step.description;
    if (hint) hint.textContent = step.actionHint;

    if (demoBtn) {
      if (step.demoButtonLabel && step.demoAction) {
        demoBtn.textContent = step.demoButtonLabel;
        demoBtn.style.display = 'inline-flex';
      } else {
        demoBtn.style.display = 'none';
      }
    }

    if (progressFill) {
      const pct = ((this.currentStep + 1) / steps.length) * 100;
      progressFill.style.width = `${pct}%`;
    }

    if (prevBtn) {
      prevBtn.style.visibility = this.currentStep === 0 ? 'hidden' : 'visible';
    }

    if (nextBtn) {
      nextBtn.textContent = this.currentStep === steps.length - 1 ? 'Start Solving' : 'Next';
    }

    if (dots) {
      dots.innerHTML = '';
      steps.forEach((_, idx) => {
        const dot = document.createElement('button');
        dot.type = 'button';
        dot.className = `tutorial-dot ${idx === this.currentStep ? 'is-active' : ''}`;
        dot.setAttribute('aria-label', `Go to step ${idx + 1}`);
        dot.addEventListener('click', () => {
          if (this.currentStep !== idx) {
            this.currentStep = idx;
            this.renderStep(true);
          }
        });
        dots.appendChild(dot);
      });
    }

    this.positionSpotlightAndCard();
  }

  private computeSpotlightRect(step: TutorialStep): SpotlightRect | null {
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    if (step.centerStageFocus) {
      const el = step.targetSelector ? document.querySelector<HTMLElement>(step.targetSelector) : null;
      const base = el ? el.getBoundingClientRect() : { left: 0, top: 60, width: vw, height: vh - 60 };
      const size = this.isMobileView()
        ? Math.min(vw * 0.76, vh * 0.38, 290)
        : Math.min(base.width * 0.42, base.height * 0.56, 380);
      const cx = base.left + base.width / 2;
      const cy = base.top + base.height / 2 + (this.isMobileView() ? -24 : 8);
      return {
        left: Math.max(12, cx - size / 2),
        top: Math.max(64, cy - size / 2),
        width: size,
        height: size,
      };
    }

    if (!step.targetSelector) return null;
    const el = document.querySelector<HTMLElement>(step.targetSelector);
    if (!el) return null;

    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) return null;

    const pad = 8;
    const left = Math.max(6, r.left - pad);
    const top = Math.max(6, r.top - pad);
    const right = Math.min(vw - 6, r.right + pad);
    const bottom = Math.min(vh - 6, r.bottom + pad);

    return {
      left,
      top,
      width: Math.max(24, right - left),
      height: Math.max(24, bottom - top),
    };
  }

  private positionSpotlightAndCard(): void {
    if (!this.spotlightEl || !this.cardEl) return;
    const steps = this.getActiveSteps();
    const step = steps[this.currentStep];
    if (!step) return;

    const rect = this.computeSpotlightRect(step);
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    if (rect) {
      this.spotlightEl.style.opacity = '1';
      this.spotlightEl.style.top = `${rect.top}px`;
      this.spotlightEl.style.left = `${rect.left}px`;
      this.spotlightEl.style.width = `${rect.width}px`;
      this.spotlightEl.style.height = `${rect.height}px`;
    } else {
      this.spotlightEl.style.opacity = '0';
    }

    // Measure coachmark card
    const cardRect = this.cardEl.getBoundingClientRect();
    const cardW = cardRect.width || Math.min(360, vw - 24);
    const cardH = cardRect.height || 240;
    const gap = 18;
    const margin = 14;

    if (!rect) {
      // Fallback: bottom-right corner
      this.cardEl.style.left = `${Math.max(margin, vw - cardW - margin)}px`;
      this.cardEl.style.top = `${Math.max(margin, vh - cardH - margin)}px`;
      return;
    }

    // Mobile: dock cleanly at top or bottom away from spotlight
    if (this.isMobileView()) {
      const left = Math.max(margin, (vw - cardW) / 2);
      const spaceBelow = vh - (rect.top + rect.height) - margin;
      const spaceAbove = rect.top - margin;

      let top: number;
      if (step.preferredSide === 'top' && spaceAbove >= cardH + gap) {
        top = rect.top - cardH - gap;
      } else if (spaceBelow >= cardH + gap) {
        top = rect.top + rect.height + gap;
      } else if (spaceAbove >= cardH + gap) {
        top = rect.top - cardH - gap;
      } else {
        top = Math.max(margin, vh - cardH - margin);
      }

      this.cardEl.style.left = `${left}px`;
      this.cardEl.style.top = `${Math.max(margin, Math.min(vh - cardH - margin, top))}px`;
      return;
    }

    // Desktop: try preferred side first, then fallback order so card never covers the target
    const candidates: Array<'right' | 'left' | 'bottom' | 'top'> = [
      step.preferredSide ?? 'right',
      'right',
      'left',
      'bottom',
      'top',
    ];

    let placed = false;
    let finalLeft = margin;
    let finalTop = margin;

    for (const side of candidates) {
      if (side === 'right' && vw - (rect.left + rect.width) >= cardW + gap + margin) {
        finalLeft = rect.left + rect.width + gap;
        finalTop = rect.top + rect.height / 2 - cardH / 2;
        placed = true;
        break;
      }
      if (side === 'left' && rect.left >= cardW + gap + margin) {
        finalLeft = rect.left - cardW - gap;
        finalTop = rect.top + rect.height / 2 - cardH / 2;
        placed = true;
        break;
      }
      if (side === 'bottom' && vh - (rect.top + rect.height) >= cardH + gap + margin) {
        finalLeft = rect.left + rect.width / 2 - cardW / 2;
        finalTop = rect.top + rect.height + gap;
        placed = true;
        break;
      }
      if (side === 'top' && rect.top >= cardH + gap + margin) {
        finalLeft = rect.left + rect.width / 2 - cardW / 2;
        finalTop = rect.top - cardH - gap;
        placed = true;
        break;
      }
    }

    if (!placed) {
      finalLeft = vw - cardW - margin;
      finalTop = vh - cardH - margin;
    }

    finalLeft = Math.max(margin, Math.min(vw - cardW - margin, finalLeft));
    finalTop = Math.max(margin, Math.min(vh - cardH - margin, finalTop));

    this.cardEl.style.left = `${finalLeft}px`;
    this.cardEl.style.top = `${finalTop}px`;
  }
}
