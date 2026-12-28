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

/**
 * Curated 12 core F2L pair insertions (front-right slot) with clean inverse drill setups.
 */
export const CORE_F2L_CASES: SpeedcubeAlgorithmItem[] = [
  {
    id: 'f2l-basic-right',
    name: 'F2L Basic Insert (Right)',
    category: 'F2L',
    notation: "U R U' R'",
    description: 'Standard 3-move trigger insertion after pairing corner and edge on top.',
    recognition: 'Corner white faces right; edge matches front center.',
  },
  {
    id: 'f2l-basic-front',
    name: 'F2L Basic Insert (Front)',
    category: 'F2L',
    notation: "U' F' U F",
    description: 'Front-face basic insertion when white faces front.',
    recognition: 'Corner white faces front; edge matches right center.',
  },
  {
    id: 'f2l-split-pair-right',
    name: 'F2L Split Pair (Right)',
    category: 'F2L',
    notation: "R U R'",
    description: 'Direct 3-move sledge-free insertion for an already-split pair.',
    recognition: 'Opposite top colors, corner above slot.',
  },
  {
    id: 'f2l-split-pair-front',
    name: 'F2L Split Pair (Front)',
    category: 'F2L',
    notation: "F' U' F",
    description: 'Direct 3-move front insertion for an aligned split pair.',
    recognition: 'Opposite top colors, white facing front.',
  },
  {
    id: 'f2l-white-up-far',
    name: 'F2L White Up (Far Edge)',
    category: 'F2L',
    notation: "R U2 R' U' R U R'",
    description: 'Pair white-up corner with matching edge, then insert smoothly.',
    recognition: 'Corner white faces up; edge aligned on side center.',
  },
  {
    id: 'f2l-white-up-adj',
    name: 'F2L White Up (Adjacent)',
    category: 'F2L',
    notation: "U2 R U R' U R U' R'",
    description: 'Separate adjacent stuck white-up corner and edge cleanly.',
    recognition: 'Corner white faces up; edge stuck next to corner.',
  },
  {
    id: 'f2l-same-top-right',
    name: 'F2L Same Top Colors (Right)',
    category: 'F2L',
    notation: "U' R U' R' U R U R'",
    description: 'Hide corner in back-right to pair same-top-color pieces.',
    recognition: 'Top stickers match; corner white faces front.',
  },
  {
    id: 'f2l-same-top-front',
    name: 'F2L Same Top Colors (Front)',
    category: 'F2L',
    notation: "U F' U F U' F' U' F",
    description: 'Hide corner forward to pair matching top stickers.',
    recognition: 'Top stickers match; corner white faces right.',
  },
  {
    id: 'f2l-corner-in-slot-right',
    name: 'F2L Corner Solved, Edge Top',
    category: 'F2L',
    notation: "U R U' R' U' F' U F",
    description: 'Classic right-slot edge insertion keeping solved corner intact.',
    recognition: 'Corner solved in slot; edge aligned on front.',
  },
  {
    id: 'f2l-corner-twisted-slot',
    name: 'F2L Twisted Corner in Slot',
    category: 'F2L',
    notation: "R U' R' U R U' R'",
    description: 'Extract and re-orient a corner trapped in the front-right slot.',
    recognition: 'Corner in slot with white facing right; edge on top.',
  },
  {
    id: 'f2l-flipped-edge-slot',
    name: 'F2L Flipped Edge in Slot',
    category: 'F2L',
    notation: "R U' R' U F' U2 F U' R U R'",
    description: 'Fix an inverted edge already sitting in the front-right slot.',
    recognition: 'Corner solved in slot; edge in slot but flipped.',
  },
  {
    id: 'f2l-sledge-insert',
    name: 'F2L Sledgehammer Insert',
    category: 'F2L',
    notation: "R' F R F'",
    description: 'Fast 4-move Sledgehammer insertion that also influences EO.',
    recognition: 'Paired pieces at front-right ready for EO-preserving insert.',
  },
];
