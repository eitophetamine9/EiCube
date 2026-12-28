import { CubeState, extractFaceNet } from './CubeState';
import { parseAlgorithm, invertAlgorithm } from './notation';
import { resolveTurn } from './moves';
import { Face } from './types';
import type { SpeedcubeAlgorithmItem } from '../content/guideData';

const CROSS_FACES: Face[] = ['U', 'D', 'F', 'B', 'R', 'L'];
const CROSS_SUFFIXES = ['', "'", '2'];
const OPPOSITE: Record<Face, Face> = {
  U: 'D',
  D: 'U',
  F: 'B',
  B: 'F',
  R: 'L',
  L: 'R',
};

export interface CrossChallenge {
  targetMoves: number;
  scramble: string;
  setupMoves: string[];
  optimalSolution: string[];
}

/**
 * Generates an N-move White Cross scramble (1..8 moves) whose optimal solution is <= N moves.
 * Applies a random non-redundant N-move sequence (forcing at least one U-touching face turn)
 * so the white cross on U is genuinely displaced and solvable in N moves.
 */
export function generateCrossChallenge(targetMoves: number): CrossChallenge {
  const n = Math.max(1, Math.min(8, Math.round(targetMoves)));

  for (let attempt = 0; attempt < 25; attempt++) {
    const seq: string[] = [];
    let prev: Face | null = null;
    let prev2: Face | null = null;

    for (let i = 0; i < n; i++) {
      const candidates = CROSS_FACES.filter((f) => {
        if (f === prev) return false;
        if (prev2 && f === prev2 && prev && OPPOSITE[f] === prev) return false;
        return true;
      });
      const chosen = candidates[Math.floor(Math.random() * candidates.length)];
      const suf = CROSS_SUFFIXES[Math.floor(Math.random() * CROSS_SUFFIXES.length)];
      seq.push(`${chosen}${suf}`);
      prev2 = prev;
      prev = chosen;
    }

    const state = new CubeState(3);
    for (const token of seq) {
      const turn = resolveTurn(token, undefined, 3);
      if (turn) state.applyTurn(turn.axis, turn.layers, turn.angle);
    }

    const net = extractFaceNet(state);
    const uSolved =
      net.U[1] === 'U' &&
      net.U[3] === 'U' &&
      net.U[5] === 'U' &&
      net.U[7] === 'U' &&
      net.F[1] === 'F' &&
      net.R[1] === 'R' &&
      net.B[1] === 'B' &&
      net.L[1] === 'L';

    if (!uSolved) {
      const scramble = seq.join(' ');
      const optimalSolution = parseAlgorithm(invertAlgorithm(scramble));
      return {
        targetMoves: n,
        scramble,
        setupMoves: seq,
        optimalSolution,
      };
    }
  }

  // Deterministic fallback if random attempts all left cross intact
  const fallback = ['R', 'F', "U'", 'L', 'B', "D'", 'R2', 'F'].slice(0, n);
  const scramble = fallback.join(' ');
  return {
    targetMoves: n,
    scramble,
    setupMoves: fallback,
    optimalSolution: parseAlgorithm(invertAlgorithm(scramble)),
  };
}

/**
 * Returns true if the 4 White (U-color) cross edges are solved relative to their center
 * and all 4 adjacent side centers (works whether White is on U or rotated to D).
 */
export function isWhiteCrossSolved(state: CubeState): boolean {
  if (state.size !== 3) return false;
  const net = extractFaceNet(state);

  const checkFaceCross = (
    crossFace: Face,
    adjEdges: Array<[Face, number]>
  ): boolean => {
    const center = net[crossFace][4];
    if (center !== 'U') return false;
    if (
      net[crossFace][1] !== center ||
      net[crossFace][3] !== center ||
      net[crossFace][5] !== center ||
      net[crossFace][7] !== center
    ) {
      return false;
    }
    return adjEdges.every(([f, idx]) => net[f][idx] === net[f][4]);
  };

  if (
    checkFaceCross('U', [
      ['F', 1],
      ['R', 1],
      ['B', 1],
      ['L', 1],
    ])
  ) {
    return true;
  }

  return checkFaceCross('D', [
    ['F', 7],
    ['R', 7],
    ['B', 7],
    ['L', 7],
  ]);
}

export interface CrossEfficiencyScore {
  actualMoves: number;
  targetMoves: number;
  delta: number;
  rating: 'Optimal' | 'Great' | 'Good' | 'Keep Practicing';
}

export function scoreCrossEfficiency(
  actualMoves: number,
  targetMoves: number
): CrossEfficiencyScore {
  const delta = actualMoves - targetMoves;
  const rating: CrossEfficiencyScore['rating'] =
    delta <= 0 ? 'Optimal' : delta <= 2 ? 'Great' : delta <= 4 ? 'Good' : 'Keep Practicing';
  return { actualMoves, targetMoves, delta, rating };
}
