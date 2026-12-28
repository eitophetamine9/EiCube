import { parseAlgorithm } from './notation';
import { CubeState } from './CubeState';
import { resolveTurn } from './moves';

export interface AlgMoveMetrics {
  /** Half-Turn Metric: outer & wide turns = 1 (even 180°), slice turns M/E/S = 2, rotations = 0 */
  htm: number;
  /** Quarter-Turn Metric: 90° = 1, 180° = 2, slice turns = 2 (or 4 for M2), rotations = 0 */
  qtm: number;
  /** Slice-Turn Metric: outer, wide, and slice turns = 1 (even 180°), rotations = 0 */
  stm: number;
  rotations: number;
  tokenCount: number;
}

const SLICE_BASES = new Set(['M', 'E', 'S']);
const ROTATION_BASES = new Set(['x', 'y', 'z']);

/**
 * Computes standard WCA speedcubing move metrics (HTM, QTM, STM) for any cube algorithm string.
 */
export function computeAlgMetrics(notation: string): AlgMoveMetrics {
  const tokens = parseAlgorithm(notation);
  let htm = 0;
  let qtm = 0;
  let stm = 0;
  let rotations = 0;

  for (const token of tokens) {
    const isDouble = token.endsWith('2');
    const base = token.replace(/['2]$/, '');

    if (ROTATION_BASES.has(base.toLowerCase())) {
      rotations += 1;
      continue;
    }

    if (SLICE_BASES.has(base.toUpperCase())) {
      stm += 1;
      htm += 2;
      qtm += isDouble ? 4 : 2;
      continue;
    }

    // Outer face, wide turn, or 4x4 inner slice
    stm += 1;
    htm += 1;
    qtm += isDouble ? 2 : 1;
  }

  return {
    htm,
    qtm,
    stm,
    rotations,
    tokenCount: tokens.length,
  };
}

const LR_MIRROR_BASE: Record<string, string> = {
  R: 'L',
  L: 'R',
  Rw: 'Lw',
  Lw: 'Rw',
  r: 'l',
  l: 'r',
  '2R': '2L',
  '2L': '2R',
};

const KEEP_DIR_ON_LR_MIRROR = new Set(['M', 'x']);

/**
 * Mirrors an algorithm across the Left-Right plane (M-slice reflection).
 * Swaps R <-> L and flips clockwise/counter-clockwise on all non-x/M turns.
 */
export function mirrorAlgorithm(notation: string): string {
  const tokens = parseAlgorithm(notation);
  return tokens
    .map((token) => {
      const suffix = token.endsWith("'") ? "'" : token.endsWith('2') ? '2' : '';
      const base = token.replace(/['2]$/, '');
      const mirroredBase = LR_MIRROR_BASE[base] ?? base;

      if (suffix === '2' || KEEP_DIR_ON_LR_MIRROR.has(base)) {
        return `${mirroredBase}${suffix}`;
      }
      const flippedSuffix = suffix === "'" ? '' : "'";
      return `${mirroredBase}${flippedSuffix}`;
    })
    .join(' ');
}

function suffixToQuarters(suffix: string): number {
  if (suffix === '2') return 2;
  if (suffix === "'") return 3;
  return 1;
}

function quartersToSuffix(q: number): string | null {
  const mod = ((q % 4) + 4) % 4;
  if (mod === 0) return null;
  if (mod === 2) return '2';
  if (mod === 3) return "'";
  return '';
}

/**
 * Cancels consecutive moves on the same base (e.g. R R -> R2, R R' -> removed, U2 U' -> U).
 */
export function simplifyAlgorithm(notation: string): string {
  const tokens = parseAlgorithm(notation);
  const stack: Array<{ base: string; q: number }> = [];

  for (const token of tokens) {
    const suffix = token.endsWith("'") ? "'" : token.endsWith('2') ? '2' : '';
    const base = token.replace(/['2]$/, '');
    const q = suffixToQuarters(suffix);

    const top = stack[stack.length - 1];
    if (top && top.base === base) {
      const combined = (top.q + q) % 4;
      if (combined === 0) {
        stack.pop();
      } else {
        top.q = combined;
      }
    } else {
      stack.push({ base, q });
    }
  }

  return stack
    .map(({ base, q }) => {
      const suf = quartersToSuffix(q);
      return suf === null ? '' : `${base}${suf}`;
    })
    .filter(Boolean)
    .join(' ');
}

/**
 * Computes the cycle order (number of repetitions to return to solved) on a 2x2 or 3x3 cube.
 * Maximum order in the 3x3 Rubik's Cube group is 1260.
 */
export function computeAlgorithmOrder(
  notation: string,
  size: 2 | 3 = 3,
  maxOrder: number = 1260
): number {
  const tokens = parseAlgorithm(notation);
  if (tokens.length === 0) return 0;

  const turns = tokens
    .map((t) => resolveTurn(t, undefined, size))
    .filter((t): t is NonNullable<typeof t> => Boolean(t));
  if (turns.length === 0) return 0;

  const state = new CubeState(size);
  for (let rep = 1; rep <= maxOrder; rep++) {
    for (const turn of turns) {
      state.applyTurn(turn.axis, turn.layers, turn.angle);
    }
    if (state.isSolved()) {
      return rep;
    }
  }
  return maxOrder;
}
