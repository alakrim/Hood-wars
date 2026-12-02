import * as THREE from 'three';
import { PAL } from './palette';
import { surfaceTexture } from './proc/textures';

/**
 * The diorama's shared materials. Every material that can be sliced takes the Tier Slicer's clipping planes.
 * `world` is patched with the procedural surfaces (A2); everything else is plain.
 */
export interface Materials {
  /** Merged terrain + buildings: vertex colours (with baked AO), procedural surfaces, both sides. */
  world: THREE.MeshLambertMaterial;
  /** Vertex-coloured props that the slicer cuts (ladders, lamp posts, decor). */
  prop: THREE.MeshLambertMaterial;
  /** Vertex-coloured props below the diorama that the slicer never cuts (the asfalto). */
  propFree: THREE.MeshLambertMaterial;
  windows: THREE.MeshBasicMaterial;
  tank: THREE.MeshLambertMaterial;
  tankLid: THREE.MeshLambertMaterial;
  tire: THREE.MeshLambertMaterial;
  wire: THREE.LineBasicMaterial;
  rebar: THREE.LineBasicMaterial;
  clipping: THREE.Plane[];
  /** The generated surface detail (see `surfaceTexture`). */
  surface: THREE.DataTexture;
  /** How long the surface texture took to generate, in ms. */
  surfaceMs: number;
  /** Shared uniforms: world time (s) for flicker, and lit-window brightness from the time of day. */
  lights: { uTime: { value: number }; uLit: { value: number } };
}

/** Colour of a building cut open by the Tier Slicer: a flat, dark cross-section instead of its inside. */
export const SECTION = new THREE.Color('#463f38');
/** Section colour for the hill itself (ground, stairs, earth) cut by the slicer: darker than the buildings. */
export const SECTION_EARTH = new THREE.Color('#221f1c');

export function makeMaterials(clipping: THREE.Plane[], quality: 'low' | 'high'): Materials {
  const t0 = performance.now();
  const surface = surfaceTexture(quality === 'high' ? 512 : 256);
  surface.anisotropy = quality === 'high' ? 4 : 2;
  const surfaceMs = performance.now() - t0;
  const lights = { uTime: { value: 0 }, uLit: { value: 1 } };
  // clipShadows: what the Tier Slicer cuts away doesn't cast a shadow either.
  const world = new THREE.MeshLambertMaterial({ vertexColors: true, clippingPlanes: clipping, clipShadows: true, side: THREE.DoubleSide });
  patchSurfaces(world, surface);
  const windows = new THREE.MeshBasicMaterial({ clippingPlanes: clipping, toneMapped: false });
  patchWindows(windows, lights);
  return {
    world,
    prop: new THREE.MeshLambertMaterial({ vertexColors: true, clippingPlanes: clipping, clipShadows: true }),
    propFree: new THREE.MeshLambertMaterial({ vertexColors: true }),
    windows,
    tank: new THREE.MeshLambertMaterial({ color: PAL.tank, clippingPlanes: clipping, clipShadows: true }),
    tankLid: new THREE.MeshLambertMaterial({ color: '#1f4f7c', clippingPlanes: clipping }),
    tire: new THREE.MeshLambertMaterial({ color: '#141414', clippingPlanes: clipping }),
    wire: new THREE.LineBasicMaterial({ color: PAL.wire, clippingPlanes: clipping }),
    rebar: new THREE.LineBasicMaterial({ color: PAL.rebar, clippingPlanes: clipping }),
    clipping,
    surface,
    surfaceMs,
    lights,
  };
}

/**
 * Lit windows follow the time of day (`uLit`), and the blue ones are TVs: they flicker with the cuts of whatever's
 * on, each on its own rhythm (by instance).
 */
function patchWindows(mat: THREE.MeshBasicMaterial, lights: Materials['lights']): void {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = lights.uTime;
    sh.uniforms.uLit = lights.uLit;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vPhase;')
      .replace('#include <fog_vertex>', '#include <fog_vertex>\nvPhase = float(gl_InstanceID) * 1.618;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform float uLit;\nvarying float vPhase;')
      .replace('#include <color_fragment>', `#include <color_fragment>
{
  float lit = step(0.12, max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b)));
  float tv = lit * step(diffuseColor.r + 0.05, diffuseColor.b);
  float cut = floor(uTime * (1.3 + fract(vPhase) * 1.7) + vPhase * 7.0);
  float shot = 0.55 + 0.45 * fract(sin(cut * 12.9898 + vPhase) * 43758.5453);
  float wobble = 0.9 + 0.1 * sin(uTime * 17.0 + vPhase * 5.0);
  diffuseColor.rgb *= mix(1.0, shot * wobble, tv);
  diffuseColor.rgb *= mix(1.0, uLit, lit);
}`);
  };
  mat.customProgramCacheKey = () => 'vulgo-windows-v1';
}

/**
 * Procedural surfaces on a vertex-coloured Lambert material. Geometry needs an `aMat` attribute (`SURF` ids from
 * `proc/geometry`). Box faces are axis-aligned, so "triplanar" is just picking the plane by the dominant normal;
 * world-space UVs mean the merged mesh needs no UVs. 1 texture repeat = 1 world unit = 3 m.
 *
 * The vertex colour already carries hue, grime and baked AO; the texture adds detail by modulating it, so the
 * shading stays proportional to the AO everywhere. Clipping (the Tier Slicer) is untouched.
 */
function patchSurfaces(mat: THREE.MeshLambertMaterial, surface: THREE.Texture): void {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uSurf = { value: surface };
    sh.uniforms.uSection = { value: SECTION };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
attribute float aMat;
varying float vMat;
varying vec3 vSurfPos;
varying vec3 vSurfNor;`)
      .replace('#include <fog_vertex>', `#include <fog_vertex>
vMat = aMat;
vSurfPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
vSurfNor = normalize(mat3(modelMatrix) * objectNormal);`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
uniform sampler2D uSurf;
uniform vec3 uSection;
varying float vMat;
varying vec3 vSurfPos;
varying vec3 vSurfNor;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
{
  vec3 an = abs(vSurfNor);
  bool top = an.y > 0.5;
  vec2 uv = top ? vSurfPos.xz : (an.x > 0.5 ? vSurfPos.zy : vSurfPos.xy);
  vec4 tx = texture2D(uSurf, uv);
  vec4 big = texture2D(uSurf, uv * 0.21 + vec2(0.37, 0.61));
  vec3 base = diffuseColor.rgb;
  float luma = dot(base, vec3(0.2126, 0.7152, 0.0722));
  int m = int(vMat + 0.5);
  if (m == 1) {
    // tijolo: per-brick shade, grey mortar lines (kept proportional to the AO through luma)
    float mortar = 1.0 - smoothstep(0.17, 0.3, tx.r);
    vec3 brick = base * (0.55 + 0.7 * tx.r);
    diffuseColor.rgb = mix(brick, vec3(0.92, 0.9, 0.86) * luma * 2.4, mortar);
  } else if (m == 2) {
    // reboco, fallen off in patches to show the tijolo underneath
    vec3 plaster = base * (0.8 + 0.3 * tx.g);
    float fell = 1.0 - smoothstep(0.16, 0.26, big.a);
    float mortar = 1.0 - smoothstep(0.17, 0.3, tx.r);
    vec3 brick = vec3(0.62, 0.2, 0.1) * luma * (0.9 + 0.8 * tx.r);
    brick = mix(brick, vec3(0.9, 0.88, 0.84) * luma * 0.95, mortar);
    diffuseColor.rgb = mix(plaster, brick, fell);
  } else if (m == 3) {
    diffuseColor.rgb = base * (0.74 + 0.36 * tx.b) * (0.86 + 0.28 * big.b);
  } else if (m == 4) {
    diffuseColor.rgb = base * (0.55 + 0.9 * tx.a * tx.g);
  } else if (m == 5) {
    diffuseColor.rgb = base * (0.82 + 0.3 * tx.b);
  }
  if (!top && m >= 1 && m <= 3) {
    // rain streaks running down from the lajes
    float streak = texture2D(uSurf, vec2(uv.x * 0.8, uv.y * 0.12) + vec2(0.5, 0.2)).a;
    diffuseColor.rgb *= 1.0 - 0.16 * smoothstep(0.55, 0.95, streak) * big.a;
  }
}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
if (!gl_FrontFacing) {
  // Seen through the Tier Slicer's cut: a solid cross-section, not the box's inside.
  diffuseColor.rgb = vec3(0.0);
  totalEmissiveRadiance = uSection;
}`);
  };
  mat.customProgramCacheKey = () => 'vulgo-surfaces-v2';
}
