import { AudioEngine } from './engine';

export { shotCue, rojaoCue, squelchCue, gunFor, SILENCE } from './cues';
export type { Cue, Gun, ShotView } from './cues';

/** The one audio engine. Nothing is created until `audio.unlock()` runs inside a tap. */
export const audio = new AudioEngine();
// Debug handle, like window.vulgo (headless checks read `vulgoAudio.context`).
(globalThis as unknown as { vulgoAudio?: AudioEngine }).vulgoAudio = audio;
