// Links that work at the domain root locally and under /<repo>/ on GitHub Pages.
export function href(path: string): string {
  const base = import.meta.env.BASE_URL.replace(/\/$/, "");
  return `${base}${path}`;
}
