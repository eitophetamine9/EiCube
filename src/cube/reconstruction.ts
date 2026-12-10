import { CubeState, extractFaceNet } from './CubeState';
import { parseAlgorithm } from './notation';
import { resolveTurn } from './moves';
import { Face } from './types';
import type { SolveMoveLog } from '../ui/sessionStats';

export type CfopPhaseName = 'Cross' | 'F2L' | 'OLL' | 'PLL';

export interface CfopPhaseSplit {
  phase: CfopPhaseName;
  moves: number;
  durationMs: number;
  endMoveIndex: number;
  tps: number;
}

export interface SolveAnalysis {
  totalMoves: number;
  totalMs: number;
  tps: number;
  splits: CfopPhaseSplit[];
}

function isFaceUniform(faceArr: Face[]): boolean {
  const c = faceArr[4];
  return faceArr.every((s) => s === c);
}

function isBottomCrossSolved(net: Record<Face, Face[]>): boolean {
  const dCenter = net.D[4];
  if (net.D[1] !== dCenter || net.D[3] !== dCenter || net.D[5] !== dCenter || net.D[7] !== dCenter) {
    return false;
  }
  return (
    net.F[7] === net.F[4] &&
    net.R[7] === net.R[4] &&
    net.B[7] === net.B[4] &&
    net.L[7] === net.L[4]
  );
}

function isF2LSolved(net: Record<Face, Face[]>): boolean {
  if (!isFaceUniform(net.D)) return false;
  const sideFaces: Face[] = ['F', 'R', 'B', 'L'];
  for (const f of sideFaces) {
    const center = net[f][4];
    for (let i = 3; i < 9; i++) {
      if (net[f][i] !== center) return false;
    }
  }
  return true;
}

function isOllSolved(net: Record<Face, Face[]>): boolean {
  return isF2LSolved(net) && isFaceUniform(net.U);
}

/**
 * Simulates a 3x3 scramble + timestamped move timeline to extract CFOP phase splits.
 */
export function analyzeCfopSolve(
  scramble: string | undefined,
  moveLog: SolveMoveLog[],
  totalMs: number
): SolveAnalysis {
  const totalMoves = moveLog.length;
  const safeTotalMs = Math.max(1, totalMs);
  const overallTps = Math.round((totalMoves / (safeTotalMs / 1000)) * 100) / 100;

  if (totalMoves === 0 || !scramble) {
    return { totalMoves, totalMs, tps: overallTps, splits: [] };
  }

  const state = new CubeState(3);
  for (const m of parseAlgorithm(scramble)) {
    const turn = resolveTurn(m.notation, 3);
    if (turn) state.applyTurn(turn.axis, turn.layers, turn.angle);
  }

  let crossIdx = -1;
  let f2lIdx = -1;
  let ollIdx = -1;
  let pllIdx = -1;

  for (let i = 0; i < moveLog.length; i++) {
    const parsed = parseAlgorithm(moveLog[i].move);
    for (const m of parsed) {
      const turn = resolveTurn(m.notation, 3);
      if (turn) state.applyTurn(turn.axis, turn.layers, turn.angle);
    }

    const net = extractFaceNet(state);
    if (crossIdx === -1 && isBottomCrossSolved(net)) crossIdx = i;
    if (f2lIdx === -1 && isF2LSolved(net)) {
      if (crossIdx === -1) crossIdx = i;
      f2lIdx = i;
    }
    if (ollIdx === -1 && isOllSolved(net)) {
      if (f2lIdx === -1) f2lIdx = i;
      if (crossIdx === -1) crossIdx = i;
      ollIdx = i;
    }
    if (pllIdx === -1 && state.isSolved()) {
      if (ollIdx === -1) ollIdx = i;
      if (f2lIdx === -1) f2lIdx = i;
      if (crossIdx === -1) crossIdx = i;
      pllIdx = i;
    }
  }

  const splits: CfopPhaseSplit[] = [];
  const milestones: Array<{ phase: CfopPhaseName; idx: number }> = [
    { phase: 'Cross', idx: crossIdx },
    { phase: 'F2L', idx: f2lIdx },
    { phase: 'OLL', idx: ollIdx },
    { phase: 'PLL', idx: pllIdx === -1 ? moveLog.length - 1 : pllIdx },
  ];

  let prevIdx = -1;
  let prevMs = 0;

  for (const m of milestones) {
    if (m.idx < 0 || m.idx < prevIdx) continue;
    const moves = m.idx - prevIdx;
    const endMs = moveLog[m.idx]?.elapsedMs ?? totalMs;
    const durationMs = Math.max(0, endMs - prevMs);
    const tps = durationMs > 0 ? Math.round((moves / (durationMs / 1000)) * 10) / 10 : 0;
    splits.push({
      phase: m.phase,
      moves,
      durationMs,
      endMoveIndex: m.idx,
      tps,
    });
    prevIdx = m.idx;
    prevMs = endMs;
  }

  return {
    totalMoves,
    totalMs,
    tps: overallTps,
    splits,
  };
}
