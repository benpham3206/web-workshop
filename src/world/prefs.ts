// Visitor preferences. Storage can throw (private windows, blocked site data), so every
// read and write falls back to the default instead of failing.

// Two sites can share one origin under different paths, and storage belongs to the origin. Each key
// carries this site's base path, so one site's choice never becomes another's. This keeps
// sites apart by accident only: any script on the origin can still read every key.
const scope = import.meta.env.BASE_URL;

const read = (key: string): string | null => {
  try {
    return localStorage.getItem(`${scope}:${key}`);
  } catch {
    return null;
  }
};

/** False when storage refused: the preference is lost on reload, and the world still works. */
const write = (key: string, value: string): boolean => {
  try {
    localStorage.setItem(`${scope}:${key}`, value);
    return true;
  } catch {
    return false;
  }
};

export const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

export const soundWanted = () => read("world:sound") === "on";
export const setSoundWanted = (on: boolean) => write("world:sound", on ? "on" : "off");

/** Dew is shown until the visitor turns it off. */
export const mascotWanted = () => read("mascot") !== "off";
export const setMascotWanted = (on: boolean) => write("mascot", on ? "on" : "off");

/** True once per browser: the first entrance is a ritual, later ones are instant. */
export function firstVisit(): boolean {
  if (read("world:visited")) return false;
  write("world:visited", "1");
  return true;
}
