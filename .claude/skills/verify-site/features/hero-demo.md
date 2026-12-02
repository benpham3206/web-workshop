# Hero demo

The top of the home page shows the viewfinder demo: a looping film of the camera app that picks a ratio, records to 00:00:04 and stops. Under reduced motion, and with JavaScript off, it holds one complete still.

## Sub-features

- `hero-plays` the demo plays and reaches its record beat.
- `hero-still-reduced` under reduced motion the demo is a still at `00:00:04`.
- `hero-still-no-js` without JavaScript the still shows and fits the page.
- `hero-phone` the still fits a 390 px wide phone without sideways scrolling.

## How to get to it (user POV)

- Open the home page `/`. The demo sits under the headline as an image named `The viewfinder in landscape...`.

## Driving it with drive.mjs

Preconditions:

- The baseline in the README holds.

- **Plays.** Run `drive.mjs / --out "$OUT" --name hero --step 'wait:!document.querySelector(".demo astro-island[ssr]")' --step shot:start --step 'wait:document.querySelector(".demo .ss-stage").dataset.mark==="record"' --step shot:record`. Both waits pass, and `hero.record.png` shows the record beat.
- **Reduced motion.** Run `drive.mjs / --out "$OUT" --name hero-reduced --reduced-motion --step 'wait:document.querySelector(".demo .ss-stage")?.dataset.still==="true"'`. The wait passes, and the screenshot shows the timer at `00:00:04`.
- **No JavaScript, phone width.** Run `drive.mjs / --out "$OUT" --name hero-phone --no-js --width 390 --height 844`. The screenshot shows the full still inside the screen width with nothing cut off on the right.

## Gotchas

- The demo is a React island. Until `astro-island[ssr]` is gone it has not hydrated, so a screenshot before then shows the server still, not the film.
- The full film check is the repo's own gate: `node vendor/stageshow/scripts/film.mjs <url> --gate` at `--width 1280` and `--width 390` must print `rehearsal passed`. Run it for any change to the demo, and record the result in `src/components/hero/REHEARSAL.md`.
