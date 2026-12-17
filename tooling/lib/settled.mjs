// Wait until a page of this site has stopped changing, so shots.mjs and probe.mjs read it at rest.

/** @import { Page } from "playwright" */

/**
 * Its islands have run, its fonts are in, no transition is running, and a demo under reduced motion
 * shows its still frame. The questions are asked from outside the page, because with JavaScript off
 * the page cannot wait on itself, and there no island ever runs.
 * @param {Page} page opened under reduced motion
 */
export async function settled(page) {
  const deadline = Date.now() + 10_000;
  for (;;) {
    const busy = await page.evaluate(() => {
      // An island marked visible runs only when it scrolls into view, so it is not waited for.
      if (customElements.get("astro-island") && document.querySelector('astro-island[ssr]:is([client="load"], [client="idle"])')) return "an island has not run";
      if (document.fonts.status !== "loaded") return "the fonts have not loaded";
      if (document.getAnimations().some((animation) => animation.playState === "running"
        && Number.isFinite(animation.effect?.getComputedTiming().endTime))) return "a transition is running";
      if (document.querySelector("astro-island:not([ssr]) .ss-stage:not([data-still='true'])")) return "a demo has not come to rest";
      return "";
    });
    if (!busy) return;
    if (Date.now() > deadline) throw new Error(`${page.url()} did not come to rest: ${busy}.`);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}
