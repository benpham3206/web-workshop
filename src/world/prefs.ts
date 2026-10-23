// Visitor preferences. Storage can throw (private windows, blocked site data), so every
// read and write falls back to the default instead of failing.

const read = (key: string): string | null => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};

const write = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* preference is lost on reload; the world still works */
  }
};

export const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

export const soundWanted = () => read("world:sound") === "on";
export const setSoundWanted = (on: boolean) => write("world:sound", on ? "on" : "off");

/** True once per browser: the first entrance is a ritual, later ones are instant. */
export function firstVisit(): boolean {
  if (read("world:visited")) return false;
  write("world:visited", "1");
  return true;
}
