# Changelog

All notable changes to **EiCube** are documented in this file.

## [1.4.0] - 2026-12-28

### Added
- **Live 2D Color-Net Scramble Preview** (`src/cube/scramblePreview.ts`): Unfolded 6-face SVG net preview for `2x2`, `3x3`, and `4x4` scrambles inside the studio scramble banner, dynamically matching the active color scheme.
- **White Cross & F2L Lookahead Trainer** (`src/cube/crossTrainer.ts`, `src/ui/drillModal.ts`): 1–8 move White Cross generator with live mid-solve cross completion detection, optimal-vs-actual move efficiency scoring, 1-click Next Cross retry, and 12 curated core F2L pair insertion drills.
- **Algorithm Lab Sandbox (`Alg Lab`)** (`src/cube/algMetrics.ts`, `src/ui/algLabModal.ts`, `src/ui/algFavorites.ts`): Live HTM / QTM / STM move counters, Rubik's group cycle-order calculator, L/R Mirror, Invert, Simplify cancellation, Run on 3D Cube, Setup Inverse, and persistent saved favorites synced with JSON Backup.
- **Session Analytics Overhaul** (`src/ui/sessionStats.ts`): Rolling Best Ao5 / Best Ao12 KPI badges, inline SVG time-distribution histogram bar chart, solve search/filter bar, per-solve note tags with RFC-4180 CSV export, and PB Single / Best Ao5 milestone highlights.
- **Eco Low-End Performance Mode & A11y** (`src/ui/ecoMode.ts`, `src/ui/announcer.ts`): Persistent Eco toggle in Settings capping WebGL DPR to `1.0` and pausing `MatrixBackdrop`, `Alt+S` / `Alt+R` / `Alt+Z` / `?` studio hotkeys, visually-hidden `aria-live="polite"` announcer, and `:focus-visible` keyboard rings.

### Changed & Fixed
- Extracted `historyPanel.ts`, `scrambleBanner.ts`, `drillBanner.ts`, and `src/styles/moves.css` (isolated to `moves.html`).
- Replaced private `scene['renderer']` bracket escapes with typed `getCanvasElement()` on `RubiksCubeScene` and `PyraminxScene`.
- Fixed Replay turn speed not restoring user slider speed on `ReplayController.close()`, and guarded rapid duplicate scramble clicks while animations run.
- Hardened `algLabModal.ts` HTML escaping and `algFavorites.ts` JSON schema validation after `pstack` code review.

## [1.3.0] - 2026-12-10

### Added
- **3D Solve Replay & Reconstruction Theater** (`src/ui/replayModal.ts`, `src/cube/reconstruction.ts`): Timestamped solve move timelines, play/pause/step/scrub HUD (`0.5x` / `1x` / `2x`), 3x3 CFOP phase split analysis (Cross / F2L / OLL / PLL), plain-text WCA reconstruction export, and shareable `?replay=` links.
- **WCA Timer Overhaul & Daily Scramble** (`src/ui/timerController.ts`, `src/ui/dailyChallenge.ts`): Stackmat-style touch & Spacebar 300ms hold-to-ready with amber/emerald LED feedback, 8s & 12s inspection audio cues via `soundEngine`, quick `+2` / `DNF` / `Delete` telemetry pills, WCA Ao50 trimmed averages, SVG solve-trend sparkline, and deterministic date-seeded Daily Scrambles with per-puzzle daily PB tracking.
- **Spaced-Repetition Algorithm Mastery Trainer** (`src/ui/drillMastery.ts`, `src/ui/drillModal.ts`): Per-case mastery status (`Unlearned` / `Learning` / `Mastered`), automatic rep & average timing capture, Smart Weakest-First spaced-repetition queue, and per-case custom preferred algorithms with validation and reset.
- **Portable JSON Backup & Restore** (`src/ui/backup.ts`, `src/ui/settings.ts`): One-click JSON export/import of solve history, drill mastery, keybinds, and preferences.
- **Shareable Deep-Links & Offline PWA** (`public/manifest.webmanifest`, `public/sw.js`): Support for `?puzzle=`, `?scramble=`, `?alg=`, and `?replay=` links plus installable PWA manifest and stale-while-revalidate offline Service Worker.

### Changed & Removed
- **Code-Splitting & Modular CSS**: Split `src/style.css` into `tokens.css`, `layout.css`, `landing.css`, and lazy-loaded `assist.css`; lazy-loaded `PyraminxScene`, `GuideRenderer`, and `HelpCubeManager` via dynamic `import()`.
- **Pruned Dead & Incomplete Code**: Removed unused `src/ui/otherCubes.ts`, removed the incomplete WebBLE virtual-turn simulator stub (`src/cube/smartCube.ts`), pruned orphaned CSS selectors, and streamlined `TipsModal` into a Shortcuts & Solving Quick Reference.

### Fixed
- Added `webglcontextlost` / `webglcontextrestored` recovery and rAF-coalesced `ResizeObserver` handling in `RubiksCubeScene` and `PyraminxScene`.
- Synced `<meta name="theme-color">` immediately during initial page boot to prevent light-mode address bar flashes in dark mode.
- Locked Undo during active timed solves and prevented undone inverse turns from re-recording into move history.
- Highlighted over-represented conflicting stickers on the Assist 2D cube net and improved warm-light white chroma classification.
- Re-synced spotlight tour steps across the 768px breakpoint and wired modal focus traps with trigger-focus restoration across Settings, Stats, and Drill dialogs.

## [1.2.0] - 2026-12-05
- Added green obsidian-shaded EiCube binary logo (`eicube-logo.svg`) and matching favicon
- Upgraded interactive app tour to a live non-blocking spotlight walkthrough
- Added Two-Look CFOP hints, session stats buckets, custom SFX controls, and MIT license attribution

## [1.1.0] - 2026-12-01
- Renamed Help with Cube to Assist with Puzzle and expanded main studio Tools popover
- Added custom turn SFX presets and studio UX polish

## [1.0.0] - 2026-11-21
- Initial release with 3x3, 2x2, 4x4, and Pyraminx 3D interactive puzzles
