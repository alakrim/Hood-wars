import type * as THREE from 'three';

/** What the last frame cost. Always tracked; `?perf=1` also shows it on screen. */
export interface FrameInfo {
  fps: number;
  /** Draw calls and triangles for the whole frame (scene + any post passes). */
  calls: number;
  tris: number;
  /** Draw calls of the scene alone (shadow + scene passes, no post). The < 40 budget is on this. */
  scene: number;
}

/**
 * Per-frame cost meter. The renderer's info is reset by hand once per frame (`autoReset = false`), so that
 * when post passes render several times a frame, the totals still cover the whole frame.
 *
 * The `?perf=1` overlay is a developer tool, not player UI: it shows numbers only, so no i18n keys.
 */
export class Perf {
  readonly info: FrameInfo = { fps: 0, calls: 0, tris: 0, scene: 0 };
  private el: HTMLElement | null = null;
  private frames = 0;
  private acc = 0;

  constructor(private renderer: THREE.WebGLRenderer, show: boolean) {
    renderer.info.autoReset = false;
    if (show) {
      // One overlay per page, even when a new Stage is built (switching blocks).
      document.getElementById('vulgo-perf')?.remove();
      this.el = document.createElement('div');
      this.el.id = 'vulgo-perf';
      this.el.style.cssText =
        'position:fixed;left:calc(env(safe-area-inset-left) + 4px);bottom:4px;z-index:99;pointer-events:none;' +
        'font:11px/1.25 ui-monospace,monospace;color:#9f9;background:rgba(0,0,0,.6);padding:2px 5px;border-radius:3px';
      document.body.append(this.el);
    }
  }

  dispose(): void {
    this.el?.remove();
  }

  /** Call right before the frame's first render. */
  begin(): void {
    this.renderer.info.reset();
  }

  /** Call after the frame's last render. @param sceneCalls the scene pass's own calls, when post runs after it. */
  end(dt: number, sceneCalls?: number): void {
    const r = this.renderer.info.render;
    this.info.calls = r.calls;
    this.info.tris = r.triangles;
    this.info.scene = sceneCalls ?? r.calls;
    this.frames++;
    this.acc += dt;
    if (this.acc >= 0.5) {
      this.info.fps = Math.round(this.frames / this.acc);
      this.frames = 0;
      this.acc = 0;
      if (this.el) this.el.textContent = `${this.info.fps} fps · ${this.info.scene}/${this.info.calls} dc · ${(this.info.tris / 1000).toFixed(1)}k tri`;
    }
  }
}
