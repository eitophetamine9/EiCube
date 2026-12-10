export type HoldState = 'idle' | 'holding' | 'ready';

export interface WcaInspectionSnapshot {
  active: boolean;
  remainingSec: number;
  penalty: 'none' | '+2' | 'DNF';
  cue8Fired: boolean;
  cue12Fired: boolean;
}

export const WCA_HOLD_THRESHOLD_MS = 300;
export const WCA_INSPECTION_DURATION_MS = 15_000;

/**
 * Pure state engine for WCA hold-to-ready timing and 15-second inspection cues.
 */
export class WcaTimerStateMachine {
  private holdState: HoldState = 'idle';
  private holdStartedAt: number = 0;
  private inspectionStartedAt: number | null = null;
  private cue8Fired: boolean = false;
  private cue12Fired: boolean = false;

  getHoldState(): HoldState {
    return this.holdState;
  }

  beginHold(nowMs: number = performance.now()): HoldState {
    this.holdStartedAt = nowMs;
    this.holdState = 'holding';
    return this.holdState;
  }

  evaluateHold(nowMs: number = performance.now()): HoldState {
    if (this.holdState === 'holding' && nowMs - this.holdStartedAt >= WCA_HOLD_THRESHOLD_MS) {
      this.holdState = 'ready';
    }
    return this.holdState;
  }

  releaseHold(nowMs: number = performance.now()): boolean {
    const finalState = this.evaluateHold(nowMs);
    this.holdState = 'idle';
    this.holdStartedAt = 0;
    return finalState === 'ready';
  }

  cancelHold(): void {
    this.holdState = 'idle';
    this.holdStartedAt = 0;
  }

  startInspection(nowMs: number = performance.now()): void {
    this.inspectionStartedAt = nowMs;
    this.cue8Fired = false;
    this.cue12Fired = false;
  }

  stopInspection(): void {
    this.inspectionStartedAt = null;
    this.cue8Fired = false;
    this.cue12Fired = false;
  }

  isInspecting(): boolean {
    return this.inspectionStartedAt !== null;
  }

  tickInspection(nowMs: number = performance.now()): {
    snapshot: WcaInspectionSnapshot;
    triggeredCue: '8s' | '12s' | null;
  } {
    if (this.inspectionStartedAt === null) {
      return {
        snapshot: {
          active: false,
          remainingSec: 15,
          penalty: 'none',
          cue8Fired: false,
          cue12Fired: false,
        },
        triggeredCue: null,
      };
    }

    const elapsedMs = Math.max(0, nowMs - this.inspectionStartedAt);
    const remainingSec = Math.ceil((WCA_INSPECTION_DURATION_MS - elapsedMs) / 1000);

    let triggeredCue: '8s' | '12s' | null = null;
    if (!this.cue8Fired && elapsedMs >= 8000) {
      this.cue8Fired = true;
      triggeredCue = '8s';
    } else if (!this.cue12Fired && elapsedMs >= 12000) {
      this.cue12Fired = true;
      triggeredCue = '12s';
    }

    let penalty: 'none' | '+2' | 'DNF' = 'none';
    if (elapsedMs >= 17_000) {
      penalty = 'DNF';
    } else if (elapsedMs >= 15_000) {
      penalty = '+2';
    }

    return {
      snapshot: {
        active: true,
        remainingSec,
        penalty,
        cue8Fired: this.cue8Fired,
        cue12Fired: this.cue12Fired,
      },
      triggeredCue,
    };
  }
}
