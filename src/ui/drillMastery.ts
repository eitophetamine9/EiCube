export type MasteryStatus = 'unlearned' | 'learning' | 'mastered';

export interface DrillCaseProgress {
  caseId: string;
  status: MasteryStatus;
  attempts: number;
  bestMs: number | null;
  avgMs: number | null;
  lastPracticedAt: number | null;
  customNotation?: string;
}

export type DrillMasteryMap = Record<string, DrillCaseProgress>;

const MASTERY_STORAGE_KEY = 'eicube_drill_mastery_v1';

export function loadDrillMastery(): DrillMasteryMap {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(MASTERY_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') return parsed as DrillMasteryMap;
    }
  } catch {
    // Ignore storage read errors
  }
  return {};
}

export function saveDrillMastery(map: DrillMasteryMap): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(MASTERY_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage write errors
  }
}

export function getCaseProgress(map: DrillMasteryMap, caseId: string): DrillCaseProgress {
  return (
    map[caseId] ?? {
      caseId,
      status: 'unlearned',
      attempts: 0,
      bestMs: null,
      avgMs: null,
      lastPracticedAt: null,
    }
  );
}

export function setCaseMasteryStatus(
  map: DrillMasteryMap,
  caseId: string,
  status: MasteryStatus
): DrillMasteryMap {
  const prev = getCaseProgress(map, caseId);
  const next: DrillMasteryMap = {
    ...map,
    [caseId]: { ...prev, status },
  };
  saveDrillMastery(next);
  return next;
}

export function setCustomCaseNotation(
  map: DrillMasteryMap,
  caseId: string,
  notation?: string
): DrillMasteryMap {
  const prev = getCaseProgress(map, caseId);
  const cleaned = notation?.trim();
  const updated: DrillCaseProgress = { ...prev };
  if (cleaned) {
    updated.customNotation = cleaned;
  } else {
    delete updated.customNotation;
  }
  const next: DrillMasteryMap = { ...map, [caseId]: updated };
  saveDrillMastery(next);
  return next;
}

export function recordDrillAttempt(
  map: DrillMasteryMap,
  caseId: string,
  elapsedMs: number,
  nowMs: number = Date.now()
): DrillMasteryMap {
  const prev = getCaseProgress(map, caseId);
  const safeMs = Math.max(100, Math.round(elapsedMs));
  const attempts = prev.attempts + 1;
  const bestMs = prev.bestMs === null ? safeMs : Math.min(prev.bestMs, safeMs);
  const avgMs =
    prev.avgMs === null
      ? safeMs
      : Math.round((prev.avgMs * prev.attempts + safeMs) / attempts);

  // Auto-promote unlearned -> learning on first completion, learning -> mastered after 5 sub-3.5s reps
  let status: MasteryStatus = prev.status;
  if (status === 'unlearned') {
    status = 'learning';
  } else if (status === 'learning' && attempts >= 5 && avgMs <= 3500) {
    status = 'mastered';
  }

  const next: DrillMasteryMap = {
    ...map,
    [caseId]: {
      ...prev,
      status,
      attempts,
      bestMs,
      avgMs,
      lastPracticedAt: nowMs,
    },
  };
  saveDrillMastery(next);
  return next;
}

/**
 * Computes a spaced-repetition priority score (higher = should drill sooner).
 * Prioritizes actively learning & slower cases, stale cases, and unlearned cases before mastered ones.
 */
export function scoreCasePriority(
  progress: DrillCaseProgress,
  nowMs: number = Date.now()
): number {
  const statusWeight =
    progress.status === 'learning' ? 120 : progress.status === 'unlearned' ? 95 : 30;
  const speedWeight = progress.avgMs !== null ? Math.min(80, progress.avgMs / 100) : 35;
  const hoursSince =
    progress.lastPracticedAt !== null
      ? Math.max(0, (nowMs - progress.lastPracticedAt) / 3_600_000)
      : 48;
  const recencyWeight = Math.min(60, hoursSince * 1.5);
  return Math.round((statusWeight + speedWeight + recencyWeight) * 10) / 10;
}

/**
 * Selects the highest-priority (weakest/most due) case ID from a candidate list.
 */
export function pickWeakestCaseId(
  caseIds: string[],
  map: DrillMasteryMap,
  excludeId?: string,
  nowMs: number = Date.now()
): string | null {
  const pool =
    caseIds.length > 1 && excludeId ? caseIds.filter((id) => id !== excludeId) : caseIds;
  if (pool.length === 0) return null;

  let bestId = pool[0];
  let bestScore = -Infinity;
  for (const id of pool) {
    const score = scoreCasePriority(getCaseProgress(map, id), nowMs);
    if (score > bestScore) {
      bestScore = score;
      bestId = id;
    }
  }
  return bestId;
}
