import { attachModalFocusTrap } from './toolsPopover';

export type SolvePenalty = 'OK' | '+2' | 'DNF';
export const SESSION_BUCKETS = ['Main', 'One-Handed', 'Drills'] as const;
export type SessionBucket = (typeof SESSION_BUCKETS)[number] | string;

export interface SolveMoveLog {
  move: string;
  elapsedMs: number;
}

export interface SolveRecord {
  id: string;
  timestamp: number;
  puzzle: string;
  rawMs: number;
  penalty: SolvePenalty;
  moves: number;
  mode: 'free' | 'drill';
  label?: string;
  scramble?: string;
  session?: string;
  note?: string;
  moveLog?: SolveMoveLog[];
}

export interface PuzzleStatsSummary {
  count: number;
  pb: number | null;
  mean: number | null;
  ao5: number | null;
  bestAo5: number | null;
  ao12: number | null;
  bestAo12: number | null;
  ao50: number | null;
  avgTps: number | null;
  avgMoves: number | null;
}

/**
 * Returns the penalty-adjusted solve duration in milliseconds, or null for DNF.
 */
export function getEffectiveTimeMs(record: SolveRecord): number | null {
  if (record.penalty === 'DNF') return null;
  return record.penalty === '+2' ? record.rawMs + 2000 : record.rawMs;
}

/**
 * Computes WCA trimmed Ao5, Ao12, or Ao50 from records ordered newest-first.
 * Trims ceil(count * 0.05) fastest and slowest solves (1 each for Ao5/Ao12, 3 each for Ao50).
 */
export function calculateWcaAverage(records: SolveRecord[], count: 5 | 12 | 50): number | null {
  if (records.length < count) return null;
  const windowRecords = records.slice(0, count);
  const trim = count === 50 ? 3 : 1;

  const validTimes: number[] = [];
  let dnfCount = 0;

  for (const rec of windowRecords) {
    const eff = getEffectiveTimeMs(rec);
    if (eff === null) {
      dnfCount += 1;
    } else {
      validTimes.push(eff);
    }
  }

  if (dnfCount > trim) return null;

  validTimes.sort((a, b) => a - b);
  // Drop fastest `trim` solves
  validTimes.splice(0, trim);
  // Drop slowest `trim - dnfCount` numeric solves (each DNF already occupies one slowest slot)
  const numericSlowToDrop = trim - dnfCount;
  if (numericSlowToDrop > 0) {
    validTimes.splice(validTimes.length - numericSlowToDrop, numericSlowToDrop);
  }

  if (validTimes.length === 0) return null;
  const sum = validTimes.reduce((acc, v) => acc + v, 0);
  return Math.round(sum / validTimes.length);
}

/**
 * Computes the best rolling WCA Ao5 or Ao12 across all contiguous windows of newest-first records.
 */
export function calculateBestWcaAverage(records: SolveRecord[], count: 5 | 12): number | null {
  if (records.length < count) return null;
  let best: number | null = null;
  for (let i = 0; i <= records.length - count; i++) {
    const val = calculateWcaAverage(records.slice(i, i + count), count);
    if (val !== null && (best === null || val < best)) {
      best = val;
    }
  }
  return best;
}

/**
 * Computes full session metrics for one puzzle type from newest-first records.
 */
export function summarizePuzzleStats(
  records: SolveRecord[],
  puzzle: string,
  session?: string
): PuzzleStatsSummary {
  const matching = records.filter(
    (r) => r.puzzle === puzzle && (!session || (r.session ?? 'Main') === session)
  );
  if (matching.length === 0) {
    return {
      count: 0,
      pb: null,
      mean: null,
      ao5: null,
      bestAo5: null,
      ao12: null,
      bestAo12: null,
      ao50: null,
      avgTps: null,
      avgMoves: null,
    };
  }

  const validTimes = matching
    .map(getEffectiveTimeMs)
    .filter((v): v is number => v !== null);

  const pb = validTimes.length > 0 ? Math.min(...validTimes) : null;
  const mean =
    validTimes.length > 0
      ? Math.round(validTimes.reduce((acc, v) => acc + v, 0) / validTimes.length)
      : null;

  const tpsSamples = matching
    .filter((r) => r.penalty !== 'DNF' && r.rawMs > 0 && r.moves > 0)
    .map((r) => r.moves / (r.rawMs / 1000));
  const avgTps =
    tpsSamples.length > 0
      ? Math.round((tpsSamples.reduce((a, b) => a + b, 0) / tpsSamples.length) * 10) / 10
      : null;

  const moveSamples = matching.filter((r) => r.penalty !== 'DNF' && r.moves > 0).map((r) => r.moves);
  const avgMoves =
    moveSamples.length > 0
      ? Math.round((moveSamples.reduce((a, b) => a + b, 0) / moveSamples.length) * 10) / 10
      : null;

  return {
    count: matching.length,
    pb,
    mean,
    ao5: calculateWcaAverage(matching, 5),
    bestAo5: calculateBestWcaAverage(matching, 5),
    ao12: calculateWcaAverage(matching, 12),
    bestAo12: calculateBestWcaAverage(matching, 12),
    ao50: calculateWcaAverage(matching, 50),
    avgTps,
    avgMoves,
  };
}

/**
 * Builds normalized SVG polyline coordinates (oldest -> newest) for up to 30 valid solves.
 */
export function buildSolveSparklinePoints(
  records: SolveRecord[],
  width: number = 320,
  height: number = 56
): { points: string; minMs: number; maxMs: number; count: number } | null {
  const valid = records
    .slice(0, 30)
    .reverse()
    .map(getEffectiveTimeMs)
    .filter((v): v is number => v !== null);
  if (valid.length < 2) return null;

  const minMs = Math.min(...valid);
  const maxMs = Math.max(...valid);
  const span = Math.max(1, maxMs - minMs);
  const padX = 6;
  const padY = 6;
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;

  const pts = valid.map((ms, idx) => {
    const x = padX + (idx / (valid.length - 1)) * innerW;
    const normY = (ms - minMs) / span;
    const y = padY + (1 - normY) * innerH;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });

  return { points: pts.join(' '), minMs, maxMs, count: valid.length };
}

export interface TimeHistogramBucket {
  label: string;
  minMs: number;
  maxMs: number;
  count: number;
  ratio: number;
}

/**
 * Groups valid solve times into equal-width distribution buckets for SVG histogram rendering.
 */
export function buildTimeHistogram(
  records: SolveRecord[],
  bucketCount: number = 5
): TimeHistogramBucket[] {
  const valid = records
    .map(getEffectiveTimeMs)
    .filter((v): v is number => v !== null);
  if (valid.length < 3) return [];

  const minMs = Math.min(...valid);
  const maxMs = Math.max(...valid);
  const count = Math.max(2, Math.min(8, bucketCount));
  const span = Math.max(1000, maxMs - minMs);
  const step = span / count;

  const buckets: TimeHistogramBucket[] = [];
  for (let i = 0; i < count; i++) {
    const lo = Math.round(minMs + i * step);
    const hi = Math.round(minMs + (i + 1) * step);
    buckets.push({
      label: `${(lo / 1000).toFixed(1)}s`,
      minMs: lo,
      maxMs: hi,
      count: 0,
      ratio: 0,
    });
  }

  for (const ms of valid) {
    const rawIdx = Math.floor((ms - minMs) / step);
    const idx = Math.max(0, Math.min(count - 1, rawIdx));
    buckets[idx].count += 1;
  }

  const maxCount = Math.max(1, ...buckets.map((b) => b.count));
  buckets.forEach((b) => {
    b.ratio = Math.round((b.count / maxCount) * 100) / 100;
  });

  return buckets;
}

export function formatSolveTime(ms: number | null): string {
  if (ms === null) return 'DNF';
  const totalSeconds = Math.floor(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  const hundredths = Math.floor((ms % 1000) / 10);
  const pad = (n: number) => (n < 10 ? '0' + n : String(n));
  if (minutes > 0) {
    return `${minutes}:${pad(seconds)}.${pad(hundredths)}`;
  }
  return `${seconds}.${pad(hundredths)}s`;
}

function escapeCsvField(val: string): string {
  if (val.includes(',') || val.includes('"') || val.includes('\n')) {
    return `"${val.replace(/"/g, '""')}"`;
  }
  return val;
}

export function exportSessionCsv(records: SolveRecord[]): string {
  const header = 'id,timestamp,puzzle,session,rawMs,effectiveMs,penalty,moves,mode,label,note,scramble';
  const rows = records.map((r) => {
    const eff = getEffectiveTimeMs(r);
    return [
      escapeCsvField(r.id),
      new Date(r.timestamp).toISOString(),
      escapeCsvField(r.puzzle),
      escapeCsvField(r.session ?? 'Main'),
      String(r.rawMs),
      eff === null ? 'DNF' : String(eff),
      r.penalty,
      String(r.moves),
      r.mode,
      escapeCsvField(r.label ?? ''),
      escapeCsvField(r.note ?? ''),
      escapeCsvField(r.scramble ?? ''),
    ].join(',');
  });
  return [header, ...rows].join('\n');
}

export function exportSessionJson(records: SolveRecord[]): string {
  return JSON.stringify(records, null, 2);
}

const STATS_STORAGE_KEY = 'eicube_solve_history_v1';
const ACTIVE_SESSION_STORAGE_KEY = 'eicube_active_session_v1';
const MAX_STORED_SOLVES = 120;

export class SessionStatsManager {
  private records: SolveRecord[] = [];
  private modalEl: HTMLElement | null = null;
  private previouslyFocusedEl: HTMLElement | null = null;
  private detachFocusTrap: (() => void) | null = null;
  private activeFilterPuzzle: string = '3x3';
  private activeSession: string = 'Main';
  private searchQuery: string = '';
  private onChange?: () => void;
  private onReplayScramble?: (puzzle: string, scramble: string) => void;
  private onWatchReplay?: (record: SolveRecord) => void;

  constructor(
    onChange?: () => void,
    onReplayScramble?: (puzzle: string, scramble: string) => void,
    onWatchReplay?: (record: SolveRecord) => void
  ) {
    this.onChange = onChange;
    this.onReplayScramble = onReplayScramble;
    this.onWatchReplay = onWatchReplay;
    this.records = this.load();
    this.activeSession = this.loadActiveSession();
    if (typeof document !== 'undefined') {
      this.createModal();
    }
  }

  private loadActiveSession(): string {
    try {
      const saved = localStorage.getItem(ACTIVE_SESSION_STORAGE_KEY);
      if (saved && (SESSION_BUCKETS as readonly string[]).includes(saved)) return saved;
    } catch {
      // Ignore
    }
    return 'Main';
  }

  public getActiveSession(): string {
    return this.activeSession;
  }

  public setActiveSession(session: string): void {
    this.activeSession = session;
    try {
      localStorage.setItem(ACTIVE_SESSION_STORAGE_KEY, session);
    } catch {
      // Ignore
    }
    this.onChange?.();
    this.renderModalBody();
  }

  private load(): SolveRecord[] {
    try {
      const raw = localStorage.getItem(STATS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // Ignore storage errors
    }
    return [];
  }

  private save(): void {
    try {
      localStorage.setItem(STATS_STORAGE_KEY, JSON.stringify(this.records.slice(0, MAX_STORED_SOLVES)));
    } catch {
      // Ignore storage errors
    }
    this.onChange?.();
  }

  public addSolve(entry: Omit<SolveRecord, 'id' | 'timestamp'>): SolveRecord {
    const rec: SolveRecord = {
      ...entry,
      session: entry.session ?? this.activeSession,
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      timestamp: Date.now(),
    };
    this.records.unshift(rec);
    if (this.records.length > MAX_STORED_SOLVES) {
      this.records = this.records.slice(0, MAX_STORED_SOLVES);
    }
    this.save();
    this.renderModalBody();
    return rec;
  }

  public getSummary(puzzle: string): PuzzleStatsSummary {
    return summarizePuzzleStats(this.records, puzzle, this.activeSession);
  }

  public getLatestSolve(puzzle: string): SolveRecord | null {
    return (
      this.records.find(
        (r) => r.puzzle === puzzle && (r.session ?? 'Main') === this.activeSession
      ) ?? null
    );
  }

  public setPenalty(id: string, penalty: SolvePenalty): void {
    const target = this.records.find((r) => r.id === id);
    if (!target) return;
    target.penalty = target.penalty === penalty ? 'OK' : penalty;
    this.save();
    this.renderModalBody();
  }

  public setNote(id: string, note: string): void {
    const target = this.records.find((r) => r.id === id);
    if (!target) return;
    const cleaned = note.trim();
    if (cleaned) {
      target.note = cleaned.slice(0, 80);
    } else {
      delete target.note;
    }
    this.save();
    this.renderModalBody();
  }

  public deleteSolve(id: string): void {
    this.records = this.records.filter((r) => r.id !== id);
    this.save();
    this.renderModalBody();
  }

  public clearPuzzle(puzzle: string): void {
    this.records = this.records.filter((r) => r.puzzle !== puzzle);
    this.save();
    this.renderModalBody();
  }

  public open(puzzle?: string): void {
    if (puzzle) this.activeFilterPuzzle = puzzle;
    if (!this.modalEl) return;
    this.previouslyFocusedEl = document.activeElement as HTMLElement | null;
    this.renderModalBody();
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
    modal.setAttribute('aria-labelledby', 'stats-modal-title');
    modal.innerHTML = `
      <div class="modal-card modal-card-wide">
        <div class="modal-header">
          <div class="modal-header-left">
            <h2 id="stats-modal-title" class="modal-title">Session Timing & WCA Averages</h2>
            <span class="modal-badge">Local History</span>
          </div>
          <button class="modal-close" aria-label="Close session stats">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <line x1="18" y1="6" x2="6" y2="18"></line>
              <line x1="6" y1="6" x2="18" y2="18"></line>
            </svg>
          </button>
        </div>
        <div class="modal-body" id="stats-modal-body"></div>
        <div class="modal-footer stats-modal-footer">
          <div class="stats-export-bar">
            <button type="button" id="btn-export-stats-csv" class="btn btn-sm btn-secondary">Export CSV</button>
            <button type="button" id="btn-export-stats-json" class="btn btn-sm btn-secondary">Export JSON</button>
          </div>
          <div class="stats-footer-right">
            <button type="button" id="btn-clear-puzzle-stats" class="btn btn-secondary">Clear Puzzle Solves</button>
            <button type="button" id="btn-close-stats-done" class="btn btn-primary">Done</button>
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(modal);
    this.modalEl = modal;

    modal.querySelector('.modal-close')?.addEventListener('click', () => this.close());
    modal.querySelector('#btn-close-stats-done')?.addEventListener('click', () => this.close());
    modal.querySelector('#btn-clear-puzzle-stats')?.addEventListener('click', () => {
      this.clearPuzzle(this.activeFilterPuzzle);
    });
    modal.querySelector('#btn-export-stats-csv')?.addEventListener('click', () => {
      this.triggerDownload(exportSessionCsv(this.records), 'eicube-stats-v1.4.0.csv', 'text/csv;charset=utf-8');
    });
    modal.querySelector('#btn-export-stats-json')?.addEventListener('click', () => {
      this.triggerDownload(exportSessionJson(this.records), 'eicube-stats-v1.4.0.json', 'application/json;charset=utf-8');
    });
    modal.addEventListener('click', (e) => {
      if (e.target === modal) this.close();
    });
  }

  private triggerDownload(content: string, filename: string, mimeType: string): void {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  private renderModalBody(): void {
    const body = this.modalEl?.querySelector<HTMLElement>('#stats-modal-body');
    if (!body) return;

    const puzzles = ['3x3', '2x2', '4x4', 'pyraminx'];
    const summary = this.getSummary(this.activeFilterPuzzle);
    const baseFiltered = this.records.filter(
      (r) => r.puzzle === this.activeFilterPuzzle && (r.session ?? 'Main') === this.activeSession
    );
    const q = this.searchQuery.trim().toLowerCase();
    const filtered = q
      ? baseFiltered.filter(
          (r) =>
            (r.note ?? '').toLowerCase().includes(q) ||
            (r.label ?? '').toLowerCase().includes(q) ||
            (r.scramble ?? '').toLowerCase().includes(q)
        )
      : baseFiltered;
    const escHtml = (s: string) =>
      s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

    body.innerHTML = `
      <div class="stats-filter-toolbar">
        <div class="stats-filter-row" role="tablist" aria-label="Filter solves by puzzle">
          ${puzzles
            .map(
              (p) =>
                `<button type="button" class="btn btn-sm ${
                  p === this.activeFilterPuzzle ? 'btn-primary' : 'btn-secondary'
                }" data-stats-puzzle="${p}">${p === 'pyraminx' ? 'Pyraminx' : p}</button>`
            )
            .join('')}
        </div>
        <div class="stats-session-row" role="group" aria-label="Active Session Bucket">
          ${SESSION_BUCKETS.map(
            (s) =>
              `<button type="button" class="btn btn-xs ${
                s === this.activeSession ? 'btn-primary' : 'btn-secondary'
              }" data-stats-session="${s}">${s}</button>`
          ).join('')}
          <input type="search" id="stats-search-input" class="stats-search-input" value="${escHtml(this.searchQuery)}" placeholder="Filter notes/scrambles..." aria-label="Filter solves by note or scramble" />
        </div>
      </div>

      <div class="stats-kpi-grid stats-kpi-grid-6">
        <div class="stats-kpi-card">
          <span class="stats-kpi-label">Best Single (PB)</span>
          <strong class="stats-kpi-val">${summary.pb !== null ? formatSolveTime(summary.pb) : '--'}</strong>
        </div>
        <div class="stats-kpi-card">
          <span class="stats-kpi-label">Current Ao5</span>
          <strong class="stats-kpi-val">${summary.ao5 !== null ? formatSolveTime(summary.ao5) : '--'}</strong>
          ${summary.bestAo5 !== null ? `<span class="stats-kpi-sub">Best ${formatSolveTime(summary.bestAo5)}</span>` : ''}
        </div>
        <div class="stats-kpi-card">
          <span class="stats-kpi-label">Current Ao12</span>
          <strong class="stats-kpi-val">${summary.ao12 !== null ? formatSolveTime(summary.ao12) : '--'}</strong>
          ${summary.bestAo12 !== null ? `<span class="stats-kpi-sub">Best ${formatSolveTime(summary.bestAo12)}</span>` : ''}
        </div>
        <div class="stats-kpi-card">
          <span class="stats-kpi-label">Current Ao50</span>
          <strong class="stats-kpi-val">${summary.ao50 !== null ? formatSolveTime(summary.ao50) : '--'}</strong>
        </div>
        <div class="stats-kpi-card">
          <span class="stats-kpi-label">Mean (${summary.count})</span>
          <strong class="stats-kpi-val">${summary.mean !== null ? formatSolveTime(summary.mean) : '--'}</strong>
        </div>
        <div class="stats-kpi-card">
          <span class="stats-kpi-label">Avg TPS</span>
          <strong class="stats-kpi-val">${summary.avgTps !== null ? `${summary.avgTps.toFixed(1)}` : '--'}</strong>
        </div>
      </div>

      ${(() => {
        const spark = buildSolveSparklinePoints(filtered, 360, 56);
        const hist = buildTimeHistogram(filtered, 5);
        if (!spark && hist.length === 0) return '';
        const sparkHtml = spark
          ? `<div class="stats-sparkline-card" aria-label="Recent solve trend chart">
              <div class="stats-sparkline-head">
                <span>Solve Trend (last ${spark.count})</span>
                <span>Fastest ${formatSolveTime(spark.minMs)} · Slowest ${formatSolveTime(spark.maxMs)}</span>
              </div>
              <svg class="stats-sparkline-svg" viewBox="0 0 360 56" preserveAspectRatio="none" aria-hidden="true">
                <polyline fill="none" stroke="#22c55e" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" points="${spark.points}" />
              </svg>
            </div>`
          : '';
        const histHtml =
          hist.length > 0
            ? `<div class="stats-sparkline-card" aria-label="Solve time distribution histogram">
                <div class="stats-sparkline-head">
                  <span>Time Distribution</span>
                  <span>${hist.length} buckets</span>
                </div>
                <div class="stats-hist-bars">
                  ${hist
                    .map(
                      (b) => `
                    <div class="stats-hist-col" title="${b.label}–${(b.maxMs / 1000).toFixed(1)}s: ${b.count} solves">
                      <span class="stats-hist-count">${b.count}</span>
                      <div class="stats-hist-bar-track">
                        <div class="stats-hist-bar-fill" style="height: ${Math.max(8, Math.round(b.ratio * 100))}%"></div>
                      </div>
                      <span class="stats-hist-label">${b.label}</span>
                    </div>
                  `
                    )
                    .join('')}
                </div>
              </div>`
            : '';
        return `<div class="stats-charts-grid">${sparkHtml}${histHtml}</div>`;
      })()}

      ${
        filtered.length === 0
          ? `<div class="stats-empty-box">No solves recorded for ${this.activeFilterPuzzle} yet. Hit Scramble, solve cleanly, and your WCA stats will update here.</div>`
          : `<div class="stats-table-wrap">
              <table class="stats-table">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Time</th>
                    <th>Mode</th>
                    <th>Moves</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  ${filtered
                    .map((rec, idx) => {
                      const eff = getEffectiveTimeMs(rec);
                      const timeText =
                        rec.penalty === '+2'
                          ? `${formatSolveTime(eff)} (+2)`
                          : formatSolveTime(eff);
                      const tps =
                        rec.rawMs > 0 && rec.moves > 0
                          ? (rec.moves / (rec.rawMs / 1000)).toFixed(1)
                          : '0.0';
                      return `
                        <tr>
                          <td>#${filtered.length - idx}</td>
                          <td><strong class="stats-time-cell ${rec.penalty === 'DNF' ? 'is-dnf' : ''}">${timeText}</strong></td>
                          <td>
                            ${rec.mode === 'drill' ? escHtml(rec.label || 'Drill') : escHtml(rec.label || 'Free Solve')}
                            ${rec.note ? `<span class="stats-note-chip">${escHtml(rec.note)}</span>` : ''}
                          </td>
                          <td>${rec.moves} (${tps} TPS)</td>
                          <td class="stats-row-actions">
                            <button type="button" class="btn-tag-mini" data-stat-note="${rec.id}" title="Add or edit solve note">Note</button>
                            ${
                              rec.moveLog && rec.moveLog.length > 0
                                ? `<button type="button" class="btn-tag-mini btn-tag-watch" data-stat-watch="${rec.id}" title="Watch 3D solve replay">Replay</button>`
                                : ''
                            }
                            ${
                              rec.scramble
                                ? `<button type="button" class="btn-tag-mini btn-tag-replay" data-stat-replay="${rec.id}" title="Retry this scramble">Retry</button>`
                                : ''
                            }
                            <button type="button" class="btn-tag-mini ${rec.penalty === '+2' ? 'is-active' : ''}" data-stat-pen="+2" data-stat-id="${rec.id}">+2</button>
                            <button type="button" class="btn-tag-mini ${rec.penalty === 'DNF' ? 'is-active' : ''}" data-stat-pen="DNF" data-stat-id="${rec.id}">DNF</button>
                            <button type="button" class="btn-tag-mini" data-stat-del="${rec.id}" aria-label="Delete solve">Del</button>
                          </td>
                        </tr>
                      `;
                    })
                    .join('')}
                </tbody>
              </table>
            </div>`
      }
    `;

    body.querySelectorAll<HTMLButtonElement>('[data-stats-puzzle]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const p = btn.dataset.statsPuzzle;
        if (p) {
          this.activeFilterPuzzle = p;
          this.renderModalBody();
        }
      });
    });

    body.querySelectorAll<HTMLButtonElement>('[data-stats-session]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const s = btn.dataset.statsSession;
        if (s) this.setActiveSession(s);
      });
    });

    const searchInput = body.querySelector<HTMLInputElement>('#stats-search-input');
    searchInput?.addEventListener('input', () => {
      this.searchQuery = searchInput.value;
      const pos = searchInput.selectionStart ?? this.searchQuery.length;
      this.renderModalBody();
      const nextInput = this.modalEl?.querySelector<HTMLInputElement>('#stats-search-input');
      if (nextInput) {
        nextInput.focus();
        nextInput.setSelectionRange(pos, pos);
      }
    });

    body.querySelectorAll<HTMLButtonElement>('[data-stat-note]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.statNote;
        const rec = this.records.find((r) => r.id === id);
        if (!rec) return;
        const nextNote = window.prompt('Add a short note or tag for this solve (blank to clear):', rec.note ?? '');
        if (nextNote !== null) {
          this.setNote(rec.id, nextNote);
        }
      });
    });

    body.querySelectorAll<HTMLButtonElement>('[data-stat-watch]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.statWatch;
        const rec = this.records.find((r) => r.id === id);
        if (rec) {
          this.close();
          this.onWatchReplay?.(rec);
        }
      });
    });

    body.querySelectorAll<HTMLButtonElement>('[data-stat-replay]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.statReplay;
        const rec = this.records.find((r) => r.id === id);
        if (rec?.scramble) {
          this.close();
          this.onReplayScramble?.(rec.puzzle, rec.scramble);
        }
      });
    });

    body.querySelectorAll<HTMLButtonElement>('[data-stat-pen]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.statId;
        const pen = btn.dataset.statPen as SolvePenalty;
        if (id && pen) this.setPenalty(id, pen);
      });
    });

    body.querySelectorAll<HTMLButtonElement>('[data-stat-del]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.statDel;
        if (id) this.deleteSolve(id);
      });
    });
  }
}
