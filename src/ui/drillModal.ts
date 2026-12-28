import { ADVANCED_SPEEDCUBING_DATA, SpeedcubeAlgorithmItem } from '../content/guideData';
import { invertAlgorithm, parseAlgorithm } from '../cube/notation';
import { TrainerPuzzleType } from './controls';
import { attachModalFocusTrap } from './toolsPopover';
import {
  DrillMasteryMap,
  getCaseProgress,
  loadDrillMastery,
  MasteryStatus,
  pickWeakestCaseId,
  setCaseMasteryStatus,
  setCustomCaseNotation,
} from './drillMastery';
import { formatSolveTime } from './sessionStats';
import { parseCustomScramble } from '../cube/scramble';
import { CORE_F2L_CASES, CrossChallenge, generateCrossChallenge } from '../cube/crossTrainer';
import { toast } from './toast';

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
  private activeMasteryFilter: 'all' | MasteryStatus = 'all';
  private crossDifficulty: number = 5;
  private masteryMap: DrillMasteryMap = loadDrillMastery();
  private editingCaseId: string | null = null;
  private onSelectCase: (selection: DrillCaseSelection) => void;
  private onStartCross?: (challenge: CrossChallenge) => void;

  constructor(
    onSelectCase: (selection: DrillCaseSelection) => void,
    onStartCross?: (challenge: CrossChallenge) => void
  ) {
    this.onSelectCase = onSelectCase;
    this.onStartCross = onStartCross;
    if (typeof document !== 'undefined') {
      this.createModal();
    }
  }

  public open(puzzle?: TrainerPuzzleType): void {
    if (puzzle) this.activePuzzle = puzzle;
    this.masteryMap = loadDrillMastery();
    this.editingCaseId = null;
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
      ...(this.activePuzzle === '3x3' ? CORE_F2L_CASES : []).filter((a) => !existingIds.has(a.id)),
      ...(EXTRA_DRILL_CASES[this.activePuzzle] ?? []).filter((a) => !existingIds.has(a.id)),
    ];

    const filteredAlgorithms =
      this.activeMasteryFilter === 'all'
        ? combinedAlgorithms
        : combinedAlgorithms.filter(
            (a) => getCaseProgress(this.masteryMap, a.id).status === this.activeMasteryFilter
          );

    const masteredCount = combinedAlgorithms.filter(
      (a) => getCaseProgress(this.masteryMap, a.id).status === 'mastered'
    ).length;

    const nextStatusMap: Record<MasteryStatus, MasteryStatus> = {
      unlearned: 'learning',
      learning: 'mastered',
      mastered: 'unlearned',
    };

    body.innerHTML = `
      <p class="modal-intro">
        Select an algorithm or launch the <strong>Smart Weakest-First Queue</strong>. EiCube sets up the exact inverse automatically and tracks your per-case mastery (${masteredCount}/${combinedAlgorithms.length} mastered).
      </p>
      <div class="drill-toolbar-row">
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
        <button type="button" class="btn btn-sm btn-primary" id="btn-drill-smart-queue">Focus Weakest Case</button>
      </div>

      <div class="drill-mastery-filters" role="group" aria-label="Filter by mastery">
        ${(['all', 'unlearned', 'learning', 'mastered'] as const)
          .map(
            (st) =>
              `<button type="button" class="btn btn-xs ${
                this.activeMasteryFilter === st ? 'btn-primary' : 'btn-secondary'
              }" data-drill-filter="${st}">${st === 'all' ? 'All Cases' : st[0].toUpperCase() + st.slice(1)}</button>`
          )
          .join('')}
      </div>

      ${
        this.activePuzzle === '3x3'
          ? `<div class="cross-trainer-card" role="region" aria-label="White Cross Lookahead Trainer">
              <div class="cross-trainer-info">
                <strong>White Cross Trainer (1–8 Moves)</strong>
                <span>Practice solving the 4 white cross edges within the optimal move target.</span>
              </div>
              <div class="cross-trainer-controls">
                <label class="cross-diff-label" for="drill-cross-diff">Target: <strong id="drill-cross-diff-val">${this.crossDifficulty}</strong> moves</label>
                <input type="range" id="drill-cross-diff" min="1" max="8" step="1" value="${this.crossDifficulty}" aria-label="Cross move target" />
                <button type="button" class="btn btn-sm btn-primary" id="btn-start-cross-trainer">Start Cross</button>
              </div>
            </div>`
          : ''
      }

      <div class="drill-cases-grid">
        ${
          filteredAlgorithms.length === 0
            ? `<div class="stats-empty-box">No ${this.activeMasteryFilter} cases for ${this.activePuzzle} yet.</div>`
            : filteredAlgorithms
                .map((alg) => {
                  const prog = getCaseProgress(this.masteryMap, alg.id);
                  const activeAlg = prog.customNotation || alg.notation;
                  const isEditing = this.editingCaseId === alg.id;
                  const statsBadge =
                    prog.attempts > 0 && prog.avgMs !== null
                      ? `<span class="drill-case-meta">${prog.attempts} reps · avg ${formatSolveTime(prog.avgMs)}</span>`
                      : '';
                  return `
          <div class="drill-case-card">
            <div class="drill-case-top">
              <span class="speedcube-category-chip">${alg.category}</span>
              <strong>${alg.name}</strong>
              <button type="button" class="drill-mastery-pill is-${prog.status}" data-drill-cycle-status="${alg.id}" title="Click to cycle mastery status">${prog.status}</button>
            </div>
            <p class="drill-case-rec">${alg.recognition || alg.description}</p>
            ${statsBadge}
            ${
              isEditing
                ? `<div class="drill-custom-alg-row">
                    <input type="text" class="tools-scramble-input" data-custom-alg-input="${alg.id}" value="${activeAlg}" aria-label="Custom algorithm for ${alg.name}" />
                    <button type="button" class="btn btn-xs btn-primary" data-custom-alg-save="${alg.id}">Save</button>
                    <button type="button" class="btn btn-xs btn-secondary" data-custom-alg-reset="${alg.id}">Reset</button>
                  </div>`
                : `<div class="drill-case-footer">
                    <code class="drill-case-alg" title="${prog.customNotation ? 'Custom algorithm' : 'Default algorithm'}">${activeAlg}${prog.customNotation ? ' ★' : ''}</code>
                    <div class="drill-case-actions">
                      <button type="button" class="btn btn-xs btn-secondary" data-drill-edit="${alg.id}">Edit Alg</button>
                      <button type="button" class="btn btn-sm btn-primary" data-drill-start="${alg.id}">Start Drill</button>
                    </div>
                  </div>`
            }
          </div>
        `;
                })
                .join('')
        }
      </div>
    `;

    const launchCase = (item: SpeedcubeAlgorithmItem) => {
      const prog = getCaseProgress(this.masteryMap, item.id);
      const effectiveNotation = prog.customNotation || item.notation;
      const effectiveItem = { ...item, notation: effectiveNotation };
      const { setupMoves, solutionMoves } = buildDrillMoves(this.activePuzzle, effectiveNotation);
      this.close();
      this.onSelectCase({
        puzzle: this.activePuzzle,
        item: effectiveItem,
        setupMoves,
        solutionMoves,
      });
    };

    body.querySelector('#btn-drill-smart-queue')?.addEventListener('click', () => {
      const targetId = pickWeakestCaseId(
        combinedAlgorithms.map((a) => a.id),
        this.masteryMap
      );
      const found = combinedAlgorithms.find((a) => a.id === targetId);
      if (found) {
        toast.show(`Smart Queue selected: ${found.name}`);
        launchCase(found);
      }
    });

    const crossSlider = body.querySelector<HTMLInputElement>('#drill-cross-diff');
    const crossVal = body.querySelector<HTMLElement>('#drill-cross-diff-val');
    crossSlider?.addEventListener('input', () => {
      this.crossDifficulty = Number(crossSlider.value) || 5;
      if (crossVal) crossVal.textContent = String(this.crossDifficulty);
    });

    body.querySelector('#btn-start-cross-trainer')?.addEventListener('click', () => {
      const challenge = generateCrossChallenge(this.crossDifficulty);
      this.close();
      this.onStartCross?.(challenge);
    });

    body.querySelectorAll<HTMLButtonElement>('[data-drill-puzzle]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const p = btn.dataset.drillPuzzle as TrainerPuzzleType;
        if (p) {
          this.activePuzzle = p;
          this.editingCaseId = null;
          this.renderBody();
        }
      });
    });

    body.querySelectorAll<HTMLButtonElement>('[data-drill-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const f = btn.dataset.drillFilter as 'all' | MasteryStatus;
        if (f) {
          this.activeMasteryFilter = f;
          this.renderBody();
        }
      });
    });

    body.querySelectorAll<HTMLButtonElement>('[data-drill-cycle-status]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.drillCycleStatus;
        if (!id) return;
        const curr = getCaseProgress(this.masteryMap, id).status;
        this.masteryMap = setCaseMasteryStatus(this.masteryMap, id, nextStatusMap[curr]);
        this.renderBody();
      });
    });

    body.querySelectorAll<HTMLButtonElement>('[data-drill-edit]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.editingCaseId = btn.dataset.drillEdit || null;
        this.renderBody();
      });
    });

    body.querySelectorAll<HTMLButtonElement>('[data-custom-alg-save]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.customAlgSave;
        if (!id) return;
        const input = body.querySelector<HTMLInputElement>(`[data-custom-alg-input="${id}"]`);
        const raw = input?.value.trim() || '';
        const parsed = parseCustomScramble(raw, this.activePuzzle);
        if (!parsed.valid) {
          toast.show(parsed.error || 'Invalid move notation.');
          return;
        }
        this.masteryMap = setCustomCaseNotation(this.masteryMap, id, parsed.normalized);
        this.editingCaseId = null;
        toast.show('Saved custom preferred algorithm!');
        this.renderBody();
      });
    });

    body.querySelectorAll<HTMLButtonElement>('[data-custom-alg-reset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.customAlgReset;
        if (!id) return;
        this.masteryMap = setCustomCaseNotation(this.masteryMap, id, undefined);
        this.editingCaseId = null;
        toast.show('Restored default algorithm.');
        this.renderBody();
      });
    });

    body.querySelectorAll<HTMLButtonElement>('[data-drill-start]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const algId = btn.dataset.drillStart;
        const item = combinedAlgorithms.find((a) => a.id === algId);
        if (item) launchCase(item);
      });
    });
  }
}
