# Places

A visitor moves between the site's places through the header. Each place reads with JavaScript off, and an unknown address shows the not-found page with status 404.

## Sub-features

- `places-render` each place loads with status 200 and the right `data-view`.
- `places-nav` the header's Places navigation reaches Notes and Privacy, and the mark returns home.
- `places-no-js` each place reads with JavaScript off.
- `places-404` an unknown path shows the not-found page with status 404.
- `places-dark` each place reads in dark mode.

## How to get to it (user POV)

- Open `/`, `/notes/`, `/notes/frames-not-crops/`, `/privacy/` directly.
- Choose `Notes` or `Privacy` in the `Places` navigation, or the `Aperture, home` mark.
- Type an address that does not exist, such as `/nowhere/`.

## Driving it with drive.mjs

Preconditions:

- The baseline in the README holds.

- **Render.** For each path, run `node .claude/skills/verify-site/drive.mjs <path> --out "$OUT"`. The JSON shows status `200` and `view` `home`, `notes`, `note` or `privacy`, and `errors` is empty.
- **Navigate.** Run `drive.mjs / --out "$OUT" --name nav --step click:link:Notes --step 'wait:document.body.dataset.view==="notes"' --step click:link:Privacy --step 'wait:document.body.dataset.view==="privacy"'`. Both waits pass, and the end screenshot shows the Privacy heading.
- **No JavaScript.** Add `--no-js` to the render run. Each place still shows its heading and navigation in the screenshot.
- **Not found.** Run `drive.mjs /nowhere/ --out "$OUT"`. Status `404`, `view` `notfound`, and the heading `This page is not here.` with a `Home` link.
- **Dark.** Add `--dark` to the render run, and look at the screenshot for text that lost contrast.

## Gotchas

- The not-found page logs one `status of 404` console error. That error is expected there and nowhere else.
- When `src/site.ts` sets `world: true`, the canvas persists across navigations. Prove navigation by clicking links, not by loading each path fresh.
