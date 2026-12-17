# Rehearsal: AppDemo

Gold: none copied whole. The layout follows stageshow's phone examples (`phone-touch`, `swipe`): one
phone, no plate, running off the stage's foot under a fade. Kept from the kit: `Stage`, `Phone`,
`Collapse`, `Spinner`, the touch cursor. Changed: the screen is drawn in the site's six color tokens
instead of a kit look, so a site's palette recolors the app on the page.

Beats: 1 a touch presses Start. 2 a Working row opens where the result will be. 3 the result
arrives in that row (payoff, held 2.8 s). 4 a swipe uncovers Delete, a press removes the row.
Loop 18.4 s. The reset has a cause: the person deletes the result.

Poster: the result on screen (`row: done`). Reduced motion shows the poster. With JavaScript off
the page shows the app at rest, before Start, because the server renders the first frame.

Captured: widths 1280 and 390, light and dark, reduced motion (still). Film the dev server
(`make dev`), not the built site: a build puts the kit's styles and the site's in one file, and the
gate then reports the kit's own rules as `kit override`.

Film:
- `rehearsal passed` at 1280 and 390, light, dark, and reduced.
- `near-tangent: div.ad-row sits 2px from the stage's bottom edge` → stands. That row is under the
  foot fade, where the stage is transparent.
- `hard edge: "It works." is cut by div.ad-list's edge while it moves` → fixed in what shows. The
  words fade with the finger, so no half word shows at the edge. The gate still measures the box.
- `steps in its box: div.ad-row, span.ad-delete move by layout` → stands. Both ride `Collapse`,
  which sizes by layout. No hop was visible in the frames at 150 ms steps.
- Found by eye, not by the gate: a lone "M" at the list's edge during the swipe, and "Working /
  Stop" flashing while a deleted row closed. Both fixed.

Film on 2026-12-14 at `eb5a8a2`, on the dev server, at 1280 and 390:
- Both runs ended `inconclusive` with exit 2, so neither counts as a pass. The one error in each is
  React's hydration mismatch on `data-ss-verification-stage`, the marker Stageshow adds before
  React hydrates. `AGENTS.md` describes this case.
- The 1280 run also reported six sampling gaps over 27 ms, the largest 34 ms, while other browser
  tests ran on the same Mac. Motion inside those gaps was not judged. The 390 run had none.
- The 390 film sheet was read frame by frame: the press, the working row, the result, the swipe,
  the delete, and the loop's second pass all show as the script describes.


Film on 2026-12-17 after `04df53a`:

- The 1280 and 390 runs ended inconclusive with exit 2. Both logged the hydration mismatch on `data-ss-verification-stage`. Each recorded eight sampling gaps over 27 ms.
- The 390 sheet shows the press, the working row, the result, and the swipe and delete. The gate still reported the text at the list edge during the swipe. The separate Chromium motion replay recorded no layout shift when the row opened or closed.

Review: no second reviewer looked at this. One pass by the author against the film sheets.

Assumptions: the first useful result of a product is one row in a list. A product whose result is
not a row redraws the screen inside `Phone` and rewrites `script`.

Unresolved: the row text snaps to whole pixels while `Collapse` moves it (the two `steps in its
box` lines).

Not checked: Safari and Firefox (filmed in Chrome only). A real phone. Text at 200% inside the
stage, which is a picture of an app and does not scale with the page's text. A product name longer
than the screen's title line, which ends in an ellipsis.
