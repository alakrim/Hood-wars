import type { KitId } from '../sim/types';

/**
 * What a battle event sounds like, as plain numbers. Pure (no Web Audio), so it's unit-tested; `engine.ts` plays it.
 *
 * Sound is intel (design bible §6.3): gunfire you can't see arrives muffled and wet with the hill's echo; distance
 * darkens and quiets everything. No sound celebrates a hit or a death.
 */

export type Gun = 'pistol' | 'rifle' | 'shotgun';

export interface Cue {
  kind: 'gun' | 'rojao' | 'squelch';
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

/** The silence after: how fast the fight drops out, and when the morro's own sounds come back (seconds). */
export const SILENCE = { fade: 0.3, ambienceBack: 4 } as const;

/** Distant baile, 16 steps a bar at ~130 BPM: a tamborzão-like kick/tom pattern, heard through the hill. */
export const BAILE = {
  bpm: 130,
  kick: [1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 1, 0, 1, 0, 0, 0],
  tom: [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0],
} as const;
