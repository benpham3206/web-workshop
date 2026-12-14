// Run a function once the browser has reported the page's first paint of content. The world and
// Dew load through it, so neither one's code is fetched while the page has yet to show.
//
// A frame callback can run before that paint reaches the screen, so frames stand in only in a
// browser that does not report paints, and that path has no time limit. Where paints are reported,
// a page can still go without one, such as one opened in a tab that is never looked at. After
// `wait` milliseconds the function runs anyway, because there is then no paint left to hold up.
export const PAINT_WAIT_MS = 3000;

export function afterPaint(run: () => void, wait = PAINT_WAIT_MS) {
  if (!globalThis.PerformanceObserver?.supportedEntryTypes?.includes("paint")) {
    requestAnimationFrame(() => requestAnimationFrame(run));
    return;
  }
  let done = false;
  const once = () => {
    if (done) return;
    done = true;
    paints.disconnect();
    clearTimeout(timer);
    run();
  };
  const paints = new PerformanceObserver((list) => {
    if (list.getEntriesByName("first-contentful-paint").length) once();
  });
  const timer = setTimeout(once, wait);
  paints.observe({ type: "paint", buffered: true });
}
