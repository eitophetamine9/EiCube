import { CubeState } from './cube/CubeState';
import { RubiksCubeScene } from './render/RubiksCubeScene';
import type { PyraminxScene } from './render/PyraminxScene';
import { TabManager } from './ui/tabs';
import { ControlsManager, TrainerPuzzleType } from './ui/controls';
import type { GuideRenderer } from './ui/guideRenderer';
import { SettingsManager } from './ui/settings';
import { TutorialOverlay } from './ui/tutorial';
import { TipsModal } from './ui/tipsModal';
import { parseAlgorithm } from './cube/notation';
import { parseReplayQueryParams } from './cube/reconstruction';
import { toast } from './ui/toast';
import { initThemeControls } from './ui/theme';
import { getStoredEcoMode } from './ui/ecoMode';
import { MatrixBackdrop } from './ui/matrixBackdrop';
import { LandingPageManager } from './ui/landing';
import type { HelpCubeManager } from './ui/helpCube';

document.addEventListener('DOMContentLoaded', () => {
  initThemeControls();
  new MatrixBackdrop();

  // 1. Containers
  const landingMount = document.getElementById('landing-mount') as HTMLElement;
  const viewportContainer = document.getElementById('cube-viewport-container') as HTMLElement;
  const controlsMount = document.getElementById('controls-mount') as HTMLElement;
  const guideMount = document.getElementById('guide-mount') as HTMLElement;

  if (!landingMount || !viewportContainer || !controlsMount || !guideMount) {
    console.error('Critical container element missing');
    return;
  }

  // 2. Initialize 3D Scenes for Trainer Viewport
  const cubeState = new CubeState(3);
  let controls: ControlsManager;
  let pyraScene: PyraminxScene | null = null;
  let pyraScenePromise: Promise<PyraminxScene> | null = null;

  const ensurePyraminxScene = async (): Promise<PyraminxScene> => {
    if (pyraScene) return pyraScene;
    if (!pyraScenePromise) {
      pyraScenePromise = import('./render/PyraminxScene').then(({ PyraminxScene: PyraClass }) => {
        const instance = new PyraClass(viewportContainer, {
          onSolvedChange: (isSolved) => {
            controls?.updateSolvedState(isSolved);
          },
          onMoveExecuted: (notation) => {
            controls?.recordMove(notation);
          },
        });
        instance.setRotateSpeed(settings.getCameraSensitivity());
        instance.setColorScheme(settings.getColorScheme());
        pyraScene = instance;
        return instance;
      });
    }
    return pyraScenePromise;
  };

  const cubeScene = new RubiksCubeScene(viewportContainer, cubeState, {
    onSolvedChange: (isSolved) => {
      controls?.updateSolvedState(isSolved);
    },
    onMoveExecuted: (notation) => {
      controls?.recordMove(notation);
    },
  });

  // Switch puzzle helper in Trainer
  const switchTrainerPuzzle = (puzzle: TrainerPuzzleType) => {
    if (puzzle === 'pyraminx') {
      // Hide cube canvas
      cubeScene.getCanvasElement().style.display = 'none';
      cubeScene.setActive(false);

      void ensurePyraminxScene().then((scene) => {
        if (controls.getActivePuzzle() !== 'pyraminx') return;
        scene.getCanvasElement().style.display = 'block';
        scene.setRotateSpeed(settings.getCameraSensitivity());
        scene.setColorScheme(settings.getColorScheme());
        scene.reset();
        scene.setActive(tabManager?.getActiveTab() === 'cube');
      });
    } else {
      // Hide pyraminx canvas if active
      if (pyraScene) {
        pyraScene.getCanvasElement().style.display = 'none';
        pyraScene.setActive(false);
      }
      cubeScene.getCanvasElement().style.display = 'block';

      const size = puzzle === '2x2' ? 2 : puzzle === '4x4' ? 4 : 3;
      cubeScene.setSize(size);
    }
  };

  // 3. Settings Manager (Keybinds + Drag Sensitivity + Theme + SFX + Color Schemes)
  let landingPage: LandingPageManager | null = null;
  let helpCube: HelpCubeManager | null = null;
  const settings = new SettingsManager(
    () => {
      controls?.refreshKeybindLabels();
    },
    (sensitivity) => {
      cubeScene.setRotateSpeed(sensitivity);
      pyraScene?.setRotateSpeed(sensitivity);
      landingPage?.setCameraSensitivity(sensitivity);
      helpCube?.setCameraSensitivity(sensitivity);
      controls?.refreshSensitivityDisplay();
    },
    (scheme) => {
      cubeScene.setColorScheme(scheme);
      pyraScene?.setColorScheme(scheme);
      landingPage?.setColorScheme(scheme);
      helpCube?.setColorScheme(scheme);
      controls?.refreshColorSchemePreview();
    }
  );
  cubeScene.setRotateSpeed(settings.getCameraSensitivity());
  cubeScene.setColorScheme(settings.getColorScheme());
  if (getStoredEcoMode()) {
    cubeScene.setEcoMode(true);
  }
  window.addEventListener('eicube-ecochange', (e) => {
    const enabled = Boolean((e as CustomEvent<{ eco?: boolean }>).detail?.eco);
    cubeScene.setEcoMode(enabled);
    pyraScene?.setEcoMode(enabled);
  });

  // 4. Controls UI
  controls = new ControlsManager(controlsMount, cubeScene, settings, {
    onPuzzleChange: (puzzle) => {
      switchTrainerPuzzle(puzzle);
    },
    onExecuteMoveDirect: (move, isScramble) => {
      void ensurePyraminxScene().then((scene) => {
        if (move === 'RESET') {
          scene.reset();
        } else {
          scene.executeMove(move, isScramble);
        }
      });
    },
    onSpeedChange: (val) => {
      pyraScene?.setSpeed(val);
    },
  });

  // 5. Tab Manager & Landing Page
  let helpCubePromise: Promise<HelpCubeManager | null> | null = null;
  const ensureHelpCube = async (): Promise<HelpCubeManager | null> => {
    if (helpCube) return helpCube;
    const helpMount = document.getElementById('help-cube-mount');
    if (!helpMount) return null;
    if (!helpCubePromise) {
      helpCubePromise = import('./ui/helpCube').then(({ HelpCubeManager: HelpClass }) => {
        helpCube = new HelpClass(helpMount, {
          getCurrentTrainerCube: () => {
            const pz = controls.getActivePuzzle();
            return pz === '3x3' || pz === '2x2' ? cubeScene.getCubeState() : null;
          },
          getColorScheme: () => settings.getColorScheme(),
          getCameraSensitivity: () => settings.getCameraSensitivity(),
          onOpenInTrainer: (scannedState) => {
            const targetPz = scannedState.size === 2 ? '2x2' : '3x3';
            controls.setTrainerPuzzle(targetPz);
            switchTrainerPuzzle(targetPz);
            cubeScene.setCubeState(scannedState);
            tabManager.setTab('cube');
            toast.show(`Loaded physical cube into ${targetPz} Trainer!`);
          },
        });
        return helpCube;
      });
    }
    return helpCubePromise;
  };

  // Start Trainer cube paused while Home is active
  cubeScene.setActive(false);

  const tabManager = new TabManager((tab) => {
    landingPage?.setActive(tab === 'home');
    const isCubeTab = tab === 'cube';
    const isPyra = controls.getActivePuzzle() === 'pyraminx';
    cubeScene.setActive(isCubeTab && !isPyra);
    pyraScene?.setActive(isCubeTab && isPyra);
    if (tab === 'learn') {
      void ensureGuideRenderer();
    }
    if (tab === 'help') {
      void ensureHelpCube().then((hc) => {
        if (tabManager.getActiveTab() === 'help') {
          hc?.setActive(true);
          window.dispatchEvent(new Event('resize'));
        }
      });
    } else {
      helpCube?.setActive(false);
    }
    if (tab === 'cube' || tab === 'help') {
      window.dispatchEvent(new Event('resize'));
    }
  });

  document.getElementById('btn-brand-home')?.addEventListener('click', () => {
    tabManager.setTab('home');
  });

  landingPage = new LandingPageManager(landingMount, {
    initialSensitivity: settings.getCameraSensitivity(),
    onLaunchTrainer: (puzzle) => {
      if (puzzle) {
        controls.setTrainerPuzzle(puzzle);
        switchTrainerPuzzle(puzzle);
      }
      tabManager.setTab('cube');
    },
    onNavigateTab: (tab) => {
      tabManager.setTab(tab);
    },
  });
  landingPage.setColorScheme(settings.getColorScheme());

  // 6. Lazy-load Learn Puzzles Guide UI with Video Tutorials & Visual Move GIFs
  let guideRenderer: GuideRenderer | null = null;
  let guideRendererPromise: Promise<GuideRenderer> | null = null;

  const ensureGuideRenderer = async (): Promise<GuideRenderer> => {
    if (guideRenderer) return guideRenderer;
    if (!guideRendererPromise) {
      guideRendererPromise = import('./ui/guideRenderer').then(({ GuideRenderer: GuideClass }) => {
        guideRenderer = new GuideClass(guideMount, (notation, category) => {
          controls.setTrainerPuzzle(category);
          switchTrainerPuzzle(category);
          tabManager.setTab('cube');

          if (category === 'pyraminx') {
            const tokens = notation.split(/[\s()]+/).filter(Boolean);
            void ensurePyraminxScene().then((scene) => {
              tokens.forEach((t) => scene.executeMove(t));
            });
            toast.show(`Ran algorithm on Pyraminx: ${notation}`);
          } else {
            const moves = parseAlgorithm(notation);
            if (moves.length > 0) {
              toast.show(`Running: ${notation}`);
              cubeScene.executeAlgorithm(moves, false, false, () => {
                toast.show(`Completed: ${notation}`);
              });
            }
          }
        });
        return guideRenderer;
      });
    }
    return guideRendererPromise;
  };

  // 7. Assist with Puzzle lazy-mounts on first visit to 'help' tab via ensureHelpCube()

  // 8. Onboarding & Tips Modals
  const tutorial = new TutorialOverlay({
    onEnsureStudioTab: () => {
      tabManager.setTab('cube');
    },
    onDemoTurn: () => {
      if (cubeScene.getCanvasElement().style.display === 'none' && pyraScene) {
        ['R', 'U', "R'", "U'"].forEach((t) => pyraScene?.executeMove(t));
      } else {
        const moves = parseAlgorithm("R U R' U'");
        cubeScene.executeAlgorithm(moves, false, false);
      }
      toast.show("Demo turn: R U R' U'");
    },
  });
  const tipsModal = new TipsModal((stepId) => {
    tabManager.setTab('learn');
    void ensureGuideRenderer().then((renderer) => {
      renderer.setCategory('3x3');
      setTimeout(() => {
        const stepEl = document.getElementById(stepId);
        stepEl?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 150);
    });
  });

  // Header Buttons (Desktop Help Dropdown + Settings)
  const helpDropdownWrap = document.getElementById('help-dropdown-wrap');
  const btnHelpDropdown = document.getElementById('btn-help-dropdown');
  const helpDropdownMenu = document.getElementById('help-dropdown-menu');

  const closeHelpDropdown = () => {
    helpDropdownMenu?.classList.remove('is-open');
    btnHelpDropdown?.setAttribute('aria-expanded', 'false');
  };

  btnHelpDropdown?.addEventListener('click', (e) => {
    e.stopPropagation();
    const willOpen = !helpDropdownMenu?.classList.contains('is-open');
    helpDropdownMenu?.classList.toggle('is-open', Boolean(willOpen));
    btnHelpDropdown.setAttribute('aria-expanded', String(Boolean(willOpen)));
  });

  document.addEventListener('click', (e) => {
    if (helpDropdownWrap && !helpDropdownWrap.contains(e.target as Node)) {
      closeHelpDropdown();
    }
  });

  document.getElementById('btn-open-tips')?.addEventListener('click', () => {
    closeHelpDropdown();
    tipsModal.open();
  });

  document.getElementById('btn-open-help')?.addEventListener('click', () => {
    closeHelpDropdown();
    tutorial.open();
  });

  document.getElementById('btn-open-settings')?.addEventListener('click', () => {
    closeHelpDropdown();
    settings.open();
  });

  // Mobile Navigation Drawer (Burger Menu)
  const mobileNavDrawer = document.getElementById('mobile-nav-drawer');
  const mobileNavBackdrop = document.getElementById('mobile-nav-backdrop');
  const btnMobileMenuToggle = document.getElementById('btn-mobile-menu-toggle');
  const btnCloseMobileNav = document.getElementById('btn-close-mobile-nav');

  const openMobileNav = () => {
    mobileNavDrawer?.classList.add('is-open');
    mobileNavBackdrop?.classList.add('is-open');
    btnMobileMenuToggle?.setAttribute('aria-expanded', 'true');
    mobileNavDrawer?.setAttribute('aria-hidden', 'false');
    mobileNavBackdrop?.setAttribute('aria-hidden', 'false');
  };

  const closeMobileNav = () => {
    mobileNavDrawer?.classList.remove('is-open');
    mobileNavBackdrop?.classList.remove('is-open');
    btnMobileMenuToggle?.setAttribute('aria-expanded', 'false');
    mobileNavDrawer?.setAttribute('aria-hidden', 'true');
    mobileNavBackdrop?.setAttribute('aria-hidden', 'true');
  };

  btnMobileMenuToggle?.addEventListener('click', () => {
    if (mobileNavDrawer?.classList.contains('is-open')) {
      closeMobileNav();
    } else {
      openMobileNav();
    }
  });

  btnCloseMobileNav?.addEventListener('click', closeMobileNav);
  mobileNavBackdrop?.addEventListener('click', closeMobileNav);

  // Close drawer when tab links are clicked
  mobileNavDrawer?.querySelectorAll('[data-tab-target]').forEach((link) => {
    link.addEventListener('click', () => {
      closeMobileNav();
    });
  });

  document.getElementById('btn-mobile-tips')?.addEventListener('click', () => {
    closeMobileNav();
    tipsModal.open();
  });

  document.getElementById('btn-mobile-tutorial')?.addEventListener('click', () => {
    closeMobileNav();
    tutorial.open();
  });

  document.getElementById('btn-mobile-settings')?.addEventListener('click', () => {
    closeMobileNav();
    settings.open();
  });

  // 9. Global Keyboard Listener for Cube Moves
  window.addEventListener('keydown', (e) => {
    if (settings.isOpen() || tipsModal.isOpen() || controls.isAnyModalOpen()) return;

    const target = e.target as HTMLElement;
    if (
      target &&
      (target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.isContentEditable)
    ) {
      return;
    }

    // Only handle keyboard shortcuts if on Puzzle Trainer tab
    if (tabManager.getActiveTab() !== 'cube') return;

    // Studio utility hotkeys: Alt+S (Scramble), Alt+R (Reset), Alt+Z (Undo), ? (Quick Reference)
    if (e.altKey && !e.ctrlKey && !e.metaKey) {
      if (e.code === 'KeyS') {
        e.preventDefault();
        controls.handleScramble();
        return;
      }
      if (e.code === 'KeyR') {
        e.preventDefault();
        controls.handleReset();
        return;
      }
      if (e.code === 'KeyZ') {
        e.preventDefault();
        controls.handleUndo();
        return;
      }
    }
    if (e.key === '?' && !e.ctrlKey && !e.altKey && !e.metaKey) {
      e.preventDefault();
      tipsModal.open();
      return;
    }

    // Check bound keys
    const keybinds = settings.getKeybinds();
    const action = Object.keys(keybinds).find((act) => keybinds[act] === e.code);

    if (action) {
      e.preventDefault();

      let move = action;
      if (action.endsWith("'")) {
        move = action;
      } else if (e.shiftKey) {
        move += "'";
      } else if (e.altKey || e.ctrlKey) {
        move += '2';
      }

      controls.executeMove(move, true);
    }
  });

  // 10. Optional deep links (?puzzle=...&scramble=...&alg=...&replay=...&try=...)
  const params = new URLSearchParams(window.location.search);
  const reqPuzzle = params.get('puzzle') as TrainerPuzzleType | null;
  const reqTryMove = params.get('try');
  const reqScramble = params.get('scramble');
  const reqAlg = params.get('alg');
  const reqTab = params.get('tab');
  const replayPayload = parseReplayQueryParams(window.location.search);

  if (reqPuzzle && ['3x3', '2x2', '4x4', 'pyraminx'].includes(reqPuzzle)) {
    controls.setTrainerPuzzle(reqPuzzle);
    switchTrainerPuzzle(reqPuzzle);
    tabManager.setTab('cube');
  } else if (reqTab === 'cube' || reqTab === 'learn' || reqTab === 'help') {
    tabManager.setTab(reqTab);
  }

  if (replayPayload) {
    tabManager.setTab('cube');
    setTimeout(() => {
      controls.openReplay({
        id: 'shared-replay',
        timestamp: Date.now(),
        puzzle: replayPayload.puzzle,
        rawMs: replayPayload.rawMs ?? replayPayload.moves.length * 250,
        penalty: 'OK',
        moves: replayPayload.moves.length,
        mode: 'free',
        scramble: replayPayload.scramble || undefined,
        moveLog: replayPayload.moves.map((move, i) => ({
          move,
          elapsedMs: (i + 1) * 250,
        })),
      });
      toast.show(`Loaded shared ${replayPayload.puzzle} 3D Replay!`);
    }, 320);
  } else if (reqScramble) {
    tabManager.setTab('cube');
    setTimeout(() => {
      controls.applyCustomScramble(reqScramble);
    }, 300);
  } else if (reqAlg) {
    tabManager.setTab('cube');
    setTimeout(() => {
      if (controls.getActivePuzzle() === 'pyraminx') {
        const tokens = reqAlg.split(/\s+/).filter(Boolean);
        void ensurePyraminxScene().then((scene) => {
          tokens.forEach((t) => scene.executeMove(t));
        });
      } else {
        const parsed = parseAlgorithm(reqAlg);
        if (parsed.length > 0) {
          cubeScene.executeAlgorithm(parsed, false, false);
        }
      }
      toast.show(`Running shared algorithm: ${reqAlg}`);
    }, 340);
  } else if (reqTryMove) {
    tabManager.setTab('cube');
    setTimeout(() => {
      controls.executeMove(reqTryMove, true);
      toast.show(`Demonstrating move: ${reqTryMove}`);
    }, 350);
  }

  // 11. Register lightweight offline PWA Service Worker on deployed hosts
  const isLocalDev =
    window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
  if (!isLocalDev && 'serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {
        // Ignore registration errors in restricted contexts
      });
    });
  }
});
