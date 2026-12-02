import { describe, expect, it } from 'vitest';
import { BAILE, gunFor, rojaoCue, shotCue, SILENCE, squelchCue } from '../src/audio/cues';
import { readFileSync } from 'node:fs';

describe('audio cues (pure)', () => {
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
