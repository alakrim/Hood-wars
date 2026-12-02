import * as THREE from 'three';

/**
 * A procedural low-poly person: bermuda, regata or T-shirt, chinelos, maybe a boné, maybe a colete, plus every
 * kit's gear, in ONE geometry. Each vertex carries `aPart` = (part, paint slot, gear id); the vertex shader poses
 * the parts from per-instance numbers, so the whole roster is a single instanced draw call and the shadow pass
 * poses them the same way.
 *
 * Local space: feet at y = 0, facing +Z, about 0.66 units tall (1 unit = 3 m, the diorama is a touch heroic).
 */

/** Body parts (hierarchy: hips → torso → head, arms; hips → legs). */
export const PART = {
  HIPS: 0, TORSO: 1, HEAD: 2,
  THIGH_L: 3, THIGH_R: 4, SHIN_L: 5, SHIN_R: 6,
  ARM_L: 7, ARM_R: 8, FORE_L: 9, FORE_R: 10,
} as const;

/** Paint slots: resolved per instance in the shader. */
export const SLOT = { SKIN: 0, SHIRT: 1, SHORTS: 2, SHOES: 3, METAL: 4, HAIR: 5, VEST: 6, SLEEVE: 7, CAP: 8, PLATE: 9 } as const;

/** Gear ids: 0 = always there. The others show only when the instance asks for them. */
export const GEAR = { BODY: 0, PISTOL: 1, RIFLE: 2, SHOTGUN: 3, RADIO: 4, VEST: 5, CAP: 6, CAP_BACK: 7, PONYTAIL: 8, PLATE: 9 } as const;

/** Instance flags (bits in aAnim.w). */
export const FLAG = { CAP: 1, CAP_BACK: 2, REGATA: 4, PONYTAIL: 8, VEST: 16 } as const;

/** Animation states (aAnim.x). */
export const ANIM = { IDLE: 0, WALK: 1, RUN: 2, CROUCH: 3, AIM: 4, CROUCH_AIM: 5, CLIMB: 6, DOWNED: 7, DEAD: 8, DRAG: 9 } as const;

/** Pivots (rest pose). */
const HIP_Y = 0.3;
const KNEE_Y = 0.16;
const WAIST_Y = 0.33;
const SHOULDER = [0.093, 0.5] as const; // |x|, y
const ELBOW_Y = 0.38;

/**
 * Where the muzzle ends up in the standing aim pose, in local space (x right, y up, z forward), per gun.
 * Mirrors the shader's AIM pose; tracers start here.
 */
export const MUZZLE: Record<'pistol' | 'rifle' | 'shotgun', [number, number, number]> = {
  pistol: [0.093, 0.49, 0.33],
  rifle: [0.093, 0.483, 0.506],
  shotgun: [0.093, 0.485, 0.466],
};

/** Crouched aim: the shoulders come down with the crouch and forward with the lean (the arms stay level). */
export const CROUCH_AIM_OFFSET: [number, number] = [-0.11, 0.05]; // Δy, Δz

export function humanoidGeometry(): THREE.BufferGeometry {
  const pos: number[] = [];
  const nor: number[] = [];
  const part: number[] = [];
  const box = (cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, p: number, slot: number, gear = 0) => {
    const g = new THREE.BoxGeometry(sx, sy, sz).toNonIndexed();
    g.translate(cx, cy, cz);
    const a = g.getAttribute('position');
    const n = g.getAttribute('normal');
    for (let i = 0; i < a.count; i++) {
      pos.push(a.getX(i), a.getY(i), a.getZ(i));
      nor.push(n.getX(i), n.getY(i), n.getZ(i));
      part.push(p, slot, gear);
    }
  };
  for (const s of [-1, 1]) {
    const L = s < 0;
    const x = 0.042 * s;
    // chinelo, shin, bermuda leg
    box(x, 0.008, 0.014, 0.042, 0.016, 0.078, L ? PART.SHIN_L : PART.SHIN_R, SLOT.SHOES);
    box(x, 0.088, 0, 0.042, 0.145, 0.044, L ? PART.SHIN_L : PART.SHIN_R, SLOT.SKIN);
    box(x, 0.228, 0, 0.058, 0.14, 0.064, L ? PART.THIGH_L : PART.THIGH_R, SLOT.SHORTS);
    // sleeve (or bare shoulder), forearm, hand
    const ax = SHOULDER[0] * s;
    box(ax, 0.445, 0, 0.042, 0.115, 0.046, L ? PART.ARM_L : PART.ARM_R, SLOT.SLEEVE);
    box(ax, 0.328, 0, 0.036, 0.106, 0.04, L ? PART.FORE_L : PART.FORE_R, SLOT.SKIN);
    box(ax, 0.262, 0.004, 0.036, 0.032, 0.036, L ? PART.FORE_L : PART.FORE_R, SLOT.SKIN);
  }
  // hips, torso, head + hair
  box(0, 0.305, 0, 0.14, 0.055, 0.074, PART.HIPS, SLOT.SHORTS);
  box(0, 0.425, 0, 0.148, 0.19, 0.08, PART.TORSO, SLOT.SHIRT);
  box(0, 0.528, 0, 0.042, 0.03, 0.042, PART.HEAD, SLOT.SKIN);
  box(0, 0.585, 0.004, 0.084, 0.094, 0.09, PART.HEAD, SLOT.SKIN);
  box(0, 0.634, -0.004, 0.088, 0.016, 0.094, PART.HEAD, SLOT.HAIR);
  // gear: colete, boné (forward / backward), ponytail
  box(0, 0.43, 0, 0.158, 0.14, 0.094, PART.TORSO, SLOT.VEST, GEAR.VEST);
  box(0, 0.646, 0, 0.094, 0.024, 0.098, PART.HEAD, SLOT.CAP, GEAR.CAP);
  box(0, 0.637, 0.07, 0.088, 0.008, 0.05, PART.HEAD, SLOT.CAP, GEAR.CAP);
  box(0, 0.646, 0, 0.094, 0.024, 0.098, PART.HEAD, SLOT.CAP, GEAR.CAP_BACK);
  box(0, 0.637, -0.07, 0.088, 0.008, 0.05, PART.HEAD, SLOT.CAP, GEAR.CAP_BACK);
  box(0, 0.585, -0.06, 0.03, 0.075, 0.03, PART.HEAD, SLOT.HAIR, GEAR.PONYTAIL);
  // guns, held in the right hand and pointing down the forearm (forward once the arm comes up)
  const gx = SHOULDER[0];
  box(gx, 0.215, 0.012, 0.02, 0.075, 0.028, PART.FORE_R, SLOT.METAL, GEAR.PISTOL);
  box(gx, 0.17, 0.012, 0.022, 0.34, 0.034, PART.FORE_R, SLOT.METAL, GEAR.RIFLE);
  box(gx, 0.27, 0.035, 0.018, 0.05, 0.03, PART.FORE_R, SLOT.METAL, GEAR.RIFLE); // magazine
  box(gx, 0.19, 0.012, 0.024, 0.3, 0.036, PART.FORE_R, SLOT.METAL, GEAR.SHOTGUN);
  // the Barricadeiro's placa: carried in front of the body
  box(0.0, 0.4, 0.075, 0.2, 0.26, 0.018, PART.TORSO, SLOT.PLATE, GEAR.PLATE);
  // the Olheiro's radio at the ear
  box(0.05, 0.585, 0.01, 0.016, 0.05, 0.022, PART.HEAD, SLOT.METAL, GEAR.RADIO);
  box(0.053, 0.635, 0.01, 0.005, 0.05, 0.005, PART.HEAD, SLOT.METAL, GEAR.RADIO);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('aPart', new THREE.Float32BufferAttribute(part, 3));
  geo.computeBoundingSphere();
  return geo;
}

/** GLSL: pose a vertex from (part, gear) and the instance's aAnim / aAnim2. Shared by the colour and depth passes. */
const POSE_GLSL = /* glsl */ `
attribute vec3 aPart;
attribute vec4 aAnim;   // state, phase (rad), gear (kit), flags
attribute vec4 aAnim2;  // recoil 0..1, brightness, -, -
vec3 rx(vec3 p, vec3 piv, float a) {
  float c = cos(a), s = sin(a);
  p -= piv;
  return vec3(p.x, p.y * c - p.z * s, p.y * s + p.z * c) + piv;
}
vec3 rxn(vec3 n, float a) {
  float c = cos(a), s = sin(a);
  return vec3(n.x, n.y * c - n.z * s, n.y * s + n.z * c);
}
bool hasFlag(float flags, float bit) { return mod(floor(flags / bit), 2.0) > 0.5; }
// Does this instance show this gear piece?
bool gearOn(float gear, float kit, float flags) {
  if (gear < 0.5) return true;
  if (gear < 3.5) return abs(gear - kit) < 0.5;                 // pistol / rifle / shotgun
  if (gear < 4.5) return abs(kit - 4.0) < 0.5;                  // radio (olheiro)
  if (gear < 5.5) return hasFlag(flags, ${FLAG.VEST}.0);
  if (gear < 6.5) return hasFlag(flags, ${FLAG.CAP}.0) && !hasFlag(flags, ${FLAG.CAP_BACK}.0);
  if (gear < 7.5) return hasFlag(flags, ${FLAG.CAP}.0) && hasFlag(flags, ${FLAG.CAP_BACK}.0);
  if (gear < 8.5) return hasFlag(flags, ${FLAG.PONYTAIL}.0);
  return abs(kit - 3.0) < 0.5;                                    // the placa (barricadeiro)
}
void pose(inout vec3 p, inout vec3 n) {
  float part = aPart.x;
  float state = aAnim.x;
  float ph = aAnim.y;
  float kit = aAnim.z;
  if (!gearOn(aPart.z, kit, aAnim.w)) { p = vec3(0.0, -10.0, 0.0); return; }
  float sw = sin(ph);
  float thL = 0.0, thR = 0.0, shL = 0.0, shR = 0.0, arL = 0.0, arR = 0.0, foL = 0.0, foR = 0.0;
  float lean = 0.0, drop = 0.0, body = 0.0, bob = 0.0;
  bool armed = kit > 0.5 && kit < 3.5;
  // low ready: weapon down in front
  arL = -0.35; foL = -0.95; arR = -0.3; foR = -0.85;
  if (state < 0.5) {                                   // idle
    lean = 0.02 * sin(ph * 0.5);
  } else if (state < 1.5 || state > 8.5) {             // walk / drag
    thL = -0.5 * sw; thR = 0.5 * sw; shL = 0.6 * max(0.0, -sin(ph - 0.7)); shR = 0.6 * max(0.0, sin(ph - 0.7));
    arL += 0.25 * sw; arR -= 0.2 * sw; lean = 0.06; bob = 0.01 * abs(sw);
    if (state > 8.5) { lean = 0.75; arL = -1.0; arR = -1.0; foL = -0.4; foR = -0.4; }
  } else if (state < 2.5) {                            // run
    thL = -0.85 * sw; thR = 0.85 * sw; shL = 1.1 * max(0.0, -sin(ph - 0.8)); shR = 1.1 * max(0.0, sin(ph - 0.8));
    arL = -0.2 + 0.7 * sw; arR = -0.2 - 0.7 * sw; foL = -1.3; foR = -1.3; lean = 0.25; bob = 0.022 * abs(sw);
  } else if (state < 3.5 || (state > 4.5 && state < 5.5)) { // crouch (+ aim)
    thL = -1.25 + 0.15 * sw; thR = -0.9 - 0.15 * sw; shL = 1.75; shR = 1.45; lean = 0.38; drop = 0.105;
  } else if (state > 5.5 && state < 6.5) {             // climb
    thL = -0.9 * max(0.0, sw); thR = -0.9 * max(0.0, -sw); shL = 1.2 * max(0.0, sw); shR = 1.2 * max(0.0, -sw);
    arL = -2.7 + 0.35 * sw; arR = -2.7 - 0.35 * sw; foL = -0.2; foR = -0.2;
  } else if (state > 6.5 && state < 8.5) {             // downed / dead: face down
    body = 1.5708;
    if (state < 7.5) { arL = -2.6 + 0.35 * sw; arR = -2.6 - 0.35 * sw; thL = 0.15 * sw; thR = -0.15 * sw; foL = -0.3; foR = -0.3; }
    else { arL = -0.4; arR = -2.8; foL = -0.2; foR = -0.6; thL = 0.1; thR = -0.2; shL = 0.3; }
  }
  if (armed && (abs(state - 4.0) < 0.5 || abs(state - 5.0) < 0.5)) {   // aim, with recoil
    float r = aAnim2.x;
    lean = (state > 4.5 ? 0.3 : 0.04) - 0.09 * r;
    // arms are children of the torso: take the lean back out so the gun stays level
    float keep = state > 4.5 ? 0.26 : 0.0;
    arR = -1.5 + 0.18 * r - keep; foR = -0.07; arL = -1.32 + 0.12 * r - keep; foL = -0.42;
  }
  // limbs (child first, then parent)
  if (part == ${PART.SHIN_L}.0) { p = rx(p, vec3(0.0, ${KNEE_Y}, 0.0), shL); n = rxn(n, shL); }
  if (part == ${PART.SHIN_R}.0) { p = rx(p, vec3(0.0, ${KNEE_Y}, 0.0), shR); n = rxn(n, shR); }
  if (part == ${PART.SHIN_L}.0 || part == ${PART.THIGH_L}.0) { p = rx(p, vec3(0.0, ${HIP_Y}, 0.0), thL); n = rxn(n, thL); }
  if (part == ${PART.SHIN_R}.0 || part == ${PART.THIGH_R}.0) { p = rx(p, vec3(0.0, ${HIP_Y}, 0.0), thR); n = rxn(n, thR); }
  if (part == ${PART.FORE_L}.0) { p = rx(p, vec3(0.0, ${ELBOW_Y}, 0.0), foL); n = rxn(n, foL); }
  if (part == ${PART.FORE_R}.0) { p = rx(p, vec3(0.0, ${ELBOW_Y}, 0.0), foR); n = rxn(n, foR); }
  if (part == ${PART.FORE_L}.0 || part == ${PART.ARM_L}.0) { p = rx(p, vec3(0.0, ${SHOULDER[1]}, 0.0), arL); n = rxn(n, arL); }
  if (part == ${PART.FORE_R}.0 || part == ${PART.ARM_R}.0) { p = rx(p, vec3(0.0, ${SHOULDER[1]}, 0.0), arR); n = rxn(n, arR); }
  // upper body leans at the waist
  bool upper = part == ${PART.TORSO}.0 || part == ${PART.HEAD}.0 || (part >= ${PART.ARM_L}.0);
  if (upper) { p = rx(p, vec3(0.0, ${WAIST_Y}, 0.0), lean); n = rxn(n, lean); }
  // crouch: everything above the knees comes down; bob while moving
  if (part != ${PART.SHIN_L}.0 && part != ${PART.SHIN_R}.0) p.y -= drop;
  p.y += bob;
  // lying down: rotate the whole figure forward onto the ground
  if (body > 0.0) { p = rx(p, vec3(0.0), body); n = rxn(n, body); p.y += 0.045; }
}
`;

const PAINT_GLSL = /* glsl */ `
attribute vec3 aSkin;
attribute vec3 aShirt;
attribute vec3 aShorts;
varying vec3 vPaint;
vec3 paint(float slot) {
  bool regata = mod(floor(aAnim.w / ${FLAG.REGATA}.0), 2.0) > 0.5;
  if (slot < 0.5) return aSkin;
  if (slot < 1.5) return aShirt;
  if (slot < 2.5) return aShorts;
  if (slot < 3.5) return vec3(0.03, 0.03, 0.035);         // chinelos
  if (slot < 4.5) return vec3(0.018, 0.018, 0.02);        // gunmetal
  if (slot < 5.5) return vec3(0.012, 0.009, 0.008);       // hair
  if (slot < 6.5) return vec3(0.035, 0.04, 0.03);         // colete
  if (slot < 7.5) return regata ? aSkin : aShirt;         // sleeve or bare shoulder
  if (slot < 8.5) return aShorts * 0.8 + 0.01;            // boné
  return vec3(0.06, 0.065, 0.07);                         // the placa
}
`;

/** Pose (and paint) instanced humanoids on a Lambert material; returns the matching depth material for shadows. */
export function patchHumanoid(mat: THREE.MeshLambertMaterial): THREE.MeshDepthMaterial {
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\n${POSE_GLSL}\n${PAINT_GLSL}`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
vec3 posed = position;
pose(posed, objectNormal);
vPaint = paint(aPart.y) * aAnim2.y;`)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed = posed;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPaint;')
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= vPaint;');
  };
  mat.customProgramCacheKey = () => 'vulgo-humanoid-v1';
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  depth.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\n${POSE_GLSL}`)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvec3 dn = vec3(0.0, 1.0, 0.0);\npose(transformed, dn);');
  };
  depth.customProgramCacheKey = () => 'vulgo-humanoid-depth-v1';
  return depth;
}
