import { getTodayDateKey, ScramblePuzzleType } from '../cube/scramble';

const DAILY_STORAGE_KEY = 'eicube_daily_challenge_v1';

export interface DailyResult {
  dateKey: string;
  puzzle: ScramblePuzzleType;
  bestMs: number;
  moves: number;
  attempts: number;
}

type DailyStore = Record<string, DailyResult>;

function makeKey(dateKey: string, puzzle: ScramblePuzzleType): string {
  return `${dateKey}::${puzzle}`;
}

function loadStore(): DailyStore {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(DAILY_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') return parsed as DailyStore;
    }
  } catch {
    // Ignore storage read errors
  }
  return {};
}

function saveStore(store: DailyStore): void {
  if (typeof localStorage === 'undefined') return;
  try {
    // Retain the 60 most recent daily entries
    const entries = Object.entries(store).slice(-60);
    localStorage.setItem(DAILY_STORAGE_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // Ignore storage write errors
  }
}

export function getDailyResult(
  puzzle: ScramblePuzzleType,
  dateKey: string = getTodayDateKey()
): DailyResult | null {
  const store = loadStore();
  return store[makeKey(dateKey, puzzle)] ?? null;
}

export function recordDailySolve(
  puzzle: ScramblePuzzleType,
  timeMs: number,
  moves: number,
  dateKey: string = getTodayDateKey()
): DailyResult {
  const store = loadStore();
  const key = makeKey(dateKey, puzzle);
  const existing = store[key];
  const updated: DailyResult = existing
    ? {
        ...existing,
        bestMs: Math.min(existing.bestMs, timeMs),
        moves: timeMs < existing.bestMs ? moves : existing.moves,
        attempts: existing.attempts + 1,
      }
    : {
        dateKey,
        puzzle,
        bestMs: timeMs,
        moves,
        attempts: 1,
      };
  store[key] = updated;
  saveStore(store);
  return updated;
}
