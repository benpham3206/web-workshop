// The names the browser tests keep on a page's window, typed so `make types` can check them.

// src/world/index.ts declares window.__world.
/// <reference path="../src/world/index.ts" />

/** What one draw of Dew left on screen. */
interface DewFrame {
  line: string | null;
  shown: boolean;
  ready: string | undefined;
  state: string | undefined;
  frost: string | undefined;
  mood: string | undefined;
  party: string | undefined;
  x: number;
  y: number;
  radius: number;
}

interface Window {
  dewFrames: DewFrame[];
  dewDraws: number;
  dewTookIt?: boolean;
  grabbedBy?: number;
}

interface Window {
  readMotion?: () => Promise<{ frames: number; measured: boolean; findings: string[]; exceptions: string[] }>;
}
