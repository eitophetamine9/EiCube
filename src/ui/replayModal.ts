import {
  analyzeCfopSolve,
  buildReplayShareUrl,
  formatReconstructionText,
  SolveAnalysis,
} from '../cube/reconstruction';
import type { SolveMoveLog, SolveRecord } from './sessionStats';
import { formatSolveTime } from './sessionStats';
import { toast } from './toast';

export interface ReplayCallbacks {
  onApplyScrambleInstant: (puzzle: string, scramble: string) => void;
  onStepForward: (puzzle: string, move: string, speedMs: number) => void;
  onStepBackward: (puzzle: string, move: string, speedMs: number) => void;
  onSeekToIndex: (puzzle: string, scramble: string, moves: string[], targetIndex: number) => void;
  onClose?: () => void;
}

export class ReplayController {
  private hudEl: HTMLElement | null = null;
  private record: SolveRecord | null = null;
  private moves: SolveMoveLog[] = [];
  private analysis: SolveAnalysis | null = null;
  private cursor: number = 0;
  private isPlaying: boolean = false;
  private speedMultiplier: 0.5 | 1 | 2 = 1;
  private playTimer: number | null = null;
  private callbacks: ReplayCallbacks;

  constructor(callbacks: ReplayCallbacks) {
    this.callbacks = callbacks;
    if (typeof document !== 'undefined') {
      this.createHud();
    }
  }

  public isOpen(): boolean {
    return Boolean(this.hudEl?.classList.contains('is-open'));
  }

  public open(record: SolveRecord): void {
    if (!this.hudEl) return;
    this.stopPlayback();
    this.record = record;
    this.moves = record.moveLog ?? [];
    this.cursor = 0;
    this.analysis =
      record.puzzle === '3x3'
        ? analyzeCfopSolve(record.scramble, this.moves, record.rawMs)
        : {
            totalMoves: this.moves.length,
            totalMs: record.rawMs,
            tps:
              record.rawMs > 0
                ? Math.round((this.moves.length / (record.rawMs / 1000)) * 100) / 100
                : 0,
            splits: [],
          };

    this.callbacks.onApplyScrambleInstant(record.puzzle, record.scramble || '');
    this.hudEl.classList.add('is-open');
    this.hudEl.setAttribute('aria-hidden', 'false');
    this.renderHud();
  }

  public close(): void {
    this.stopPlayback();
    if (!this.hudEl) return;
    this.hudEl.classList.remove('is-open');
    this.hudEl.setAttribute('aria-hidden', 'true');
    this.callbacks.onClose?.();
  }

  private getStepMs(): number {
    if (this.speedMultiplier === 0.5) return 380;
    if (this.speedMultiplier === 2) return 110;
    return 200;
  }

  private stopPlayback(): void {
    this.isPlaying = false;
    if (this.playTimer !== null) {
      clearTimeout(this.playTimer);
      this.playTimer = null;
    }
  }

  private scheduleNextPlayStep(): void {
    if (!this.isPlaying || !this.record) return;
    if (this.cursor >= this.moves.length) {
      this.stopPlayback();
      this.renderHud();
      return;
    }
    const move = this.moves[this.cursor].move;
    const stepMs = this.getStepMs();
    this.cursor += 1;
    this.callbacks.onStepForward(this.record.puzzle, move, stepMs);
    this.renderHud();

    if (this.cursor < this.moves.length) {
      this.playTimer = window.setTimeout(() => this.scheduleNextPlayStep(), stepMs + 45);
    } else {
      this.stopPlayback();
      this.renderHud();
    }
  }

  private togglePlay(): void {
    if (!this.record || this.moves.length === 0) return;
    if (this.isPlaying) {
      this.stopPlayback();
      this.renderHud();
      return;
    }
    if (this.cursor >= this.moves.length) {
      this.cursor = 0;
      this.callbacks.onApplyScrambleInstant(this.record.puzzle, this.record.scramble || '');
    }
    this.isPlaying = true;
    this.renderHud();
    this.scheduleNextPlayStep();
  }

  private stepForward(): void {
    if (!this.record || this.cursor >= this.moves.length) return;
    this.stopPlayback();
    const move = this.moves[this.cursor].move;
    this.cursor += 1;
    this.callbacks.onStepForward(this.record.puzzle, move, this.getStepMs());
    this.renderHud();
  }

  private stepBackward(): void {
    if (!this.record || this.cursor <= 0) return;
    this.stopPlayback();
    this.cursor -= 1;
    const move = this.moves[this.cursor].move;
    this.callbacks.onStepBackward(this.record.puzzle, move, this.getStepMs());
    this.renderHud();
  }

  private seekTo(index: number): void {
    if (!this.record) return;
    this.stopPlayback();
    const clamped = Math.max(0, Math.min(this.moves.length, index));
    this.cursor = clamped;
    this.callbacks.onSeekToIndex(
      this.record.puzzle,
      this.record.scramble || '',
      this.moves.map((m) => m.move),
      clamped
    );
    this.renderHud();
  }

  private createHud(): void {
    const hud = document.createElement('section');
    hud.className = 'replay-theater-hud';
    hud.setAttribute('aria-hidden', 'true');
    hud.setAttribute('aria-label', '3D Solve Replay Controls');
    document.body.appendChild(hud);
    this.hudEl = hud;

    window.addEventListener('keydown', (e) => {
      if (!this.isOpen()) return;
      if (e.key === 'Escape') {
        this.close();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        this.stepForward();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        this.stepBackward();
      }
    });
  }

  private renderHud(): void {
    if (!this.hudEl || !this.record) return;
    const rec = this.record;
    const total = this.moves.length;
    const tps = this.analysis?.tps ?? 0;

    const splitsHtml =
      this.analysis && this.analysis.splits.length > 0
        ? `<div class="replay-splits-bar">
            ${this.analysis.splits
              .map(
                (s) =>
                  `<span class="replay-split-pill"><strong>${s.phase}</strong> ${s.moves}m · ${(s.durationMs / 1000).toFixed(2)}s</span>`
              )
              .join('')}
          </div>`
        : '';

    const movesStripHtml =
      total > 0
        ? `<div class="replay-moves-strip" id="replay-moves-strip">
            ${this.moves
              .map(
                (m, idx) =>
                  `<button type="button" class="replay-move-chip ${idx === this.cursor - 1 ? 'is-current' : idx < this.cursor ? 'is-done' : ''}" data-replay-seek="${idx + 1}">${m.move}</button>`
              )
              .join('')}
          </div>`
        : `<div class="replay-empty-note">This solve was saved without a move timeline. Scramble and solve to capture full 3D replays.</div>`;

    this.hudEl.innerHTML = `
      <div class="replay-hud-header">
        <div class="replay-hud-meta">
          <span class="replay-badge">3D Replay · ${rec.puzzle.toUpperCase()}</span>
          <strong>${formatSolveTime(rec.penalty === 'DNF' ? null : rec.penalty === '+2' ? rec.rawMs + 2000 : rec.rawMs)}</strong>
          <span class="replay-kpi-inline">${total} moves · ${tps.toFixed(1)} TPS</span>
        </div>
        <div class="replay-hud-top-actions">
          <button type="button" class="btn btn-xs btn-secondary" id="btn-replay-copy-text">Copy Recon</button>
          <button type="button" class="btn btn-xs btn-secondary" id="btn-replay-copy-url">Share Link</button>
          <button type="button" class="btn btn-xs btn-secondary" id="btn-replay-close" aria-label="Close Replay">Close</button>
        </div>
      </div>

      ${splitsHtml}
      ${movesStripHtml}

      <div class="replay-controls-row">
        <div class="replay-transport">
          <button type="button" class="btn btn-xs btn-secondary" id="btn-replay-start" title="Reset to Scramble" ${this.cursor === 0 ? 'disabled' : ''}>|&lt;</button>
          <button type="button" class="btn btn-xs btn-secondary" id="btn-replay-prev" title="Step Back" ${this.cursor === 0 ? 'disabled' : ''}>&lt;</button>
          <button type="button" class="btn btn-xs btn-primary" id="btn-replay-play" ${total === 0 ? 'disabled' : ''}>${this.isPlaying ? 'Pause' : 'Play'}</button>
          <button type="button" class="btn btn-xs btn-secondary" id="btn-replay-next" title="Step Forward" ${this.cursor >= total ? 'disabled' : ''}>&gt;</button>
          <button type="button" class="btn btn-xs btn-secondary" id="btn-replay-end" title="Jump to End" ${this.cursor >= total ? 'disabled' : ''}>&gt;|</button>
        </div>

        <div class="replay-scrubber-wrap">
          <input type="range" id="replay-scrubber" min="0" max="${total}" value="${this.cursor}" ${total === 0 ? 'disabled' : ''} aria-label="Replay move timeline" />
          <span class="replay-cursor-readout">${this.cursor} / ${total}</span>
        </div>

        <div class="replay-speed-group" role="group" aria-label="Playback Speed">
          ${([0.5, 1, 2] as const)
            .map(
              (spd) =>
                `<button type="button" class="btn btn-xs ${this.speedMultiplier === spd ? 'btn-primary' : 'btn-secondary'}" data-replay-speed="${spd}">${spd}x</button>`
            )
            .join('')}
        </div>
      </div>
    `;

    this.hudEl.querySelector('#btn-replay-close')?.addEventListener('click', () => this.close());
    this.hudEl.querySelector('#btn-replay-start')?.addEventListener('click', () => this.seekTo(0));
    this.hudEl.querySelector('#btn-replay-prev')?.addEventListener('click', () => this.stepBackward());
    this.hudEl.querySelector('#btn-replay-play')?.addEventListener('click', () => this.togglePlay());
    this.hudEl.querySelector('#btn-replay-next')?.addEventListener('click', () => this.stepForward());
    this.hudEl.querySelector('#btn-replay-end')?.addEventListener('click', () => this.seekTo(total));

    this.hudEl.querySelector<HTMLInputElement>('#replay-scrubber')?.addEventListener('input', (e) => {
      this.seekTo(Number((e.target as HTMLInputElement).value));
    });

    this.hudEl.querySelectorAll<HTMLButtonElement>('[data-replay-speed]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const val = Number(btn.dataset.replaySpeed) as 0.5 | 1 | 2;
        if (val === 0.5 || val === 1 || val === 2) {
          this.speedMultiplier = val;
          this.renderHud();
        }
      });
    });

    this.hudEl.querySelectorAll<HTMLButtonElement>('[data-replay-seek]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.replaySeek);
        if (!Number.isNaN(idx)) this.seekTo(idx);
      });
    });

    this.hudEl.querySelector('#btn-replay-copy-text')?.addEventListener('click', async () => {
      const text = formatReconstructionText({
        puzzle: rec.puzzle,
        scramble: rec.scramble,
        moveLog: this.moves,
        rawMs: rec.rawMs,
        penalty: rec.penalty,
        analysis: this.analysis ?? undefined,
      });
      try {
        await navigator.clipboard.writeText(text);
        toast.show('Reconstruction copied to clipboard!');
      } catch {
        toast.show('Copy failed in this browser context.');
      }
    });

    this.hudEl.querySelector('#btn-replay-copy-url')?.addEventListener('click', async () => {
      const url = buildReplayShareUrl(`${window.location.origin}${window.location.pathname}`, {
        puzzle: rec.puzzle,
        scramble: rec.scramble || '',
        moves: this.moves.map((m) => m.move),
        rawMs: rec.rawMs,
      });
      try {
        await navigator.clipboard.writeText(url);
        toast.show('Shareable 3D Replay link copied!');
      } catch {
        toast.show('Copy failed in this browser context.');
      }
    });

    const activeChip = this.hudEl.querySelector<HTMLElement>('.replay-move-chip.is-current');
    activeChip?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
  }
}
