import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { Grid } from '../sim/grid';
import { buildWorld, type World } from './world';
import { UnitsView } from './units';
import { Fx } from './fx';
import { Perf } from './perf';
import { Lighting, NOITE, type LightPreset } from './lighting';
import { Post } from './post';
import type { StrategicView } from './strategic';

export type Quality = 'low' | 'high';

function disposeGroup(group: THREE.Object3D): void {
  const geos = new Set<THREE.BufferGeometry>();
  const mats = new Set<THREE.Material>();
  group.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.geometry && !(o as THREE.Sprite).isSprite) geos.add(m.geometry);
    if ((o as THREE.InstancedMesh).isInstancedMesh) (o as THREE.InstancedMesh).dispose();
    if (m.material) {
      if (Array.isArray(m.material)) m.material.forEach((x) => mats.add(x));
      else mats.add(m.material);
    }
    if (m.customDepthMaterial) mats.add(m.customDepthMaterial);
  });
  geos.forEach((g) => g.dispose());
  mats.forEach((m) => m.dispose());
}

/** Renderer, camera, lights, the diorama, units and FX. No game rules in here. */
export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly controls: OrbitControls;
  grid: Grid;
  world: World;
  units: UnitsView;
  readonly fx = new Fx();
  /** Frame cost (draw calls, triangles, fps). `?perf=1` shows it on screen. */
  readonly perf: Perf;
  /** Sun or moon, sky, fog. `applyPreset()` switches the time of day. */
  readonly lighting: Lighting;
  /** q=high only: bloom, tone mapping and the grade. */
  post: Post | null;
  readonly quality: Quality;
  private strategic: StrategicView | null = null;
  /** The block's shadow half-extent, restored when the strategic morro goes away. */
  private blockShadow = 0;
  private raycaster = new THREE.Raycaster();
  private fan: THREE.Mesh | null = null;
  private slice: number | null = null;
  private frameHooks: Array<(dt: number, t: number) => void> = [];
  private timer = new THREE.Timer();
  private onResize = () => this.resize();
  /** Optional hook so the UI can show a recovery banner if the browser drops WebGL context. */
  onContextChange: ((lost: boolean) => void) | null = null;
  private onContextLost = (e: Event) => {
    e.preventDefault();
    this.contextLost = true;
    this.onContextChange?.(true);
  };
  private onContextRestored = () => {
    this.contextLost = false;
    this.applyPreset(this.lighting.preset);
    this.resize();
    this.onContextChange?.(false);
  };
  private contextLost = false;
  private disposed = false;
  private tileColors: THREE.Color[];
  /** C3 · Camera shake "trauma" (0..1), decaying; applied around the render only, never to the controls. */
  private trauma = 0;
  private shakeOff = new THREE.Vector3();
  /** Canvas size in CSS px, cached on resize so `project()` never forces a layout mid-frame. */
  private size = { w: 1, h: 1 };
  private pv = new THREE.Vector3();

  constructor(readonly container: HTMLElement, grid: Grid, quality: Quality) {
    this.grid = grid;
    this.quality = quality;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, quality === 'high' ? 2 : 1.25));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = NOITE.exposure;
    this.renderer.localClippingEnabled = true;
    if (quality === 'high') {
      this.renderer.shadowMap.enabled = true;
      this.renderer.shadowMap.type = THREE.PCFShadowMap;
    }
    container.appendChild(this.renderer.domElement);
    this.renderer.domElement.addEventListener('webglcontextlost', this.onContextLost, false);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.onContextRestored, false);
    this.perf = new Perf(this.renderer, new URLSearchParams(location.search).get('perf') === '1');

    this.camera = new THREE.PerspectiveCamera(38, 1, 0.1, 400);
    this.camera.position.set(9, 13, 21);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.set(0, 2.2, -1);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.minDistance = 7;
    this.controls.maxDistance = 38;
    this.controls.minPolarAngle = 0.25;
    this.controls.maxPolarAngle = 1.22;
    this.controls.screenSpacePanning = true;
    this.controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };
    this.controls.update();

    this.blockShadow = Math.max(grid.w, grid.h) / 2 + 5;
    this.lighting = new Lighting(this.scene, quality, this.blockShadow);

    this.world = buildWorld(grid, quality);
    this.units = new UnitsView(this.world.coords);
    this.tileColors = grid.nodes.map(() => new THREE.Color(0, 0, 0));
    this.mountTactical();
    this.scene.add(this.fx.group);

    this.post = null;
    if (quality === 'high' && Post.isSupported(this.renderer)) {
      try {
        this.post = new Post(this.renderer, this.scene, this.camera);
      } catch {
        this.post = null;
      }
    }
    this.applyPreset(NOITE);

    window.addEventListener('resize', this.onResize);
    this.resize();
    this.renderer.setAnimationLoop((ts) => this.frame(ts));
  }

  private mountTactical(): void {
    this.scene.add(this.world.group);
    this.scene.add(this.units.group);
    if (this.quality === 'high') {
      // One shadow map from the sun or moon: the diorama and the soldiers cast, the diorama receives.
      this.world.group.traverse((o) => {
        if ((o as THREE.Mesh).isMesh && o.userData.shadow) o.castShadow = o.receiveShadow = true;
      });
      this.units.group.traverse((o) => {
        if ((o as THREE.Mesh).isMesh && !(o as THREE.Mesh<THREE.BufferGeometry, THREE.Material>).material.transparent) o.castShadow = true;
      });
    }
  }

  /**
   * Swap to a new tactical diorama grid while reusing the ONE live WebGLRenderer & canvas.
   * Avoids mobile WebView context exhaustion / black screens when entering campaign battles or defense deploy.
   */
  setGrid(grid: Grid): void {
    this.setStrategic(null);
    this.clearFan();
    this.fx.clear();
    this.slice = null;
    this.trauma = 0;

    this.scene.remove(this.world.group);
    this.scene.remove(this.units.group);
    this.world.dispose();
    disposeGroup(this.units.group);

    this.grid = grid;
    this.blockShadow = Math.max(grid.w, grid.h) / 2 + 5;
    this.lighting.setExtent(this.blockShadow);
    this.world = buildWorld(grid, this.quality);
    this.units = new UnitsView(this.world.coords);
    this.tileColors = grid.nodes.map(() => new THREE.Color(0, 0, 0));
    this.mountTactical();

    this.world.group.visible = true;
    this.units.group.visible = true;
    this.fx.group.visible = true;
    this.setSlice(null);
    this.applyPreset(this.lighting.preset);
    this.resize();
  }

  /** Toggle between the tactical diorama (`null`) and the 3D strategic morro (`StrategicView`) on one WebGL context. */
  setStrategic(view: StrategicView | null): void {
    if (this.strategic === view) return;
    if (this.strategic) this.scene.remove(this.strategic.group);
    this.strategic = view;
    const tactical = view === null;
    this.world.group.visible = tactical;
    this.units.group.visible = tactical;
    this.fx.group.visible = tactical;
    // The morro is wider than any block: stretch the sun's shadow box over it while it's up.
    if (view) {
      this.scene.add(view.group);
      view.setPreset(this.lighting.preset);
      // E3 · a bigger morro (the Complexo) zooms out further and stretches the shadow box with it
      this.controls.minDistance = 8;
      this.controls.maxDistance = 44 * view.viewScale;
      this.lighting.setExtent(24 * view.scale);
      this.applyPreset(this.lighting.preset);
    } else {
      this.controls.minDistance = 7;
      this.controls.maxDistance = 38;
      if (this.blockShadow) this.lighting.setExtent(this.blockShadow);
      this.applyPreset(this.lighting.preset);
      // Restore normal FOV in case a strategic dive tightened it.
      this.camera.fov = this.size.w < this.size.h ? 55 : 38;
      this.camera.updateProjectionMatrix();
    }
  }

  /** Time of day: lights, sky, fog, exposure, windows, streetlights and bloom (see `LightPreset`). */
  applyPreset(p: LightPreset): void {
    this.lighting.apply(p);
    this.renderer.toneMapping = p.toneMapping === 'agx' ? THREE.AgXToneMapping : THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = p.exposure;
    this.world.setLights(p.windowsLit, p.lampsOn);
    this.strategic?.setPreset(p);
    // E3 · the Complexo is seen from further back: thin the fog so its crest still reads
    if (this.strategic && this.scene.fog instanceof THREE.FogExp2) this.scene.fog.density = p.fogDensity / this.strategic.viewScale;
  }

  /** Stop rendering and let go of the GPU and listeners. */
  dispose(): void {
    this.disposed = true;
    this.renderer.setAnimationLoop(null);
    window.removeEventListener('resize', this.onResize);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.onContextLost, false);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.onContextRestored, false);
    this.clearFan();
    this.fx.clear();
    if (this.strategic) {
      this.scene.remove(this.strategic.group);
      this.strategic = null;
    }
    this.world.dispose();
    disposeGroup(this.units.group);
    this.lighting.dispose();
    this.controls.dispose();
    this.post?.composer.dispose();
    this.perf.dispose();
    this.renderer.dispose();
  }

  onFrame(fn: (dt: number, t: number) => void): () => void {
    this.frameHooks.push(fn);
    return () => {
      this.frameHooks = this.frameHooks.filter((f) => f !== fn);
    };
  }

  resize(): void {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    if (w <= 0 || h <= 0) return;
    this.renderer.setSize(w, h);
    this.post?.setSize(w, h);
    this.size = { w, h };
    this.camera.aspect = w / h;
    // Portrait phones: pull back so the whole block fits.
    this.camera.fov = w < h ? 55 : 38;
    this.camera.updateProjectionMatrix();
  }

  private frame(ts?: number): void {
    if (this.disposed || this.contextLost) return;
    this.timer.update(ts);
    const dt = Math.min(0.1, this.timer.getDelta());
    const t = this.timer.getElapsed();
    const hooks = this.frameHooks.slice();
    for (const f of hooks) {
      f(dt, t);
      if (this.disposed || this.contextLost) return;
    }
    if (this.strategic) {
      // "reduzir flashes" (fx.intensity < 1) calms the morro's pulses, sirens and blinkers too
      this.strategic.update(t, this.fx.intensity < 1);
    } else {
      this.fx.update(dt);
      this.world.update(t, this.fx.intensity < 1);
    }
    this.controls.update();
    const shaking = this.applyShake(dt, t);
    this.perf.begin();
    if (this.post) {
      try {
        if (!this.post.verify()) throw new Error('incomplete-fbo');
        this.post.render(dt, t, this.fx.intensity, this.lighting.preset.bloom);
        this.perf.end(dt, this.post.sceneCalls);
      } catch {
        // Drop broken post-processing cleanly instead of showing a black frame on constrained GPUs.
        this.post.composer.dispose();
        this.post = null;
        this.renderer.render(this.scene, this.camera);
        this.perf.end(dt);
      }
    } else {
      this.renderer.render(this.scene, this.camera);
      this.perf.end(dt);
    }
    if (shaking) this.camera.position.sub(this.shakeOff);
  }

  /**
   * C3 · A small, quickly damped kick of the camera (a doze close by, a rojão, a hero going down). `amount` is
   * 0..1 and stacks up to 1. Off entirely under "reduzir flashes".
   */
  shake(amount: number): void {
    if (this.fx.intensity < 1 || this.strategic) return;
    this.trauma = Math.min(1, this.trauma + amount);
  }

  /** Current shake strength (0 = still), for tests and the perf overlay. */
  get shakeLevel(): number {
    return this.trauma;
  }

  private applyShake(dt: number, t: number): boolean {
    if (this.trauma <= 0) return false;
    if (this.fx.intensity < 1) {
      this.trauma = 0;
      return false;
    }
    // Amplitude ∝ trauma², so small kicks stay sub-pixel-ish and only the big moments really move the frame.
    const k = this.trauma * this.trauma * 0.075 * this.controls.getDistance() / 20;
    this.shakeOff.set(
      Math.sin(t * 61.3) * 0.6 + Math.sin(t * 23.9 + 1.3) * 0.4,
      Math.sin(t * 53.7 + 0.7) * 0.6 + Math.sin(t * 31.1 + 2.1) * 0.4,
      Math.sin(t * 47.9 + 2.9) * 0.5,
    ).multiplyScalar(k);
    this.camera.position.add(this.shakeOff);
    this.trauma = Math.max(0, this.trauma - dt * 2.6);
    return true;
  }

  /** Tier Slicer: hide everything above `level` (null = show all). */
  setSlice(level: number | null): void {
    this.slice = level;
    this.world.clip.constant = level === null ? 1000 : level + 0.08;
  }

  /** Standable node under a screen point, honouring the slicer. */
  pickNode(clientX: number, clientY: number): number {
    const r = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    const hits = this.raycaster.intersectObject(this.world.tiles, false);
    for (const h of hits) {
      if (h.instanceId === undefined) continue;
      const lvl = this.grid.nodes[h.instanceId].level;
      if (this.slice !== null && lvl > this.slice + 0.1) continue;
      return h.instanceId;
    }
    return -1;
  }

  /** Colour per node for deploy zones / selection (black = off). */
  paintTiles(paint: (node: number, out: THREE.Color) => void): void {
    this.tileColors.forEach((c, i) => {
      c.setRGB(0, 0, 0);
      paint(i, c);
      this.world.tiles.setColorAt(i, c);
    });
    if (this.world.tiles.instanceColor) this.world.tiles.instanceColor.needsUpdate = true;
  }

  /** Facing / reach indicator for the selected squad. */
  setFan(node: number, fx: number, fy: number, radius: number, omni: boolean, color: THREE.Color): void {
    this.clearFan();
    const geo = omni ? new THREE.RingGeometry(radius - 0.08, radius, 48) : new THREE.CircleGeometry(radius, 32, -Math.PI / 3, (2 * Math.PI) / 3);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: omni ? 0.55 : 0.24, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false });
    const mesh = new THREE.Mesh(geo, mat);
    const p = this.world.coords.node(node);
    mesh.position.set(p.x, p.y + 0.06, p.z);
    // The sector is centred on +X; after rotateX(-90°) it lies in XZ. A Y-rotation of φ maps +X to
    // (cos φ, 0, −sin φ), and the sim's facing (fx, fy) is world (fx, 0, −fy): so φ = atan2(fy, fx).
    mesh.rotation.y = Math.atan2(fy, fx);
    mesh.renderOrder = 4;
    this.scene.add(mesh);
    this.fan = mesh;
  }

  clearFan(): void {
    if (!this.fan) return;
    this.scene.remove(this.fan);
    this.fan.geometry.dispose();
    (this.fan.material as THREE.Material).dispose();
    this.fan = null;
  }

  /** Smoothly frame a world point. */
  focus(p: THREE.Vector3): void {
    const d = p.clone().sub(this.controls.target);
    this.controls.target.add(d);
    this.camera.position.add(d);
  }

  /** World point → canvas CSS px. No DOM reads (the size is cached on resize), so labels can call it freely. */
  project(p: THREE.Vector3): { x: number; y: number; behind: boolean } {
    this.camera.updateMatrixWorld();
    const v = this.pv.copy(p).project(this.camera);
    return { x: ((v.x + 1) / 2) * this.size.w, y: ((1 - v.y) / 2) * this.size.h, behind: v.z > 1 };
  }
}
