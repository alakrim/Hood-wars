import * as THREE from 'three';

/**
 * A procedural low-poly person: bermuda, regata or T-shirt, chinelos or sneakers, maybe a boné, maybe a colete,
 * plus every kit's signature gear, in ONE geometry. Each vertex carries `aPart` = (part, paint slot, gear id);
 * the vertex shader poses the parts from per-instance numbers, so the whole roster is a single instanced draw
 * call and the shadow pass poses them the same way.
 *
 * Local space: feet at y = 0, facing +Z, about 0.65 units tall (1 unit = 3 m, the diorama is a touch heroic).
 */

/** Body parts (hierarchy: hips → torso → head, arms; hips → legs). */
export const PART = {
  HIPS: 0, TORSO: 1, HEAD: 2,
  THIGH_L: 3, THIGH_R: 4, SHIN_L: 5, SHIN_R: 6,
  ARM_L: 7, ARM_R: 8, FORE_L: 9, FORE_R: 10,
} as const;

/** Paint slots: resolved per instance in the shader. */
export const SLOT = {
  SKIN: 0, SHIRT: 1, SHORTS: 2, SHOES: 3, METAL: 4, HAIR: 5,
  VEST: 6, SLEEVE: 7, CAP: 8, PLATE: 9, WOOD: 10, COLLAR: 11, PACK: 12,
} as const;

/** Gear ids: 0 = always there. The others show only when the instance asks for them. */
export const GEAR = { BODY: 0, PISTOL: 1, RIFLE: 2, SHOTGUN: 3, RADIO: 4, VEST: 5, CAP: 6, CAP_BACK: 7, PONYTAIL: 8, PLATE: 9 } as const;

/** Instance flags (bits in aAnim.w). */
export const FLAG = { CAP: 1, CAP_BACK: 2, REGATA: 4, PONYTAIL: 8, VEST: 16, SNEAKER: 32 } as const;

/** Animation states (aAnim.x). */
export const ANIM = { IDLE: 0, WALK: 1, RUN: 2, CROUCH: 3, AIM: 4, CROUCH_AIM: 5, CLIMB: 6, DOWNED: 7, DEAD: 8, DRAG: 9 } as const;

/** Pivots (rest pose). */
const HIP_Y = 0.3;
const KNEE_Y = 0.162;
const WAIST_Y = 0.332;
const SHOULDER = [0.098, 0.502] as const; // |x|, y
const ELBOW_Y = 0.382;

/** Face-omit bitmask for internal buried faces (keeps sculpted silhouette comfortably under 450 tris). */
const OMIT = { TOP: 1, BOT: 2, PZ: 4, NZ: 8, PX: 16, NX: 32 } as const;

/**
 * Where the muzzle ends up in the standing aim pose, in local space (x right, y up, z forward), per gun.
 * Mirrors the shader's AIM pose (lean = 0.04, arR = -1.5, foR = -0.07); tracers start here.
 */
export const MUZZLE: Record<'pistol' | 'rifle' | 'shotgun', [number, number, number]> = {
  pistol: [0.098, 0.501, 0.363],
  rifle: [0.098, 0.495, 0.533],
  shotgun: [0.098, 0.497, 0.485],
};

/** Crouched aim: the shoulders come down with the crouch and forward with the lean (the arms stay level). */
export const CROUCH_AIM_OFFSET: [number, number] = [-0.11, 0.05]; // Δy, Δz

export function humanoidGeometry(): THREE.BufferGeometry {
  const pos: number[] = [];
  const nor: number[] = [];
  const part: number[] = [];

  type Vec3 = [number, number, number];

  const tri = (a: Vec3, b: Vec3, c: Vec3, p: number, slot: number, gear: number) => {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len; ny /= len; nz /= len;
    pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    nor.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
    part.push(p, slot, gear, p, slot, gear, p, slot, gear);
  };

  /** Outward-wound quad (a → b → c → d counterclockwise when viewed from outside). */
  const quad = (a: Vec3, b: Vec3, c: Vec3, d: Vec3, p: number, slot: number, gear = 0) => {
    tri(a, b, c, p, slot, gear);
    tri(a, c, d, p, slot, gear);
  };

  /**
   * Sculpted tapered prism between bottom rect `(bx, by, bz, bdx, bdz)` and top rect `(tx, ty, tz, tdx, tdz)`.
   * Optional `tiltBackY` lowers the top `-Z` edge (great for sloped hair fade, brim, jaw, chest).
   */
  const prism = (
    bx: number, by: number, bz: number, bdx: number, bdz: number,
    tx: number, ty: number, tz: number, tdx: number, tdz: number,
    p: number, slot: number, gear = 0, omit = 0, backBotDy = 0,
  ) => {
    const bhx = bdx * 0.5, bhz = bdz * 0.5;
    const thx = tdx * 0.5, thz = tdz * 0.5;
    // Bottom vertices: 0 = (-x,-z), 1 = (+x,-z), 2 = (+x,+z), 3 = (-x,+z)
    const b0: Vec3 = [bx - bhx, by + backBotDy, bz - bhz];
    const b1: Vec3 = [bx + bhx, by + backBotDy, bz - bhz];
    const b2: Vec3 = [bx + bhx, by, bz + bhz];
    const b3: Vec3 = [bx - bhx, by, bz + bhz];
    // Top vertices
    const t0: Vec3 = [tx - thx, ty, tz - thz];
    const t1: Vec3 = [tx + thx, ty, tz - thz];
    const t2: Vec3 = [tx + thx, ty, tz + thz];
    const t3: Vec3 = [tx - thx, ty, tz + thz];

    if (!(omit & OMIT.TOP)) quad(t3, t2, t1, t0, p, slot, gear);
    if (!(omit & OMIT.BOT)) quad(b0, b1, b2, b3, p, slot, gear);
    if (!(omit & OMIT.PZ)) quad(b3, b2, t2, t3, p, slot, gear);
    if (!(omit & OMIT.NZ)) quad(b1, b0, t0, t1, p, slot, gear);
    if (!(omit & OMIT.PX)) quad(b2, b1, t1, t2, p, slot, gear);
    if (!(omit & OMIT.NX)) quad(b0, b3, t3, t0, p, slot, gear);
  };

  /** Axis-aligned box shorthand with optional face omission. */
  const box = (
    cx: number, cy: number, cz: number, sx: number, sy: number, sz: number,
    p: number, slot: number, gear = 0, omit = 0,
  ) => prism(cx, cy - sy * 0.5, cz, sx, sz, cx, cy + sy * 0.5, cz, sx, sz, p, slot, gear, omit);

  /** 4-face tapered needle/spire (4 tris, ideal for whip radio antenna). */
  const spire = (
    cx: number, by: number, cz: number, bw: number, ty: number,
    p: number, slot: number, gear: number,
  ) => {
    const h = bw * 0.5;
    const b0: Vec3 = [cx - h, by, cz - h];
    const b1: Vec3 = [cx + h, by, cz - h];
    const b2: Vec3 = [cx + h, by, cz + h];
    const b3: Vec3 = [cx - h, by, cz + h];
    const tip: Vec3 = [cx, ty, cz];
    tri(b3, b2, tip, p, slot, gear);
    tri(b2, b1, tip, p, slot, gear);
    tri(b1, b0, tip, p, slot, gear);
    tri(b0, b3, tip, p, slot, gear);
  };

  // ---- Limbs (symmetrical L/R): tapered feet, sculpted calves, bermuda legs, rounded shoulders, forearms, hands
  for (const s of [-1, 1]) {
    const L = s < 0;
    const x = 0.044 * s;
    const shin = L ? PART.SHIN_L : PART.SHIN_R;
    const thigh = L ? PART.THIGH_L : PART.THIGH_R;
    const arm = L ? PART.ARM_L : PART.ARM_R;
    const fore = L ? PART.FORE_L : PART.FORE_R;

    // Sneaker / chinelo foot wedge (wider flat sole tapering cleanly up toward instep/ankle)
    prism(x, 0.0, 0.017, 0.044, 0.084, x, 0.022, 0.008, 0.036, 0.062, shin, SLOT.SHOES, 0, OMIT.BOT);
    // Tapered shin & calf (narrow ankle widening gently to knee with slight rear calf contour)
    prism(x, 0.019, -0.001, 0.032, 0.034, x, 0.168, -0.003, 0.045, 0.050, shin, SLOT.SKIN, 0, OMIT.BOT);
    // Bermuda leg (relaxed hem widening subtly up to hip)
    prism(x, 0.156, 0.0, 0.056, 0.064, x * 0.96, 0.304, 0.0, 0.064, 0.072, thigh, SLOT.SHORTS, 0, OMIT.TOP);

    // Upper arm / deltoid shoulder sleeve (tapers into torso shoulder line)
    const ax = SHOULDER[0] * s;
    prism(ax, 0.378, 0.0, 0.037, 0.041, ax - 0.007 * s, 0.514, 0.0, 0.050, 0.054, arm, SLOT.SLEEVE, 0, OMIT.BOT);
    // Tapered forearm (elbow → narrow wrist)
    prism(ax, 0.274, 0.002, 0.028, 0.030, ax, 0.386, 0.0, 0.037, 0.040, fore, SLOT.SKIN, 0, OMIT.TOP | OMIT.BOT);
    // Compact sculpted fist
    prism(ax, 0.244, 0.006, 0.026, 0.028, ax, 0.276, 0.003, 0.031, 0.033, fore, SLOT.SKIN, 0, OMIT.TOP);
  }

  // ---- Center body: hips, tapered waist, broad chest/shoulders, collar rim, neck, jaw, cranium, angled hair fade
  prism(0, 0.288, 0, 0.140, 0.074, 0, 0.336, 0, 0.128, 0.068, PART.HIPS, SLOT.SHORTS, 0, OMIT.TOP);
  prism(0, 0.330, 0, 0.126, 0.068, 0, 0.416, 0.002, 0.148, 0.080, PART.TORSO, SLOT.SHIRT, 0, OMIT.TOP | OMIT.BOT);
  prism(0, 0.416, 0.002, 0.148, 0.080, 0, 0.516, 0.001, 0.168, 0.086, PART.TORSO, SLOT.SHIRT, 0, OMIT.BOT);
  // Subtle crew-neck / regata collar rim
  prism(0, 0.508, 0.001, 0.068, 0.062, 0, 0.525, 0.001, 0.052, 0.050, PART.TORSO, SLOT.COLLAR, 0, OMIT.TOP | OMIT.BOT);
  // Neck column
  prism(0, 0.518, 0.0, 0.042, 0.042, 0, 0.550, 0.001, 0.040, 0.040, PART.HEAD, SLOT.SKIN, 0, OMIT.TOP | OMIT.BOT);
  // Lower head / tapered chin & jaw
  prism(0, 0.544, 0.009, 0.056, 0.064, 0, 0.585, 0.005, 0.082, 0.088, PART.HEAD, SLOT.SKIN, 0, OMIT.TOP);
  // Upper head / cranium
  prism(0, 0.585, 0.005, 0.082, 0.088, 0, 0.630, 0.0, 0.074, 0.082, PART.HEAD, SLOT.SKIN, 0, OMIT.TOP | OMIT.BOT);
  // Close-cropped hair crown with angled rear fade (max BODY y = 0.646, strictly within (0.6, 0.7))
  prism(0, 0.618, -0.004, 0.086, 0.092, 0, 0.646, -0.005, 0.073, 0.078, PART.HEAD, SLOT.HAIR, 0, OMIT.BOT, -0.032);

  // ---- Toggleable clothing & headgear
  // Heavy tactical plate carrier (colete) with contoured shoulder straps & front mag pouch rig
  prism(0, 0.362, 0.001, 0.152, 0.094, 0, 0.490, 0.001, 0.160, 0.100, PART.TORSO, SLOT.VEST, GEAR.VEST);
  for (const s of [-1, 1]) {
    const sx = 0.054 * s;
    const hw = 0.015;
    // Shoulder strap ribbon (top + front + back = 6 tris per side)
    quad([sx - hw, 0.520, 0.046], [sx + hw, 0.520, 0.046], [sx + hw, 0.520, -0.046], [sx - hw, 0.520, -0.046], PART.TORSO, SLOT.PACK, GEAR.VEST);
    quad([sx - hw, 0.486, 0.052], [sx + hw, 0.486, 0.052], [sx + hw, 0.520, 0.046], [sx - hw, 0.520, 0.046], PART.TORSO, SLOT.PACK, GEAR.VEST);
    quad([sx + hw, 0.486, -0.050], [sx - hw, 0.486, -0.050], [sx - hw, 0.520, -0.046], [sx + hw, 0.520, -0.046], PART.TORSO, SLOT.PACK, GEAR.VEST);
  }
  box(0, 0.398, 0.057, 0.118, 0.048, 0.018, PART.TORSO, SLOT.PACK, GEAR.VEST, OMIT.NZ);

  // Boné forward (curved tapered crown + slim angled visor brim)
  prism(0, 0.624, 0.0, 0.091, 0.096, 0, 0.658, -0.002, 0.072, 0.078, PART.HEAD, SLOT.CAP, GEAR.CAP, OMIT.BOT);
  prism(0, 0.625, 0.070, 0.084, 0.054, 0, 0.635, 0.068, 0.076, 0.048, PART.HEAD, SLOT.CAP, GEAR.CAP, OMIT.NZ);
  // Boné backward (street style — signature on Gato & ~30% of cap wearers)
  prism(0, 0.624, 0.0, 0.091, 0.096, 0, 0.658, 0.002, 0.072, 0.078, PART.HEAD, SLOT.CAP, GEAR.CAP_BACK, OMIT.BOT);
  prism(0, 0.625, -0.070, 0.084, 0.054, 0, 0.635, -0.068, 0.076, 0.048, PART.HEAD, SLOT.CAP, GEAR.CAP_BACK, OMIT.PZ);
  // Tapered ponytail (Mira)
  prism(0, 0.542, -0.064, 0.022, 0.022, 0, 0.616, -0.052, 0.036, 0.032, PART.HEAD, SLOT.HAIR, GEAR.PONYTAIL, OMIT.PZ);

  // ---- Held kit weapons & signature gear
  // In the right forearm's rest frame (pointing down −Y): −Y = forward (muzzle), +Z = UP (sights), −Z = DOWN (magazine).
  const gx = SHOULDER[0];

  // 1. Cria: compact alley SMG/pistol + crossbody waist bag (pochete)
  prism(gx, 0.146, 0.022, 0.017, 0.024, gx, 0.292, 0.024, 0.024, 0.032, PART.FORE_R, SLOT.METAL, GEAR.PISTOL);
  prism(gx, 0.208, -0.014, 0.015, 0.044, gx, 0.238, -0.008, 0.016, 0.046, PART.FORE_R, SLOT.METAL, GEAR.PISTOL, OMIT.PZ);
  box(-0.018, 0.372, 0.054, 0.098, 0.048, 0.032, PART.TORSO, SLOT.PACK, GEAR.PISTOL, OMIT.NZ);
  // Crossbody pochete strap across chest & back (2 thin oriented quads = 4 tris)
  quad([-0.064, 0.392, 0.044], [-0.044, 0.384, 0.044], [0.068, 0.514, 0.044], [0.048, 0.516, 0.044], PART.TORSO, SLOT.PACK, GEAR.PISTOL);
  quad([0.048, 0.516, -0.044], [0.068, 0.514, -0.044], [-0.044, 0.384, -0.042], [-0.064, 0.392, -0.042], PART.TORSO, SLOT.PACK, GEAR.PISTOL);

  // 2. Contenção: long 7.62 rifle (bakelite stock + dark receiver + vented bakelite handguard + barrel + curved mag down)
  prism(gx, 0.286, 0.018, 0.021, 0.028, gx, 0.382, 0.006, 0.019, 0.040, PART.FORE_R, SLOT.WOOD, GEAR.RIFLE, OMIT.BOT);
  box(gx, 0.220, 0.022, 0.025, 0.132, 0.036, PART.FORE_R, SLOT.METAL, GEAR.RIFLE);
  prism(gx, 0.068, 0.022, 0.021, 0.028, gx, 0.154, 0.022, 0.025, 0.032, PART.FORE_R, SLOT.WOOD, GEAR.RIFLE, OMIT.TOP | OMIT.BOT);
  prism(gx, -0.024, 0.023, 0.013, 0.014, gx, 0.068, 0.023, 0.016, 0.016, PART.FORE_R, SLOT.METAL, GEAR.RIFLE, OMIT.TOP);
  // Distinct forward-raked 7.62 magazine extending downward (−Z in rest pose → −Y when aiming)
  prism(gx, 0.166, -0.024, 0.017, 0.060, gx, 0.204, -0.018, 0.019, 0.054, PART.FORE_R, SLOT.METAL, GEAR.RIFLE, OMIT.PZ);

  // 3. Barricadeiro: heavy pump shotgun + beveled ballistic placa with viewport slit
  prism(gx, 0.172, 0.022, 0.027, 0.034, gx, 0.358, 0.009, 0.022, 0.038, PART.FORE_R, SLOT.METAL, GEAR.SHOTGUN);
  prism(gx, 0.024, 0.023, 0.020, 0.024, gx, 0.172, 0.022, 0.023, 0.026, PART.FORE_R, SLOT.METAL, GEAR.SHOTGUN, OMIT.TOP);
  box(gx, 0.118, 0.010, 0.031, 0.072, 0.022, PART.FORE_R, SLOT.WOOD, GEAR.SHOTGUN, OMIT.TOP | OMIT.BOT);
  // Ballistic placa carried forward of the torso (slightly tapered crown + dark viewing slit)
  prism(0.0, 0.282, 0.082, 0.214, 0.020, 0.0, 0.546, 0.082, 0.186, 0.018, PART.TORSO, SLOT.PLATE, GEAR.PLATE);
  quad([-0.058, 0.478, 0.094], [0.058, 0.478, 0.094], [0.054, 0.502, 0.094], [-0.054, 0.502, 0.094], PART.TORSO, SLOT.METAL, GEAR.PLATE);

  // 4. Olheiro: handheld radio + tall whip antenna at ear + chest binoculars on neck sling
  box(0.056, 0.590, 0.010, 0.020, 0.054, 0.026, PART.HEAD, SLOT.METAL, GEAR.RADIO, OMIT.NX);
  spire(0.058, 0.617, 0.008, 0.008, 0.715, PART.HEAD, SLOT.METAL, GEAR.RADIO);
  prism(0.0, 0.422, 0.060, 0.068, 0.030, 0.0, 0.456, 0.056, 0.058, 0.026, PART.TORSO, SLOT.METAL, GEAR.RADIO, OMIT.NZ);
  // Binocular neck sling straps
  quad([-0.028, 0.454, 0.048], [-0.018, 0.454, 0.048], [-0.020, 0.518, 0.034], [-0.030, 0.518, 0.034], PART.TORSO, SLOT.PACK, GEAR.RADIO);
  quad([0.018, 0.454, 0.048], [0.028, 0.454, 0.048], [0.030, 0.518, 0.034], [0.020, 0.518, 0.034], PART.TORSO, SLOT.PACK, GEAR.RADIO);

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
vec3 rz(vec3 p, vec3 piv, float a) {
  float c = cos(a), s = sin(a);
  p -= piv;
  return vec3(p.x * c - p.y * s, p.x * s + p.y * c, p.z) + piv;
}
vec3 rzn(vec3 n, float a) {
  float c = cos(a), s = sin(a);
  return vec3(n.x * c - n.y * s, n.x * s + n.y * c, n.z);
}
bool hasFlag(float flags, float bit) { return mod(floor(flags / bit), 2.0) > 0.5; }
// Does this instance show this gear piece?
bool gearOn(float gear, float kit, float flags) {
  if (gear < 0.5) return true;
  if (gear < 3.5) return abs(gear - kit) < 0.5;                 // pistol / rifle / shotgun
  if (gear < 4.5) return abs(kit - 4.0) < 0.5;                  // radio + binos (olheiro)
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
  float arLz = 0.0, arRz = 0.0;
  float lean = 0.0, drop = 0.0, body = 0.0, bob = 0.0;
  bool armed = kit > 0.5 && kit < 3.5;
  bool longGun = kit > 1.5 && kit < 3.5;
  bool spotter = abs(kit - 4.0) < 0.5;
  // low ready: weapon canted down across the front, relaxed natural stance
  arL = -0.35; foL = -0.95; arR = -0.28; foR = -0.82;
  if (longGun) arLz = 0.22;
  if (state < 0.5) {                                   // idle
    lean = 0.02 * sin(ph * 0.5);
    if (spotter) { arR = -0.95; foR = -2.2; arRz = -0.16; arL = -0.18; foL = -0.5; }
  } else if (state < 1.5 || state > 8.5) {             // walk / drag
    thL = -0.5 * sw; thR = 0.5 * sw; shL = 0.6 * max(0.0, -sin(ph - 0.7)); shR = 0.6 * max(0.0, sin(ph - 0.7));
    arL += 0.24 * sw; arR -= 0.18 * sw; lean = 0.06; bob = 0.01 * abs(sw);
    if (state > 8.5) { lean = 0.75; arL = -1.0; arR = -1.0; foL = -0.4; foR = -0.4; arLz = 0.0; }
  } else if (state < 2.5) {                            // run
    thL = -0.85 * sw; thR = 0.85 * sw; shL = 1.1 * max(0.0, -sin(ph - 0.8)); shR = 1.1 * max(0.0, sin(ph - 0.8));
    arL = -0.2 + 0.68 * sw; arR = -0.2 - 0.68 * sw; foL = -1.28; foR = -1.28; arLz = 0.0; lean = 0.25; bob = 0.022 * abs(sw);
  } else if (state < 3.5 || (state > 4.5 && state < 5.5)) { // crouch (+ aim)
    thL = -1.25 + 0.15 * sw; thR = -0.9 - 0.15 * sw; shL = 1.75; shR = 1.45; lean = 0.38; drop = 0.105;
    if (spotter) { arR = -1.05; foR = -2.2; arRz = -0.16; arL = -0.4; foL = -0.7; }
  } else if (state > 5.5 && state < 6.5) {             // climb
    thL = -0.9 * max(0.0, sw); thR = -0.9 * max(0.0, -sw); shL = 1.2 * max(0.0, sw); shR = 1.2 * max(0.0, -sw);
    arL = -2.7 + 0.35 * sw; arR = -2.7 - 0.35 * sw; foL = -0.2; foR = -0.2; arLz = 0.0;
  } else if (state > 6.5 && state < 8.5) {             // downed / dead: face down
    body = 1.5708; arLz = 0.0;
    if (state < 7.5) { arL = -2.6 + 0.35 * sw; arR = -2.6 - 0.35 * sw; thL = 0.15 * sw; thR = -0.15 * sw; foL = -0.3; foR = -0.3; }
    else { arL = -0.4; arR = -2.8; foL = -0.2; foR = -0.6; thL = 0.1; thR = -0.2; shL = 0.3; }
  }
  if (armed && (abs(state - 4.0) < 0.5 || abs(state - 5.0) < 0.5)) {   // aim, with recoil & inward support arm
    float r = aAnim2.x;
    lean = (state > 4.5 ? 0.3 : 0.04) - 0.09 * r;
    // arms are children of the torso: take the lean back out so the gun stays level
    float keep = state > 4.5 ? 0.26 : 0.0;
    arR = -1.5 + 0.18 * r - keep; foR = -0.07;
    arL = (longGun ? -1.36 : -1.28) + 0.12 * r - keep;
    foL = longGun ? -0.30 : -0.44;
    arLz = longGun ? 0.42 : 0.26;
  }
  // limbs (child first, then parent)
  if (part == ${PART.SHIN_L}.0) { p = rx(p, vec3(0.0, ${KNEE_Y}, 0.0), shL); n = rxn(n, shL); }
  if (part == ${PART.SHIN_R}.0) { p = rx(p, vec3(0.0, ${KNEE_Y}, 0.0), shR); n = rxn(n, shR); }
  if (part == ${PART.SHIN_L}.0 || part == ${PART.THIGH_L}.0) { p = rx(p, vec3(0.0, ${HIP_Y}, 0.0), thL); n = rxn(n, thL); }
  if (part == ${PART.SHIN_R}.0 || part == ${PART.THIGH_R}.0) { p = rx(p, vec3(0.0, ${HIP_Y}, 0.0), thR); n = rxn(n, thR); }
  if (part == ${PART.FORE_L}.0) { p = rx(p, vec3(0.0, ${ELBOW_Y}, 0.0), foL); n = rxn(n, foL); }
  if (part == ${PART.FORE_R}.0) { p = rx(p, vec3(0.0, ${ELBOW_Y}, 0.0), foR); n = rxn(n, foR); }
  if (part == ${PART.FORE_L}.0 || part == ${PART.ARM_L}.0) {
    if (arLz != 0.0) { p = rz(p, vec3(-${SHOULDER[0]}, ${SHOULDER[1]}, 0.0), arLz); n = rzn(n, arLz); }
    p = rx(p, vec3(0.0, ${SHOULDER[1]}, 0.0), arL); n = rxn(n, arL);
  }
  if (part == ${PART.FORE_R}.0 || part == ${PART.ARM_R}.0) {
    if (arRz != 0.0) { p = rz(p, vec3(${SHOULDER[0]}, ${SHOULDER[1]}, 0.0), arRz); n = rzn(n, arRz); }
    p = rx(p, vec3(0.0, ${SHOULDER[1]}, 0.0), arR); n = rxn(n, arR);
  }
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
vec3 paint(float slot, float yRest) {
  bool regata = hasFlag(aAnim.w, ${FLAG.REGATA}.0);
  bool sneaker = hasFlag(aAnim.w, ${FLAG.SNEAKER}.0);
  float ao = 0.84 + 0.16 * clamp(yRest / 0.64, 0.0, 1.0);
  vec3 c;
  if (slot < 0.5) c = aSkin;
  else if (slot < 1.5) c = aShirt;
  else if (slot < 2.5) c = aShorts;
  else if (slot < 3.5) c = sneaker ? vec3(0.16, 0.16, 0.175) : vec3(0.032, 0.032, 0.038); // sneaker vs chinelo
  else if (slot < 4.5) c = vec3(0.025, 0.028, 0.034);     // blued gunmetal / dark radio
  else if (slot < 5.5) c = vec3(0.014, 0.010, 0.008);     // hair
  else if (slot < 6.5) c = vec3(0.038, 0.044, 0.035);     // colete / plate carrier
  else if (slot < 7.5) c = regata ? aSkin : aShirt;       // sleeve or bare shoulder
  else if (slot < 8.5) c = aShorts * 0.72 + vec3(0.016);  // boné
  else if (slot < 9.5) c = vec3(0.078, 0.085, 0.095);     // ballistic placa
  else if (slot < 10.5) c = vec3(0.098, 0.048, 0.024);    // bakelite / laminate wood furniture
  else if (slot < 11.5) c = aShirt * 0.68;                // neck collar trim
  else c = vec3(0.022, 0.024, 0.028);                     // straps, pouches, pochete
  return c * ao;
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
vPaint = paint(aPart.y, position.y) * aAnim2.y;`)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed = posed;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPaint;')
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= vPaint;');
  };
  mat.customProgramCacheKey = () => 'vulgo-humanoid-v2';
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  depth.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\n${POSE_GLSL}`)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvec3 dn = vec3(0.0, 1.0, 0.0);\npose(transformed, dn);');
  };
  depth.customProgramCacheKey = () => 'vulgo-humanoid-depth-v2';
  return depth;
}
