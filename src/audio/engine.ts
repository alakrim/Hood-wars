import { BAILE, BARK, HELI, moodMix, NIGHT_MIX, SILENCE, SIREN, UI_CUES, type Cue, type Gun, type MoodMix, type MoodView, type UiKind } from './cues';

/**
 * The morro's sound, synthesized with Web Audio: no files. Gunfire, rojões and the radio go through a combat bus
 * with a generated hillside echo; a distant baile, crickets and the city's rumble sit on an ambience bus.
 *
 * The AudioContext is only created on `unlock()`, which must run inside a user gesture (iOS and Chrome's autoplay
 * rules). Read-only on the battle: it plays what the UI hands it and never touches the sim.
 */

const KEY = 'vulgo.audio';
const MAX_VOICES = 18;

export interface AudioPrefs {
  volume: number;
  muted: boolean;
}

function loadPrefs(): AudioPrefs {
  const p: AudioPrefs = { volume: 0.8, muted: false };
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) Object.assign(p, JSON.parse(raw));
  } catch {
    /* storage can be unavailable */
  }
  return p;
}

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private combat!: GainNode;
  private amb!: GainNode;
  private reverb!: ConvolverNode;
  private noise!: AudioBuffer;
  private shaper!: WaveShaperNode;
  private voices = 0;
  private sched = 0;
  private nextStep = 0;
  private step = 0;
  private backTimer = 0;
  // C5 · ambience layers (all inside `amb`) and the UI bus (straight to the master: never ducked by a fight)
  private uiBus!: GainNode;
  private rumbleGain!: GainNode;
  private rumbleLp!: BiquadFilterNode;
  private murmurGain!: GainNode;
  private baileBus!: GainNode;
  private heliGain!: GainNode;
  private mix: MoodMix = { ...NIGHT_MIX };
  prefs: AudioPrefs = loadPrefs();

  /** The context, once unlocked (null before the first tap). */
  get context(): AudioContext | null {
    return this.ctx;
  }

  /** Create (or resume) the audio context. Call from inside a tap/click handler. */
  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.prefs.muted ? 0 : this.prefs.volume;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 4;
    this.master.connect(comp).connect(ctx.destination);
    this.combat = ctx.createGain();
    this.combat.connect(this.master);
    this.amb = ctx.createGain();
    this.amb.connect(this.master);
    this.uiBus = ctx.createGain();
    this.uiBus.connect(this.master);
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = this.hillsideIR();
    this.reverb.connect(this.combat);
    this.noise = this.whiteNoise(1);
    this.shaper = ctx.createWaveShaper();
    this.shaper.curve = this.grit();
    this.startAmbience();
    // On a phone the morro goes quiet with the screen: home, lock, a call. It comes back with the game; where the
    // browser wants a fresh tap for that (iOS), the unlock listeners go back on.
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        void ctx.suspend();
        return;
      }
      void ctx.resume().finally(() => {
        if (ctx.state !== 'running') this.installUnlock();
      });
    });
  }

  /** Resume on the first tap anywhere (for screens reached without a fresh gesture). Idempotent. */
  installUnlock(): void {
    const go = () => {
      this.unlock();
      // A touch's pointerdown may not count as a gesture (iOS): keep listening until the context really runs.
      if (this.ctx?.state !== 'running') return;
      for (const t of ['pointerdown', 'keydown', 'touchend'] as const) document.removeEventListener(t, go, true);
    };
    for (const t of ['pointerdown', 'keydown', 'touchend'] as const) document.addEventListener(t, go, true);
  }

  setVolume(v: number): void {
    this.prefs.volume = Math.max(0, Math.min(1, v));
    this.applyPrefs();
  }

  setMuted(m: boolean): void {
    this.prefs.muted = m;
    this.applyPrefs();
  }

  private applyPrefs(): void {
    try {
      localStorage.setItem(KEY, JSON.stringify(this.prefs));
    } catch {
      /* ignore */
    }
    if (this.ctx) this.master.gain.setTargetAtTime(this.prefs.muted ? 0 : this.prefs.volume, this.ctx.currentTime, 0.05);
  }

  /** Stop everything and release the audio device. */
  dispose(): void {
    clearInterval(this.sched);
    clearTimeout(this.backTimer);
    void this.ctx?.close();
    this.ctx = null;
  }

  /** A baque begins: the combat bus is live, the morro's ambience at its normal level. */
  battleStart(): void {
    if (!this.ctx) return;
    clearTimeout(this.backTimer);
    const t = this.ctx.currentTime;
    this.combat.gain.cancelScheduledValues(t);
    this.combat.gain.setTargetAtTime(1, t, 0.05);
    this.amb.gain.cancelScheduledValues(t);
    this.amb.gain.setTargetAtTime(1, t, 0.4);
  }

  /** The baque ends: everything drops out fast; the morro comes back on its own, slowly. */
  silence(): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    for (const g of [this.combat.gain, this.amb.gain]) {
      g.cancelScheduledValues(t);
      g.setTargetAtTime(0, t, SILENCE.fade / 4);
    }
    clearTimeout(this.backTimer);
    this.backTimer = window.setTimeout(() => {
      if (this.ctx) this.amb.gain.setTargetAtTime(1, this.ctx.currentTime, 1.2);
    }, SILENCE.ambienceBack * 1000);
  }

  /**
   * C5 · What the screen is showing: the ambience glides there (seconds, never a click). Safe before the context
   * exists: the mix is kept and applied when it's unlocked.
   */
  setMood(m: MoodView): void {
    const next = moodMix(m);
    const same = (Object.keys(next) as (keyof MoodMix)[]).every((k) => next[k] === this.mix[k]);
    this.mix = next;
    const ctx = this.ctx;
    if (same) return;
    if (!ctx) return;
    const t = ctx.currentTime;
    const glide = (p: AudioParam, v: number) => {
      p.cancelScheduledValues(t);
      p.setTargetAtTime(v, t, 1.2);
    };
    glide(this.rumbleGain.gain, this.mix.rumble);
    glide(this.rumbleLp.frequency, this.mix.rumbleLp);
    glide(this.murmurGain.gain, this.mix.murmur);
    glide(this.baileBus.gain, this.mix.baile);
    glide(this.heliGain.gain, this.mix.heli);
  }

  /** The current ambience mix (read by tests and the perf overlay). */
  get mood(): Readonly<MoodMix> {
    return this.mix;
  }

  /** C5 · A short piece of UI foley (see `UI_CUES`). Silent before the first tap, when suspended, or over budget. */
  ui(kind: UiKind): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running' || this.voices >= MAX_VOICES) return;
    const c = UI_CUES[kind];
    const t = ctx.currentTime + 0.005;
    const out = ctx.createGain();
    out.gain.value = c.gain;
    out.connect(this.uiBus);
    if (c.noise) {
      const n = c.noise;
      const src = this.noiseSource(t, n.attack + n.decay + 0.02);
      const f = ctx.createBiquadFilter();
      f.type = n.type;
      f.Q.value = n.q;
      f.frequency.setValueAtTime(n.from, t);
      f.frequency.exponentialRampToValueAtTime(n.to, t + n.attack + n.decay);
      const e = ctx.createGain();
      e.gain.setValueAtTime(0.0001, t);
      e.gain.linearRampToValueAtTime(n.level, t + n.attack);
      e.gain.exponentialRampToValueAtTime(0.0001, t + n.attack + n.decay);
      src.connect(f).connect(e).connect(out);
    }
    if (c.thump) {
      const th = c.thump;
      const o = ctx.createOscillator();
      o.frequency.setValueAtTime(th.from, t);
      o.frequency.exponentialRampToValueAtTime(th.to, t + th.decay);
      const e = ctx.createGain();
      e.gain.setValueAtTime(0.0001, t);
      e.gain.linearRampToValueAtTime(th.level, t + 0.004);
      e.gain.exponentialRampToValueAtTime(0.0001, t + th.decay);
      o.connect(e).connect(out);
      o.start(t);
      o.stop(t + th.decay + 0.02);
    }
    if (c.clicks) {
      const ck = c.clicks;
      for (const at of ck.at) {
        const src = this.noiseSource(t + at, ck.decay + 0.01);
        const f = ctx.createBiquadFilter();
        f.type = 'highpass';
        f.frequency.value = ck.hp;
        const e = ctx.createGain();
        e.gain.setValueAtTime(ck.level, t + at);
        e.gain.exponentialRampToValueAtTime(0.0001, t + at + ck.decay);
        src.connect(f).connect(e).connect(out);
      }
    }
    this.voices++;
    window.setTimeout(() => {
      this.voices--;
      out.disconnect();
    }, (c.dur + 0.15) * 1000);
  }

  /** C5 · An Operação landed: one faint siren, far down the hill, under the ambience. */
  siren(): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running' || this.voices >= MAX_VOICES) return;
    const t = ctx.currentTime + 0.05;
    const o = ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.value = (SIREN.lo + SIREN.hi) / 2;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = SIREN.rate;
    const depth = ctx.createGain();
    depth.gain.value = (SIREN.hi - SIREN.lo) / 2;
    lfo.connect(depth).connect(o.frequency);
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = SIREN.lowpass;
    const e = ctx.createGain();
    e.gain.setValueAtTime(0.0001, t);
    e.gain.linearRampToValueAtTime(SIREN.peak, t + SIREN.dur * 0.35);
    e.gain.linearRampToValueAtTime(0.0001, t + SIREN.dur);
    const p = ctx.createStereoPanner();
    p.pan.value = 0.55;
    o.connect(f).connect(e).connect(p).connect(this.amb);
    o.start(t);
    lfo.start(t);
    o.stop(t + SIREN.dur + 0.05);
    lfo.stop(t + SIREN.dur + 0.05);
    this.voices++;
    window.setTimeout(() => {
      this.voices--;
      p.disconnect();
      e.disconnect();
    }, (SIREN.dur + 0.3) * 1000);
  }

  play(c: Cue): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running' || this.voices >= MAX_VOICES || c.gain <= 0.003) return;
    const t = ctx.currentTime + 0.005;
    // voice chain: sources → gain → low-pass → pan → dry to combat + wet to the hill
    const vg = ctx.createGain();
    vg.gain.value = c.gain;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = c.lowpass;
    const pan = ctx.createStereoPanner();
    pan.pan.value = c.pan;
    const dry = ctx.createGain();
    dry.gain.value = 1 - c.wet * 0.6;
    const wet = ctx.createGain();
    wet.gain.value = c.wet;
    vg.connect(lp).connect(pan);
    pan.connect(dry).connect(this.combat);
    pan.connect(wet).connect(this.reverb);
    let end = t;
    if (c.kind === 'gun') end = this.gun(c.gun ?? 'pistol', vg, t);
    else if (c.kind === 'rojao') end = this.rojao(vg, t);
    else if (c.kind === 'bark') end = this.bark(vg, t);
    else end = this.squelch(vg, t);
    this.voices++;
    window.setTimeout(() => {
      this.voices--;
      vg.disconnect();
      pan.disconnect();
    }, (end - ctx.currentTime + 0.1) * 1000);
  }

  // ---------------------------------------------------------------- synthesis

  private gun(g: Gun, out: AudioNode, t: number): number {
    const ctx = this.ctx!;
    const spec = { pistol: [1400, 0.07, 170, 0.12], rifle: [900, 0.11, 120, 0.18], shotgun: [450, 0.2, 80, 0.3] }[g];
    const [hp, crackDecay, thumpHz, thumpDecay] = spec;
    // crack: a burst of noise, high-passed (and roughened for the fuzil)
    const n = this.noiseSource(t, crackDecay + 0.05);
    const f = ctx.createBiquadFilter();
    f.type = 'highpass';
    f.frequency.value = hp;
    const e = ctx.createGain();
    e.gain.setValueAtTime(0, t);
    e.gain.linearRampToValueAtTime(1, t + 0.0015);
    e.gain.exponentialRampToValueAtTime(0.001, t + crackDecay);
    n.connect(f);
    if (g === 'rifle') f.connect(this.shaper).connect(e);
    else f.connect(e);
    e.connect(out);
    // body: a pitch-dropping thump
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(thumpHz, t);
    o.frequency.exponentialRampToValueAtTime(38, t + thumpDecay);
    const oe = ctx.createGain();
    oe.gain.setValueAtTime(0.9, t);
    oe.gain.exponentialRampToValueAtTime(0.001, t + thumpDecay);
    o.connect(oe).connect(out);
    o.start(t);
    o.stop(t + thumpDecay + 0.02);
    return t + Math.max(crackDecay, thumpDecay) + 0.05;
  }

  private rojao(out: AudioNode, t: number): number {
    const ctx = this.ctx!;
    // the whistle going up
    const w = ctx.createOscillator();
    w.frequency.setValueAtTime(2700, t);
    w.frequency.exponentialRampToValueAtTime(1300, t + 0.8);
    const we = ctx.createGain();
    we.gain.setValueAtTime(0, t);
    we.gain.linearRampToValueAtTime(0.13, t + 0.05);
    we.gain.linearRampToValueAtTime(0.0, t + 0.82);
    w.connect(we).connect(out);
    w.start(t);
    w.stop(t + 0.85);
    // the bang
    const b = t + 0.85;
    const n = this.noiseSource(b, 0.6);
    const f = ctx.createBiquadFilter();
    f.type = 'highpass';
    f.frequency.value = 220;
    const e = ctx.createGain();
    e.gain.setValueAtTime(0, b);
    e.gain.linearRampToValueAtTime(1, b + 0.002);
    e.gain.exponentialRampToValueAtTime(0.001, b + 0.45);
    n.connect(f).connect(e).connect(out);
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(70, b);
    o.frequency.exponentialRampToValueAtTime(30, b + 0.5);
    const oe = ctx.createGain();
    oe.gain.setValueAtTime(1, b);
    oe.gain.exponentialRampToValueAtTime(0.001, b + 0.5);
    o.connect(oe).connect(out);
    o.start(b);
    o.stop(b + 0.55);
    return b + 0.6;
  }

  /** C6 · Caramelo: two short barks, a falling growl-tone with a puff of noise on each. */
  private bark(out: AudioNode, t: number): number {
    const ctx = this.ctx!;
    for (const at of BARK.at) {
      const b = t + at;
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(BARK.from, b);
      o.frequency.exponentialRampToValueAtTime(BARK.to, b + BARK.dur);
      const oe = ctx.createGain();
      oe.gain.setValueAtTime(0.0001, b);
      oe.gain.linearRampToValueAtTime(0.5, b + 0.012);
      oe.gain.exponentialRampToValueAtTime(0.0001, b + BARK.dur);
      o.connect(oe).connect(out);
      o.start(b);
      o.stop(b + BARK.dur + 0.02);
      const n = this.noiseSource(b, BARK.dur);
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = BARK.band;
      f.Q.value = 1.2;
      const ne = ctx.createGain();
      ne.gain.setValueAtTime(0.6, b);
      ne.gain.exponentialRampToValueAtTime(0.001, b + BARK.dur * 0.8);
      n.connect(f).connect(ne).connect(out);
    }
    return t + BARK.at[BARK.at.length - 1] + BARK.dur + 0.05;
  }

  private squelch(out: AudioNode, t: number): number {
    const ctx = this.ctx!;
    const n = this.noiseSource(t, 0.09);
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 1900;
    f.Q.value = 1.8;
    const e = ctx.createGain();
    e.gain.setValueAtTime(0.0, t);
    e.gain.linearRampToValueAtTime(0.7, t + 0.004);
    e.gain.setValueAtTime(0.7, t + 0.05);
    e.gain.exponentialRampToValueAtTime(0.001, t + 0.08);
    n.connect(f).connect(e).connect(out);
    return t + 0.1;
  }

  // ---------------------------------------------------------------- ambience: baile, crickets, the city

  private startAmbience(): void {
    const ctx = this.ctx!;
    // the city's rumble: low, constant
    const rumble = ctx.createBufferSource();
    rumble.buffer = this.noise;
    rumble.loop = true;
    this.rumbleLp = ctx.createBiquadFilter();
    this.rumbleLp.type = 'lowpass';
    this.rumbleLp.frequency.value = this.mix.rumbleLp;
    this.rumbleGain = ctx.createGain();
    this.rumbleGain.gain.value = this.mix.rumble;
    rumble.connect(this.rumbleLp).connect(this.rumbleGain).connect(this.amb);
    rumble.start();
    // C5 · the asfalto's murmur by day: a wide band of noise in the voice range, very low
    const murmur = ctx.createBufferSource();
    murmur.buffer = this.noise;
    murmur.loop = true;
    murmur.playbackRate.value = 0.83; // so it doesn't phase with the rumble's loop
    const mf = ctx.createBiquadFilter();
    mf.type = 'bandpass';
    mf.frequency.value = 550;
    mf.Q.value = 0.6;
    this.murmurGain = ctx.createGain();
    this.murmurGain.gain.value = this.mix.murmur;
    murmur.connect(mf).connect(this.murmurGain).connect(this.amb);
    murmur.start();
    // C5 · a helicopter far off: rotor chop is band-passed noise, amplitude-modulated at ~13 Hz
    const heli = ctx.createBufferSource();
    heli.buffer = this.noise;
    heli.loop = true;
    heli.playbackRate.value = 0.61;
    const hb = ctx.createBiquadFilter();
    hb.type = 'bandpass';
    hb.frequency.value = HELI.band;
    hb.Q.value = HELI.q;
    const chop = ctx.createGain();
    chop.gain.value = 0.5;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = HELI.chopHz;
    const lfoDepth = ctx.createGain();
    lfoDepth.gain.value = 0.5;
    lfo.connect(lfoDepth).connect(chop.gain);
    const hl = ctx.createBiquadFilter();
    hl.type = 'lowpass';
    hl.frequency.value = HELI.lowpass;
    this.heliGain = ctx.createGain();
    this.heliGain.gain.value = this.mix.heli;
    const hp = ctx.createStereoPanner();
    hp.pan.value = HELI.pan;
    heli.connect(hb).connect(chop).connect(hl).connect(this.heliGain).connect(hp).connect(this.amb);
    heli.start();
    lfo.start();
    // the baile has its own bus so the mood can lift or duck it
    this.baileBus = ctx.createGain();
    this.baileBus.gain.value = this.mix.baile;
    this.baileBus.connect(this.amb);
    // the baile, heard through the hill: a lookahead scheduler
    this.nextStep = ctx.currentTime + 0.1;
    this.sched = window.setInterval(() => this.schedule(), 60);
  }

  private schedule(): void {
    const ctx = this.ctx!;
    const stepDur = 60 / BAILE.bpm / 4;
    while (this.nextStep < ctx.currentTime + 0.25) {
      const i = this.step % 16;
      if (BAILE.kick[i]) this.baileHit(this.nextStep, 58, 0.2, 0.9);
      if (BAILE.tom[i]) this.baileHit(this.nextStep, 150, 0.11, 0.45);
      // crickets chirp in bursts, off the beat
      if (i % 4 === 2 && Math.random() < this.mix.crickets) this.cricket(this.nextStep);
      this.nextStep += stepDur;
      this.step++;
    }
  }

  private baileHit(t: number, hz: number, decay: number, level: number): void {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(hz, t);
    o.frequency.exponentialRampToValueAtTime(hz * 0.62, t + decay);
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 280; // far away: only the low end makes it over the hill
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.11 * level, t);
    g.gain.exponentialRampToValueAtTime(0.0005, t + decay);
    const p = ctx.createStereoPanner();
    p.pan.value = -0.45;
    o.connect(f).connect(g).connect(p).connect(this.baileBus);
    o.start(t);
    o.stop(t + decay + 0.02);
  }

  private cricket(t: number): void {
    const ctx = this.ctx!;
    const n = this.noiseSource(t, 0.25);
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 4600 + Math.random() * 600;
    f.Q.value = 14;
    const g = ctx.createGain();
    g.gain.value = 0;
    for (let k = 0; k < 4; k++) {
      g.gain.setValueAtTime(0.05, t + k * 0.045);
      g.gain.setValueAtTime(0, t + k * 0.045 + 0.025);
    }
    const p = ctx.createStereoPanner();
    p.pan.value = Math.random() * 1.6 - 0.8;
    n.connect(f).connect(g).connect(p).connect(this.amb);
  }

  // ---------------------------------------------------------------- buffers

  private noiseSource(t: number, dur: number): AudioBufferSourceNode {
    const s = this.ctx!.createBufferSource();
    s.buffer = this.noise;
    s.start(t, Math.random() * 0.8, dur);
    return s;
  }

  private whiteNoise(seconds: number): AudioBuffer {
    const ctx = this.ctx!;
    const b = ctx.createBuffer(1, Math.floor(ctx.sampleRate * seconds), ctx.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return b;
  }

  /** The hill answering back: a diffuse tail plus late slaps off the far slope, a little different left and right. */
  private hillsideIR(): AudioBuffer {
    const ctx = this.ctx!;
    const len = Math.floor(ctx.sampleRate * 2.6);
    const b = ctx.createBuffer(2, len, ctx.sampleRate);
    const slaps = [0.16, 0.38, 0.85, 1.4];
    for (let ch = 0; ch < 2; ch++) {
      const d = b.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const t = i / ctx.sampleRate;
        let v = (Math.random() * 2 - 1) * Math.exp(-t * 2.4) * 0.35;
        for (let k = 0; k < slaps.length; k++) {
          const at = slaps[k] + ch * 0.013 * (k + 1);
          const dt = t - at;
          if (dt >= 0 && dt < 0.09) v += (Math.random() * 2 - 1) * Math.exp(-dt * 40) * (0.5 / (k + 1));
        }
        lp += (v - lp) * 0.35; // the far slope eats the highs
        d[i] = lp;
      }
    }
    return b;
  }

  /** Soft clipping curve: grit for the fuzil's crack. */
  private grit(): Float32Array<ArrayBuffer> {
    const n = 1024;
    const c = new Float32Array(new ArrayBuffer(n * 4));
    for (let i = 0; i < n; i++) {
      const x = (i / (n - 1)) * 2 - 1;
      c[i] = Math.tanh(x * 3.2) / Math.tanh(3.2);
    }
    return c;
  }
}
