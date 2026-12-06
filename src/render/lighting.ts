import * as THREE from 'three';

/**
 * A time of day's light, as data (PLAN §4). `NOITE` is the M0 look. Gemini's `render/timeOfDay.ts` (A11) adds
 * Tarde, Madrugada and Manhã against this same shape; `Stage.applyPreset()` applies any of them.
 * Colours are CSS hex strings (sRGB).
 */
export interface LightPreset {
  /** Direction *towards* the sun or moon (it doesn't need to be normalized). */
  sunDir: [number, number, number];
  sunColor: string;
  sunIntensity: number;
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  ambient: string;
  ambientIntensity: number;
  fogColor: string;
  fogDensity: number;
  /** Tone-mapping exposure. */
  exposure: number;
  /**
   * Tone mapping (default 'aces'). ACES keeps the night's sodium orange and deep shadows; AgX washed the night out
   * in testing, but it handles a bright day sky without clipping, so a day preset may want it.
   */
  toneMapping?: 'aces' | 'agx';
  /** Background gradient, zenith → horizon → the city's glow at the bottom. */
  sky: { top: string; horizon: string; glow: string };
  /** The disc in the sky. */
  disc: 'moon' | 'sun' | 'none';
  /** Brightness of lit windows (1 at night; low by day, when the street outshines them). */
  windowsLit: number;
  /** Streetlights on (glow, pools, cones, their point lights). */
  lampsOn: boolean;
  /** Bloom strength multiplier on q=high (1 = night). */
  bloom: number;
}

export const NOITE: LightPreset = {
  sunDir: [-14, 22, 16],
  sunColor: '#c0d0ff',
  sunIntensity: 1.68,
  hemiSky: '#6d85c4',
  hemiGround: '#3d2c1e',
  hemiIntensity: 1.88,
  ambient: '#4a5578',
  ambientIntensity: 0.78,
  fogColor: '#0f1320',
  fogDensity: 0.0105,
  exposure: 1.38,
  sky: { top: '#080b16', horizon: '#221e38', glow: '#442b3c' },
  disc: 'moon',
  windowsLit: 1,
  lampsOn: true,
  bloom: 0.92,
};

/**
 * The scene's lights, sky and fog, driven by a `LightPreset`. On q=high the sun or moon casts one shadow map,
 * fitted tight around the diorama.
 */
export class Lighting {
  readonly hemi = new THREE.HemisphereLight();
  readonly sun = new THREE.DirectionalLight();
  readonly ambient = new THREE.AmbientLight();
  private disc: THREE.Mesh;
  private skyCanvas = document.createElement('canvas');
  readonly skyTexture: THREE.CanvasTexture;
  preset: LightPreset = NOITE;

  /** @param extent half-size of the diorama in world units (for the shadow camera). */
  constructor(private scene: THREE.Scene, quality: 'low' | 'high', extent: number) {
    this.skyCanvas.width = 4;
    this.skyCanvas.height = 256;
    this.skyTexture = new THREE.CanvasTexture(this.skyCanvas);
    this.skyTexture.colorSpace = THREE.SRGBColorSpace;
    scene.background = this.skyTexture;
    scene.fog = new THREE.FogExp2('#000000', 0.01);
    scene.add(this.hemi, this.sun, this.sun.target, this.ambient);
    this.sun.target.position.set(0, 2, -1);
    if (quality === 'high') {
      this.sun.castShadow = true;
      const s = this.sun.shadow;
      s.mapSize.set(1024, 1024);
      const cam = s.camera as THREE.OrthographicCamera;
      cam.left = -extent;
      cam.right = extent;
      cam.top = extent;
      cam.bottom = -extent;
      cam.near = 1;
      cam.far = 120;
      s.bias = -0.0006;
      s.normalBias = 0.03;
      s.radius = 2;
    }
    this.disc = new THREE.Mesh(
      new THREE.CircleGeometry(2.2, 32),
      new THREE.MeshBasicMaterial({ color: '#e8ecff', fog: false, toneMapped: false }),
    );
    scene.add(this.disc);
    this.apply(NOITE);
  }

  /** Refit the directional shadow box when swapping tactical blocks on the same WebGL context. */
  setExtent(extent: number): void {
    const cam = this.sun.shadow.camera as THREE.OrthographicCamera;
    cam.left = -extent;
    cam.right = extent;
    cam.top = extent;
    cam.bottom = -extent;
    cam.updateProjectionMatrix();
  }

  apply(p: LightPreset): void {
    this.preset = p;
    this.hemi.color.set(p.hemiSky);
    this.hemi.groundColor.set(p.hemiGround);
    this.hemi.intensity = p.hemiIntensity;
    this.sun.color.set(p.sunColor);
    this.sun.intensity = p.sunIntensity;
    const d = new THREE.Vector3(...p.sunDir).normalize();
    this.sun.position.copy(this.sun.target.position).addScaledVector(d, 50);
    this.ambient.color.set(p.ambient);
    this.ambient.intensity = p.ambientIntensity;
    const fog = this.scene.fog as THREE.FogExp2;
    fog.color.set(p.fogColor);
    fog.density = p.fogDensity;
    // The disc hangs in the sky behind the morro (the camera looks uphill, towards −Z), on the light's side.
    this.disc.visible = p.disc !== 'none';
    this.disc.position.set(d.x * 130, Math.max(20, d.y * 80), -Math.abs(d.z) * 130 - 60);
    this.disc.lookAt(0, 0, 0);
    (this.disc.material as THREE.MeshBasicMaterial).color.set(p.disc === 'sun' ? '#fff4d6' : '#e8ecff');
    this.disc.scale.setScalar(p.disc === 'sun' ? 1.5 : 1);
    // Sky gradient.
    const ctx = this.skyCanvas.getContext('2d')!;
    const g = ctx.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0, p.sky.top);
    g.addColorStop(0.62, p.sky.horizon);
    g.addColorStop(1, p.sky.glow);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 4, 256);
    this.skyTexture.needsUpdate = true;
  }

  dispose(): void {
    this.skyTexture.dispose();
    this.disc.geometry.dispose();
    (this.disc.material as THREE.Material).dispose();
    this.sun.shadow.map?.dispose();
  }
}
