// Where the dome points for each place. Pages name a view with <body data-view="...">;
// the world eases to it. Angles are radians: yaw turns around the horizon, pitch looks up.

export interface View {
  yaw: number;
  pitch: number;
  /** Aim at the Kite as the sky turns; yaw and pitch become offsets from it. */
  aim?: "kite";
  fov: number;
  /** 0..1: how much of the Kite's lines are drawn. */
  lines: number;
  /** 0..1: lantern strength. Dimmed for reading. */
  lantern: number;
  /** 0..1: warmth at the horizon, a hint of dawn. */
  dawn: number;
  /** Spoken description, announced when the view changes. */
  label: string;
}

export const VIEWS: Record<string, View> = {
  sky: { yaw: 0, pitch: 0.32, fov: 58, lines: 0.25, lantern: 1, dawn: 0, label: "The dome shows the whole sky, the Kite low in the east." },
  log: { aim: "kite", yaw: -0.36, pitch: -0.02, fov: 50, lines: 1, lantern: 0.8, dawn: 0, label: "The dome tilts up to the Kite." },
  entry: { aim: "kite", yaw: -0.46, pitch: 0, fov: 56, lines: 1, lantern: 0.35, dawn: 0, label: "The dome holds on the Kite while you read." },
  keeper: { yaw: -1.1, pitch: 0.06, fov: 54, lines: 0, lantern: 0.9, dawn: 1, label: "The dome lowers to the horizon. Dawn is close." },
  uncharted: { yaw: 2.6, pitch: 0.5, fov: 50, lines: 0, lantern: 1, dawn: 0, label: "The dome turns to an empty patch of sky." },
};

export const viewFor = (name: string | undefined): View => VIEWS[name ?? "sky"] ?? VIEWS.sky;

/**
 * The Kite, drawn on a flat sketch (radians across the sky) and wrapped onto the dome.
 * The path closes the diamond (bottom, right, top, left, bottom), then runs down the tail.
 * Its first four points are the diamond's stars; the tail's end is the secret star.
 */
const KITE_CENTER: [number, number, number] = [0.42, 0.72, -0.55];
const KITE_SKETCH: [number, number][] = [
  [0, -0.11], [0.085, 0.02], [0, 0.17], [-0.085, 0.02], [0, -0.11],
  [0.035, -0.19], [-0.005, -0.27], [0.04, -0.35],
];

function wrap([u, v]: [number, number]): [number, number, number] {
  const [cx, cy, cz] = KITE_CENTER;
  const len = Math.hypot(cx, cy, cz);
  const c = [cx / len, cy / len, cz / len];
  // A tangent basis at the center: east along the horizon, north toward the zenith.
  const e = [-c[2], 0, c[0]];
  const el = Math.hypot(e[0], e[2]);
  e[0] /= el; e[2] /= el;
  const n = [e[1] * c[2] - e[2] * c[1], e[2] * c[0] - e[0] * c[2], e[0] * c[1] - e[1] * c[0]];
  const p = [0, 1, 2].map((i) => c[i] + u * e[i] + v * n[i]);
  const pl = Math.hypot(p[0], p[1], p[2]);
  return [p[0] / pl, p[1] / pl, p[2] / pl];
}

export const KITE: [number, number, number][] = KITE_SKETCH.map(wrap);
export const KITE_STARS = [...KITE.slice(0, 4), ...KITE.slice(5)];
export const KITE_SECRET = KITE[KITE.length - 1];
