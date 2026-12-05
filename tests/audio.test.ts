import { describe, expect, it } from 'vitest';
import { BAILE, BARK, barkCue, gunFor, HELI, moodMix, NIGHT_MIX, rojaoCue, shotCue, SILENCE, SIREN, squelchCue, UI_CUES, type MoodMix, type UiKind } from '../src/audio/cues';
import { AudioEngine } from '../src/audio/engine';
import { readFileSync } from 'node:fs';

describe('audio cues (pure)', () => {
  it('C6 · Caramelo barks from behind the walls: muffled, wet, quieter than any gun at the same spot', () => {
    const b = barkCue(6, 0.4);
    const gun = shotCue({ kit: 'cria', momento: false, dist: 6, pan: 0.4, seen: false });
    expect(b.kind).toBe('bark');
    expect(b.lowpass).toBeLessThanOrEqual(1000);
    expect(b.wet).toBeGreaterThanOrEqual(0.5);
    expect(b.gain).toBeLessThan(gun.gain);
    expect(barkCue(20, 0).gain).toBeLessThan(b.gain);
    expect(BARK.at).toHaveLength(2);
  });

  it('maps kits to guns', () => {
    expect(gunFor('contencao')).toBe('rifle');
    expect(gunFor('barricadeiro')).toBe('shotgun');
    expect(gunFor('cria')).toBe('pistol');
  });

  it('distance makes a shot quieter, darker and wetter', () => {
    const near = shotCue({ kit: 'contencao', momento: false, dist: 2, pan: 0, seen: true });
    const far = shotCue({ kit: 'contencao', momento: false, dist: 25, pan: 0, seen: true });
    expect(far.gain).toBeLessThan(near.gain);
    expect(far.lowpass).toBeLessThan(near.lowpass);
    expect(far.wet).toBeGreaterThan(near.wet);
  });

  it('unseen gunfire arrives muffled and echoey (sound is intel)', () => {
    const seen = shotCue({ kit: 'cria', momento: false, dist: 8, pan: 0.2, seen: true });
    const unseen = shotCue({ kit: 'cria', momento: false, dist: 8, pan: 0.2, seen: false });
    expect(unseen.lowpass).toBeLessThanOrEqual(1300);
    expect(unseen.lowpass).toBeLessThan(seen.lowpass);
    expect(unseen.wet).toBeGreaterThan(seen.wet);
  });

  it('keeps every number in range', () => {
    for (const dist of [-3, 0, 1, 10, 100, 1e6]) {
      for (const pan of [-9, -1, 0, 0.5, 9]) {
        for (const c of [shotCue({ kit: 'barricadeiro', momento: true, dist, pan, seen: dist < 10 }), rojaoCue(dist, pan), squelchCue()]) {
          expect(c.gain).toBeGreaterThanOrEqual(0);
          expect(c.gain).toBeLessThanOrEqual(1);
          expect(Math.abs(c.pan)).toBeLessThanOrEqual(1);
          expect(c.lowpass).toBeGreaterThanOrEqual(700);
          expect(c.wet).toBeGreaterThanOrEqual(0);
          expect(c.wet).toBeLessThanOrEqual(1);
        }
      }
    }
  });

  it('the silence after is quick to fall and slow to lift', () => {
    expect(SILENCE.fade).toBeLessThanOrEqual(0.3);
    expect(SILENCE.ambienceBack).toBeGreaterThanOrEqual(3);
    expect(BAILE.kick).toHaveLength(16);
    expect(BAILE.tom).toHaveLength(16);
  });

  it('ships no audio files: everything is synthesized', () => {
    const engine = readFileSync('src/audio/engine.ts', 'utf8');
    expect(engine).not.toMatch(/\.(mp3|ogg|wav|m4a|aac|flac)['"]/);
    expect(engine).not.toMatch(/fetch\(|decodeAudioData/);
  });
});

describe('C5 · the morro between fights (pure)', () => {
  const inRange = (m: MoodMix) => {
    for (const v of Object.values(m)) {
      expect(Number.isFinite(v)).toBe(true);
      expect(v).toBeGreaterThanOrEqual(0);
    }
    expect(m.heli).toBeLessThanOrEqual(0.06);
    expect(m.murmur).toBeLessThanOrEqual(0.03);
  };

  it('leaves a night battle exactly as A8 mixed it', () => {
    expect(moodMix({ scene: 'battle', tod: 'noite' })).toEqual(NIGHT_MIX);
    expect(moodMix({ scene: 'battle', tod: 'noite', baile: true, operacao: true, atencao: 90 })).toEqual(NIGHT_MIX);
  });

  it('day is warmer, with the asfalto murmuring and no crickets; night has crickets and no murmur', () => {
    for (const scene of ['menu', 'morro', 'battle'] as const) {
      const day = moodMix({ scene, tod: 'tarde' });
      const night = moodMix({ scene, tod: 'noite' });
      expect(day.crickets).toBe(0);
      expect(day.murmur).toBeGreaterThan(0);
      expect(day.rumbleLp).toBeGreaterThan(night.rumbleLp);
      expect(night.crickets).toBeGreaterThan(0);
      expect(night.murmur).toBe(0);
      inRange(day);
      inRange(night);
    }
  });

  it('lifts the baile on the morro while one is on, but not in a fight, and an Operação kills it', () => {
    const plain = moodMix({ scene: 'morro', tod: 'noite' });
    const baile = moodMix({ scene: 'morro', tod: 'noite', baile: true });
    const fight = moodMix({ scene: 'battle', tod: 'noite', baile: true });
    const raid = moodMix({ scene: 'morro', tod: 'noite', baile: true, operacao: true });
    expect(baile.baile).toBeGreaterThan(plain.baile);
    expect(fight.baile).toBeLessThan(baile.baile);
    expect(raid.baile).toBeLessThan(plain.baile);
  });

  it('brings the helicopter in only on the morro, with an Operação or a hot night, and keeps it far off', () => {
    expect(moodMix({ scene: 'morro', tod: 'noite' }).heli).toBe(0);
    expect(moodMix({ scene: 'menu', tod: 'madrugada', operacao: true, atencao: 90 }).heli).toBe(0);
    expect(moodMix({ scene: 'battle', tod: 'madrugada', operacao: true }).heli).toBe(0);
    const op = moodMix({ scene: 'morro', tod: 'madrugada', operacao: true });
    const hot = moodMix({ scene: 'morro', tod: 'noite', atencao: 50 });
    const hotDay = moodMix({ scene: 'morro', tod: 'tarde', atencao: 50 });
    expect(op.heli).toBeGreaterThan(hot.heli);
    expect(hot.heli).toBeGreaterThan(0);
    expect(hotDay.heli).toBe(0);
    inRange(op);
    expect(HELI.chopHz).toBeGreaterThanOrEqual(12);
    expect(HELI.chopHz).toBeLessThanOrEqual(16);
    expect(SIREN.peak).toBeLessThanOrEqual(0.02);
    expect(SIREN.lowpass).toBeLessThanOrEqual(1500);
  });

  it('keeps UI foley short, restrained and beep-free', () => {
    const kinds: UiKind[] = ['tap', 'order', 'cancel', 'turnClose', 'dive', 'buy', 'retire', 'radio'];
    expect(Object.keys(UI_CUES).sort()).toEqual([...kinds].sort());
    for (const k of kinds) {
      const c = UI_CUES[k];
      expect(c.gain).toBeGreaterThan(0);
      expect(c.gain).toBeLessThanOrEqual(0.3);
      expect(c.dur).toBeLessThanOrEqual(k === 'retire' ? 2 : 0.8);
      // No arcade beeps: any tone stays a low thump.
      if (c.thump) {
        expect(c.thump.from).toBeLessThanOrEqual(160);
        expect(c.thump.decay).toBeLessThanOrEqual(c.dur);
      }
      if (c.noise) expect(c.noise.attack + c.noise.decay).toBeLessThanOrEqual(c.dur);
      if (c.clicks) expect(Math.max(...c.clicks.at) + c.clicks.decay).toBeLessThanOrEqual(c.dur);
      expect(c.noise || c.thump || c.clicks).toBeTruthy();
    }
    // The whoosh rides the camera dive (0.85 s).
    expect(UI_CUES.dive.dur).toBeGreaterThanOrEqual(0.6);
    expect(UI_CUES.dive.dur).toBeLessThanOrEqual(0.85);
  });
});

describe('C5 · the engine and the autoplay rules', () => {
  /** A Web Audio stand-in: every node, param and method exists and does nothing. Counts contexts and tones. */
  function fakeAudio() {
    const n = { contexts: 0, oscillators: 0 };
    const fake = (): unknown =>
      new Proxy(function () {}, {
        get(_t, k) {
          if (k === 'state') return 'running';
          if (k === 'currentTime') return 0;
          if (k === 'sampleRate') return 800;
          if (k === 'length') return 0;
          if (k === 'then') return undefined;
          if (k === Symbol.toPrimitive) return () => 0;
          if (k === 'createOscillator') return () => { n.oscillators++; return fake(); };
          return fake();
        },
        apply: () => fake(),
        construct: () => fake(),
        set: () => true,
      });
    class FakeContext {
      constructor() {
        n.contexts++;
        return fake() as FakeContext;
      }
    }
    return { n, FakeContext };
  }

  it('creates no AudioContext before a gesture, keeps the mood for later, then plays within the voice budget', () => {
    const g = globalThis as Record<string, unknown>;
    const saved = { window: g.window, document: g.document };
    const listeners = new Map<string, (() => void)[]>();
    const { n, FakeContext } = fakeAudio();
    g.document = {
      addEventListener: (t: string, f: () => void) => listeners.set(t, [...(listeners.get(t) ?? []), f]),
      removeEventListener: (t: string, f: () => void) => listeners.set(t, (listeners.get(t) ?? []).filter((x) => x !== f)),
    };
    g.window = { AudioContext: FakeContext, setInterval: () => 0, setTimeout: () => 0, clearTimeout: () => undefined };
    try {
      const a = new AudioEngine();
      a.installUnlock();
      a.setMood({ scene: 'morro', tod: 'noite', baile: true });
      for (const k of Object.keys(UI_CUES) as UiKind[]) a.ui(k);
      a.siren();
      expect(n.contexts).toBe(0);
      expect(a.context).toBeNull();

      for (const f of listeners.get('pointerdown') ?? []) f();
      expect(n.contexts).toBe(1);
      expect(a.context).not.toBeNull();
      expect(a.mood.baile).toBeGreaterThan(NIGHT_MIX.baile);
      // Once the context runs, the unlock listeners are gone.
      expect(listeners.get('pointerdown')).toEqual([]);

      // C6 · Caramelo's two barks: one falling tone each.
      const pre = n.oscillators;
      a.play(barkCue(5, 0.2));
      expect(n.oscillators - pre).toBe(BARK.at.length);

      const before = n.oscillators;
      for (let i = 0; i < 40; i++) a.ui('tap'); // one thump each; the timers that free voices never fire here
      expect(n.oscillators - before).toBe(17); // the bark above still holds one voice
      a.siren();
      expect(n.oscillators - before).toBe(17);
      a.setMood({ scene: 'battle', tod: 'tarde' });
      expect(a.mood.crickets).toBe(0);
    } finally {
      g.window = saved.window;
      g.document = saved.document;
    }
  });
});
