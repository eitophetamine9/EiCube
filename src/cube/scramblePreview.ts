import { CubeState } from './CubeState';
import { parseAlgorithm } from './notation';
import { resolveTurn } from './moves';

export type PreviewCubeSize = 2 | 3 | 4;

/**
 * Simulates a scramble notation sequence on a fresh solved NxN CubeState.
 */
export function simulateScrambleCube(scramble: string, size: PreviewCubeSize): CubeState {
  const state = new CubeState(size);
  const tokens = parseAlgorithm(scramble);
  for (const token of tokens) {
    const turn = resolveTurn(token, undefined, size);
    if (turn) {
      state.applyTurn(turn.axis, turn.layers, turn.angle);
    }
  }
  return state;
}

import { Face, FACE_NORMALS } from './types';

export type NxNFaceNet = Record<Face, Face[]>;

/**
 * Extracts all 6 faces as row-major Face[] arrays of length size*size for 2x2, 3x3, or 4x4.
 */
export function extractAnySizeFaceNet(state: CubeState): NxNFaceNet {
  const n = state.size;
  const maxCoord = (n - 1) / 2;
  const net: NxNFaceNet = {
    U: new Array<Face>(n * n).fill('U'),
    D: new Array<Face>(n * n).fill('D'),
    F: new Array<Face>(n * n).fill('F'),
    B: new Array<Face>(n * n).fill('B'),
    R: new Array<Face>(n * n).fill('R'),
    L: new Array<Face>(n * n).fill('L'),
  };

  const toIdx = (coord: number) => Math.max(0, Math.min(n - 1, Math.round(coord + maxCoord)));

  for (const cubie of state.cubies) {
    const [x, y, z] = cubie.position;
    for (const sticker of cubie.stickers) {
      const [nx, ny, nz] = sticker.normal;
      let face: Face | null = null;
      for (const f of ['U', 'D', 'F', 'B', 'R', 'L'] as Face[]) {
        const ref = FACE_NORMALS[f];
        if (Math.abs(nx - ref[0]) < 0.1 && Math.abs(ny - ref[1]) < 0.1 && Math.abs(nz - ref[2]) < 0.1) {
          face = f;
          break;
        }
      }
      if (!face) continue;

      let row = 0;
      let col = 0;
      if (face === 'U') {
        row = toIdx(z);
        col = toIdx(x);
      } else if (face === 'D') {
        row = toIdx(-z);
        col = toIdx(x);
      } else if (face === 'F') {
        row = toIdx(-y);
        col = toIdx(x);
      } else if (face === 'B') {
        row = toIdx(-y);
        col = toIdx(-x);
      } else if (face === 'R') {
        row = toIdx(-y);
        col = toIdx(-z);
      } else if (face === 'L') {
        row = toIdx(-y);
        col = toIdx(z);
      }
      net[face][row * n + col] = sticker.color;
    }
  }

  return net;
}
