import { ADVANCED_SPEEDCUBING_DATA, SpeedcubeAlgorithmItem } from '../content/guideData';
import { invertAlgorithm, parseAlgorithm } from '../cube/notation';
import { TrainerPuzzleType } from './controls';
import { attachModalFocusTrap } from './toolsPopover';

export interface DrillCaseSelection {
  puzzle: TrainerPuzzleType;
  item: SpeedcubeAlgorithmItem;
  setupMoves: string[];
  solutionMoves: string[];
}

export const EXTRA_DRILL_CASES: Partial<Record<TrainerPuzzleType, SpeedcubeAlgorithmItem[]>> = {
  '4x4': [
    {
      id: '4x4-pll-adj-swap',
      name: '4x4 Adjacent Corner-Edge Parity',
      category: 'PLL Parity',
      notation: '2R2 U2 2R2 Uw2 2R2 2U2',
      description: 'Swaps two opposite dedge pairs on the last layer without disturbing solved F2L.',
      recognition: 'Two adjacent edges look solved while the remaining two edges are swapped.',
    },
    {
      id: '4x4-oll-pure-flip',
      name: '4x4 Single Dedge Flip (Lucas Parity)',
      category: 'OLL Parity',
      notation: "Rw U2 x Rw U2 Rw U2 Rw' U2 Lw U2 Rw' U2 Rw U2 Rw' U2 Rw'",
      description: 'Pure single dedge orientation flip for 4x4 last layer.',
      recognition: 'Odd number of oriented yellow edges (1 or 3) on the top cross.',
    },
  ],
  pyraminx: [
    {
      id: 'pyra-l4e-cw',
      name: 'L4E 3-Edge Cycle CW',
      category: 'L4E',
      notation: "R U R' U R U R'",
      description: 'Cycles three top-layer edges clockwise while keeping the V solved.',
      recognition: 'Bottom V is complete; 3 remaining edges need a clockwise cycle.',
    },
    {
      id: 'pyra-l4e-flip',
      name: 'L4E Double Edge Flip',
      category: 'L4E',
      notation: "R' L R L' U L' U' L",
      description: 'Flips two top-front edges in place using Sledge + Left insert.',
      recognition: 'Two top edges are in their home slots but flipped backwards.',
    },
  ],
};

/**
 * Expands and inverts an algorithm string into setup moves (to scramble into the case)
 * and forward solution moves.
 */
export function buildDrillMoves(
  puzzle: TrainerPuzzleType,
  notation: string
): { setupMoves: string[]; solutionMoves: string[] } {
  const cleaned = notation.replace(/\+/g, ' ');
  if (puzzle === 'pyraminx') {
    const tokens = cleaned.split(/[\s()]+/).filter(Boolean);
    const inv = tokens
      .slice()
      .reverse()
      .map((t) => (t.endsWith("'") ? t.slice(0, -1) : t.endsWith('2') ? t : `${t}'`));
    return { setupMoves: inv, solutionMoves: tokens };
  }

  // Normalize any 2Uw2 tokens safely to Uw2 so 4x4 parity algorithms expand cleanly
  const normalizedInput = cleaned.replace(/\b2Uw2\b/g, 'Uw2');
  const solutionMoves = parseAlgorithm(normalizedInput);
  const invertedStr = invertAlgorithm(normalizedInput);
  const setupMoves = parseAlgorithm(invertedStr);
  return { setupMoves, solutionMoves };
}

export class DrillModal {
  private modalEl: HTMLElement | null = null;
  private previouslyFocusedEl: HTMLElement | null = null;
  private detachFocusTrap: (() => void) | null = null;
  private activePuzzle: TrainerPuzzleType = '3x3';
  private onSelectCase: (selection: DrillCaseSelection) => void;

  constructor(onSelectCase: (selection: DrillCaseSelection) => void) {
    this.onSelectCase = onSelectCase;
    if (typeof document !== 'undefined') {
      this.createModal();
    }
  }

  public open(puzzle?: TrainerPuzzleType): void {
    if (puzzle) this.activePuzzle = puzzle;
    if (!this.modalEl) return;
    this.previouslyFocusedEl = document.activeElement as HTMLElement | null;
    this.renderBody();
    this.modalEl.classList.add('is-open');
    this.modalEl.setAttribute('aria-hidden', 'false');
    this.detachFocusTrap?.();
    this.detachFocusTrap = attachModalFocusTrap(this.modalEl);
    this.modalEl.querySelector<HTMLButtonElement>('.modal-close')?.focus();
  }

  public close(): void {
    if (!this.modalEl) return;
    this.detachFocusTrap?.();
    this.detachFocusTrap = null;
    this.modalEl.classList.remove('is-open');
    this.modalEl.setAttribute('aria-hidden', 'true');
    this.previouslyFocusedEl?.focus();
    this.previouslyFocusedEl = null;
  }

  public isOpen(): boolean {
    return Boolean(this.modalEl?.classList.contains('is-open'));
  }

  private createModal(): void {
    const modal = document.createElement('div');
    modal.className = 'modal-backdrop';
    modal.setAttribute('aria-hidden', 'true');
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-labelledby', 'drill-modal-title');
    modal.innerHTML = `
      <div class="modal-card modal-card-wide">
        <div class="modal-header">
          <div class="modal-header-left">
            <h2 id="drill-modal-title" class="modal-title">OLL / PLL / Parity Algorithm Drills</h2>
            <span class="modal-badge">Auto-Setup</span>
          </div>
          <button class="modal-close" aria-label="Close drill picker">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <line x1="18" y1="6" x2="6" y2="18"></line>
              <line x1="6" y1="6" x2="18" y2="18"></line>
            </svg>
          </button>
        </div>
        <div class="modal-body" id="drill-modal-body"></div>
        <div class="modal-footer">
          <button type="button" id="btn-close-drill" class="btn btn-secondary">Close</button>
        </div>
      </div>
    `;
    document.body.appendChild(modal);
    this.modalEl = modal;

    modal.querySelector('.modal-close')?.addEventListener('click', () => this.close());
    modal.querySelector('#btn-close-drill')?.addEventListener('click', () => this.close());
    modal.addEventListener('click', (e) => {
      if (e.target === modal) this.close();
    });
  }

  private renderBody(): void {
    const body = this.modalEl?.querySelector<HTMLElement>('#drill-modal-body');
    if (!body) return;

    const puzzles: TrainerPuzzleType[] = ['3x3', '2x2', '4x4', 'pyraminx'];
    const section = ADVANCED_SPEEDCUBING_DATA[this.activePuzzle];
    const existingIds = new Set(section.algorithms.map((a) => a.id));
    const combinedAlgorithms = [
      ...section.algorithms,
      ...(EXTRA_DRILL_CASES[this.activePuzzle] ?? []).filter((a) => !existingIds.has(a.id)),
    ];

    body.innerHTML = `
      <p class="modal-intro">
        Select an algorithm below. EiCube applies the exact inverse setup automatically so you can drill recognition and timed execution straight from your next move.
      </p>
      <div class="stats-filter-row" role="tablist" aria-label="Choose drill puzzle">
        ${puzzles
          .map(
            (p) =>
              `<button type="button" class="btn btn-sm ${
                p === this.activePuzzle ? 'btn-primary' : 'btn-secondary'
              }" data-drill-puzzle="${p}">${p === 'pyraminx' ? 'Pyraminx' : p}</button>`
          )
          .join('')}
      </div>

      <div class="drill-cases-grid">
        ${combinedAlgorithms
          .map(
            (alg) => `
          <div class="drill-case-card">
            <div class="drill-case-top">
              <span class="speedcube-category-chip">${alg.category}</span>
              <strong>${alg.name}</strong>
            </div>
            <p class="drill-case-rec">${alg.recognition || alg.description}</p>
            <div class="drill-case-footer">
              <code class="drill-case-alg">${alg.notation}</code>
              <button type="button" class="btn btn-sm btn-primary" data-drill-start="${alg.id}">Start Drill</button>
            </div>
          </div>
        `
          )
          .join('')}
      </div>
    `;

    body.querySelectorAll<HTMLButtonElement>('[data-drill-puzzle]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const p = btn.dataset.drillPuzzle as TrainerPuzzleType;
        if (p) {
          this.activePuzzle = p;
          this.renderBody();
        }
      });
    });

    body.querySelectorAll<HTMLButtonElement>('[data-drill-start]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const algId = btn.dataset.drillStart;
        const item = combinedAlgorithms.find((a) => a.id === algId);
        if (!item) return;
        const { setupMoves, solutionMoves } = buildDrillMoves(this.activePuzzle, item.notation);
        this.close();
        this.onSelectCase({
          puzzle: this.activePuzzle,
          item,
          setupMoves,
          solutionMoves,
        });
      });
    });
  }
}
