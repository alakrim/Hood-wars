import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { Grid } from '../sim/grid';
import { buildWorld, type World } from './world';
import { UnitsView } from './units';
import { Fx } from './fx';
import { PAL } from './palette';
import { Perf } from './perf';

export type Quality = 'low' | 'high';

/** Renderer, camera, lights, the diorama, units and FX. No game rules in here. */
export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly controls: OrbitControls;
  readonly world: World;
  readonly units: UnitsView;
  readonly fx = new Fx();
  /** Frame cost (draw calls, triangles, fps). `?perf=1` shows it on screen. */
  readonly perf: Perf;
  private raycaster = new THREE.Raycaster();
  private fan: THREE.Mesh | null = null;
  private slice: number | null = null;
  private frameHooks: Array<(dt: number, t: number) => void> = [];
  private clock = new THREE.Clock();
  private tileColors: THREE.Color[];

  constructor(readonly container: HTMLElement, readonly grid: Grid, quality: Quality) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, quality === 'high' ? 2 : 1.25));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.3;
    this.renderer.localClippingEnabled = true;
    container.appendChild(this.renderer.domElement);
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

    this.scene.background = this.skyTexture();
    this.scene.fog = new THREE.FogExp2(PAL.fog, 0.013);
    this.scene.add(new THREE.HemisphereLight('#5a6fa8', '#2a1d14', 1.5));
    const moon = new THREE.DirectionalLight('#b4c4ff', 1.35);
    moon.position.set(-14, 22, 16);
    this.scene.add(moon);
    this.scene.add(new THREE.AmbientLight('#39405c', 0.55));
    const moonDisc = new THREE.Mesh(new THREE.CircleGeometry(2.2, 32), new THREE.MeshBasicMaterial({ color: '#e8ecff', fog: false, toneMapped: false }));
    moonDisc.position.set(-60, 55, -120);
    moonDisc.lookAt(0, 0, 0);
    this.scene.add(moonDisc);

    this.world = buildWorld(grid, quality);
    this.scene.add(this.world.group);
    this.units = new UnitsView(this.world.coords);
    this.scene.add(this.units.group);
    this.scene.add(this.fx.group);
    this.tileColors = grid.nodes.map(() => new THREE.Color(0, 0, 0));

    window.addEventListener('resize', () => this.resize());
    this.resize();
    this.renderer.setAnimationLoop(() => this.frame());
  }

  private skyTexture(): THREE.Texture {
    const c = document.createElement('canvas');
    c.width = 4;
    c.height = 256;
    const ctx = c.getContext('2d')!;
    const g = ctx.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0, PAL.sky);
    g.addColorStop(0.62, PAL.skyHorizon);
    g.addColorStop(1, PAL.cityGlow);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 4, 256);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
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
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    // Portrait phones: pull back so the whole block fits.
    this.camera.fov = w < h ? 55 : 38;
    this.camera.updateProjectionMatrix();
  }

  private frame(): void {
    const dt = Math.min(0.1, this.clock.getDelta());
    const t = this.clock.elapsedTime;
    for (const f of this.frameHooks) f(dt, t);
    this.fx.update(dt);
    this.world.update(t);
    this.controls.update();
    this.perf.begin();
    this.renderer.render(this.scene, this.camera);
    this.perf.end(dt);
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

  project(p: THREE.Vector3): { x: number; y: number; behind: boolean } {
    const v = p.clone().project(this.camera);
    const r = this.renderer.domElement.getBoundingClientRect();
    return { x: ((v.x + 1) / 2) * r.width, y: ((1 - v.y) / 2) * r.height, behind: v.z > 1 };
  }
}
