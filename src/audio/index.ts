import { AudioEngine } from './engine';

export { shotCue, rojaoCue, squelchCue, barkCue, gunFor, SILENCE, moodMix, UI_CUES } from './cues';
export type { Cue, Gun, ShotView, MoodView, MoodMix, SceneKind, UiKind } from './cues';

/** The one audio engine. Nothing is created until `audio.unlock()` runs inside a tap. */
export const audio = new AudioEngine();
// Debug handle, like window.vulgo (headless checks read `vulgoAudio.context`).
(globalThis as unknown as { vulgoAudio?: AudioEngine }).vulgoAudio = audio;
