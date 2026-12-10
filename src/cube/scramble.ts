import { Face } from './types';

const FACES: Face[] = ['U', 'D', 'L', 'R', 'F', 'B'];
const WIDE_FACES = ['Uw', 'Dw', 'Lw', 'Rw', 'Fw', 'Bw'];
const INNER_SLICES = ['2U', '2D', '2L', '2R', '2F', '2B', 'M', 'E', 'S'];
const SUFFIXES = ['', "'", '2'];

// Group faces by axis to avoid consecutive moves along the same axis (e.g. R L R)
const OPPOSITE_FACE: Record<string, string> = {
  U: 'D',
  D: 'U',
  L: 'R',
  R: 'L',
  F: 'B',
  B: 'F',
  M: 'R',
  E: 'U',
  S: 'B',
};

/**
 * Generates an authentic 4x4 scramble sequence including outer face moves,
 * wide double-layer moves, and inner middle slices (M, E, S, 2R..2B) to
 * thoroughly scramble both outer edges and inner middle centers.
 */
export function generate4x4Scramble(length: number = 38): string {
  const scramble: string[] = [];
  let prevBase = '';
  let secondPrevBase = '';

  for (let i = 0; i < length; i++) {
    // Distribute moves across depths:
    // ~40% outer face moves (U, D, L, R, F, B)
    // ~35% wide double-layer moves (Uw, Dw, Lw, Rw, Fw, Bw)
    // ~25% middle / inner slice moves (M, E, S, 2U, 2D, 2L, 2R, 2F, 2B)
    const rand = Math.random();
    let movePool: string[];
    if (rand < 0.40) {
      movePool = FACES;
    } else if (rand < 0.75) {
      movePool = WIDE_FACES;
    } else {
      movePool = INNER_SLICES;
    }

    const validMoves = movePool.filter((m) => {
      if (m === prevBase) return false;
      const cleanM = m.replace(/^[2w]/, '').replace(/[w]$/, '');
      const cleanPrev = prevBase.replace(/^[2w]/, '').replace(/[w]$/, '');
      const cleanSecond = secondPrevBase.replace(/^[2w]/, '').replace(/[w]$/, '');
      if (cleanM === cleanPrev) return false;
      if (
        cleanSecond &&
        cleanM === cleanSecond &&
        cleanPrev &&
        OPPOSITE_FACE[cleanM] === cleanPrev
      ) {
        return false;
      }
      return true;
    });

    const poolToUse = validMoves.length > 0 ? validMoves : movePool;
    const chosenBase = poolToUse[Math.floor(Math.random() * poolToUse.length)];
    const chosenSuffix = SUFFIXES[Math.floor(Math.random() * SUFFIXES.length)];

    scramble.push(`${chosenBase}${chosenSuffix}`);

    secondPrevBase = prevBase;
    prevBase = chosenBase;
  }

  return scramble.join(' ');
}

/**
 * Generates a valid standard scramble sequence for any cube size.
 * Automatically utilizes wide and middle slice moves for 4x4.
 */
export function generateScramble(length?: number, size: number = 3): string {
  if (size === 4) {
    return generate4x4Scramble(length ?? 38);
  }

  const actualLen = length ?? (size === 2 ? 14 : 22);
  const scramble: string[] = [];
  let prevFace: Face | null = null;
  let secondPrevFace: Face | null = null;

  for (let i = 0; i < actualLen; i++) {
    const validFaces = FACES.filter((face) => {
      if (face === prevFace) return false;
      if (
        secondPrevFace &&
        face === secondPrevFace &&
        prevFace &&
        OPPOSITE_FACE[face] === prevFace
      ) {
        return false;
      }
      return true;
    });

    const chosenFace = validFaces[Math.floor(Math.random() * validFaces.length)];
    const chosenSuffix = SUFFIXES[Math.floor(Math.random() * SUFFIXES.length)];

    scramble.push(`${chosenFace}${chosenSuffix}`);

    secondPrevFace = prevFace;
    prevFace = chosenFace;
  }

  return scramble.join(' ');
}

export type ScramblePuzzleType = '3x3' | '2x2' | '4x4' | 'pyraminx';

const CUBE_TOKEN_RE = /^(?:[RLUDFB]|[xyz])['2]?$/;
const CUBE4_TOKEN_RE = /^(?:2[RLUDFB]|[RLUDFBMESxyzrludfb](?:w)?)['2]?$/;
const PYRA_TOKEN_RE = /^[ULRBulrb][']?$/;

/**
 * Validates and normalizes a user-supplied custom scramble string for the given puzzle.
 */
export function parseCustomScramble(
  input: string,
  puzzle: ScramblePuzzleType = '3x3'
): { valid: boolean; moves: string[]; normalized: string; error?: string } {
  const rawTokens = input
    .trim()
    .split(/[\s,]+/)
    .filter(Boolean);

  if (rawTokens.length === 0) {
    return { valid: false, moves: [], normalized: '', error: 'Enter at least one move (e.g. R U R\' U\').' };
  }

  const validator =
    puzzle === 'pyraminx'
      ? PYRA_TOKEN_RE
      : puzzle === '4x4'
        ? CUBE4_TOKEN_RE
        : CUBE_TOKEN_RE;

  const invalid = rawTokens.filter((t) => !validator.test(t));
  if (invalid.length > 0) {
    return {
      valid: false,
      moves: [],
      normalized: '',
      error: `Invalid ${puzzle} move token(s): ${invalid.slice(0, 3).join(', ')}`,
    };
  }

  return {
    valid: true,
    moves: rawTokens,
    normalized: rawTokens.join(' '),
  };
}

function hashSeed(input: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function createMulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function getTodayDateKey(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Generates a deterministic daily scramble shared by all players for a given date & puzzle.
 */
export function generateDailyScramble(
  puzzle: ScramblePuzzleType,
  dateKey: string = getTodayDateKey()
): string {
  const rng = createMulberry32(hashSeed(`eicube-daily:${dateKey}:${puzzle}`));

  if (puzzle === 'pyraminx') {
    const layers = ['U', 'L', 'R', 'B'];
    const tips = ['u', 'l', 'r', 'b'];
    const pyraSuffix = ['', "'"];
    const moves: string[] = [];
    let prev = '';
    for (let i = 0; i < 11; i++) {
      const pool = layers.filter((l) => l !== prev);
      const chosen = pool[Math.floor(rng() * pool.length)];
      const suf = pyraSuffix[Math.floor(rng() * pyraSuffix.length)];
      moves.push(`${chosen}${suf}`);
      prev = chosen;
    }
    for (const tip of tips) {
      const r = rng();
      if (r < 0.34) moves.push(tip);
      else if (r < 0.68) moves.push(`${tip}'`);
    }
    return moves.join(' ');
  }

  if (puzzle === '4x4') {
    const scramble: string[] = [];
    let prevBase = '';
    let secondPrevBase = '';
    for (let i = 0; i < 36; i++) {
      const r = rng();
      const movePool = r < 0.42 ? FACES : r < 0.76 ? WIDE_FACES : INNER_SLICES;
      const valid = movePool.filter((m) => {
        const cleanM = m.replace(/^[2w]/, '').replace(/[w]$/, '');
        const cleanPrev = prevBase.replace(/^[2w]/, '').replace(/[w]$/, '');
        const cleanSecond = secondPrevBase.replace(/^[2w]/, '').replace(/[w]$/, '');
        if (cleanM === cleanPrev) return false;
        if (cleanSecond && cleanM === cleanSecond && cleanPrev && OPPOSITE_FACE[cleanM] === cleanPrev) {
          return false;
        }
        return true;
      });
      const pool = valid.length > 0 ? valid : movePool;
      const base = pool[Math.floor(rng() * pool.length)];
      const suf = SUFFIXES[Math.floor(rng() * SUFFIXES.length)];
      scramble.push(`${base}${suf}`);
      secondPrevBase = prevBase;
      prevBase = base;
    }
    return scramble.join(' ');
  }

  const length = puzzle === '2x2' ? 11 : 20;
  const scramble: string[] = [];
  let prevFace: Face | null = null;
  let secondPrevFace: Face | null = null;
  for (let i = 0; i < length; i++) {
    const valid = FACES.filter((face) => {
      if (face === prevFace) return false;
      if (secondPrevFace && face === secondPrevFace && prevFace && OPPOSITE_FACE[face] === prevFace) {
        return false;
      }
      return true;
    });
    const chosen = valid[Math.floor(rng() * valid.length)];
    const suf = SUFFIXES[Math.floor(rng() * SUFFIXES.length)];
    scramble.push(`${chosen}${suf}`);
    secondPrevFace = prevFace;
    prevFace = chosen;
  }
  return scramble.join(' ');
}
