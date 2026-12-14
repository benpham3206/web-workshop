// Where the sky turns for each place. Pages name a view with <body data-view="...">;
// the world eases to it. Angles are radians: yaw turns around the horizon, pitch looks up.

export interface View {
  yaw: number;
  pitch: number;
  fov: number;
  /** 0..1: how much of the Kite's lines are drawn. */
  lines: number;
  /** 0..1: lantern strength. Dimmed for reading. */
  lantern: number;
  /** 0..1: light at the horizon. */
  dawn: number;
  /** Spoken description, announced when the view changes. */
  label: string;
}

export const VIEWS: Record<string, View> = {
  home: { yaw: 0, pitch: 0.32, fov: 58, lines: 0.25, lantern: 1, dawn: 0, label: "The night sky." },
  notes: { yaw: -0.7, pitch: 0.28, fov: 54, lines: 0.4, lantern: 0.8, dawn: 0, label: "The sky turns." },
  note: { yaw: -0.9, pitch: 0.24, fov: 56, lines: 0.4, lantern: 0.35, dawn: 0, label: "The sky holds while you read." },
  support: { yaw: 0.7, pitch: 0.3, fov: 54, lines: 0.3, lantern: 0.9, dawn: 0, label: "The sky turns." },
  privacy: { yaw: 1.4, pitch: 0.3, fov: 54, lines: 0.3, lantern: 0.9, dawn: 0, label: "The sky turns." },
  notfound: { yaw: 2.6, pitch: 0.5, fov: 50, lines: 0, lantern: 1, dawn: 0, label: "The sky is quiet here." },
};

export const viewFor = (name: string | undefined): View => VIEWS[name ?? "home"] ?? VIEWS.home;

/**
 * The Kite, drawn on a flat sketch (radians across the sky) and wrapped onto the dome.
 * The path closes the diamond (bottom, right, top, left, bottom), then runs down the tail.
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
