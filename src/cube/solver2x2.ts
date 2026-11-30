import { Face, Vector3Tuple, CubieState, StickerState, FACE_NORMALS } from './types';
import { CubeState } from './CubeState';
import { resolveTurn } from './moves';
import { SolveResult, SolveStage } from './solver3x3';

export type FaceStickers2x2Net = Record<Face, Face[]>;

const FACES: Face[] = ['U', 'D', 'F', 'B', 'R', 'L'];

export const FACE_2X2_SLOTS: Record<Face, Vector3Tuple[]> = {
  U: [
    [-0.5, 0.5, -0.5], [0.5, 0.5, -0.5],
    [-0.5, 0.5, 0.5], [0.5, 0.5, 0.5],
  ],
  D: [
    [-0.5, -0.5, 0.5], [0.5, -0.5, 0.5],
    [-0.5, -0.5, -0.5], [0.5, -0.5, -0.5],
  ],
  F: [
    [-0.5, 0.5, 0.5], [0.5, 0.5, 0.5],
    [-0.5, -0.5, 0.5], [0.5, -0.5, 0.5],
  ],
  B: [
    [0.5, 0.5, -0.5], [-0.5, 0.5, -0.5],
    [0.5, -0.5, -0.5], [-0.5, -0.5, -0.5],
  ],
  R: [
    [0.5, 0.5, 0.5], [0.5, 0.5, -0.5],
    [0.5, -0.5, 0.5], [0.5, -0.5, -0.5],
  ],
  L: [
    [-0.5, 0.5, -0.5], [-0.5, 0.5, 0.5],
    [-0.5, -0.5, -0.5], [-0.5, -0.5, 0.5],
  ],
};

export function createSolved2x2Net(): FaceStickers2x2Net {
  return {
    U: Array(4).fill('U'),
    D: Array(4).fill('D'),
    F: Array(4).fill('F'),
    B: Array(4).fill('B'),
    R: Array(4).fill('R'),
    L: Array(4).fill('L'),
  };
}

export function extract2x2FaceNet(cube: CubeState): FaceStickers2x2Net {
  if (cube.size !== 2) {
    throw new Error('extract2x2FaceNet only supports 2x2 cubes');
  }
  const net = createSolved2x2Net();
  for (const face of FACES) {
    const expectedNormal = FACE_NORMALS[face];
    net[face] = FACE_2X2_SLOTS[face].map(([sx, sy, sz]) => {
      const cubie = cube.cubies.find(
        (c) =>
          Math.abs(c.coords[0] - sx) < 0.05 &&
          Math.abs(c.coords[1] - sy) < 0.05 &&
          Math.abs(c.coords[2] - sz) < 0.05
      );
      const sticker = cubie?.stickers.find(
        (s) =>
          Math.abs(s.normal[0] - expectedNormal[0]) < 0.05 &&
          Math.abs(s.normal[1] - expectedNormal[1]) < 0.05 &&
          Math.abs(s.normal[2] - expectedNormal[2]) < 0.05
      );
      return sticker ? sticker.color : face;
    });
  }
  return net;
}

export function create2x2FromFaceNet(net: FaceStickers2x2Net): CubeState {
  const stickerMap = new Map<string, StickerState[]>();
  for (const face of FACES) {
    const normal = FACE_NORMALS[face];
    const slots = FACE_2X2_SLOTS[face];
    const colors = net[face];
    slots.forEach(([x, y, z], idx) => {
      const key = `${x},${y},${z}`;
      const list = stickerMap.get(key) || [];
      list.push({
        normal: [...normal] as Vector3Tuple,
        color: colors[idx] || face,
      });
      stickerMap.set(key, list);
    });
  }

  const cubies: CubieState[] = [];
  for (const x of [-0.5, 0.5]) {
    for (const y of [-0.5, 0.5]) {
      for (const z of [-0.5, 0.5]) {
        cubies.push({
          id: `cubie_${x}_${y}_${z}`,
          coords: [x, y, z],
          stickers: stickerMap.get(`${x},${y},${z}`) || [],
        });
      }
    }
  }
  return new CubeState(2, cubies);
}

const BASE_IDX_2X2: Record<Face, number> = { U: 0, D: 4, F: 8, B: 12, R: 16, L: 20 };
const idx2 = (f: Face, s: number) => BASE_IDX_2X2[f] + s;

const CORNER_2X2_DEFS: Array<{ name: string; pos: [number, number, number]; solved: [Face, Face, Face] }> = [
  { name: 'UFR', pos: [idx2('U', 3), idx2('F', 1), idx2('R', 0)], solved: ['U', 'F', 'R'] },
  { name: 'URB', pos: [idx2('U', 1), idx2('R', 1), idx2('B', 0)], solved: ['U', 'R', 'B'] },
  { name: 'UBL', pos: [idx2('U', 0), idx2('B', 1), idx2('L', 0)], solved: ['U', 'B', 'L'] },
  { name: 'ULF', pos: [idx2('U', 2), idx2('L', 1), idx2('F', 0)], solved: ['U', 'L', 'F'] },
  { name: 'DRF', pos: [idx2('D', 1), idx2('R', 2), idx2('F', 3)], solved: ['D', 'R', 'F'] },
  { name: 'DFL', pos: [idx2('D', 0), idx2('F', 2), idx2('L', 3)], solved: ['D', 'F', 'L'] },
  { name: 'DLB', pos: [idx2('D', 2), idx2('L', 2), idx2('B', 3)], solved: ['D', 'L', 'B'] },
  { name: 'DBR', pos: [idx2('D', 3), idx2('B', 2), idx2('R', 3)], solved: ['D', 'B', 'R'] },
];

const OPPOSITE_2X2: Record<Face, Face> = { U: 'D', D: 'U', F: 'B', B: 'F', R: 'L', L: 'R' };
const URF_MOVES = ['U', "U'", 'U2', 'R', "R'", 'R2', 'F', "F'", 'F2'] as const;
type Move2x2 = (typeof URF_MOVES)[number];

function build2x2Perms(): Record<Move2x2, number[]> {
  const slotByKey = new Map<string, number>();
  for (const f of FACES) {
    FACE_2X2_SLOTS[f].forEach(([x, y, z], i) => {
      slotByKey.set(`${f}:${x},${y},${z}`, idx2(f, i));
    });
  }

  const baseCube = new CubeState(2);
  const perms = {} as Record<Move2x2, number[]>;
  for (const move of URF_MOVES) {
    const turn = resolveTurn(move, undefined, 2);
    const tagged = baseCube.cubies.map((c) => ({
      id: c.id,
      coords: [...c.coords] as Vector3Tuple,
      stickers: c.stickers.map((s) => {
        let f: Face = 'U';
        if (s.normal[1] > 0.5) f = 'U';
        else if (s.normal[1] < -0.5) f = 'D';
        else if (s.normal[2] > 0.5) f = 'F';
        else if (s.normal[2] < -0.5) f = 'B';
        else if (s.normal[0] > 0.5) f = 'R';
        else f = 'L';
        return {
          normal: [...s.normal] as Vector3Tuple,
          color: String(slotByKey.get(`${f}:${c.coords[0]},${c.coords[1]},${c.coords[2]}`)!) as unknown as Face,
        };
      }),
    }));
    const temp = new CubeState(2, tagged);
    temp.applyTurn(turn.axis, turn.layers, turn.angle);
    const perm = new Array<number>(24);
    for (const c of temp.cubies) {
      for (const s of c.stickers) {
        let f: Face = 'U';
        if (s.normal[1] > 0.5) f = 'U';
        else if (s.normal[1] < -0.5) f = 'D';
        else if (s.normal[2] > 0.5) f = 'F';
        else if (s.normal[2] < -0.5) f = 'B';
        else if (s.normal[0] > 0.5) f = 'R';
        else f = 'L';
        perm[slotByKey.get(`${f}:${c.coords[0]},${c.coords[1]},${c.coords[2]}`)!] = Number(s.color);
      }
    }
    perms[move] = perm;
  }
  return perms;
}

const PERMS_2X2 = build2x2Perms();

function net2x2ToKey(net: FaceStickers2x2Net): string {
  return FACES.map((f) => net[f].join('')).join('');
}

function applyMoveKey2x2(key: string, move: Move2x2): string {
  const p = PERMS_2X2[move];
  let out = '';
  for (let i = 0; i < 24; i++) out += key[p[i]];
  return out;
}

function invert2x2Move(m: string): Move2x2 {
  if (m.endsWith('2')) return m as Move2x2;
  if (m.endsWith("'")) return m.slice(0, -1) as Move2x2;
  return `${m}'` as Move2x2;
}

export function validate2x2FaceNet(net: FaceStickers2x2Net): { valid: boolean; diagnostics: string[] } {
  const diagnostics: string[] = [];
  const counts: Record<Face, number> = { U: 0, D: 0, F: 0, B: 0, R: 0, L: 0 };

  for (const face of FACES) {
    const arr = net[face];
    if (!arr || arr.length !== 4) {
      return { valid: false, diagnostics: [`Face ${face} must have 4 stickers.`] };
    }
    arr.forEach((c) => counts[c]++);
  }

  const off = FACES.filter((f) => counts[f] !== 4).map((f) => `${f}: ${counts[f]}/4`);
  if (off.length > 0) {
    return { valid: false, diagnostics: [`2x2 sticker count mismatch (${off.join(', ')}). Tap a sticker on the 2D net to fix.`] };
  }

  const key = net2x2ToKey(net);
  const seen = new Set<number>();
  let twistSum = 0;

  for (let i = 0; i < CORNER_2X2_DEFS.length; i++) {
    const [c0, c1, c2] = CORNER_2X2_DEFS[i].pos.map((p) => key[p] as Face);
    let found = -1;
    let twist = 0;
    for (let k = 0; k < CORNER_2X2_DEFS.length; k++) {
      const [s0, s1, s2] = CORNER_2X2_DEFS[k].solved;
      if (c0 === s0 && c1 === s1 && c2 === s2) { found = k; twist = 0; break; }
      if (c0 === s2 && c1 === s0 && c2 === s1) { found = k; twist = 1; break; }
      if (c0 === s1 && c1 === s2 && c2 === s0) { found = k; twist = 2; break; }
    }
    if (found === -1) {
      diagnostics.push(`Impossible 2x2 corner at ${CORNER_2X2_DEFS[i].name} (${c0}-${c1}-${c2}).`);
    } else if (seen.has(found)) {
      diagnostics.push(`Duplicate 2x2 corner ${CORNER_2X2_DEFS[found].name}.`);
    } else {
      seen.add(found);
      twistSum += twist;
    }
  }

  if (diagnostics.length > 0) return { valid: false, diagnostics };
  if (twistSum % 3 !== 0) {
    diagnostics.push('2x2 corner twist parity error: one corner is twisted impossibly.');
  }

  return { valid: diagnostics.length === 0, diagnostics };
}

/**
 * Optimal bidirectional BFS solver for 2x2 using {U, R, F} (which preserves DBL anchor).
 */
export function solveCube2x2(net: FaceStickers2x2Net): SolveResult {
  const val = validate2x2FaceNet(net);
  if (!val.valid) {
    return { solvable: false, alreadySolved: false, diagnostics: val.diagnostics, stages: [], moves: [] };
  }

  const cubeCheck = create2x2FromFaceNet(net);
  if (cubeCheck.isSolved(false)) {
    return { solvable: true, alreadySolved: true, diagnostics: [], stages: [], moves: [] };
  }

  const startKey = net2x2ToKey(net);
  // Target solved face colors are uniquely fixed by the untouched DBL corner!
  const dCol = startKey[idx2('D', 2)] as Face;
  const lCol = startKey[idx2('L', 2)] as Face;
  const bCol = startKey[idx2('B', 3)] as Face;
  const uCol = OPPOSITE_2X2[dCol];
  const rCol = OPPOSITE_2X2[lCol];
  const fCol = OPPOSITE_2X2[bCol];

  const targetKey = [
    uCol.repeat(4),
    dCol.repeat(4),
    fCol.repeat(4),
    bCol.repeat(4),
    rCol.repeat(4),
    lCol.repeat(4),
  ].join('');

  if (startKey === targetKey) {
    return { solvable: true, alreadySolved: true, diagnostics: [], stages: [], moves: [] };
  }

  const fwd = new Map<string, string[]>([[startKey, []]]);
  const bwd = new Map<string, string[]>([[targetKey, []]]);
  let fwdFrontier: string[] = [startKey];
  let bwdFrontier: string[] = [targetKey];

  let foundSeq: string[] | null = null;

  for (let depth = 0; depth < 6 && !foundSeq; depth++) {
    // Expand forward
    const nextFwd: string[] = [];
    for (const k of fwdFrontier) {
      const path = fwd.get(k)!;
      const lastBase = path.length > 0 ? path[path.length - 1][0] : '';
      for (const m of URF_MOVES) {
        if (m[0] === lastBase) continue;
        const nk = applyMoveKey2x2(k, m);
        if (!fwd.has(nk)) {
          const np = [...path, m];
          fwd.set(nk, np);
          if (bwd.has(nk)) {
            const revTail = [...bwd.get(nk)!].reverse().map(invert2x2Move);
            foundSeq = [...np, ...revTail];
            break;
          }
          nextFwd.push(nk);
        }
      }
      if (foundSeq) break;
    }
    fwdFrontier = nextFwd;
    if (foundSeq) break;

    // Expand backward
    const nextBwd: string[] = [];
    for (const k of bwdFrontier) {
      const path = bwd.get(k)!;
      const lastBase = path.length > 0 ? path[path.length - 1][0] : '';
      for (const m of URF_MOVES) {
        if (m[0] === lastBase) continue;
        const nk = applyMoveKey2x2(k, m);
        if (!bwd.has(nk)) {
          const np = [...path, m];
          bwd.set(nk, np);
          if (fwd.has(nk)) {
            const revTail = [...np].reverse().map(invert2x2Move);
            foundSeq = [...fwd.get(nk)!, ...revTail];
            break;
          }
          nextBwd.push(nk);
        }
      }
      if (foundSeq) break;
    }
    bwdFrontier = nextBwd;
  }

  if (!foundSeq) {
    return {
      solvable: false,
      alreadySolved: false,
      diagnostics: ['Could not solve 2x2 state — check corner sticker orientation.'],
      stages: [],
      moves: [],
    };
  }

  const splitIdx = Math.ceil(foundSeq.length / 2);
  const stages: SolveStage[] = [];
  if (foundSeq.length <= 4) {
    stages.push({
      id: 'stage-2x2-finish',
      title: 'Step 1: Direct 2x2 Finish',
      hint: 'Execute these optimal U/R/F moves while keeping the bottom-back-left corner anchored.',
      moves: foundSeq,
    });
  } else {
    stages.push({
      id: 'stage-2x2-first',
      title: 'Step 1: Align First Layer',
      hint: 'Position and orient the first 2x2 layer relative to the anchored corner.',
      moves: foundSeq.slice(0, splitIdx),
    });
    stages.push({
      id: 'stage-2x2-last',
      title: 'Step 2: Solve Last Layer',
      hint: 'Finish orienting and permuting the remaining 2x2 corners.',
      moves: foundSeq.slice(splitIdx),
    });
  }

  return {
    solvable: true,
    alreadySolved: false,
    diagnostics: [],
    stages,
    moves: foundSeq,
  };
}
