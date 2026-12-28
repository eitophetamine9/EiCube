import { parseAlgorithm } from './notation';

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

    if (ROTATION_BASES.has(base)) {
      rotations += 1;
      continue;
    }

    if (SLICE_BASES.has(base)) {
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
