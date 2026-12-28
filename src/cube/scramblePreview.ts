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
