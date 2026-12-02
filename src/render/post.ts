import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

/**
 * q=high only: scene → bloom (half resolution) → tone mapping + sRGB (OutputPass) → grade.
 * The grade runs in display space: a cool-shadows / warm-highlights split, a vignette and fine animated grain.
 * Documentary, not glossy. q=low skips all of this and renders straight to the screen.
 */
const GradeShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uTime: { value: 0 },
    uGrain: { value: 0.045 },
    uVignette: { value: 0.32 },
    uAspect: { value: 1 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime, uGrain, uVignette, uAspect;
    varying vec2 vUv;
    float hash(vec2 p) { p = fract(p * vec2(443.897, 441.423)); p += dot(p, p.yx + 19.19); return fract((p.x + p.y) * p.x); }
    void main() {
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      // split tone: shadows lean blue-green (moonlit concrete), highlights lean sodium
      c += mix(vec3(-0.006, 0.004, 0.018), vec3(0.02, 0.008, -0.016), smoothstep(0.15, 0.7, l));
      // vignette
      vec2 q = (vUv - 0.5) * vec2(uAspect, 1.0);
      c *= 1.0 - uVignette * smoothstep(0.35, 1.05, length(q));
      // grain, stronger in the mids, re-rolled every frame
      float g = hash(vUv * 1024.0 + fract(uTime * 13.37) * 97.0) - 0.5;
      c += g * uGrain * (0.35 + 0.65 * (1.0 - abs(l - 0.45) * 1.6));
      gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
    }`,
};

export class Post {
  readonly composer: EffectComposer;
  readonly bloom: UnrealBloomPass;
  private grade: ShaderPass;
  /** Bloom strength at 1× (scaled by the time of day and the reduce-flashes setting). */
  baseBloom = 0.55;
  /** Draw calls of the scene pass alone in the last frame (shadow + scene), before any post. */
  sceneCalls = 0;

  constructor(private renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera) {
    const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(renderer, target);
    const rp = new RenderPass(scene, camera);
    const render = rp.render.bind(rp);
    rp.render = (...a: Parameters<RenderPass['render']>) => {
      render(...a);
      this.sceneCalls = renderer.info.render.calls;
    };
    this.composer.addPass(rp);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), this.baseBloom, 0.55, 0.82);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.grade = new ShaderPass(GradeShader);
    this.composer.addPass(this.grade);
  }

  setSize(w: number, h: number): void {
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
    // The composer sizes every pass; UnrealBloomPass already works at half resolution and below (fill rate is
    // its cost on phones).
    this.composer.setSize(w, h);
    this.grade.uniforms.uAspect.value = w / Math.max(1, h);
  }

  /** @param flashes 0..1 from the reduce-flashes setting (Fx.intensity); @param tod the preset's bloom factor. */
  render(dt: number, t: number, flashes: number, tod: number): void {
    this.bloom.strength = this.baseBloom * tod * (0.35 + 0.65 * flashes);
    this.grade.uniforms.uTime.value = t;
    this.composer.render(dt);
  }
}
