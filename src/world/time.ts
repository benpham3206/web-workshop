// One clock for the whole world. Every animated value reads from here, so motion
// stays in step across the scene, the chrome and the sound.

/** Frame-rate-independent approach of `current` toward `target`. `lambda` is speed per second. */
export function damp(current: number, target: number, lambda: number, dt: number): number {
  return current + (target - current) * (1 - Math.exp(-lambda * dt));
}

export const ease = (t: number) => 1 - Math.pow(1 - Math.min(Math.max(t, 0), 1), 3);

/** A named phase plays once from `start` for `duration` seconds; progress() is 0..1, eased. */
export class Timeline {
  private phases = new Map<string, { start: number; duration: number }>();
  now = 0;

  play(name: string, duration: number, delay = 0) {
    this.phases.set(name, { start: this.now + delay, duration });
  }

  /** Jump a phase to its end: for reduced motion and return visits. */
  finish(name: string) {
    this.phases.set(name, { start: -Infinity, duration: 1 });
  }

  progress(name: string): number {
    const p = this.phases.get(name);
    if (!p) return 0;
    return ease((this.now - p.start) / p.duration);
  }

  tick(dt: number) {
    this.now += dt;
  }
}
