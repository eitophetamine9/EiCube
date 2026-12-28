import * as THREE from 'three';
import { SphereArcballControls } from './SphereArcballControls';
import { PyraminxState, PyraColor, generatePyraminxScramble } from '../cube/pyraminxState';
import { COLOR_SCHEMES, ColorSchemeId } from '../cube/types';
import { soundEngine } from '../audio/soundEngine';
import { getTargetPixelRatio } from '../ui/ecoMode';

// Regular tetrahedron dimensions
const S = 2.4;
const H = S * Math.sqrt(2 / 3);
const R_INSCRIBED = (S * Math.sqrt(3)) / 6;
const R_CIRCUMSCRIBED = (S * Math.sqrt(3)) / 3;

const V_TOP = new THREE.Vector3(0, (3 * H) / 4, 0);
const V_FRONT_LEFT = new THREE.Vector3(-S / 2, -H / 4, R_INSCRIBED);
const V_FRONT_RIGHT = new THREE.Vector3(S / 2, -H / 4, R_INSCRIBED);
const V_BACK = new THREE.Vector3(0, -H / 4, -R_CIRCUMSCRIBED);

const AXIS_U = V_TOP.clone().normalize();
const AXIS_L = V_FRONT_LEFT.clone().normalize();
const AXIS_R = V_FRONT_RIGHT.clone().normalize();
const AXIS_B = V_BACK.clone().normalize();

const MOVE_AXES: Record<string, THREE.Vector3> = {
  u: AXIS_U,
  U: AXIS_U,
  l: AXIS_L,
  L: AXIS_L,
  r: AXIS_R,
  R: AXIS_R,
  b: AXIS_B,
  B: AXIS_B,
};

interface PyraQueuedMove {
  move: string;
  isScramble?: boolean;
  onComplete?: () => void;
}

interface DragTarget {
  startX: number;
  startY: number;
  hitPoint: THREE.Vector3;
  faceIdx: number;
  stickerIdx: number;
  pointerId: number;
}

export class PyraminxScene {
  private container: HTMLElement;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private renderer: THREE.WebGLRenderer;
  private controls: SphereArcballControls;
  private state: PyraminxState;
  private mainGroup: THREE.Group;
  private pivotGroup: THREE.Group;
  private pieceGroups: THREE.Group[][] = []; // [faceIdx][stickerIdx]
  private allPieces: THREE.Group[] = []; // flat list of all 36 piece groups
  private stickerMeshes: THREE.Mesh[][] = []; // [faceIndex][stickerIndex]
  private isDestroyed: boolean = false;
  private isActive: boolean = true;
  private needsRender: boolean = true;
  private rafId: number | null = null;
  private prevCamPos: THREE.Vector3 = new THREE.Vector3();
  private prevCamQuat: THREE.Quaternion = new THREE.Quaternion();
  private onVisibilityChangeBound: () => void;
  private lastTime: number = 0;
  private resizeObserver: ResizeObserver;
  private onSolvedChange?: (isSolved: boolean) => void;
  private onMoveExecuted?: (notation: string) => void;
  private colorScheme: ColorSchemeId = 'classic';
  private frameMaterials: THREE.MeshStandardMaterial[] = [];

  // Animation Queue State
  private queue: PyraQueuedMove[] = [];
  private activeMove: PyraQueuedMove | null = null;
  private animProgress: number = 0;
  private animDuration: number = 200;
  private baseDuration: number = 200;
  private activePieces: THREE.Group[] = [];
  private activeAxis: THREE.Vector3 = new THREE.Vector3();
  private activeAngle: number = 0;

  // Mouse & Touch Direct Drag State
  private raycaster: THREE.Raycaster = new THREE.Raycaster();
  private dragTarget: DragTarget | null = null;
  private onPointerDownBound: (e: PointerEvent) => void;
  private onPointerMoveBound: (e: PointerEvent) => void;
  private onPointerUpBound: (e: PointerEvent) => void;

  constructor(
    container: HTMLElement,
    callbacks?: {
      onSolvedChange?: (isSolved: boolean) => void;
      onMoveExecuted?: (notation: string) => void;
    }
  ) {
    this.container = container;
    this.onSolvedChange = callbacks?.onSolvedChange;
    this.onMoveExecuted = callbacks?.onMoveExecuted;
    this.state = new PyraminxState();

    this.scene = new THREE.Scene();
    const width = container.clientWidth || 800;
    const height = container.clientHeight || 600;

    this.camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 100);
    this.camera.position.set(0, 0.8, 5.2);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setSize(width, height);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.domElement.setAttribute('role', 'img');
    this.renderer.domElement.setAttribute(
      'aria-label',
      'Interactive 3D Pyraminx puzzle. Drag layers or tips to turn, drag background to orbit, scroll or pinch to zoom.'
    );
    this.renderer.domElement.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      if (this.rafId !== null) {
        cancelAnimationFrame(this.rafId);
        this.rafId = null;
      }
    });
    this.renderer.domElement.addEventListener('webglcontextrestored', () => {
      this.needsRender = true;
      this.handleResize();
      if (this.isActive && !this.isDestroyed && this.rafId === null) {
        this.lastTime = performance.now();
        this.rafId = requestAnimationFrame(this.animate);
      }
    });
    this.container.appendChild(this.renderer.domElement);

    this.controls = new SphereArcballControls(this.camera, this.renderer.domElement);
    this.controls.rotateSpeed = 2.0;
    this.controls.zoomSpeed = 1.15;
    this.updateCameraDistance();

    // Three-point studio lighting
    this.setupLighting();

    this.mainGroup = new THREE.Group();
    this.pivotGroup = new THREE.Group();
    this.scene.add(this.mainGroup);
    this.mainGroup.add(this.pivotGroup);

    this.buildSolidPyraminx();

    // Mouse & Touch Drag Listeners (Capture phase ensures piece drag disables OrbitControls immediately)
    this.onPointerDownBound = this.onPointerDown.bind(this);
    this.onPointerMoveBound = this.onPointerMove.bind(this);
    this.onPointerUpBound = this.onPointerUp.bind(this);

    this.renderer.domElement.addEventListener('pointerdown', this.onPointerDownBound, { capture: true });
    window.addEventListener('pointermove', this.onPointerMoveBound);
    window.addEventListener('pointerup', this.onPointerUpBound);
    window.addEventListener('pointercancel', this.onPointerUpBound);

    let resizeRaf: number | null = null;
    this.resizeObserver = new ResizeObserver(() => {
      if (resizeRaf !== null) cancelAnimationFrame(resizeRaf);
      resizeRaf = requestAnimationFrame(() => {
        resizeRaf = null;
        this.handleResize();
      });
    });
    this.resizeObserver.observe(this.container);

    this.onVisibilityChangeBound = () => {
      if (!document.hidden && this.isActive && !this.isDestroyed && this.rafId === null) {
        this.lastTime = performance.now();
        this.needsRender = true;
        this.rafId = requestAnimationFrame(this.animate);
      }
    };
    document.addEventListener('visibilitychange', this.onVisibilityChangeBound);

    this.lastTime = performance.now();
    this.animate = this.animate.bind(this);
    this.rafId = requestAnimationFrame(this.animate);
  }

  private setupLighting(): void {
    const hemi = new THREE.HemisphereLight(0xf4f8fa, 0xd4dfca, 0.85);
    this.scene.add(hemi);

    const ambient = new THREE.AmbientLight(0xffffff, 0.72);
    this.scene.add(ambient);

    const dirLight1 = new THREE.DirectionalLight(0xffffff, 1.85);
    dirLight1.position.set(5, 7, 6);
    this.scene.add(dirLight1);

    const dirLight2 = new THREE.DirectionalLight(0xdbe5ec, 0.9);
    dirLight2.position.set(-6, -5, -5);
    this.scene.add(dirLight2);

    const rimLight = new THREE.DirectionalLight(0xffffff, 0.75);
    rimLight.position.set(0, 6, -7);
    this.scene.add(rimLight);
  }

  private buildSolidPyraminx(): void {
    // Clear existing children
    while (this.mainGroup.children.length > 0) {
      const obj = this.mainGroup.children[0];
      this.mainGroup.remove(obj);
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
        else obj.material.dispose();
      }
    }
    this.mainGroup.add(this.pivotGroup);

    this.pieceGroups = [[], [], [], []];
    this.allPieces = [];
    this.stickerMeshes = [[], [], [], []];

    // Solid inner dark core (scaled to 0.72 with opaque interior to prevent any gap transparency)
    const coreScale = 0.72;
    const coreGeom = new THREE.BufferGeometry();
    const cTop = V_TOP.clone().multiplyScalar(coreScale);
    const cFL = V_FRONT_LEFT.clone().multiplyScalar(coreScale);
    const cFR = V_FRONT_RIGHT.clone().multiplyScalar(coreScale);
    const cB = V_BACK.clone().multiplyScalar(coreScale);

    const coreVertices = new Float32Array([
      // Face 0: Front
      cTop.x, cTop.y, cTop.z,
      cFL.x, cFL.y, cFL.z,
      cFR.x, cFR.y, cFR.z,
      // Face 1: Right
      cTop.x, cTop.y, cTop.z,
      cFR.x, cFR.y, cFR.z,
      cB.x, cB.y, cB.z,
      // Face 2: Left
      cTop.x, cTop.y, cTop.z,
      cB.x, cB.y, cB.z,
      cFL.x, cFL.y, cFL.z,
      // Face 3: Bottom
      cFL.x, cFL.y, cFL.z,
      cB.x, cB.y, cB.z,
      cFR.x, cFR.y, cFR.z,
    ]);
    coreGeom.setAttribute('position', new THREE.BufferAttribute(coreVertices, 3));
    coreGeom.computeVertexNormals();

    const coreMat = new THREE.MeshStandardMaterial({
      color: 0x111317,
      roughness: 0.4,
      metalness: 0.08,
      side: THREE.DoubleSide,
    });
    const coreMesh = new THREE.Mesh(coreGeom, coreMat);
    this.mainGroup.add(coreMesh);

    // Opaque central sphere core so oblique seam rays never leak through the center
    const innerSphere = new THREE.Mesh(
      new THREE.SphereGeometry(H * 0.24, 24, 18),
      coreMat
    );
    this.mainGroup.add(innerSphere);

    // Faces:
    // Face 0: Front (Green)
    // Face 1: Right (Red)
    // Face 2: Left (Blue)
    // Face 3: Bottom (Yellow)
    const faceDefinitions = [
      { a: V_TOP, b: V_FRONT_LEFT, c: V_FRONT_RIGHT, colorKey: 'G' },
      { a: V_TOP, b: V_FRONT_RIGHT, c: V_BACK, colorKey: 'R' },
      { a: V_TOP, b: V_BACK, c: V_FRONT_LEFT, colorKey: 'B' },
      { a: V_FRONT_LEFT, b: V_BACK, c: V_FRONT_RIGHT, colorKey: 'Y' },
    ];

    faceDefinitions.forEach((def, faceIdx) => {
      this.buildFaceStickersWithBlackBorder(faceIdx, def.a, def.b, def.c);
    });

    this.updateColors();
  }

  private buildFaceStickersWithBlackBorder(
    faceIdx: number,
    A: THREE.Vector3,
    B: THREE.Vector3,
    C: THREE.Vector3
  ): void {
    const faceCenter = new THREE.Vector3().add(A).add(B).add(C).divideScalar(3);
    const faceNormal = faceCenter.clone().normalize();

    const getPoint = (u: number, v: number) => {
      return new THREE.Vector3()
        .addScaledVector(A, 1 - u - v)
        .addScaledVector(B, u)
        .addScaledVector(C, v);
    };

    const rawTriangles: [THREE.Vector3, THREE.Vector3, THREE.Vector3][] = [];

    // Row 0: top triangle (idx 0)
    rawTriangles.push([getPoint(0, 0), getPoint(1 / 3, 0), getPoint(0, 1 / 3)]);

    // Row 1: (idx 1, 2, 3)
    rawTriangles.push([getPoint(1 / 3, 0), getPoint(2 / 3, 0), getPoint(1 / 3, 1 / 3)]);
    rawTriangles.push([getPoint(1 / 3, 1 / 3), getPoint(0, 1 / 3), getPoint(1 / 3, 0)]); // inverted
    rawTriangles.push([getPoint(0, 1 / 3), getPoint(1 / 3, 1 / 3), getPoint(0, 2 / 3)]);

    // Row 2: (idx 4, 5, 6, 7, 8)
    rawTriangles.push([getPoint(2 / 3, 0), getPoint(1, 0), getPoint(2 / 3, 1 / 3)]);
    rawTriangles.push([getPoint(2 / 3, 1 / 3), getPoint(1 / 3, 1 / 3), getPoint(2 / 3, 0)]); // inverted
    rawTriangles.push([getPoint(1 / 3, 1 / 3), getPoint(2 / 3, 1 / 3), getPoint(1 / 3, 2 / 3)]);
    rawTriangles.push([getPoint(1 / 3, 2 / 3), getPoint(0, 2 / 3), getPoint(1 / 3, 1 / 3)]); // inverted
    rawTriangles.push([getPoint(0, 2 / 3), getPoint(1 / 3, 2 / 3), getPoint(0, 1)]);

    const palette = COLOR_SCHEMES[this.colorScheme];
    const blackPlasticMat = new THREE.MeshStandardMaterial({
      color: palette.bodyColor,
      roughness: 0.38,
      metalness: 0.08,
      side: THREE.DoubleSide,
    });
    this.frameMaterials.push(blackPlasticMat);

    rawTriangles.forEach((pts, stickerIdx) => {
      let p0 = pts[0].clone();
      let p1 = pts[1].clone();
      let p2 = pts[2].clone();

      // Ensure counter-clockwise outward winding
      const cross = new THREE.Vector3()
        .subVectors(p1, p0)
        .cross(new THREE.Vector3().subVectors(p2, p0));
      if (cross.dot(faceNormal) < 0) {
        const tmp = p1;
        p1 = p2;
        p2 = tmp;
      }

      const center = new THREE.Vector3().add(p0).add(p1).add(p2).divideScalar(3);

      // 1. Solid opaque 3D piece backing prism extending deep toward core (eliminates see-through gaps)
      const frameOffset = faceNormal.clone().multiplyScalar(0.016);
      const frameShrink = 0.992;
      const f0 = p0.clone().sub(center).multiplyScalar(frameShrink).add(frameOffset);
      const f1 = p1.clone().sub(center).multiplyScalar(frameShrink).add(frameOffset);
      const f2 = p2.clone().sub(center).multiplyScalar(frameShrink).add(frameOffset);

      // Deep tapered base footprint toward core (0.72 world scale relative to piece center)
      const innerScale = 0.70;
      const b0 = p0.clone().multiplyScalar(innerScale).sub(center);
      const b1 = p1.clone().multiplyScalar(innerScale).sub(center);
      const b2 = p2.clone().multiplyScalar(innerScale).sub(center);

      // Construct closed solid 3D wedge geometry (top cap + 3 deep side walls + bottom cap)
      const frameVertices = new Float32Array([
        // Top cap
        f0.x, f0.y, f0.z,
        f1.x, f1.y, f1.z,
        f2.x, f2.y, f2.z,
        // Bottom cap
        b0.x, b0.y, b0.z,
        b2.x, b2.y, b2.z,
        b1.x, b1.y, b1.z,
        // Side 0
        f0.x, f0.y, f0.z,
        f1.x, f1.y, f1.z,
        b1.x, b1.y, b1.z,
        b1.x, b1.y, b1.z,
        b0.x, b0.y, b0.z,
        f0.x, f0.y, f0.z,
        // Side 1
        f1.x, f1.y, f1.z,
        f2.x, f2.y, f2.z,
        b2.x, b2.y, b2.z,
        b2.x, b2.y, b2.z,
        b1.x, b1.y, b1.z,
        f1.x, f1.y, f1.z,
        // Side 2
        f2.x, f2.y, f2.z,
        f0.x, f0.y, f0.z,
        b0.x, b0.y, b0.z,
        b0.x, b0.y, b0.z,
        b2.x, b2.y, b2.z,
        f2.x, f2.y, f2.z,
      ]);

      const frameGeom = new THREE.BufferGeometry();
      frameGeom.setAttribute('position', new THREE.BufferAttribute(frameVertices, 3));
      frameGeom.computeVertexNormals();

      const frameMesh = new THREE.Mesh(frameGeom, blackPlasticMat);
      frameMesh.userData = { faceIdx, stickerIdx };

      // 2. Colored sticker: inset with scale 0.78 for bold opaque black speedcube border
      const stickerShrink = 0.78;
      const stickerOffset = faceNormal.clone().multiplyScalar(0.024);
      const s0 = p0.clone().sub(center).multiplyScalar(stickerShrink).add(stickerOffset);
      const s1 = p1.clone().sub(center).multiplyScalar(stickerShrink).add(stickerOffset);
      const s2 = p2.clone().sub(center).multiplyScalar(stickerShrink).add(stickerOffset);

      const stickerGeom = new THREE.BufferGeometry();
      stickerGeom.setAttribute(
        'position',
        new THREE.BufferAttribute(new Float32Array([
          s0.x, s0.y, s0.z,
          s1.x, s1.y, s1.z,
          s2.x, s2.y, s2.z,
        ]), 3)
      );
      stickerGeom.computeVertexNormals();

      const stickerMat = new THREE.MeshStandardMaterial({
        color: 0x111317,
        roughness: 0.22,
        metalness: 0.05,
      });

      const stickerMesh = new THREE.Mesh(stickerGeom, stickerMat);
      stickerMesh.userData = { faceIdx, stickerIdx };

      // Encapsulate into an individual piece group positioned at its geometric center
      const pieceGroup = new THREE.Group();
      pieceGroup.position.copy(center);
      pieceGroup.userData = {
        faceIdx,
        stickerIdx,
        initialPos: center.clone(),
      };
      pieceGroup.add(frameMesh);
      pieceGroup.add(stickerMesh);

      this.mainGroup.add(pieceGroup);
      this.pieceGroups[faceIdx][stickerIdx] = pieceGroup;
      this.allPieces.push(pieceGroup);
      this.stickerMeshes[faceIdx][stickerIdx] = stickerMesh;
    });
  }

  setColorScheme(scheme: ColorSchemeId): void {
    this.colorScheme = scheme;
    const palette = COLOR_SCHEMES[scheme];
    this.frameMaterials.forEach((mat) => {
      mat.color.set(palette.bodyColor);
    });
    this.updateColors();
  }

  updateColors(): void {
    const pyraPalette = COLOR_SCHEMES[this.colorScheme].pyraFaces;
    const mapColor = (key: PyraColor): string => {
      if (key === 'Y') return pyraPalette.U;
      if (key === 'G') return pyraPalette.L;
      if (key === 'R') return pyraPalette.R;
      return pyraPalette.B;
    };

    for (let f = 0; f < 4; f++) {
      for (let s = 0; s < 9; s++) {
        const colorKey = this.state.faces[f][s];
        const hex = mapColor(colorKey);
        const mesh = this.stickerMeshes[f]?.[s];
        if (mesh && mesh.material instanceof THREE.MeshStandardMaterial) {
          mesh.material.color.set(hex);
        }
      }
    }
  }

  // =========================================================================
  // DYNAMIC ANIMATION ENGINE
  // =========================================================================

  executeMove(move: string, isScramble: boolean = false, onComplete?: () => void): void {
    this.queue.push({ move, isScramble, onComplete });
  }

  executeAlgorithm(moves: string[], isScramble: boolean = false, onAllComplete?: () => void): void {
    moves.forEach((m, idx) => {
      const isLast = idx === moves.length - 1;
      this.queue.push({
        move: m,
        isScramble,
        onComplete: isLast ? onAllComplete : undefined,
      });
    });
  }

  scramble(): string {
    const sc = generatePyraminxScramble(14);
    const moves = sc.split(' ');
    this.executeAlgorithm(moves, true, () => {
      this.onSolvedChange?.(this.state.isSolved());
    });
    return sc;
  }

  reset(): void {
    this.queue = [];
    if (this.activeMove) {
      for (const pGroup of this.activePieces) {
        this.mainGroup.attach(pGroup);
      }
      this.pivotGroup.quaternion.identity();
      this.activeMove = null;
      this.activePieces = [];
    }
    for (const pGroup of this.allPieces) {
      if (pGroup.userData.initialPos) {
        pGroup.position.copy(pGroup.userData.initialPos);
        pGroup.quaternion.identity();
      }
    }
    this.state.reset();
    this.updateColors();
    this.onSolvedChange?.(true);
  }

  setSpeed(durationMs: number): void {
    this.baseDuration = Math.max(40, Math.min(800, durationMs));
  }

  setRotateSpeed(speed: number): void {
    this.controls.rotateSpeed = Math.max(0.5, Math.min(5.0, speed));
  }

  getRotateSpeed(): number {
    return this.controls.rotateSpeed;
  }

  getSpeed(): number {
    return this.baseDuration;
  }

  isBusy(): boolean {
    return this.activeMove !== null || this.queue.length > 0;
  }

  getState(): PyraminxState {
    return this.state;
  }

  private easeInOutCubic(t: number): number {
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  }

  private startNextMove(): void {
    if (this.queue.length === 0) return;
    this.activeMove = this.queue.shift()!;
    this.animProgress = 0;
    soundEngine.playTurn(Boolean(this.activeMove.isScramble));

    if (this.activeMove.isScramble) {
      this.animDuration = Math.min(45, this.baseDuration * 0.25);
    } else if (this.queue.length > 3) {
      this.animDuration = Math.max(60, this.baseDuration * 0.4);
    } else if (this.queue.length > 1) {
      this.animDuration = Math.max(100, this.baseDuration * 0.7);
    } else {
      this.animDuration = this.baseDuration;
    }

    const m = this.activeMove.move.trim();
    const isPrime = m.endsWith("'");
    const isDouble = m.endsWith('2');
    const base = m.replace(/[2']+/g, '');

    // Whole puzzle rotations (x, y, z)
    const isRotation = ['x', 'y', 'z'].includes(base.toLowerCase());
    if (isRotation) {
      const rotAxis =
        base.toLowerCase() === 'x'
          ? new THREE.Vector3(1, 0, 0)
          : base.toLowerCase() === 'y'
            ? new THREE.Vector3(0, 1, 0)
            : new THREE.Vector3(0, 0, 1);

      this.activeAxis.copy(rotAxis);
      this.activeAngle = (isPrime ? 1 : isDouble ? -2 : -1) * (Math.PI / 2);
      this.activePieces = [...this.allPieces];

      this.pivotGroup.position.set(0, 0, 0);
      this.pivotGroup.quaternion.identity();
      for (const pGroup of this.allPieces) {
        this.pivotGroup.attach(pGroup);
      }
      return;
    }

    const axis = MOVE_AXES[base];
    if (!axis) {
      this.finishActiveMove();
      return;
    }

    this.activeAxis.copy(axis);
    this.activeAngle = (isPrime ? 1 : -1) * ((2 * Math.PI) / 3);
    this.activePieces = [];

    // Reset pivot group to identity
    this.pivotGroup.position.set(0, 0, 0);
    this.pivotGroup.quaternion.identity();

    const isTip = base === base.toLowerCase();
    const threshold = isTip ? 0.80 : 0.20;
    const worldPos = new THREE.Vector3();

    // Dynamically find affected pieces based on current 3D world position along rotation axis
    for (const pGroup of this.allPieces) {
      pGroup.getWorldPosition(worldPos);
      if (worldPos.dot(axis) > threshold) {
        this.activePieces.push(pGroup);
        this.pivotGroup.attach(pGroup);
      }
    }
  }

  private finishActiveMove(): void {
    if (!this.activeMove) return;
    const moveStr = this.activeMove.move;
    const isScramble = this.activeMove.isScramble;
    const onDone = this.activeMove.onComplete;

    // Reattach piece groups back to mainGroup (preserves continuous rotated world transform!)
    for (const pGroup of this.activePieces) {
      this.mainGroup.attach(pGroup);
    }
    this.pivotGroup.quaternion.identity();

    // Apply logical move to PyraminxState if layer/tip turn
    const base = moveStr.trim().replace(/[2']+/g, '');
    const isRotation = ['x', 'y', 'z'].includes(base.toLowerCase());
    if (!isRotation) {
      this.state.applyMove(moveStr);
    }

    const isSolved = this.state.isSolved();
    this.onSolvedChange?.(isSolved);
    if (!isScramble) {
      this.onMoveExecuted?.(moveStr);
    }

    this.activeMove = null;
    this.activePieces = [];

    onDone?.();
  }

  // =========================================================================
  // MOUSE & TOUCH DIRECT DRAG-TO-TURN INTERACTION
  // =========================================================================

  private onPointerDown(e: PointerEvent): void {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if (this.isBusy()) return;

    const rect = this.renderer.domElement.getBoundingClientRect();
    const mouse = new THREE.Vector2(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      -((e.clientY - rect.top) / rect.height) * 2 + 1
    );

    this.raycaster.setFromCamera(mouse, this.camera);
    const intersects = this.raycaster.intersectObjects(this.mainGroup.children, true);

    // Filter intersects to find piece meshes
    const hit = intersects.find(
      (item) => item.object.userData && typeof item.object.userData.faceIdx === 'number'
    );

    if (!hit) {
      // User clicked on background: allow OrbitControls to rotate view
      this.dragTarget = null;
      this.controls.enabled = true;
      this.renderer.domElement.style.cursor = 'grabbing';
      return;
    }

    // User clicked ON THE PYRAMINX: Immediately freeze camera controls!
    this.controls.enabled = false;
    this.controls.stopInertia();
    this.renderer.domElement.style.cursor = 'grabbing';

    this.dragTarget = {
      startX: e.clientX,
      startY: e.clientY,
      hitPoint: hit.point.clone(),
      faceIdx: hit.object.userData.faceIdx,
      stickerIdx: hit.object.userData.stickerIdx,
      pointerId: e.pointerId,
    };
  }

  private onPointerMove(e: PointerEvent): void {
    if (!this.dragTarget) {
      if (this.controls.enabled && (e.buttons === 1 || e.buttons === 2)) {
        this.renderer.domElement.style.cursor = 'grabbing';
        return;
      }

      const rect = this.renderer.domElement.getBoundingClientRect();
      const mouse = new THREE.Vector2(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1
      );
      this.raycaster.setFromCamera(mouse, this.camera);
      const intersects = this.raycaster.intersectObjects(this.mainGroup.children, true);
      const hit = intersects.some(
        (item) => item.object.userData && typeof item.object.userData.faceIdx === 'number'
      );
      this.renderer.domElement.style.cursor = hit ? 'grab' : 'default';
      return;
    }

    if (e.pointerId !== this.dragTarget.pointerId) return;
    this.renderer.domElement.style.cursor = 'grabbing';
  }

  private onPointerUp(e: PointerEvent): void {
    this.controls.enabled = true; // Always restore camera control for subsequent background drags
    this.controls.stopInertia();

    const target = this.dragTarget;
    this.dragTarget = null;
    this.renderer.domElement.style.cursor = 'grab';

    if (!target || e.pointerId !== target.pointerId) return;

    const dx = e.clientX - target.startX;
    const dy = e.clientY - target.startY;
    const dist = Math.hypot(dx, dy);

    if (dist >= 16) {
      this.resolveAndExecuteDragTurn(target, dx, dy);
    }
  }

  private getCandidateMoves(hitPoint: THREE.Vector3): string[] {
    // Check if hitPoint is in one of the 4 tips (dot > 0.80)
    for (const tip of ['u', 'l', 'r', 'b']) {
      const ax = MOVE_AXES[tip];
      if (hitPoint.dot(ax) > 0.80) {
        return [tip, `${tip}'`];
      }
    }

    // Otherwise, check which layers contain this hitPoint (dot > 0.20)
    const candidates: string[] = [];
    for (const layer of ['U', 'L', 'R', 'B']) {
      const ax = MOVE_AXES[layer];
      if (hitPoint.dot(ax) > 0.20) {
        candidates.push(layer, `${layer}'`);
      }
    }

    return candidates.length > 0 ? candidates : ['U', "U'"];
  }

  private resolveAndExecuteDragTurn(target: DragTarget, dx: number, dy: number): void {
    const candidates = this.getCandidateMoves(target.hitPoint);

    const toScreen = (worldPos: THREE.Vector3): THREE.Vector2 => {
      const v = worldPos.clone().project(this.camera);
      const rect = this.renderer.domElement.getBoundingClientRect();
      return new THREE.Vector2(
        ((v.x + 1) * rect.width) / 2,
        ((-v.y + 1) * rect.height) / 2
      );
    };

    const dragScreen = new THREE.Vector2(dx, dy).normalize();
    const hitPoint = target.hitPoint;
    const s0 = toScreen(hitPoint);

    let bestMove = candidates[0];
    let bestScore = -Infinity;

    for (const move of candidates) {
      const isPrime = move.endsWith("'");
      const base = move.replace("'", '');
      const axis = MOVE_AXES[base];
      if (!axis) continue;

      // Angular velocity vector: clockwise is -angle around axis, counter-clockwise is +angle
      const dirSign = isPrime ? 1 : -1;
      const omega = axis.clone().multiplyScalar(dirSign);

      // Linear tangent velocity vector at hitPoint = omega x hitPoint
      const vel = new THREE.Vector3().crossVectors(omega, hitPoint);
      if (vel.lengthSq() < 1e-6) continue;

      const pProjected = hitPoint.clone().add(vel.clone().normalize().multiplyScalar(0.2));
      const s1 = toScreen(pProjected);
      const screenDir = s1.clone().sub(s0);

      if (screenDir.lengthSq() < 1e-4) continue;
      screenDir.normalize();

      const score = dragScreen.dot(screenDir);
      if (score > bestScore) {
        bestScore = score;
        bestMove = move;
      }
    }

    if (bestScore > 0.3) {
      this.executeMove(bestMove);
    }
  }

  private updateCameraDistance(): void {
    if (this.isDestroyed || !this.container) return;
    const width = this.container.clientWidth;
    const height = this.container.clientHeight;
    if (width === 0 || height === 0) return;

    const aspect = width / height;
    const rBound = 1.95; // Pyraminx bounding radius
    const vFovRad = (this.camera.fov * Math.PI) / 360;
    const halfTan = Math.tan(vFovRad);

    const isMobile = width <= 768;
    const marginFactor = isMobile ? 1.35 : 1.20;

    const fitFactor = Math.min(1.0, aspect / 0.95);
    const targetDist = (rBound / (halfTan * fitFactor)) * marginFactor;

    const currentDir = this.camera.position.clone().normalize();
    if (currentDir.lengthSq() < 0.1) {
      currentDir.set(0, 0.8, 5.2).normalize();
    }
    this.camera.position.copy(currentDir).multiplyScalar(targetDist);
    this.controls.minDistance = targetDist * 0.55;
    this.controls.maxDistance = targetDist * 2.5;
    this.controls.handleResize();
    this.controls.update();
  }

  private handleResize(): void {
    if (this.isDestroyed || !this.container) return;
    const width = this.container.clientWidth;
    const height = this.container.clientHeight;
    if (width === 0 || height === 0) return;

    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
    this.updateCameraDistance();
  }

  public setActive(active: boolean): void {
    this.isActive = active;
    if (active && !this.isDestroyed && !document.hidden) {
      this.needsRender = true;
      if (this.rafId === null) {
        this.lastTime = performance.now();
        this.rafId = requestAnimationFrame(this.animate);
      }
    } else if (!active && this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private animate(time: number): void {
    if (this.isDestroyed || !this.isActive || document.hidden) {
      this.rafId = null;
      return;
    }

    const delta = Math.min(time - this.lastTime, 100);
    this.lastTime = time;

    this.controls.update(delta);

    // Step active animation
    if (this.activeMove) {
      this.animProgress += delta / this.animDuration;
      if (this.animProgress >= 1) {
        this.animProgress = 1;
        this.finishActiveMove();
      } else {
        const eased = this.easeInOutCubic(this.animProgress);
        this.pivotGroup.quaternion.setFromAxisAngle(this.activeAxis, this.activeAngle * eased);
      }
      this.needsRender = true;
    } else if (this.queue.length > 0) {
      this.startNextMove();
      this.needsRender = true;
    }

    const camMoved =
      this.prevCamPos.distanceToSquared(this.camera.position) > 1e-8 ||
      Math.abs(this.prevCamQuat.dot(this.camera.quaternion)) < 0.9999999;

    if (this.needsRender || this.activeMove !== null || camMoved) {
      this.renderer.render(this.scene, this.camera);
      this.prevCamPos.copy(this.camera.position);
      this.prevCamQuat.copy(this.camera.quaternion);
      this.needsRender = false;
    }
    this.rafId = requestAnimationFrame(this.animate);
  }

  public resetCameraView(): void {
    const defaultDir = new THREE.Vector3(0, 0.8, 5.2).normalize();
    this.camera.position.copy(defaultDir);
    this.camera.up.set(0, 1, 0);
    this.controls.target.set(0, 0, 0);
    this.controls.stopInertia();
    this.updateCameraDistance();
    this.needsRender = true;
  }

  public getCanvasElement(): HTMLCanvasElement {
    return this.renderer.domElement;
  }

  public setEcoMode(enabled: boolean): void {
    this.renderer.setPixelRatio(getTargetPixelRatio(enabled, window.devicePixelRatio || 1));
    this.handleResize();
    this.needsRender = true;
  }

  dispose(): void {
    this.isDestroyed = true;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    document.removeEventListener('visibilitychange', this.onVisibilityChangeBound);
    this.resizeObserver.disconnect();
    this.controls.dispose();

    this.renderer.domElement.removeEventListener('pointerdown', this.onPointerDownBound);
    window.removeEventListener('pointermove', this.onPointerMoveBound);
    window.removeEventListener('pointerup', this.onPointerUpBound);
    window.removeEventListener('pointercancel', this.onPointerUpBound);

    this.mainGroup.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
        else obj.material.dispose();
      }
    });

    this.renderer.dispose();
    if (this.renderer.domElement && this.renderer.domElement.parentNode) {
      this.renderer.domElement.parentNode.removeChild(this.renderer.domElement);
    }
  }
}
