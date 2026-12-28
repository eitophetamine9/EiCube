import { RubiksCubeScene } from '../render/RubiksCubeScene';
import { generateDailyScramble, generateScramble, getTodayDateKey, parseCustomScramble } from '../cube/scramble';
import { generatePyraminxScramble } from '../cube/pyraminxState';
import { invertMove, parseAlgorithm } from '../cube/notation';
import { SettingsManager, formatKeyCode } from './settings';
import { toast } from './toast';
import { SessionStatsManager, SolveMoveLog, SolvePenalty, SolveRecord, formatSolveTime } from './sessionStats';
import { DrillCaseSelection, DrillModal } from './drillModal';
import { ReplayController } from './replayModal';
import { AlgLabModal } from './algLabModal';
import { invertAlgorithm } from '../cube/notation';
import { COLOR_SCHEMES, ColorSchemeId } from '../cube/types';
import { applyTheme, getStoredTheme, ThemeMode } from './theme';
import { soundEngine, TURN_SOUND_PROFILES, TurnSoundProfile } from '../audio/soundEngine';
import { getMoveGroupsForPuzzle, getPuzzleDisplayName, renderPairGridMarkup } from './movePad';
import { formatMoveCountLabel, renderHistoryListMarkup } from './historyPanel';
import { buildScrambleShareUrl, updateScrambleBannerDom } from './scrambleBanner';
import { renderScrambleNetSvg } from '../cube/scramblePreview';
import { buildDrillBannerViewModel } from './drillBanner';
import { hasActiveStudioTool } from './toolsPopover';
import { WcaTimerStateMachine } from './timerController';
import { getDailyResult, recordDailySolve } from './dailyChallenge';
import { loadDrillMastery, recordDrillAttempt } from './drillMastery';
import { CrossChallenge, generateCrossChallenge, isWhiteCrossSolved, scoreCrossEfficiency } from '../cube/crossTrainer';

export type TrainerPuzzleType = '3x3' | '2x2' | '4x4' | 'pyraminx';

export class ControlsManager {
  private container: HTMLElement;
  private scene: RubiksCubeScene;
  private settings: SettingsManager;
  private statsManager: SessionStatsManager;
  private drillModal: DrillModal;
  private algLabModal: AlgLabModal;
  private replayController: ReplayController;
  private isReplaying: boolean = false;
  private userTurnSpeedMs: number = 200;
  private activePuzzle: TrainerPuzzleType = '3x3';
  private activeMoveGroup: string = 'faces';
  private currentScramble: string = '';
  private onPuzzleChange?: (puzzle: TrainerPuzzleType) => void;
  private onExecuteMoveDirect?: (move: string, isScramble?: boolean) => void;
  private onSpeedChange?: (speedMs: number) => void;
  private wcaMachine: WcaTimerStateMachine = new WcaTimerStateMachine();
  private isDailyChallengeActive: boolean = false;
  private scramblePreviewOpen: boolean = false;
  private moveHistory: string[] = [];
  private solveMoveLog: SolveMoveLog[] = [];
  private pendingUndoSkipCount: number = 0;

  // Timer & WCA 15s Inspection state
  private timerInterval: number | null = null;
  private timerStartTime: number = 0;
  private timerElapsedMs: number = 0;
  private isTimerRunning: boolean = false;
  private isAwaitingFirstMoveAfterScramble: boolean = false;
  private spaceHoldState: 'idle' | 'holding' | 'ready' = 'idle';
  private spaceHoldTimer: number | null = null;
  private isSpaceTimerBound: boolean = false;
  private wcaInspectionEnabled: boolean = false;
  private isInspecting: boolean = false;
  private inspectionInterval: number | null = null;
  private inspectionStartTime: number = 0;
  private pendingPenalty: SolvePenalty = 'OK';

  // Drill & Hint state
  private activeDrill: DrillCaseSelection | null = null;
  private activeCrossChallenge: CrossChallenge | null = null;
  private drillStepIndex: number = 0;
  private drillHintRevealed: boolean = false;
  private hintEnabled: boolean = false;
  private toolsPopoverOpen: boolean = false;

  constructor(
    container: HTMLElement,
    scene: RubiksCubeScene,
    settings: SettingsManager,
    callbacks?: {
      onPuzzleChange?: (puzzle: TrainerPuzzleType) => void;
      onExecuteMoveDirect?: (move: string, isScramble?: boolean) => void;
      onSpeedChange?: (speedMs: number) => void;
    }
  ) {
    this.container = container;
    this.scene = scene;
    this.settings = settings;
    this.onPuzzleChange = callbacks?.onPuzzleChange;
    this.onExecuteMoveDirect = callbacks?.onExecuteMoveDirect;
    this.onSpeedChange = callbacks?.onSpeedChange;

    this.statsManager = new SessionStatsManager(
      () => {
        this.refreshStatsPill();
      },
      (puzzle, scramble) => {
        if (puzzle !== this.activePuzzle && (puzzle === '3x3' || puzzle === '2x2' || puzzle === '4x4' || puzzle === 'pyraminx')) {
          this.setTrainerPuzzle(puzzle);
        }
        this.applyCustomScramble(scramble);
      },
      (record) => {
        this.openReplay(record);
      }
    );

    this.replayController = new ReplayController({
      onApplyScrambleInstant: (puzzle, scramble) => {
        this.applyReplayState(puzzle, scramble, [], 0);
      },
      onStepForward: (puzzle, move, speedMs) => {
        this.runReplayMove(puzzle, move, speedMs);
      },
      onStepBackward: (puzzle, move, speedMs) => {
        this.runReplayMove(puzzle, invertMove(move), speedMs);
      },
      onSeekToIndex: (puzzle, scramble, moves, targetIndex) => {
        this.applyReplayState(puzzle, scramble, moves, targetIndex);
      },
      onClose: () => {
        this.isReplaying = false;
        this.scene.setSpeed(this.userTurnSpeedMs);
        this.onSpeedChange?.(this.userTurnSpeedMs);
      },
    });

    this.drillModal = new DrillModal(
      (selection) => {
        this.startDrillCase(selection);
      },
      (challenge) => {
        this.startCrossChallenge(challenge);
      }
    );

    this.algLabModal = new AlgLabModal({
      onRunAlgorithm: (notation) => {
        if (this.activePuzzle === 'pyraminx') {
          this.setTrainerPuzzle('3x3');
        }
        const moves = parseAlgorithm(notation);
        if (moves.length > 0) {
          this.scene.executeAlgorithm(moves, false, false);
          toast.show(`Executed: ${notation}`);
        }
      },
      onSetupInverse: (notation) => {
        if (this.activePuzzle === 'pyraminx') {
          this.setTrainerPuzzle('3x3');
        }
        const inv = invertAlgorithm(notation);
        this.applyCustomScramble(inv);
        toast.show('Applied inverse setup — practice executing your algorithm!');
      },
    });

    this.render();
    this.setupSpacebarTimer();
  }

  public isAnyModalOpen(): boolean {
    return (
      this.statsManager.isOpen() ||
      this.drillModal.isOpen() ||
      this.algLabModal.isOpen() ||
      this.replayController.isOpen()
    );
  }

  public openReplay(record: SolveRecord): void {
    const pz = record.puzzle as TrainerPuzzleType;
    if (pz !== this.activePuzzle && (pz === '3x3' || pz === '2x2' || pz === '4x4' || pz === 'pyraminx')) {
      this.setTrainerPuzzle(pz);
    }
    this.resetTimer();
    this.isReplaying = true;
    this.replayController.open(record);
  }

  private applyReplayState(puzzle: string, scramble: string, moves: string[], targetIndex: number): void {
    this.isReplaying = true;
    if (puzzle === 'pyraminx') {
      this.onExecuteMoveDirect?.('RESET', true);
      const allTokens = [
        ...(scramble ? scramble.split(/\s+/).filter(Boolean) : []),
        ...moves.slice(0, targetIndex),
      ];
      allTokens.forEach((t) => this.onExecuteMoveDirect?.(t, true));
      return;
    }
    this.scene.resetCube();
    const combined = [scramble, ...moves.slice(0, targetIndex)].filter(Boolean).join(' ');
    const parsed = parseAlgorithm(combined);
    if (parsed.length > 0) {
      this.scene.executeAlgorithm(parsed, true, false);
    }
  }

  private runReplayMove(puzzle: string, move: string, speedMs: number): void {
    this.isReplaying = true;
    if (puzzle === 'pyraminx') {
      this.onSpeedChange?.(speedMs);
      this.onExecuteMoveDirect?.(move, false);
      return;
    }
    this.scene.setSpeed(speedMs);
    this.scene.executeMove(move, false);
  }

  getActivePuzzle(): TrainerPuzzleType {
    return this.activePuzzle;
  }

  openToolsPopover(): void {
    this.toolsPopoverOpen = true;
    const popover = this.container.querySelector<HTMLElement>('#tools-popover');
    const trigger = this.container.querySelector<HTMLButtonElement>('#btn-tools-menu');
    if (popover) popover.style.display = 'flex';
    popover?.classList.add('is-open');
    trigger?.setAttribute('aria-expanded', 'true');
  }

  setTrainerPuzzle(puzzle: TrainerPuzzleType, skipNotify: boolean = false): void {
    if (this.activePuzzle === puzzle) return;
    if (this.spaceHoldTimer !== null) {
      clearTimeout(this.spaceHoldTimer);
      this.spaceHoldTimer = null;
    }
    this.spaceHoldState = 'idle';
    this.activeDrill = null;
    this.activeCrossChallenge = null;
    this.drillStepIndex = 0;
    this.drillHintRevealed = false;
    this.currentScramble = '';
    this.isDailyChallengeActive = false;
    this.scramblePreviewOpen = false;
    this.activePuzzle = puzzle;
    this.activeMoveGroup = puzzle === 'pyraminx' ? 'layers' : 'faces';
    this.isDailyChallengeActive = false;
    const labelEl = this.container.querySelector<HTMLElement>('.scramble-label');
    if (labelEl) labelEl.textContent = 'Scramble:';
    this.clearHistory();
    this.resetTimer();
    this.render();
    if (!skipNotify) {
      this.onPuzzleChange?.(puzzle);
    }
  }

  private render(): void {
    const keybinds = this.settings.getKeybinds();

    const getBindDisplay = (action: string) => {
      const code = keybinds[action];
      if (code) return formatKeyCode(code);
      if (action.endsWith("'")) {
        const base = action.slice(0, -1);
        const baseCode = keybinds[base];
        return baseCode ? `⇧${formatKeyCode(baseCode)}` : '-';
      }
      return '-';
    };

    this.container.innerHTML = `
      <div class="trainer-viewport-overlay">
        <div class="trainer-top-stack">
        <!-- Top Floating Status Bar -->
        <div class="floating-top-bar">
          <!-- Choose Puzzle Dropdown inside Trainer -->
          <div class="puzzle-dropdown-wrap" id="puzzle-dropdown-wrap">
            <button type="button" id="btn-puzzle-dropdown" class="btn btn-sm btn-secondary btn-puzzle-dropdown"
              aria-haspopup="menu" aria-expanded="false" aria-controls="puzzle-dropdown-menu">
              <span>Choose Puzzle:</span>
              <strong>${this.getPuzzleDisplayName()}</strong>
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <polyline points="6 9 12 15 18 9"></polyline>
              </svg>
            </button>
            <div id="puzzle-dropdown-menu" class="puzzle-dropdown-menu" role="menu" aria-labelledby="btn-puzzle-dropdown">
              <button type="button" class="puzzle-dropdown-item ${this.activePuzzle === '3x3' ? 'is-active' : ''}" data-trainer-puzzle="3x3" role="menuitem">
                <span class="puzzle-item-code">3×3</span>
                <span class="puzzle-item-meta"><strong>Rubik's Cube</strong><small>Standard CFOP & slices</small></span>
              </button>
              <button type="button" class="puzzle-dropdown-item ${this.activePuzzle === '2x2' ? 'is-active' : ''}" data-trainer-puzzle="2x2" role="menuitem">
                <span class="puzzle-item-code">2×2</span>
                <span class="puzzle-item-meta"><strong>Pocket Cube</strong><small>Ortega OLL & PBL</small></span>
              </button>
              <button type="button" class="puzzle-dropdown-item ${this.activePuzzle === '4x4' ? 'is-active' : ''}" data-trainer-puzzle="4x4" role="menuitem">
                <span class="puzzle-item-code">4×4</span>
                <span class="puzzle-item-meta"><strong>Rubik's Revenge</strong><small>Inner slices & parity</small></span>
              </button>
              <button type="button" class="puzzle-dropdown-item ${this.activePuzzle === 'pyraminx' ? 'is-active' : ''}" data-trainer-puzzle="pyraminx" role="menuitem">
                <span class="puzzle-item-code">Pyra</span>
                <span class="puzzle-item-meta"><strong>Pyraminx</strong><small>Solid tetrahedron L4E</small></span>
              </button>
            </div>
          </div>

          <div class="status-group">
            <div id="solved-badge" class="badge-solved">
              <span class="badge-dot"></span>
              <span id="solved-text">Solved</span>
            </div>
            <div class="timer-box">
              <span class="timer-label">TIMER</span>
              <span id="timer-display" class="timer-display">00:00.00</span>
              <button id="btn-timer-reset" class="btn-icon-subtle" title="Reset timer" aria-label="Reset timer">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
                  <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"></path>
                  <path d="M3 3v5h5"></path>
                </svg>
              </button>
            </div>
            <span id="telemetry-moves-pill" class="telemetry-moves-pill">0 moves</span>
            <span id="telemetry-pb-pill" class="telemetry-pb-pill" title="Best Single for active puzzle">PB --</span>
            <div id="quick-penalty-group" class="quick-penalty-group" style="display: none;" role="group" aria-label="Last solve penalty">
              <button type="button" id="btn-quick-plus2" class="btn-quick-pen" title="Toggle +2 penalty on last solve">+2</button>
              <button type="button" id="btn-quick-dnf" class="btn-quick-pen" title="Toggle DNF on last solve">DNF</button>
              <button type="button" id="btn-quick-del" class="btn-quick-pen btn-quick-pen-del" title="Delete last solve" aria-label="Delete last solve">×</button>
            </div>
          </div>

          <!-- Quick Action Buttons -->
          <div class="top-action-buttons">
            <button id="btn-scramble" class="btn btn-sm btn-scramble" title="Generate a WCA scramble for the active puzzle" aria-label="Generate Scramble">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <polyline points="16 3 21 3 21 8"></polyline>
                <line x1="4" y1="20" x2="21" y2="3"></line>
                <polyline points="21 16 21 21 16 21"></polyline>
                <line x1="15" y1="15" x2="21" y2="21"></line>
                <line x1="4" y1="4" x2="9" y2="9"></line>
              </svg>
              Scramble
            </button>

            <button id="btn-reset" class="btn btn-sm btn-secondary" title="Reset puzzle back to solved state" aria-label="Reset Puzzle">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"></path>
                <path d="M3 3v5h5"></path>
              </svg>
              Reset
            </button>

            <button id="btn-undo" class="btn btn-sm btn-secondary" title="Undo the last executed move" aria-label="Undo Last Move">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M9 14 4 9l5-5"></path>
                <path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5v0a5.5 5.5 0 0 1-5.5 5.5H11"></path>
              </svg>
              Undo
            </button>

            <button id="btn-tools-menu" class="btn btn-sm btn-secondary btn-tools-toggle" aria-expanded="${this.toolsPopoverOpen}" aria-controls="tools-popover" title="Drills, Stats, WCA Timer, Sensitivity & Themes">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <line x1="4" y1="21" x2="4" y2="14"></line>
                <line x1="4" y1="10" x2="4" y2="3"></line>
                <line x1="12" y1="21" x2="12" y2="12"></line>
                <line x1="12" y1="8" x2="12" y2="3"></line>
                <line x1="20" y1="21" x2="20" y2="16"></line>
                <line x1="20" y1="12" x2="20" y2="3"></line>
                <line x1="1" y1="14" x2="7" y2="14"></line>
                <line x1="9" y1="8" x2="15" y2="8"></line>
                <line x1="17" y1="16" x2="23" y2="16"></line>
              </svg>
              <span>Tools</span>
              <span id="tools-active-dot" class="tools-active-dot" style="display: none;" aria-hidden="true"></span>
            </button>
          </div>
        </div>

        <!-- Unified Organized Tools Drawer (Drills, Stats, WCA, Hints, Speed, Drag, WebBLE) -->
        <div id="tools-popover" class="ble-popover tools-popover" role="region" aria-label="Trainer Tools" style="display: ${this.toolsPopoverOpen ? 'flex' : 'none'};">
          <div class="tools-section">
            <div class="tools-section-heading">Training & Timing</div>
            <div class="tools-actions-grid">
              <button id="btn-open-drill" class="btn btn-sm btn-secondary" title="Drill OLL, PLL, PBL, Parity or L4E cases">
                Algorithm Drills
              </button>
              <button id="btn-open-stats" class="btn btn-sm btn-secondary" title="View session Ao5 / Ao12 timing history">
                Stats
              </button>
              <button id="btn-toggle-wca" class="btn btn-sm ${this.wcaInspectionEnabled ? 'btn-primary' : 'btn-secondary'}" aria-pressed="${this.wcaInspectionEnabled}" title="Toggle WCA 15-second inspection countdown">
                WCA 15s Inspect
              </button>
              <button id="btn-toggle-hint" class="btn btn-sm ${this.hintEnabled ? 'btn-primary' : 'btn-secondary'}" aria-pressed="${this.hintEnabled}" title="Toggle Next Move Hint">
                Next-Move Hint
              </button>
              <button id="btn-daily-scramble" class="btn btn-sm ${this.isDailyChallengeActive ? 'btn-primary' : 'btn-secondary'}" title="Load today's shared Daily Scramble for ${this.getPuzzleDisplayName()}">
                Daily Scramble
              </button>
              <button id="btn-replay-last" class="btn btn-sm btn-secondary" title="Watch 3D Replay of your most recent solve">
                Replay Last Solve
              </button>
              <button id="btn-open-alg-lab" class="btn btn-sm btn-secondary" title="Test custom algorithms with HTM/QTM/STM metrics, Mirror, Invert & Cycle Order">
                Alg Lab Sandbox
              </button>
            </div>
            <div class="tools-custom-scramble-row">
              <input type="text" id="input-custom-scramble" class="tools-scramble-input" placeholder="Custom scramble (e.g. R U R' F2)" aria-label="Custom scramble notation" />
              <button type="button" id="btn-apply-custom-scramble" class="btn btn-sm btn-primary">Apply</button>
            </div>
          </div>

          <div class="tools-section">
            <div class="tools-section-heading">Motion & Control</div>
            <div class="tools-sliders-grid">
              <div class="tools-slider-row">
                <label for="speed-slider" class="speed-label">Turn Speed</label>
                <div class="tools-slider-input">
                  <input type="range" id="speed-slider" min="60" max="400" step="20" value="200" title="Animation duration" />
                  <span id="speed-val" class="speed-val">200ms</span>
                </div>
              </div>
              <div class="tools-slider-row">
                <label for="pov-slider" class="speed-label">Drag Sensitivity</label>
                <div class="tools-slider-input">
                  <input type="range" id="pov-slider" min="0.5" max="5.0" step="0.1" value="${this.settings.getCameraSensitivity().toFixed(1)}" title="Drag sensitivity" aria-label="Drag sensitivity" />
                  <span id="pov-val" class="speed-val">${this.settings.getCameraSensitivity().toFixed(1)}×</span>
                </div>
              </div>
              <div class="tools-slider-row">
                <label for="tools-sfx-slider" class="speed-label">Turn SFX</label>
                <div class="tools-slider-input tools-sfx-input">
                  <button type="button" id="btn-tools-sfx-mute" class="btn btn-xs btn-secondary" aria-label="Toggle SFX Mute">${soundEngine.getVolume() <= 0.01 ? 'Unmute' : 'Mute'}</button>
                  <input type="range" id="tools-sfx-slider" min="0" max="100" step="5" value="${Math.round(soundEngine.getVolume() * 100)}" title="Turn SFX Volume" aria-label="Turn SFX Volume" />
                  <span id="tools-sfx-val" class="speed-val">${Math.round(soundEngine.getVolume() * 100)}%</span>
                </div>
              </div>
              <div class="tools-sfx-profiles-wrap">
                <div class="tools-sfx-profiles-head">
                  <span class="speed-label">SFX Profile</span>
                  <div class="tools-sfx-head-actions">
                    <button type="button" id="btn-tools-sfx-chime" class="btn btn-xs ${soundEngine.isChimeEnabled() ? 'btn-primary' : 'btn-secondary'}" aria-pressed="${soundEngine.isChimeEnabled()}" title="Toggle solve-complete chime">Chime</button>
                    <button type="button" id="btn-tools-sfx-preview" class="btn btn-xs btn-secondary">Preview</button>
                  </div>
                </div>
                <div class="tools-sfx-profiles" role="group" aria-label="Turn Sound Profile">
                  ${(Object.keys(TURN_SOUND_PROFILES) as TurnSoundProfile[])
                    .map(
                      (id) =>
                        `<button type="button" class="btn btn-xs ${
                          soundEngine.getProfile() === id ? 'btn-primary' : 'btn-secondary'
                        }" data-tools-sfx="${id}" title="${TURN_SOUND_PROFILES[id].description}">${TURN_SOUND_PROFILES[id].name}</button>`
                    )
                    .join('')}
                </div>
              </div>
            </div>
          </div>

          <div class="tools-section">
            <div class="tools-section-heading">Themes & Cube Colors</div>
            <div class="tools-theme-bar">
              <div class="theme-icons-group" role="group" aria-label="Site Theme">
                <button type="button" class="btn-picker btn-theme-icon ${getStoredTheme() === 'light' ? 'is-active' : ''}" data-tools-theme="light" title="Daylight Theme" aria-label="Daylight Theme">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <circle cx="12" cy="12" r="5"></circle>
                    <line x1="12" y1="1" x2="12" y2="3"></line>
                    <line x1="12" y1="21" x2="12" y2="23"></line>
                    <line x1="4.22" y1="4.22" x2="5.64" y2="5.64"></line>
                    <line x1="18.36" y1="18.36" x2="19.78" y2="19.78"></line>
                    <line x1="1" y1="12" x2="3" y2="12"></line>
                    <line x1="21" y1="12" x2="23" y2="12"></line>
                    <line x1="4.22" y1="19.78" x2="5.64" y2="18.36"></line>
                    <line x1="18.36" y1="5.64" x2="19.78" y2="4.22"></line>
                  </svg>
                </button>
                <button type="button" class="btn-picker btn-theme-icon ${getStoredTheme() === 'dark' ? 'is-active' : ''}" data-tools-theme="dark" title="Dark Matrix Theme" aria-label="Dark Matrix Theme">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path>
                  </svg>
                </button>
              </div>
              <div class="tools-schemes-pills" role="group" aria-label="Quick Cube Color Theme">
                ${(Object.keys(COLOR_SCHEMES) as ColorSchemeId[])
                  .map((id) => {
                    const p = COLOR_SCHEMES[id];
                    return `<button type="button" class="btn btn-sm ${this.settings.getColorScheme() === id ? 'btn-primary' : 'btn-secondary'}" data-tools-scheme="${id}">${p.name.split(' ')[0]}</button>`;
                  })
                  .join('')}
              </div>
            </div>
          </div>

          <div class="tools-section tools-footer-actions">
            <button type="button" id="btn-tools-settings" class="btn btn-sm btn-secondary">Keybinds &amp; Settings</button>
            <button type="button" id="btn-tools-share-link" class="btn btn-sm btn-secondary">Copy Share Link</button>
          </div>
        </div>

        <!-- Scramble, Drill & Hint Banners stacked cleanly inside top column -->
        <div id="scramble-banner" class="scramble-banner" style="display: none;">
          <div class="scramble-label">Scramble:</div>
          <div id="scramble-notation" class="scramble-notation"></div>
          <button id="btn-toggle-scramble-preview" class="btn-icon-subtle" title="Toggle 2D scramble map preview" aria-label="Toggle 2D scramble map preview" aria-pressed="${this.scramblePreviewOpen}">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <rect x="3" y="3" width="7" height="7"></rect>
              <rect x="14" y="3" width="7" height="7"></rect>
              <rect x="14" y="14" width="7" height="7"></rect>
              <rect x="3" y="14" width="7" height="7"></rect>
            </svg>
          </button>
          <button id="btn-copy-scramble" class="btn-icon-subtle" title="Copy scramble" aria-label="Copy scramble notation">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
              <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
            </svg>
          </button>
          <button id="btn-share-scramble" class="btn-icon-subtle" title="Copy shareable scramble URL" aria-label="Share scramble link">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <circle cx="18" cy="5" r="3"></circle>
              <circle cx="6" cy="12" r="3"></circle>
              <circle cx="18" cy="19" r="3"></circle>
              <line x1="8.59" y1="13.51" x2="15.42" y2="17.49"></line>
              <line x1="15.41" y1="6.51" x2="8.59" y2="10.49"></line>
            </svg>
          </button>
        </div>

        <div id="scramble-preview-card" class="scramble-preview-card" style="display: none;" aria-label="2D Scramble Preview Map"></div>

        <div id="drill-banner" class="scramble-banner drill-banner" style="display: none;">
          <div class="scramble-label" id="drill-banner-label">Drill</div>
          <div id="drill-banner-info" class="scramble-notation"></div>
          <div class="drill-banner-actions">
            <button type="button" id="btn-drill-hint" class="btn btn-sm btn-secondary">Reveal</button>
            <button type="button" id="btn-drill-retry" class="btn btn-sm btn-secondary">Retry</button>
            <button type="button" id="btn-drill-exit" class="btn btn-sm btn-secondary">Exit</button>
          </div>
        </div>

        <div id="hint-banner" class="hint-chip-banner" style="display: none;"></div>
        </div><!-- /.trainer-top-stack -->

        <!-- LEFT SIDEBAR: Beautified Keybinds & Move Controls -->
        <aside class="controls-sidebar-left">
          <div class="sidebar-header">
            <span class="sidebar-title">${this.getPuzzleDisplayName()} Moves</span>
            <div class="sidebar-header-actions">
              <button id="btn-edit-keybinds" class="btn-text-sm" title="Rebind any key">Edit Keys</button>
              <button id="btn-close-left-sidebar" class="btn-icon-subtle btn-close-sidebar" aria-label="Close Moves Pad">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
                  <line x1="18" y1="6" x2="6" y2="18"></line>
                  <line x1="6" y1="6" x2="18" y2="18"></line>
                </svg>
              </button>
            </div>
          </div>

          <div class="moves-filter-bar" role="tablist" aria-label="Move Category Filter">
            ${this.renderMoveFilterPills()}
          </div>

          <!-- Scoped Moves Pad (reduces visual clutter while keeping all moves 1 tap away) -->
          <div id="moves-pad-scroll" class="moves-pad-scroll">
            ${this.renderMovesPad(getBindDisplay)}
          </div>

          <div class="moves-sidebar-footer">
            <a href="./moves.html?puzzle=${this.activePuzzle}" class="btn-moves-more-info" title="Open visual GIF guide explaining every move">
              <span class="more-info-left">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
                  <circle cx="12" cy="12" r="10"></circle>
                  <line x1="12" y1="16" x2="12" y2="12"></line>
                  <line x1="12" y1="8" x2="12.01" y2="8"></line>
                </svg>
                <span>More Info</span>
              </span>
              <span class="more-info-sub">GIF Guide &rarr;</span>
            </a>
          </div>
        </aside>

        <!-- RIGHT SIDEBAR: Vertical Move History -->
        <aside class="history-sidebar-right">
          <div class="sidebar-header">
            <div class="history-header-left">
              <span class="sidebar-title">Move History</span>
              <span id="history-count" class="history-count-badge">0</span>
            </div>
            <div class="sidebar-header-actions">
              <button id="btn-clear-history" class="btn-text-sm" aria-label="Clear move history">Clear</button>
              <button id="btn-close-right-sidebar" class="btn-icon-subtle btn-close-sidebar" aria-label="Close Move History">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <line x1="18" y1="6" x2="6" y2="18"></line>
                  <line x1="6" y1="6" x2="18" y2="18"></line>
                </svg>
              </button>
            </div>
          </div>

          <div id="history-vertical-list" class="history-vertical-list">
            <div class="history-empty-vertical">
              <span>No moves yet.</span>
              <small>Click keys on the left or press keyboard keys.</small>
            </div>
          </div>
        </aside>

        <!-- Mobile Drawer Backdrop -->
        <div id="mobile-drawer-backdrop" class="mobile-drawer-backdrop"></div>

        <!-- Mobile Bottom Dock (Thumb-friendly controls for phones & tablets) -->
        <nav class="mobile-bottom-dock" aria-label="Mobile Controls">
          <button id="btn-mobile-moves" class="btn-dock-item" aria-label="Toggle Moves Pad">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <rect x="3" y="3" width="7" height="7"></rect>
              <rect x="14" y="3" width="7" height="7"></rect>
              <rect x="14" y="14" width="7" height="7"></rect>
              <rect x="3" y="14" width="7" height="7"></rect>
            </svg>
            <span>Moves</span>
          </button>

          <button id="btn-mobile-scramble" class="btn-dock-item btn-dock-scramble" aria-label="Scramble">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <polyline points="16 3 21 3 21 8"></polyline>
              <line x1="4" y1="20" x2="21" y2="3"></line>
              <polyline points="21 16 21 21 16 21"></polyline>
              <line x1="15" y1="15" x2="21" y2="21"></line>
              <line x1="4" y1="4" x2="9" y2="9"></line>
            </svg>
            <span>Scramble</span>
          </button>

          <button id="btn-mobile-undo" class="btn-dock-item" aria-label="Undo">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M9 14 4 9l5-5"></path>
              <path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5v0a5.5 5.5 0 0 1-5.5 5.5H11"></path>
            </svg>
            <span>Undo</span>
          </button>

          <button id="btn-mobile-history" class="btn-dock-item" aria-label="Toggle Move History">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <circle cx="12" cy="12" r="9"></circle>
              <polyline points="12 7 12 12 15 15"></polyline>
            </svg>
            <span>History (<span id="mobile-history-count">0</span>)</span>
          </button>
        </nav>
      </div>
    `;

    this.attachEventListeners();
  }

  private setupSpacebarTimer(): void {
    if (this.isSpaceTimerBound || typeof window === 'undefined') return;
    this.isSpaceTimerBound = true;

    const clearHold = () => {
      if (this.spaceHoldTimer !== null) {
        clearTimeout(this.spaceHoldTimer);
        this.spaceHoldTimer = null;
      }
      this.spaceHoldState = 'idle';
      const box = this.container.querySelector<HTMLElement>('.timer-box');
      box?.classList.remove('is-holding', 'is-ready');
    };

    window.addEventListener('keydown', (e) => {
      if (e.code !== 'Space') return;
      const cubePanelActive = document.getElementById('tab-cube-panel')?.classList.contains('is-active');
      if (!cubePanelActive || this.isAnyModalOpen() || this.settings.isOpen()) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      e.preventDefault();
      if (e.repeat) return;

      if (this.isTimerRunning) {
        this.stopTimer();
        const finalMs = Math.round(this.timerElapsedMs);
        const penalty = this.pendingPenalty;
        this.pendingPenalty = 'OK';
        this.statsManager.addSolve({
          puzzle: this.activePuzzle,
          rawMs: finalMs,
          penalty,
          moves: this.moveHistory.length,
          mode: this.activeDrill ? 'drill' : 'free',
          label: this.activeDrill ? this.activeDrill.item.name : 'Physical Timer',
          scramble: this.currentScramble || undefined,
        });
        soundEngine.playSolvedChime();
        const penaltyTag = penalty === 'OK' ? '' : ` (${penalty})`;
        toast.show(`Timer stopped: ${this.formatTime(finalMs)}${penaltyTag}`);
        return;
      }

      if (this.spaceHoldState === 'idle') {
        this.spaceHoldState = 'holding';
        const box = this.container.querySelector<HTMLElement>('.timer-box');
        box?.classList.add('is-holding');
        this.spaceHoldTimer = window.setTimeout(() => {
          this.spaceHoldState = 'ready';
          box?.classList.remove('is-holding');
          box?.classList.add('is-ready');
        }, 300);
      }
    });

    window.addEventListener('blur', clearHold);
    window.addEventListener('keyup', (e) => {
      if (e.code !== 'Space') return;
      if (this.spaceHoldState === 'ready') {
        e.preventDefault();
        clearHold();
        if (this.isInspecting) {
          this.finishInspectionAndStartTimer();
        } else {
          this.resetTimer();
          this.startTimer();
        }
      } else if (this.spaceHoldState === 'holding') {
        clearHold();
      }
    });
  }

  private getPuzzleDisplayName(): string {
    return getPuzzleDisplayName(this.activePuzzle);
  }

  private getMoveGroups(): { id: string; label: string }[] {
    return getMoveGroupsForPuzzle(this.activePuzzle);
  }

  private renderMoveFilterPills(): string {
    const groups = this.getMoveGroups();
    if (!groups.some((g) => g.id === this.activeMoveGroup)) {
      this.activeMoveGroup = groups[0].id;
    }
    return groups
      .map(
        (g) =>
          `<button class="btn-move-filter ${this.activeMoveGroup === g.id ? 'is-active' : ''}" data-move-group="${g.id}" role="tab" aria-selected="${this.activeMoveGroup === g.id}">${g.label}</button>`
      )
      .join('');
  }

  private renderPairGrid(
    pairs: { move: string; prime: string }[],
    getBindDisplay: (act: string) => string,
    titlePrefix: string
  ): string {
    return renderPairGridMarkup(pairs, getBindDisplay, titlePrefix);
  }

  private renderMovesPad(getBindDisplay: (act: string) => string): string {
    if (this.activePuzzle === 'pyraminx') {
      if (this.activeMoveGroup === 'tips') {
        return `
          <div class="moves-section">
            <div class="moves-section-label">Corner Tips (120°)</div>
            ${this.renderPairGrid(
              [
                { move: 'u', prime: "u'" },
                { move: 'l', prime: "l'" },
                { move: 'r', prime: "r'" },
                { move: 'b', prime: "b'" },
              ],
              getBindDisplay,
              'Tip'
            )}
          </div>
        `;
      }
      if (this.activeMoveGroup === 'rotations') {
        return `
          <div class="moves-section">
            <div class="moves-section-label">Puzzle Rotations</div>
            ${this.renderPairGrid(
              [
                { move: 'x', prime: "x'" },
                { move: 'y', prime: "y'" },
                { move: 'z', prime: "z'" },
              ],
              getBindDisplay,
              'Rotate'
            )}
          </div>
        `;
      }
      return `
        <div class="moves-section">
          <div class="moves-section-label">Axial Layers (120°)</div>
          ${this.renderPairGrid(
            [
              { move: 'U', prime: "U'" },
              { move: 'L', prime: "L'" },
              { move: 'R', prime: "R'" },
              { move: 'B', prime: "B'" },
            ],
            getBindDisplay,
            'Turn'
          )}
        </div>
      `;
    }

    if (this.activeMoveGroup === 'slices') {
      const label = this.activePuzzle === '4x4' ? 'Dual Middle Slices (M, E, S)' : 'Middle Slices (M, E, S)';
      return `
        <div class="moves-section">
          <div class="moves-section-label">${label}</div>
          ${this.renderPairGrid(
            [
              { move: 'M', prime: "M'" },
              { move: 'E', prime: "E'" },
              { move: 'S', prime: "S'" },
            ],
            getBindDisplay,
            'Slice'
          )}
        </div>
      `;
    }

    if (this.activeMoveGroup === 'inner' && this.activePuzzle === '4x4') {
      return `
        <div class="moves-section">
          <div class="moves-section-label">4×4 Inner Middle Slices</div>
          ${this.renderPairGrid(
            [
              { move: '2R', prime: "2R'" },
              { move: '2L', prime: "2L'" },
              { move: '2U', prime: "2U'" },
              { move: '2D', prime: "2D'" },
              { move: '2F', prime: "2F'" },
              { move: '2B', prime: "2B'" },
            ],
            getBindDisplay,
            'Inner'
          )}
        </div>
      `;
    }

    if (this.activeMoveGroup === 'wide') {
      return `
        <div class="moves-section">
          <div class="moves-section-label">Wide Two-Layer Turns</div>
          ${this.renderPairGrid(
            [
              { move: 'Rw', prime: "Rw'" },
              { move: 'Lw', prime: "Lw'" },
              { move: 'Uw', prime: "Uw'" },
              { move: 'Dw', prime: "Dw'" },
              { move: 'Fw', prime: "Fw'" },
              { move: 'Bw', prime: "Bw'" },
            ],
            getBindDisplay,
            'Wide'
          )}
        </div>
      `;
    }

    if (this.activeMoveGroup === 'rotations') {
      return `
        <div class="moves-section">
          <div class="moves-section-label">Cube Rotations</div>
          ${this.renderPairGrid(
            [
              { move: 'x', prime: "x'" },
              { move: 'y', prime: "y'" },
              { move: 'z', prime: "z'" },
            ],
            getBindDisplay,
            'Rotate'
          )}
        </div>
      `;
    }

    const facePairs =
      this.activePuzzle === '2x2'
        ? [
            { move: 'R', prime: "R'" },
            { move: 'U', prime: "U'" },
            { move: 'F', prime: "F'" },
            { move: 'L', prime: "L'" },
            { move: 'D', prime: "D'" },
            { move: 'B', prime: "B'" },
          ]
        : [
            { move: 'R', prime: "R'" },
            { move: 'L', prime: "L'" },
            { move: 'U', prime: "U'" },
            { move: 'D', prime: "D'" },
            { move: 'F', prime: "F'" },
            { move: 'B', prime: "B'" },
          ];

    return `
      <div class="moves-section">
        <div class="moves-section-label">Outer Face Turns</div>
        ${this.renderPairGrid(facePairs, getBindDisplay, 'Execute')}
      </div>
    `;
  }

  private attachEventListeners(): void {
    // Choose Puzzle dropdown toggle & selection
    const puzzleDropWrap = this.container.querySelector<HTMLElement>('#puzzle-dropdown-wrap');
    const puzzleDropBtn = this.container.querySelector<HTMLButtonElement>('#btn-puzzle-dropdown');
    const puzzleDropMenu = this.container.querySelector<HTMLElement>('#puzzle-dropdown-menu');

    const closePuzzleMenu = () => {
      puzzleDropMenu?.classList.remove('is-open');
      puzzleDropBtn?.setAttribute('aria-expanded', 'false');
    };

    puzzleDropBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      const willOpen = !puzzleDropMenu?.classList.contains('is-open');
      puzzleDropMenu?.classList.toggle('is-open', Boolean(willOpen));
      puzzleDropBtn.setAttribute('aria-expanded', String(Boolean(willOpen)));
    });

    document.addEventListener('click', (e) => {
      if (puzzleDropWrap && !puzzleDropWrap.contains(e.target as Node)) {
        closePuzzleMenu();
      }
    });

    const pickers = this.container.querySelectorAll<HTMLButtonElement>('[data-trainer-puzzle]');
    pickers.forEach((btn) => {
      btn.addEventListener('click', () => {
        const pz = btn.getAttribute('data-trainer-puzzle') as TrainerPuzzleType;
        closePuzzleMenu();
        if (pz && pz !== this.activePuzzle) {
          this.setTrainerPuzzle(pz);
        }
      });
    });

    // Touch / pointer hold-to-ready on timer capsule (Stackmat-style mobile & desktop support)
    const timerBox = this.container.querySelector<HTMLElement>('.timer-box');
    let touchHoldTimer: number | null = null;
    let touchHoldState: 'idle' | 'holding' | 'ready' = 'idle';
    const clearTouchHold = () => {
      if (touchHoldTimer !== null) {
        clearTimeout(touchHoldTimer);
        touchHoldTimer = null;
      }
      touchHoldState = 'idle';
      timerBox?.classList.remove('is-holding', 'is-ready');
    };
    timerBox?.addEventListener('pointerdown', (e) => {
      if ((e.target as HTMLElement | null)?.closest('#btn-timer-reset')) return;
      if (this.isTimerRunning) {
        this.stopTimer();
        const finalMs = Math.round(this.timerElapsedMs);
        const penalty = this.pendingPenalty;
        this.pendingPenalty = 'OK';
        this.statsManager.addSolve({
          puzzle: this.activePuzzle,
          rawMs: finalMs,
          penalty,
          moves: this.moveHistory.length,
          mode: this.activeDrill ? 'drill' : 'free',
          label: this.activeDrill ? this.activeDrill.item.name : 'Touch Timer',
          scramble: this.currentScramble || undefined,
        });
        soundEngine.playSolvedChime();
        toast.show(`Timer stopped: ${this.formatTime(finalMs)}`);
        return;
      }
      clearTouchHold();
      touchHoldState = 'holding';
      timerBox.classList.add('is-holding');
      touchHoldTimer = window.setTimeout(() => {
        touchHoldState = 'ready';
        timerBox.classList.remove('is-holding');
        timerBox.classList.add('is-ready');
      }, 300);
    });
    timerBox?.addEventListener('pointerup', () => {
      if (touchHoldState === 'ready') {
        clearTouchHold();
        if (this.isInspecting) {
          this.finishInspectionAndStartTimer();
        } else {
          this.timerElapsedMs = 0;
          this.isAwaitingFirstMoveAfterScramble = false;
          this.startTimer();
        }
      } else {
        clearTouchHold();
      }
    });
    timerBox?.addEventListener('pointercancel', clearTouchHold);
    timerBox?.addEventListener('pointerleave', () => {
      if (touchHoldState !== 'idle') clearTouchHold();
    });

    // Quick penalty buttons for the latest solve
    this.container.querySelector('#btn-quick-plus2')?.addEventListener('click', () => {
      const dailyBtn = this.container.querySelector<HTMLButtonElement>('#btn-daily-scramble');
    if (dailyBtn) {
      const todayRes = getDailyResult(this.activePuzzle);
      dailyBtn.textContent = todayRes
        ? `Daily (${formatSolveTime(todayRes.bestMs)})`
        : 'Daily Scramble';
      dailyBtn.classList.toggle('btn-primary', this.isDailyChallengeActive);
      dailyBtn.classList.toggle('btn-secondary', !this.isDailyChallengeActive);
    }

    const latest = this.statsManager.getLatestSolve(this.activePuzzle);
      if (!latest) return;
      this.statsManager.setPenalty(latest.id, '+2');
      toast.show(latest.penalty === '+2' ? 'Marked last solve +2' : 'Cleared +2 penalty');
    });

    this.container.querySelector('#btn-quick-dnf')?.addEventListener('click', () => {
      const dailyBtn = this.container.querySelector<HTMLButtonElement>('#btn-daily-scramble');
    if (dailyBtn) {
      const todayRes = getDailyResult(this.activePuzzle);
      dailyBtn.textContent = todayRes
        ? `Daily (${formatSolveTime(todayRes.bestMs)})`
        : 'Daily Scramble';
      dailyBtn.classList.toggle('btn-primary', this.isDailyChallengeActive);
      dailyBtn.classList.toggle('btn-secondary', !this.isDailyChallengeActive);
    }

    const latest = this.statsManager.getLatestSolve(this.activePuzzle);
      if (!latest) return;
      this.statsManager.setPenalty(latest.id, 'DNF');
      toast.show(latest.penalty === 'DNF' ? 'Marked last solve DNF' : 'Cleared DNF penalty');
    });

    this.container.querySelector('#btn-quick-del')?.addEventListener('click', () => {
      const dailyBtn = this.container.querySelector<HTMLButtonElement>('#btn-daily-scramble');
    if (dailyBtn) {
      const todayRes = getDailyResult(this.activePuzzle);
      dailyBtn.textContent = todayRes
        ? `Daily (${formatSolveTime(todayRes.bestMs)})`
        : 'Daily Scramble';
      dailyBtn.classList.toggle('btn-primary', this.isDailyChallengeActive);
      dailyBtn.classList.toggle('btn-secondary', !this.isDailyChallengeActive);
    }

    const latest = this.statsManager.getLatestSolve(this.activePuzzle);
      if (!latest) return;
      this.statsManager.deleteSolve(latest.id);
      toast.show('Deleted last solve.');
    });

    // Scramble button
    this.container.querySelector('#btn-scramble')?.addEventListener('click', () => {
      this.handleScramble();
    });

    // Reset button
    this.container.querySelector('#btn-reset')?.addEventListener('click', () => {
      this.handleReset();
    });

    // Undo button
    this.container.querySelector('#btn-undo')?.addEventListener('click', () => {
      this.handleUndo();
    });

    // Drill, Stats, WCA Inspect, Hint, and Tools Popover controls
    const setToolsOpen = (open: boolean) => {
      this.toolsPopoverOpen = open;
      const pop = this.container.querySelector<HTMLElement>('#tools-popover');
      const btn = this.container.querySelector<HTMLButtonElement>('#btn-tools-menu');
      if (pop) pop.style.display = open ? 'flex' : 'none';
      btn?.setAttribute('aria-expanded', String(open));
      btn?.classList.toggle('btn-primary', open);
      btn?.classList.toggle('btn-secondary', !open);
      this.refreshToolsIndicator();
    };

    this.container.querySelector('#btn-tools-menu')?.addEventListener('click', (e) => {
      e.stopPropagation();
      setToolsOpen(!this.toolsPopoverOpen);
    });

    this.container.querySelector('#tools-popover')?.addEventListener('click', (e) => {
      e.stopPropagation();
    });

    document.addEventListener('click', () => {
      if (this.toolsPopoverOpen) {
        setToolsOpen(false);
      }
    });

    this.container.querySelector('#btn-open-drill')?.addEventListener('click', () => {
      setToolsOpen(false);
      this.drillModal.open(this.activePuzzle);
    });

    this.container.querySelector('#btn-open-stats')?.addEventListener('click', () => {
      setToolsOpen(false);
      this.statsManager.open(this.activePuzzle);
    });

    this.container.querySelector('#btn-tools-settings')?.addEventListener('click', () => {
      setToolsOpen(false);
      this.settings.open();
    });

    this.container.querySelectorAll<HTMLButtonElement>('[data-tools-theme]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = btn.dataset.toolsTheme as ThemeMode;
        if (mode === 'light' || mode === 'dark') {
          applyTheme(mode);
          this.container.querySelectorAll<HTMLButtonElement>('[data-tools-theme]').forEach((b) => {
            b.classList.toggle('is-active', b.dataset.toolsTheme === mode);
          });
        }
      });
    });

    this.container.querySelectorAll<HTMLButtonElement>('[data-tools-scheme]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const scheme = btn.dataset.toolsScheme as ColorSchemeId;
        if (scheme && scheme in COLOR_SCHEMES) {
          this.settings.setColorScheme(scheme);
          this.refreshScramblePreview();
          this.container.querySelectorAll<HTMLButtonElement>('[data-tools-scheme]').forEach((b) => {
            const active = b.dataset.toolsScheme === scheme;
            b.classList.toggle('btn-primary', active);
            b.classList.toggle('btn-secondary', !active);
          });
        }
      });
    });

    window.addEventListener('eicube-themechange', (e) => {
      const mode = (e as CustomEvent<{ theme: ThemeMode }>).detail?.theme;
      if (mode) {
        this.container.querySelectorAll<HTMLButtonElement>('[data-tools-theme]').forEach((b) => {
          b.classList.toggle('is-active', b.dataset.toolsTheme === mode);
        });
      }
    });

    const syncToolsSfx = () => {
      const pct = Math.round(soundEngine.getVolume() * 100);
      const prof = soundEngine.getProfile();
      const slider = this.container.querySelector<HTMLInputElement>('#tools-sfx-slider');
      const valEl = this.container.querySelector<HTMLElement>('#tools-sfx-val');
      const muteBtn = this.container.querySelector<HTMLButtonElement>('#btn-tools-sfx-mute');
      const chimeBtn = this.container.querySelector<HTMLButtonElement>('#btn-tools-sfx-chime');
      if (slider) slider.value = String(pct);
      if (valEl) valEl.textContent = `${pct}%`;
      if (muteBtn) muteBtn.textContent = pct === 0 ? 'Unmute' : 'Mute';
      if (chimeBtn) {
        const chimeOn = soundEngine.isChimeEnabled();
        chimeBtn.classList.toggle('btn-primary', chimeOn);
        chimeBtn.classList.toggle('btn-secondary', !chimeOn);
        chimeBtn.setAttribute('aria-pressed', String(chimeOn));
      }
      this.container.querySelectorAll<HTMLButtonElement>('[data-tools-sfx]').forEach((b) => {
        const active = b.dataset.toolsSfx === prof;
        b.classList.toggle('btn-primary', active);
        b.classList.toggle('btn-secondary', !active);
      });
    };

    this.container.querySelectorAll<HTMLButtonElement>('[data-tools-sfx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const prof = btn.dataset.toolsSfx as TurnSoundProfile;
        if (prof && prof in TURN_SOUND_PROFILES) {
          soundEngine.setProfile(prof);
          soundEngine.preview(prof);
          syncToolsSfx();
          window.dispatchEvent(new CustomEvent('eicube-sfxchange'));
        }
      });
    });

    this.container.querySelector('#btn-tools-sfx-preview')?.addEventListener('click', () => {
      soundEngine.preview();
    });

    this.container.querySelector('#btn-tools-sfx-chime')?.addEventListener('click', () => {
      const next = !soundEngine.isChimeEnabled();
      soundEngine.setChimeEnabled(next);
      if (next) soundEngine.playSolvedChime();
      syncToolsSfx();
      window.dispatchEvent(new CustomEvent('eicube-sfxchange'));
    });

    let lastNonZeroVol = soundEngine.getVolume() > 0.05 ? soundEngine.getVolume() : 0.75;
    this.container.querySelector<HTMLInputElement>('#tools-sfx-slider')?.addEventListener('input', (e) => {
      const pct = parseInt((e.target as HTMLInputElement).value, 10);
      const vol = pct / 100;
      if (vol > 0.01) lastNonZeroVol = vol;
      soundEngine.setVolume(vol);
      syncToolsSfx();
      window.dispatchEvent(new CustomEvent('eicube-sfxchange'));
    });

    this.container.querySelector('#btn-tools-sfx-mute')?.addEventListener('click', () => {
      if (soundEngine.getVolume() > 0.01) {
        lastNonZeroVol = soundEngine.getVolume();
        soundEngine.setVolume(0);
      } else {
        soundEngine.setVolume(lastNonZeroVol);
        soundEngine.preview();
      }
      syncToolsSfx();
      window.dispatchEvent(new CustomEvent('eicube-sfxchange'));
    });

    window.addEventListener('eicube-sfxchange', syncToolsSfx);

    this.container.querySelector('#btn-toggle-wca')?.addEventListener('click', () => {
      this.wcaInspectionEnabled = !this.wcaInspectionEnabled;
      const btn = this.container.querySelector<HTMLButtonElement>('#btn-toggle-wca');
      if (btn) {
        btn.classList.toggle('btn-primary', this.wcaInspectionEnabled);
        btn.classList.toggle('btn-secondary', !this.wcaInspectionEnabled);
        btn.setAttribute('aria-pressed', String(this.wcaInspectionEnabled));
      }
      this.refreshToolsIndicator();
      toast.show(
        this.wcaInspectionEnabled
          ? 'WCA 15s Inspection enabled before Scramble solves.'
          : 'WCA Inspection disabled.'
      );
    });

    this.container.querySelector('#btn-toggle-hint')?.addEventListener('click', () => {
      this.hintEnabled = !this.hintEnabled;
      const btn = this.container.querySelector<HTMLButtonElement>('#btn-toggle-hint');
      if (btn) {
        btn.classList.toggle('btn-primary', this.hintEnabled);
        btn.classList.toggle('btn-secondary', !this.hintEnabled);
        btn.setAttribute('aria-pressed', String(this.hintEnabled));
      }
      this.refreshHintBanner();
      this.refreshToolsIndicator();
    });

    this.container.querySelector('#btn-daily-scramble')?.addEventListener('click', () => {
      const dateKey = getTodayDateKey();
      const dailyScramble = generateDailyScramble(this.activePuzzle, dateKey);
      this.isDailyChallengeActive = true;
      this.applyCustomScramble(dailyScramble);
      this.isDailyChallengeActive = true;
      const labelEl = this.container.querySelector<HTMLElement>('.scramble-label');
      if (labelEl) labelEl.textContent = `Daily (${dateKey}):`;
      this.refreshStatsPill();
      this.refreshToolsIndicator();
      toast.show(`Loaded ${dateKey} Daily ${this.getPuzzleDisplayName()} Scramble!`);
    });

    this.container.querySelector('#btn-replay-last')?.addEventListener('click', () => {
      const latest = this.statsManager.getLatestSolve(this.activePuzzle);
      if (!latest || !latest.moveLog || latest.moveLog.length === 0) {
        toast.show('Complete a timed solve first to watch a 3D Replay.');
        return;
      }
      setToolsOpen(false);
      this.openReplay(latest);
    });

    this.container.querySelector('#btn-open-alg-lab')?.addEventListener('click', () => {
      setToolsOpen(false);
      this.algLabModal.open(this.moveHistory.length > 0 ? this.moveHistory.join(' ') : undefined);
    });

    this.container.querySelector('#btn-tools-share-link')?.addEventListener('click', async () => {
      const shareUrl = buildScrambleShareUrl(
        `${window.location.origin}${window.location.pathname}`,
        this.activePuzzle,
        this.currentScramble,
        this.moveHistory
      );
      try {
        await navigator.clipboard.writeText(shareUrl);
        toast.show('Copied shareable EiCube studio link!');
      } catch {
        toast.show('Unable to copy link in this browser.');
      }
    });

    this.container.querySelector('#btn-drill-hint')?.addEventListener('click', () => {
      this.drillHintRevealed = !this.drillHintRevealed;
      this.refreshDrillBanner();
      this.refreshHintBanner();
    });

    this.container.querySelector('#btn-drill-retry')?.addEventListener('click', () => {
      if (this.activeCrossChallenge) {
        const next = generateCrossChallenge(this.activeCrossChallenge.targetMoves);
        this.startCrossChallenge(next);
      } else if (this.activeDrill) {
        this.startDrillCase(this.activeDrill);
      }
    });

    this.container.querySelector('#btn-drill-exit')?.addEventListener('click', () => {
      this.activeDrill = null;
      this.activeCrossChallenge = null;
      this.drillStepIndex = 0;
      this.drillHintRevealed = false;
      this.refreshDrillBanner();
      this.refreshHintBanner();
      this.refreshToolsIndicator();
    });

    this.container.querySelector('#btn-daily-scramble')?.addEventListener('click', () => {
      const dateKey = getTodayDateKey();
      const dailyScramble = generateDailyScramble(this.activePuzzle, dateKey);
      this.isDailyChallengeActive = true;
      this.applyCustomScramble(dailyScramble);
      this.isDailyChallengeActive = true;
      const labelEl = this.container.querySelector<HTMLElement>('.scramble-label');
      if (labelEl) labelEl.textContent = `Daily (${dateKey}):`;
      this.refreshStatsPill();
      this.refreshToolsIndicator();
      toast.show(`Loaded ${dateKey} Daily ${this.getPuzzleDisplayName()} Scramble!`);
    });

    this.container.querySelector('#btn-replay-last')?.addEventListener('click', () => {
      const latest = this.statsManager.getLatestSolve(this.activePuzzle);
      if (!latest || !latest.moveLog || latest.moveLog.length === 0) {
        toast.show('Complete a timed solve first to watch a 3D Replay.');
        return;
      }
      setToolsOpen(false);
      this.openReplay(latest);
    });

    this.container.querySelector('#btn-open-alg-lab')?.addEventListener('click', () => {
      setToolsOpen(false);
      this.algLabModal.open(this.moveHistory.length > 0 ? this.moveHistory.join(' ') : undefined);
    });

    this.container.querySelector('#btn-tools-share-link')?.addEventListener('click', async () => {
      const shareUrl = buildScrambleShareUrl(
        `${window.location.origin}${window.location.pathname}`,
        this.activePuzzle,
        this.currentScramble,
        this.moveHistory
      );
      try {
        await navigator.clipboard.writeText(shareUrl);
        toast.show('Copied shareable EiCube studio link!');
      } catch {
        toast.show('Unable to copy link in this browser.');
      }
    });

    this.refreshStatsPill();
    this.refreshDrillBanner();
    this.refreshHintBanner();
    this.refreshToolsIndicator();

    // Speed slider
    const speedSlider = this.container.querySelector<HTMLInputElement>('#speed-slider');
    const speedVal = this.container.querySelector<HTMLElement>('#speed-val');
    speedSlider?.addEventListener('input', (e) => {
      const val = parseInt((e.target as HTMLInputElement).value, 10);
      this.userTurnSpeedMs = val;
      this.scene.setSpeed(val);
      this.onSpeedChange?.(val);
      if (speedVal) speedVal.textContent = `${val}ms`;
    });

    // Camera POV sensitivity slider
    const povSlider = this.container.querySelector<HTMLInputElement>('#pov-slider');
    const povVal = this.container.querySelector<HTMLElement>('#pov-val');
    povSlider?.addEventListener('input', (e) => {
      const val = parseFloat((e.target as HTMLInputElement).value);
      this.settings.setCameraSensitivity(val);
      if (povVal) povVal.textContent = `${val.toFixed(1)}×`;
    });

    // Move category filter pills inside Moves Pad
    const filterButtons = this.container.querySelectorAll<HTMLButtonElement>('[data-move-group]');
    filterButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        const grp = btn.getAttribute('data-move-group');
        if (grp && grp !== this.activeMoveGroup) {
          this.activeMoveGroup = grp;
          this.refreshMovesPadBody();
        }
      });
    });

    this.attachMovePadButtonListeners();

    // Edit keybinds button
    this.container.querySelector('#btn-edit-keybinds')?.addEventListener('click', () => {
      this.settings.open();
    });

    // Timer reset button
    this.container.querySelector('#btn-timer-reset')?.addEventListener('click', () => {
      this.resetTimer();
    });

    // Clear history button
    this.container.querySelector('#btn-clear-history')?.addEventListener('click', () => {
      this.isDailyChallengeActive = false;
    const labelEl = this.container.querySelector<HTMLElement>('.scramble-label');
    if (labelEl) labelEl.textContent = 'Scramble:';
    this.clearHistory();
    });

    // Mobile Dock & Drawers
    const leftSidebar = this.container.querySelector<HTMLElement>('.controls-sidebar-left');
    const rightSidebar = this.container.querySelector<HTMLElement>('.history-sidebar-right');
    const backdrop = this.container.querySelector<HTMLElement>('#mobile-drawer-backdrop');

    const closeDrawers = () => {
      leftSidebar?.classList.remove('is-open-mobile');
      rightSidebar?.classList.remove('is-open-mobile');
      backdrop?.classList.remove('is-open');
    };

    this.container.querySelector('#btn-mobile-moves')?.addEventListener('click', () => {
      rightSidebar?.classList.remove('is-open-mobile');
      const willOpen = !leftSidebar?.classList.contains('is-open-mobile');
      leftSidebar?.classList.toggle('is-open-mobile', willOpen);
      backdrop?.classList.toggle('is-open', willOpen);
    });

    this.container.querySelector('#btn-mobile-history')?.addEventListener('click', () => {
      leftSidebar?.classList.remove('is-open-mobile');
      const willOpen = !rightSidebar?.classList.contains('is-open-mobile');
      rightSidebar?.classList.toggle('is-open-mobile', willOpen);
      backdrop?.classList.toggle('is-open', willOpen);
    });

    this.container.querySelector('#btn-mobile-scramble')?.addEventListener('click', () => {
      closeDrawers();
      this.handleScramble();
    });

    this.container.querySelector('#btn-mobile-undo')?.addEventListener('click', () => {
      this.handleUndo();
    });

    this.container.querySelector('#btn-close-left-sidebar')?.addEventListener('click', () => {
      closeDrawers();
    });

    this.container.querySelector('#btn-close-right-sidebar')?.addEventListener('click', () => {
      closeDrawers();
    });

    backdrop?.addEventListener('click', () => {
      closeDrawers();
    });

    this.container.querySelector('#btn-apply-custom-scramble')?.addEventListener('click', () => {
      const input = this.container.querySelector<HTMLInputElement>('#input-custom-scramble');
      if (!input) return;
      if (this.applyCustomScramble(input.value)) {
        input.value = '';
        setToolsOpen(false);
      }
    });

    this.container.querySelector<HTMLInputElement>('#input-custom-scramble')?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        const input = e.target as HTMLInputElement;
        if (this.applyCustomScramble(input.value)) {
          input.value = '';
          setToolsOpen(false);
        }
      }
    });

    // Toggle 2D scramble map preview
    this.container.querySelector('#btn-toggle-scramble-preview')?.addEventListener('click', () => {
      if (this.activePuzzle === 'pyraminx') {
        toast.show('2D scramble map is available for 2x2, 3x3, and 4x4 cubes.');
        return;
      }
      this.scramblePreviewOpen = !this.scramblePreviewOpen;
      this.refreshScramblePreview();
    });

    // Copy scramble button
    this.container.querySelector('#btn-copy-scramble')?.addEventListener('click', async () => {
      const notationEl = this.container.querySelector('#scramble-notation');
      if (notationEl?.textContent) {
        try {
          await navigator.clipboard.writeText(notationEl.textContent);
          toast.show('Scramble copied to clipboard!');
        } catch {
          toast.show(notationEl.textContent);
        }
      }
    });

    // Share scramble URL button
    this.container.querySelector('#btn-share-scramble')?.addEventListener('click', async () => {
      const notationEl = this.container.querySelector('#scramble-notation');
      const scr = notationEl?.textContent?.trim();
      if (!scr) return;
      const url = `${window.location.origin}${window.location.pathname}?puzzle=${encodeURIComponent(this.activePuzzle)}&scramble=${encodeURIComponent(scr)}`;
      try {
        await navigator.clipboard.writeText(url);
        toast.show('Shareable scramble link copied!');
      } catch {
        toast.show(url);
      }
    });
  }

  private getBindDisplay(action: string): string {
    const keybinds = this.settings.getKeybinds();
    const code = keybinds[action];
    if (code) return formatKeyCode(code);
    if (action.endsWith("'")) {
      const base = action.slice(0, -1);
      const baseCode = keybinds[base];
      return baseCode ? `⇧${formatKeyCode(baseCode)}` : '-';
    }
    return '-';
  }

  private refreshMovesPadBody(): void {
    const filterButtons = this.container.querySelectorAll<HTMLButtonElement>('[data-move-group]');
    filterButtons.forEach((btn) => {
      const active = btn.getAttribute('data-move-group') === this.activeMoveGroup;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
    });

    const scrollEl = this.container.querySelector<HTMLElement>('#moves-pad-scroll');
    if (scrollEl) {
      scrollEl.innerHTML = this.renderMovesPad((act) => this.getBindDisplay(act));
      this.attachMovePadButtonListeners();
    }
  }

  private attachMovePadButtonListeners(): void {
    const moveButtons = this.container.querySelectorAll<HTMLButtonElement>('[data-move]');
    moveButtons.forEach((btn) => {
      btn.addEventListener('click', (e) => {
        const target = e.target as HTMLElement;
        if (target && target.classList.contains('key-tag')) {
          const action = target.getAttribute('data-rebind-action');
          if (action) {
            this.settings.open(action);
            return;
          }
        }
        const move = btn.getAttribute('data-move');
        if (move) {
          this.executeMove(move);
        }
      });
    });

    const rebindTags = this.container.querySelectorAll<HTMLElement>('[data-rebind-action]');
    rebindTags.forEach((tag) => {
      tag.addEventListener('click', (e) => {
        e.stopPropagation();
        const action = tag.getAttribute('data-rebind-action');
        if (action) {
          this.settings.open(action);
        }
      });
    });
  }

  refreshKeybindLabels(): void {
    const keybinds = this.settings.getKeybinds();
    const tags = this.container.querySelectorAll<HTMLElement>('[data-rebind-action]');
    tags.forEach((tag) => {
      const action = tag.getAttribute('data-rebind-action');
      if (action) {
        const code = keybinds[action];
        if (code) {
          tag.textContent = formatKeyCode(code);
        } else if (action.endsWith("'")) {
          const base = action.slice(0, -1);
          const baseCode = keybinds[base];
          tag.textContent = baseCode ? `⇧${formatKeyCode(baseCode)}` : '-';
        } else {
          tag.textContent = '-';
        }
      }
    });
  }

  refreshSensitivityDisplay(): void {
    const val = this.settings.getCameraSensitivity();
    const povSlider = this.container.querySelector<HTMLInputElement>('#pov-slider');
    const povVal = this.container.querySelector<HTMLElement>('#pov-val');
    if (povSlider) povSlider.value = val.toFixed(1);
    if (povVal) povVal.textContent = `${val.toFixed(1)}×`;
  }

  handleScramble(): void {
    if (this.activePuzzle !== 'pyraminx' && this.scene.isBusy()) {
      toast.show('Finish current animation before scrambling again.');
      return;
    }
    // Clear move history so scramble moves are never shown or recorded in user history
    this.isDailyChallengeActive = false;
    const labelEl = this.container.querySelector<HTMLElement>('.scramble-label');
    if (labelEl) labelEl.textContent = 'Scramble:';
    this.clearHistory();

    let scramble = '';
    if (this.activePuzzle === 'pyraminx') {
      scramble = generatePyraminxScramble(14);
      const moves = scramble.split(' ');
      moves.forEach((m) => this.onExecuteMoveDirect?.(m, true));
    } else {
      const size = this.activePuzzle === '2x2' ? 2 : this.activePuzzle === '4x4' ? 4 : 3;
      const len = size === 2 ? 14 : size === 4 ? 38 : 22;
      scramble = generateScramble(len, size);
      const moves = parseAlgorithm(scramble);
      this.scene.executeAlgorithm(moves, false, true, () => {
        toast.show('Puzzle scrambled! Timer starts on your next move.');
      });
    }

    this.currentScramble = scramble;
    updateScrambleBannerDom(this.container, scramble, 'Scramble:');
    this.refreshScramblePreview();

    this.stopTimer();
    this.resetTimer();
    this.activeDrill = null;
    this.refreshDrillBanner();

    if (this.wcaInspectionEnabled) {
      this.startInspection();
    } else {
      this.isAwaitingFirstMoveAfterScramble = true;
    }
  }

  applyCustomScramble(input: string): boolean {
    const parsed = parseCustomScramble(input, this.activePuzzle);
    if (!parsed.valid) {
      toast.show(parsed.error || 'Invalid scramble notation.');
      return false;
    }

    this.isDailyChallengeActive = false;
    const labelEl = this.container.querySelector<HTMLElement>('.scramble-label');
    if (labelEl) labelEl.textContent = 'Scramble:';
    this.clearHistory();
    this.stopInspection();
    if (this.activePuzzle === 'pyraminx') {
      this.onExecuteMoveDirect?.('RESET');
      parsed.moves.forEach((m) => this.onExecuteMoveDirect?.(m, true));
    } else {
      this.scene.resetCube();
      this.scene.executeAlgorithm(parsed.moves, false, true);
    }

    this.currentScramble = parsed.normalized;
    updateScrambleBannerDom(this.container, parsed.normalized, this.isDailyChallengeActive ? `Daily (${getTodayDateKey()}):` : 'Scramble:');
    this.refreshScramblePreview();

    this.stopTimer();
    this.resetTimer();
    this.activeDrill = null;
    this.refreshDrillBanner();

    if (this.wcaInspectionEnabled) {
      this.startInspection();
    } else {
      this.isAwaitingFirstMoveAfterScramble = true;
    }
    toast.show(`Applied custom ${this.activePuzzle} scramble (${parsed.moves.length} moves).`);
    return true;
  }

  handleReset(): void {
    if (this.activePuzzle === 'pyraminx') {
      this.onExecuteMoveDirect?.('RESET');
    } else {
      this.scene.resetCube();
    }
    this.stopInspection();
    this.stopTimer();
    this.resetTimer();
    this.isAwaitingFirstMoveAfterScramble = false;
    this.currentScramble = '';
    this.activeDrill = null;
    this.refreshDrillBanner();
    this.refreshHintBanner();
    this.refreshScramblePreview();
    updateScrambleBannerDom(this.container, '');
    toast.show('Puzzle reset to solved state.');
  }

  handleUndo(): void {
    if (this.isTimerRunning) {
      toast.show('Undo is locked while a timed solve is running.');
      return;
    }
    if (this.moveHistory.length === 0) {
      toast.show('No moves to undo.');
      return;
    }

    const lastMove = this.moveHistory.pop()!;
    const inverse = invertMove(lastMove);
    this.pendingUndoSkipCount += 1;
    this.executeMove(inverse, false);
    this.renderHistory();
    this.refreshHintBanner();
  }

  executeMove(notation: string, viewRelative: boolean = true): void {
    if (this.isInspecting) {
      this.finishInspectionAndStartTimer();
    } else if (this.isAwaitingFirstMoveAfterScramble) {
      this.isAwaitingFirstMoveAfterScramble = false;
      this.startTimer();
    }

    if (this.activePuzzle === 'pyraminx') {
      this.onExecuteMoveDirect?.(notation, false);
    } else {
      this.scene.executeMove(notation, viewRelative);
    }
  }

  recordMove(notation: string): void {
    if (this.isReplaying) {
      return;
    }
    if (this.pendingUndoSkipCount > 0) {
      this.pendingUndoSkipCount -= 1;
      this.renderHistory();
      this.refreshHintBanner();
      return;
    }
    if (this.isInspecting) {
      this.finishInspectionAndStartTimer();
    } else if (this.isAwaitingFirstMoveAfterScramble) {
      this.isAwaitingFirstMoveAfterScramble = false;
      this.startTimer();
    }
    this.moveHistory.push(notation);
    if (this.isTimerRunning) {
      this.solveMoveLog.push({
        move: notation,
        elapsedMs: Math.max(0, Math.round(performance.now() - this.timerStartTime)),
      });
    }
    if (this.activeDrill) {
      const expected = this.activeDrill.solutionMoves[this.drillStepIndex];
      if (expected && notation === expected) {
        this.drillStepIndex += 1;
      }
      this.refreshDrillBanner();
    }
    if (this.activeCrossChallenge && this.activePuzzle === '3x3') {
      const state = this.scene.getCubeState();
      if (isWhiteCrossSolved(state)) {
        this.stopTimer();
        const score = scoreCrossEfficiency(this.moveHistory.length, this.activeCrossChallenge.targetMoves);
        soundEngine.playSolvedChime();
        const deltaStr = score.delta <= 0 ? 'Optimal!' : `+${score.delta} over target`;
        toast.show(`White Cross solved in ${score.actualMoves} moves (${score.rating} · ${deltaStr})`);
      }
      this.refreshDrillBanner();
    }
    this.renderHistory();
    this.refreshHintBanner();
  }

  clearHistory(): void {
    this.moveHistory = [];
    this.solveMoveLog = [];
    this.renderHistory();
  }

  private renderHistory(): void {
    const list = this.container.querySelector<HTMLElement>('#history-vertical-list');
    const count = this.container.querySelector<HTMLElement>('#history-count');
    const mobileCount = this.container.querySelector<HTMLElement>('#mobile-history-count');
    const telemetryMoves = this.container.querySelector<HTMLElement>('#telemetry-moves-pill');
    if (!list) return;

    const total = this.moveHistory.length;
    if (count) count.textContent = String(total);
    if (mobileCount) mobileCount.textContent = String(total);
    if (telemetryMoves) telemetryMoves.textContent = formatMoveCountLabel(total);

    list.innerHTML = renderHistoryListMarkup(this.moveHistory);
    list.scrollTop = list.scrollHeight;
  }

  updateSolvedState(isSolved: boolean): void {
    const badge = this.container.querySelector<HTMLElement>('#solved-badge');
    const text = this.container.querySelector<HTMLElement>('#solved-text');

    if (badge && text) {
      if (isSolved) {
        badge.classList.remove('is-unsolved');
        badge.classList.add('is-solved');
        text.textContent = 'Solved';

        if (this.isTimerRunning) {
          this.stopTimer();
          const finalMs = Math.round(this.timerElapsedMs);
          const penalty = this.pendingPenalty;
          this.pendingPenalty = 'OK';
          const mode = this.activeDrill ? 'drill' : 'free';
          const dailyDate = this.isDailyChallengeActive ? getTodayDateKey() : null;
          const label = this.activeDrill
            ? this.activeDrill.item.name
            : dailyDate
              ? `Daily ${dailyDate}`
              : undefined;

          const prevSummary = this.statsManager.getSummary(this.activePuzzle);
          this.statsManager.addSolve({
            puzzle: this.activePuzzle,
            rawMs: finalMs,
            penalty,
            moves: this.moveHistory.length,
            mode,
            label,
            scramble: this.currentScramble || undefined,
            moveLog: this.solveMoveLog.length > 0 ? this.solveMoveLog.slice() : undefined,
          });
          const nextSummary = this.statsManager.getSummary(this.activePuzzle);
          const isNewPb =
            penalty !== 'DNF' &&
            nextSummary.pb !== null &&
            (prevSummary.pb === null || nextSummary.pb < prevSummary.pb);
          const isNewBestAo5 =
            nextSummary.bestAo5 !== null &&
            (prevSummary.bestAo5 === null || nextSummary.bestAo5 < prevSummary.bestAo5);

          if (dailyDate && penalty !== 'DNF') {
            const effectiveMs = penalty === '+2' ? finalMs + 2000 : finalMs;
            const dailyRes = recordDailySolve(this.activePuzzle, effectiveMs, this.moveHistory.length, dailyDate);
            toast.show(`Daily ${this.getPuzzleDisplayName()} Solved! Best today: ${formatSolveTime(dailyRes.bestMs)}`);
          }
          this.isDailyChallengeActive = false;

          const penaltyTag = penalty === 'OK' ? '' : ` (${penalty})`;
          soundEngine.playSolvedChime();
          if (isNewPb) {
            const pbPill = this.container.querySelector<HTMLElement>('#telemetry-pb-pill');
            pbPill?.classList.remove('is-new-pb');
            void pbPill?.offsetWidth;
            pbPill?.classList.add('is-new-pb');
            toast.show(`New PB Single: ${this.formatTime(finalMs)}${penaltyTag}!`);
          } else if (isNewBestAo5 && nextSummary.bestAo5 !== null) {
            toast.show(`New Best Ao5: ${formatSolveTime(nextSummary.bestAo5)}! (${this.formatTime(finalMs)})`);
          } else {
            toast.show(`Puzzle Solved in ${this.formatTime(finalMs)}${penaltyTag}!`);
          }

          if (this.activeDrill) {
            recordDrillAttempt(loadDrillMastery(), this.activeDrill.item.id, finalMs);
            this.drillStepIndex = this.activeDrill.solutionMoves.length;
            this.refreshDrillBanner();
          }
        }
      } else {
        badge.classList.remove('is-solved');
        badge.classList.add('is-unsolved');
        text.textContent = 'Unsolved';
      }
    }
  }

  // WCA 15s Inspection helpers
  private startInspection(): void {
    this.stopInspection();
    this.isInspecting = true;
    const now = performance.now();
    this.inspectionStartTime = now;
    this.wcaMachine.startInspection(now);
    this.pendingPenalty = 'OK';
    this.updateInspectionDisplay();

    this.inspectionInterval = window.setInterval(() => {
      if (!this.isInspecting) return;
      const { snapshot, triggeredCue } = this.wcaMachine.tickInspection(performance.now());
      if (triggeredCue === '8s') {
        soundEngine.playInspectionCue('8s');
      } else if (triggeredCue === '12s') {
        soundEngine.playInspectionCue('12s');
      }
      this.pendingPenalty = snapshot.penalty === 'none' ? 'OK' : snapshot.penalty;
      this.updateInspectionDisplay();
    }, 80);
  }

  private stopInspection(): void {
    this.isInspecting = false;
    this.wcaMachine.stopInspection();
    if (this.inspectionInterval !== null) {
      clearInterval(this.inspectionInterval);
      this.inspectionInterval = null;
    }
  }

  private finishInspectionAndStartTimer(): void {
    const elapsedSec = (performance.now() - this.inspectionStartTime) / 1000;
    this.pendingPenalty = elapsedSec >= 17 ? 'DNF' : elapsedSec >= 15 ? '+2' : 'OK';
    this.stopInspection();
    this.isAwaitingFirstMoveAfterScramble = false;
    this.startTimer();
  }

  private updateInspectionDisplay(): void {
    const display = this.container.querySelector<HTMLElement>('#timer-display');
    const label = this.container.querySelector<HTMLElement>('.timer-label');
    if (!display) return;
    if (!this.isInspecting) {
      if (label) label.textContent = 'TIMER';
      display.textContent = this.formatTime(this.timerElapsedMs);
      return;
    }
    const elapsedSec = (performance.now() - this.inspectionStartTime) / 1000;
    if (elapsedSec < 15) {
      if (label) label.textContent = 'INSPECT';
      display.textContent = `${Math.ceil(15 - elapsedSec)}s`;
    } else if (elapsedSec < 17) {
      if (label) label.textContent = 'PENALTY';
      display.textContent = '+2';
    } else {
      if (label) label.textContent = 'PENALTY';
      display.textContent = 'DNF';
    }
  }

  public startCrossChallenge(challenge: CrossChallenge): void {
    if (this.activePuzzle !== '3x3') {
      this.setTrainerPuzzle('3x3');
    } else {
      this.clearHistory();
      this.resetTimer();
    }
    this.activeDrill = null;
    this.activeCrossChallenge = challenge;
    this.currentScramble = challenge.scramble;
    this.scene.resetCube();
    this.scene.executeAlgorithm(challenge.setupMoves, false, true);
    updateScrambleBannerDom(this.container, challenge.scramble, `Cross (${challenge.targetMoves}m target):`);
    this.refreshScramblePreview();
    this.refreshDrillBanner();
    this.refreshToolsIndicator();
    this.isAwaitingFirstMoveAfterScramble = true;
    toast.show(`White Cross ready! Target: <= ${challenge.targetMoves} moves.`);
  }

  public startDrillCase(selection: DrillCaseSelection): void {
    this.activeCrossChallenge = null;
    if (selection.puzzle !== this.activePuzzle) {
      this.setTrainerPuzzle(selection.puzzle);
    } else {
      this.isDailyChallengeActive = false;
    const labelEl = this.container.querySelector<HTMLElement>('.scramble-label');
    if (labelEl) labelEl.textContent = 'Scramble:';
    this.clearHistory();
      if (this.activePuzzle === 'pyraminx') {
        this.onExecuteMoveDirect?.('RESET');
      } else {
        this.scene.resetCube();
      }
    }

    this.stopInspection();
    this.stopTimer();
    this.resetTimer();
    this.pendingPenalty = 'OK';
    this.activeDrill = selection;
    this.drillStepIndex = 0;
    this.drillHintRevealed = false;
    this.isAwaitingFirstMoveAfterScramble = true;

    if (selection.puzzle === 'pyraminx') {
      selection.setupMoves.forEach((m) => this.onExecuteMoveDirect?.(m, true));
    } else {
      this.scene.executeAlgorithm(selection.setupMoves, false, true);
    }

    this.refreshDrillBanner();
    this.refreshHintBanner();
    this.refreshToolsIndicator();
    toast.show(`Drill ready: ${selection.item.name}`);
  }

  public refreshColorSchemePreview(): void {
    this.refreshScramblePreview();
  }

  private refreshScramblePreview(): void {
    const card = this.container.querySelector<HTMLElement>('#scramble-preview-card');
    const btn = this.container.querySelector<HTMLButtonElement>('#btn-toggle-scramble-preview');
    const supported = this.activePuzzle !== 'pyraminx' && Boolean(this.currentScramble);

    if (btn) {
      btn.style.display = this.activePuzzle === 'pyraminx' ? 'none' : 'inline-flex';
      btn.setAttribute('aria-pressed', String(this.scramblePreviewOpen && supported));
      btn.classList.toggle('is-active', this.scramblePreviewOpen && supported);
    }

    if (!card) return;
    if (!supported || !this.scramblePreviewOpen) {
      card.style.display = 'none';
      card.innerHTML = '';
      return;
    }

    const size = this.activePuzzle === '2x2' ? 2 : this.activePuzzle === '4x4' ? 4 : 3;
    const svg = renderScrambleNetSvg(this.currentScramble, size, this.settings.getColorScheme());
    card.innerHTML = `
      <div class="scramble-preview-head">
        <span>2D Target State (${size}×${size})</span>
        <span class="scramble-preview-hint">White Top · Green Front</span>
      </div>
      ${svg}
    `;
    card.style.display = 'flex';
  }

  private refreshDrillBanner(): void {
    const banner = this.container.querySelector<HTMLElement>('#drill-banner');
    const label = this.container.querySelector<HTMLElement>('#drill-banner-label');
    const info = this.container.querySelector<HTMLElement>('#drill-banner-info');
    const revealBtn = this.container.querySelector<HTMLButtonElement>('#btn-drill-hint');
    const retryBtn = this.container.querySelector<HTMLButtonElement>('#btn-drill-retry');
    if (!banner || !label || !info) return;

    if (this.activeCrossChallenge) {
      banner.style.display = 'flex';
      label.textContent = `Cross Trainer (${this.activeCrossChallenge.targetMoves}m target)`;
      const optStr = this.activeCrossChallenge.optimalSolution.join(' ');
      info.textContent = this.drillHintRevealed
        ? `Optimal: ${optStr} · ${this.moveHistory.length} moves used`
        : `Solve the 4 White cross edges · ${this.moveHistory.length}/${this.activeCrossChallenge.targetMoves} moves`;
      if (revealBtn) revealBtn.textContent = this.drillHintRevealed ? 'Hide Sol' : 'Show Sol';
      if (retryBtn) retryBtn.textContent = 'Next Cross';
      return;
    }

    if (retryBtn) retryBtn.textContent = 'Retry';
    const vm = buildDrillBannerViewModel(this.activeDrill, this.drillStepIndex, this.drillHintRevealed);
    banner.style.display = vm.visible ? 'flex' : 'none';
    if (!vm.visible) return;

    label.textContent = vm.label;
    info.textContent = vm.info;
    if (revealBtn) revealBtn.textContent = vm.revealButtonText;
  }

  private refreshHintBanner(): void {
    const el = this.container.querySelector<HTMLElement>('#hint-banner');
    if (!el) return;

    if (!this.hintEnabled) {
      el.style.display = 'none';
      return;
    }

    el.style.display = 'inline-flex';
    if (this.activeDrill) {
      const next = this.activeDrill.solutionMoves[this.drillStepIndex];
      el.textContent = next
        ? `Next Drill Move: ${next}`
        : `Drill Complete! Execute or Retry.`;
    } else if (this.moveHistory.length > 0) {
      const last = this.moveHistory[this.moveHistory.length - 1];
      el.textContent = `Quick Undo Hint: ${invertMove(last)} (reverses ${last})`;
    } else {
      el.textContent = `Hint Active: Make moves or open Drill for guided step-by-step hints.`;
    }
  }

  private refreshStatsPill(): void {
    const btn = this.container.querySelector<HTMLButtonElement>('#btn-open-stats');
    const summary = this.statsManager.getSummary(this.activePuzzle);
    if (btn) {
      btn.textContent =
        summary.ao5 !== null
          ? `Session Stats (Ao5 ${formatSolveTime(summary.ao5)})`
          : summary.count > 0
            ? `Session Stats (${summary.count})`
            : 'Session Stats';
    }
    const pbPill = this.container.querySelector<HTMLElement>('#telemetry-pb-pill');
    if (pbPill) {
      pbPill.textContent = summary.pb !== null ? `PB ${formatSolveTime(summary.pb)}` : 'PB --';
      pbPill.classList.toggle('has-pb', summary.pb !== null);
    }

    const dailyBtn = this.container.querySelector<HTMLButtonElement>('#btn-daily-scramble');
    if (dailyBtn) {
      const todayRes = getDailyResult(this.activePuzzle);
      dailyBtn.textContent = todayRes
        ? `Daily (${formatSolveTime(todayRes.bestMs)})`
        : 'Daily Scramble';
      dailyBtn.classList.toggle('btn-primary', this.isDailyChallengeActive);
      dailyBtn.classList.toggle('btn-secondary', !this.isDailyChallengeActive);
    }

    const latest = this.statsManager.getLatestSolve(this.activePuzzle);
    const penGroup = this.container.querySelector<HTMLElement>('#quick-penalty-group');
    if (penGroup) {
      penGroup.style.display = latest ? 'inline-flex' : 'none';
      const p2 = penGroup.querySelector<HTMLButtonElement>('#btn-quick-plus2');
      const dnf = penGroup.querySelector<HTMLButtonElement>('#btn-quick-dnf');
      p2?.classList.toggle('is-active', latest?.penalty === '+2');
      dnf?.classList.toggle('is-active', latest?.penalty === 'DNF');
    }
  }

  private refreshToolsIndicator(): void {
    const dot = this.container.querySelector<HTMLElement>('#tools-active-dot');
    if (!dot) return;
    const anyActive = hasActiveStudioTool({
      wcaInspectionEnabled: this.wcaInspectionEnabled,
      hintEnabled: this.hintEnabled,
      hasActiveDrill: Boolean(this.activeDrill || this.activeCrossChallenge),
      dailyModeActive: this.isDailyChallengeActive,
    });
    dot.style.display = anyActive ? 'inline-block' : 'none';
  }

  // Timer functions
  private startTimer(): void {
    if (this.isTimerRunning) return;
    this.isTimerRunning = true;
    this.solveMoveLog = [];
    this.timerStartTime = performance.now() - this.timerElapsedMs;
    const label = this.container.querySelector<HTMLElement>('.timer-label');
    if (label) label.textContent = 'TIMER';

    this.timerInterval = window.setInterval(() => {
      this.timerElapsedMs = performance.now() - this.timerStartTime;
      this.updateTimerDisplay();
    }, 30);
  }

  private stopTimer(): void {
    if (!this.isTimerRunning) return;
    this.isTimerRunning = false;
    if (this.timerInterval !== null) {
      clearInterval(this.timerInterval);
      this.timerInterval = null;
    }
  }

  private resetTimer(): void {
    this.stopInspection();
    this.stopTimer();
    this.timerElapsedMs = 0;
    this.pendingPenalty = 'OK';
    this.isAwaitingFirstMoveAfterScramble = false;
    this.updateTimerDisplay();
  }

  private updateTimerDisplay(): void {
    if (this.isInspecting) {
      this.updateInspectionDisplay();
      return;
    }
    const label = this.container.querySelector<HTMLElement>('.timer-label');
    if (label) label.textContent = 'TIMER';
    const display = this.container.querySelector<HTMLElement>('#timer-display');
    if (display) {
      display.textContent = this.formatTime(this.timerElapsedMs);
    }
  }

  private formatTime(ms: number): string {
    const totalSeconds = Math.floor(ms / 1000);
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    const hundredths = Math.floor((ms % 1000) / 10);

    const pad = (n: number) => (n < 10 ? '0' + n : String(n));
    return `${pad(minutes)}:${pad(seconds)}.${pad(hundredths)}`;
  }
}
