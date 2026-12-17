// Loads the pages this page links to before anyone taps one, so the next page opens from the
// browser's own cache. Without it a tap waits for a round trip to the host and then for the page.
//
// It runs once the page has painted and every file the page itself asked for has arrived, so it takes
// nothing from the first visit. Astro's prefetch, which does the loading, leaves out a visitor who
// turned on data saving, and loads each page once. It loads only a link
// written from the top of the site that ends in a slash, with no query. The build gives every page such an address, and
// scripts/links.mjs fails the build's checks when one leads to no page in dist/. So a link that does
// something, as one that signs a visitor out does, waits for the tap, and so does a file, a full address,
// and a link that opens a new window. A link that only a script adds is not checked: give one that does
// something `data-astro-prefetch="false"`.
//
// A host that sends "no-cache" for pages makes Safari ask again on the tap, which is the wait this
// removes. `make live-check` says so.
import { prefetch } from "astro:prefetch";
import { afterPaint } from "./after-paint";

/** The most pages to load ahead. The menu's few places come first, then the page's own links. */
export const PAGES_AHEAD = 8;

/** An address written from the top of the site. A browser reads two slashes, either way round, as another host. */
const FROM_THE_TOP = /^\s*\/(?![/\\])/;

/** The addresses to load, in the order the page links to them. */
export function pagesAhead(links: Iterable<Element>, here: URL | Location, most = PAGES_AHEAD): string[] {
  const found = new Set<string>();
  const everywhere = document.querySelector<HTMLBaseElement>("base[target]")?.target;
  for (const link of links) {
    if (found.size === most) break;
    // A link in a drawing is an SVGAElement, which has no address to read in parts.
    if (!(link instanceof HTMLAnchorElement) || !FROM_THE_TOP.test(link.getAttribute("href") ?? "")) continue;
    if (!link.pathname.endsWith("/") || link.search || link.pathname === here.pathname) continue;
    if (link.hasAttribute("download") || (link.target || everywhere || "_self") !== "_self" || link.dataset.astroPrefetch === "false") continue;
    found.add(link.origin + link.pathname);
  }
  return [...found];
}

export function loadPagesAhead() {
  const load = () => {
    for (const page of pagesAhead(document.querySelectorAll("a[href]"), location)) prefetch(page);
  };
  const idle = () => ("requestIdleCallback" in window ? requestIdleCallback(load, { timeout: 2000 }) : setTimeout(load, 200));
  afterPaint(() => {
    if (document.readyState === "complete") idle();
    else window.addEventListener("load", idle, { once: true });
  });
}
