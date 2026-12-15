// Loads the pages this page links to before anyone taps one, so the next page opens from the
// browser's own cache. Without it a tap waits for a round trip to the host and then for the page.
//
// It runs once the page has painted and every file the page itself asked for has arrived, so it takes
// nothing from the first visit. Astro's prefetch, which does the loading, leaves out a visitor who
// turned on data saving, and loads each page once. Only same-site pages count: a feed, a download, and
// a link that opens a new window do not.
//
// A host that sends "no-cache" for pages makes Safari ask again on the tap, which is the wait this
// removes. `make live-check` says so.
import { prefetch } from "astro:prefetch";
import { afterPaint } from "./after-paint";

/** The most pages to load ahead. The menu's few places come first, then the page's own links. */
export const PAGES_AHEAD = 8;

/** The addresses to load, in the order the page links to them. */
export function pagesAhead(links: Iterable<HTMLAnchorElement>, here: URL | Location, most = PAGES_AHEAD): string[] {
  const found = new Set<string>();
  for (const link of links) {
    if (found.size === most) break;
    const page = /(?:\/|\.html|\/[^/.]+)$/.test(link.pathname);
    if (!page || link.origin !== here.origin || link.pathname === here.pathname) continue;
    if (link.hasAttribute("download") || (link.target && link.target !== "_self") || link.dataset.astroPrefetch === "false") continue;
    found.add(link.origin + link.pathname + link.search);
  }
  return [...found];
}

export function loadPagesAhead() {
  const load = () => {
    for (const page of pagesAhead(document.querySelectorAll<HTMLAnchorElement>("a[href]"), location)) prefetch(page);
  };
  const idle = () => ("requestIdleCallback" in window ? requestIdleCallback(load, { timeout: 2000 }) : setTimeout(load, 200));
  afterPaint(() => {
    if (document.readyState === "complete") idle();
    else window.addEventListener("load", idle, { once: true });
  });
}
