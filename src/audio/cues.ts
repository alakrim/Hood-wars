import type { KitId, TimeOfDay } from '../sim/types';

/**
 * What a battle event sounds like, as plain numbers. Pure (no Web Audio), so it's unit-tested; `engine.ts` plays it.
 *
 * Sound is intel (design bible §6.3): gunfire you can't see arrives muffled and wet with the hill's echo; distance
 * darkens and quiets everything. No sound celebrates a hit or a death.
 */

export type Gun = 'pistol' | 'rifle' | 'shotgun';

export interface Cue {
  kind: 'gun' | 'rojao' | 'squelch' | 'bark';
  gun?: Gun;
  /** 0..1 before the master volume. */
  gain: number;
  /** −1 (left) .. 1 (right). */
  pan: number;
  /** Low-pass cutoff in Hz: distance and walls take the top off. */
  lowpass: number;
  /** 0..1 send to the hillside reverb. */
  wet: number;
}

/** The Cria carries a pistol, the Contenção a fuzil, the Barricadeiro a doze behind the placa. */
export function gunFor(kit: KitId): Gun {
  return kit === 'contencao' ? 'rifle' : kit === 'barricadeiro' ? 'shotgun' : 'pistol';
}

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** How a sound `dist` world units from the listener, at screen position `pan`, reaches you. */
function travel(base: number, dist: number, pan: number, seen: boolean): Omit<Cue, 'kind'> {
  const d = Math.max(0, dist);
  let lowpass = clamp(16000 / (1 + d / 5), 700, 16000);
  let wet = clamp(0.12 + d / 40, 0.12, 0.7);
  let gain = base / (1 + d / 14);
  if (!seen) {
    // Behind walls and round corners: muffled, more echo than crack.
    lowpass = Math.min(lowpass, 1300);
    wet = clamp(wet + 0.25, 0, 0.85);
    gain *= 0.8;
  }
  return { gain: clamp(gain, 0, 1), pan: clamp(pan, -1, 1) * 0.85, lowpass, wet };
}

export interface ShotView {
  kit: KitId;
  /** A Momento shot (Tiro Certeiro): a touch louder, never a fanfare. */
  momento: boolean;
  dist: number;
  pan: number;
  /** Can the listener's side see the shooter? */
  seen: boolean;
}

const GUN_GAIN: Record<Gun, number> = { pistol: 0.55, rifle: 0.8, shotgun: 0.9 };

export function shotCue(v: ShotView): Cue {
  const gun = gunFor(v.kit);
  return { kind: 'gun', gun, ...travel(GUN_GAIN[gun] * (v.momento ? 1.15 : 1), v.dist, v.pan, v.seen) };
}

/** A rojão goes up wherever it was called from; everyone hears it (that's the point of a rojão). */
export function rojaoCue(dist: number, pan: number): Cue {
  return { kind: 'rojao', ...travel(0.7, dist, pan, true), wet: 0.6 };
}

/** The radio keying up before a line. */
export function squelchCue(): Cue {
  return { kind: 'squelch', gain: 0.22, pan: 0, lowpass: 3500, wet: 0 };
}

/**
 * C6 · Caramelo, somewhere down the beco: two short, muffled barks. Always heard through walls (it's the dog that
 * saw something you didn't), so it's dark and wet, and quieter than any gun.
 */
export const BARK = { at: [0, 0.21] as const, from: 520, to: 300, dur: 0.12, band: 900, peak: 0.24 } as const;

export function barkCue(dist: number, pan: number): Cue {
  const t = travel(BARK.peak, dist, pan, false);
  return { kind: 'bark', ...t, lowpass: Math.min(t.lowpass, 1000), wet: Math.max(t.wet, 0.5) };
}

/** The silence after: how fast the fight drops out, and when the morro's own sounds come back (seconds). */
export const SILENCE = { fade: 0.3, ambienceBack: 4 } as const;

/** Distant baile, 16 steps a bar at ~130 BPM: a tamborzão-like kick/tom pattern, heard through the hill. */
export const BAILE = {
  bpm: 130,
  kick: [1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 1, 0, 1, 0, 0, 0],
  tom: [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0],
} as const;

// ------------------------------------------------------------------ C5 · the morro between fights

export type SceneKind = 'menu' | 'morro' | 'battle';

/** What the screen is showing, as far as the ambience cares. */
export interface MoodView {
  scene: SceneKind;
  tod: TimeOfDay;
  /** A Quadra Baile is on somewhere on the morro. */
  baile?: boolean;
  /** An Operação came up this turn. */
  operacao?: boolean;
  atencao?: number;
}

/** Levels for the ambience bus's layers (gains before the master volume). */
export interface MoodMix {
  /** The city's low rumble, and its low-pass (Hz): warmer and a touch more open by day. */
  rumble: number;
  rumbleLp: number;
  /** Distant city murmur (band-passed noise): the asfalto awake. Day only. */
  murmur: number;
  /** Chance a cricket chirps in each off-beat slot (0 = silent). */
  crickets: number;
  /** The baile through the hill; 1 = the A8 battle level. */
  baile: number;
  /** A helicopter's rotor chop, far off. Kept very low: you notice it when it stops. */
  heli: number;
}

/** A8's night mix: battles at night sound exactly as they did before C5. */
export const NIGHT_MIX: MoodMix = { rumble: 0.05, rumbleLp: 160, murmur: 0, crickets: 0.35, baile: 1, heli: 0 };
const DAY_MIX: MoodMix = { rumble: 0.045, rumbleLp: 240, murmur: 0.016, crickets: 0, baile: 0.45, heli: 0 };

export function moodMix(m: MoodView): MoodMix {
  const night = m.tod === 'noite' || m.tod === 'madrugada';
  const mix: MoodMix = { ...(night ? NIGHT_MIX : DAY_MIX) };
  if (m.tod === 'madrugada') mix.baile *= 0.8;
  if (m.scene === 'battle') return mix;
  const heat = m.atencao ?? 0;
  if (m.scene === 'morro' && m.baile) mix.baile *= 1.7;
  if (m.scene === 'menu') mix.baile *= 0.7;
  if (m.scene === 'morro' && (m.operacao || (night && heat >= 45))) {
    mix.heli = m.operacao ? 0.05 : 0.028;
    if (!night) mix.heli *= 0.6;
  }
  if (m.operacao) {
    // The Operação owns the night: the baile stops, the crickets thin out.
    mix.baile *= 0.25;
    mix.crickets *= 0.5;
  }
  return mix;
}

/** The far-off siren when an Operação lands: one faint, slow two-tone sweep, low-passed by the distance. */
export const SIREN = { lo: 640, hi: 860, rate: 0.22, dur: 5, peak: 0.012, lowpass: 1100 } as const;
/** Rotor chop: amplitude-modulated band-passed noise. */
export const HELI = { chopHz: 13.5, band: 110, q: 0.8, lowpass: 600, pan: 0.3 } as const;

export type UiKind = 'tap' | 'order' | 'cancel' | 'turnClose' | 'dive' | 'buy' | 'retire' | 'radio';

/**
 * Tactile UI foley, as numbers. Filtered noise and low thumps only: no arcade beeps (no tone above 160 Hz).
 * - `noise`: a band of noise sweeping `from` → `to` Hz.
 * - `thump`: a sine dropping `from` → `to` Hz.
 * - `clicks`: short high-passed transients at `at` seconds (a radio key, a bolt racking).
 */
export interface UiCue {
  gain: number;
  dur: number;
  noise?: { type: 'bandpass' | 'lowpass' | 'highpass'; from: number; to: number; q: number; attack: number; decay: number; level: number };
  thump?: { from: number; to: number; decay: number; level: number };
  clicks?: { at: readonly number[]; hp: number; decay: number; level: number };
}

export const UI_CUES: Record<UiKind, UiCue> = {
  // A dry, muted detent: a finger on a laminated map.
  tap: { gain: 0.14, dur: 0.07, noise: { type: 'bandpass', from: 900, to: 700, q: 2, attack: 0.002, decay: 0.03, level: 0.5 }, thump: { from: 110, to: 70, decay: 0.04, level: 0.4 } },
  // A low radio click and a stamp: the order goes in.
  order: { gain: 0.18, dur: 0.14, clicks: { at: [0, 0.055], hp: 1800, decay: 0.018, level: 0.45 }, thump: { from: 90, to: 50, decay: 0.08, level: 0.6 } },
  // A soft brush downward: never mind.
  cancel: { gain: 0.12, dur: 0.17, noise: { type: 'lowpass', from: 2400, to: 600, q: 0.7, attack: 0.012, decay: 0.14, level: 0.5 } },
  // A heavy, muted squelch and a bass thud: the turn is closed, nobody takes it back.
  turnClose: { gain: 0.3, dur: 0.5, noise: { type: 'bandpass', from: 1900, to: 1700, q: 1.8, attack: 0.004, decay: 0.12, level: 0.55 }, thump: { from: 70, to: 36, decay: 0.45, level: 0.9 } },
  // Wind rushing past on the way down into the block (the camera dive is 0.85 s).
  dive: { gain: 0.22, dur: 0.72, noise: { type: 'bandpass', from: 300, to: 1800, q: 0.9, attack: 0.35, decay: 0.35, level: 0.6 } },
  // The bolt racked on a gun that's yours now.
  buy: { gain: 0.24, dur: 0.24, clicks: { at: [0, 0.09, 0.16], hp: 2600, decay: 0.02, level: 0.7 }, thump: { from: 140, to: 90, decay: 0.05, level: 0.35 } },
  // Someone walks away from the life: one low tone, fading into the morro.
  // C6 · The morro radio keying in: a thin squelch and a click, under everything.
  radio: { gain: 0.07, dur: 0.14, noise: { type: 'bandpass', from: 2300, to: 1700, q: 2.4, attack: 0.003, decay: 0.09, level: 0.5 }, clicks: { at: [0], hp: 2400, decay: 0.012, level: 0.35 } },
  retire: { gain: 0.12, dur: 1.7, thump: { from: 98, to: 92, decay: 1.6, level: 0.5 }, noise: { type: 'lowpass', from: 400, to: 300, q: 0.7, attack: 0.3, decay: 1.2, level: 0.15 } },
};
