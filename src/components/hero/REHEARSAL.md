# Rehearsal: viewfinder hero demo

Status 2026-11-16: checkpoint. The rehearsal is not complete. Do not call this demo done.

Gold: `dark-hero` (kept: depth from surface steps on black, one lit color, a still that works alone; changed: no window, the stage is the app's screen).
Beats: 1 open on 1.43 IMAX, 2 pick 2.39 Scope from the ratio menu, 3 record and count to 00:00:04, 4 stop, 5 pick 1.43 IMAX again. Loop about 15 s.
Source of truth: `~/Projects/aperture/app/App` (`AspectRatio.swift`, `BandContent.swift`, `ViewfinderView.swift`). Labels, order, sizes, the menu, and the hidden controls during a take come from that code.

Captured: 1440 and 390 wide, light and dark page, reduced motion, JavaScript off. `make verify` passes (8 pass, 2 world tests skipped).

Film (`node vendor/stageshow/scripts/film.mjs <url> --gate`):
- `uneven gutters: vf-pic 16px left, 144px right` on each run. The 144 px is the control band, which the app puts there. Not cleared. The gate does not print `rehearsal passed`.
- Coverage was `inconclusive` on each run (sampling gaps up to 180 ms on the dev server).
- The 390 run reported the wide geometry. Cause not found. Check it before the next change.

Assumptions:
- The ratio menu is drawn from kit parts. It was not compared with a capture of the real iOS menu. The check mark side is a guess.
- The guide changes over 0.42 s. The app changes it in one frame.
- The hidden controls keep their space during a take. In the app the record button moves to the middle of the band.
- The picture is a lit gray field. No capture of the app with a real camera feed exists.

Not done:
- The gate is not clean and no frame-by-frame pass was made on the presses, the menu, or the loop seam.
- No fresh-eye review (`references/review.md`).
- No compare beside the gold still at the same size.
- The tabs have no ui-sdk agent-bridge test. The browser test finds them by name and uses the arrow keys.
- `astro dev` fails one tab test that passes on the built site. Cause not found.
