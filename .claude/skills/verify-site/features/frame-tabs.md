# Frame tabs

Under "Widescreen, too", a tab list named `Device and orientation` switches between the Landscape, Portrait and iPad captures. It works by pointer and by arrow keys, and without JavaScript every capture shows and the tabs are hidden.

## Sub-features

- `tabs-keyboard` arrow keys move the selection and show the matching capture.
- `tabs-pointer` clicking a tab selects it and shows its capture.
- `tabs-no-js` without JavaScript all captures show and no tab list renders.

## How to get to it (user POV)

- Open `/` and scroll to the card headed `Widescreen, too`.

## Driving it with drive.mjs

Preconditions:

- The baseline in the README holds.

- **Keyboard.** Run `drive.mjs / --out "$OUT" --name tabs --step focus:tab:Landscape --step 'wait:!document.querySelector(".card astro-island[ssr]")' --step focus:tab:Landscape --step press:ArrowRight`. `tabs.aria.txt` lists `tab "Portrait" [selected]`, and `tabs.png` shows the portrait phone with its capture.
- **Pointer.** Run `drive.mjs / --out "$OUT" --name tabs-click --step focus:tab:Landscape --step 'wait:!document.querySelector(".card astro-island[ssr]")' --step click:tab:iPad`. `tabs-click.aria.txt` lists `tab "iPad" [selected]`.
- **No JavaScript.** Run `drive.mjs / --out "$OUT" --name tabs-no-js --no-js`. `tabs-no-js.aria.txt` has no `tablist`, and the screenshot shows every capture.

## Gotchas

- The island hydrates only once it scrolls into view. Focus a tab first, then wait for hydration, then focus again before pressing a key. Waiting first times out after 15 s.
- A `shot:` taken right after a key press can catch the tab's color transition and a capture that has not loaded yet. Prove the end state with the final screenshot, or wait on the panel's image before a mid-journey shot.
- `astro dev` fails one tab check that passes on the built site. Always verify against `control.sh launch`, which serves the build.
