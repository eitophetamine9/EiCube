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

import { COLOR_SCHEMES, ColorSchemeId } from './types';

const FACE_GRID_POS: Record<Face, [number, number]> = {
  U: [1, 0],
  L: [0, 1],
  F: [1, 1],
  R: [2, 1],
  B: [3, 1],
  D: [1, 2],
};

/**
 * Renders a crisp, theme-aware 2D unfolded 6-face SVG net for a scrambled 2x2, 3x3, or 4x4 cube.
 */
export function renderScrambleNetSvg(
  scramble: string,
  size: PreviewCubeSize,
  schemeId: ColorSchemeId = 'classic'
): string {
  const state = simulateScrambleCube(scramble, size);
  const net = extractAnySizeFaceNet(state);
  const palette = COLOR_SCHEMES[schemeId]?.cubeFaces ?? COLOR_SCHEMES.classic.cubeFaces;

  const facePx = 36;
  const faceGap = 4;
  const pad = 4;
  const cellGap = 1.4;
  const cellPx = (facePx - cellGap * (size - 1)) / size;
  const totalW = pad * 2 + facePx * 4 + faceGap * 3;
  const totalH = pad * 2 + facePx * 3 + faceGap * 2;

  const rects: string[] = [];
  for (const face of ['U', 'L', 'F', 'R', 'B', 'D'] as Face[]) {
    const [gx, gy] = FACE_GRID_POS[face];
    const ox = pad + gx * (facePx + faceGap);
    const oy = pad + gy * (facePx + faceGap);
    const cells = net[face];
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        const stickerFace = cells[r * size + c];
        const fill = palette[stickerFace] ?? '#ffffff';
        const x = (ox + c * (cellPx + cellGap)).toFixed(1);
        const y = (oy + r * (cellPx + cellGap)).toFixed(1);
        const w = cellPx.toFixed(1);
        rects.push(
          `<rect x="${x}" y="${y}" width="${w}" height="${w}" rx="1.6" fill="${fill}" stroke="rgba(0,0,0,0.28)" stroke-width="0.6" />`
        );
      }
    }
  }

  return `<svg class="scramble-preview-svg" viewBox="0 0 ${totalW} ${totalH}" width="${totalW}" height="${totalH}" role="img" aria-label="2D ${size}x${size} scrambled cube net preview">${rects.join('')}</svg>`;
}
