# Rehearsal: viewfinder hero demo

Status 2026-11-16: the film gate passes at 1280 and 390. A fresh-eye review is not done.

Gold: `dark-hero` (kept: depth from surface steps on black, one lit color, a still that works alone; changed: no window, the stage is the app's screen).
Beats: 1 open on 1.43 IMAX, 2 pick 2.39 Scope from the ratio menu, 3 record and count to 00:00:04, 4 stop, 5 pick 1.43 IMAX again. Loop about 15 s.
Source of truth: `~/Projects/aperture/app/App` (`AspectRatio.swift`, `BandContent.swift`, `ViewfinderView.swift`). Labels, order, sizes, the menu, and the hidden controls during a take come from that code.

Captured: 1440 and 390 wide, light and dark page, reduced motion, JavaScript off. `make verify` passes (8 pass, 2 world tests skipped).

Film (`node vendor/stageshow/scripts/film.mjs http://localhost:4321/ --gate`, built site):
- 1280 wide: `rehearsal passed`. 390 wide: `rehearsal passed`. The 390 run films the compact design.
- Coverage is `inconclusive` on each run (sampling gaps up to 130 ms). The film sheets at both widths were read frame by frame: each beat shows its result, the menu opens inside the stage, and the loop ends where it starts.
- Fix that cleared the gate: the picture now runs to three edges of the screen (1010 x 496 wide, 270 x 605 compact). Before, it sat in uneven gutters.

Assumptions:
- The ratio menu is drawn from kit parts. It was not compared with a capture of the real iOS menu. The check mark side is a guess.
- The guide changes over 0.42 s. The app changes it in one frame.
- The hidden controls keep their space during a take. In the app the record button moves to the middle of the band.
- The picture is a drawn dusk over three ridges. No capture of the app with a real camera feed exists. Replace the drawing when one exists.

Not done:
- No fresh-eye review (`references/review.md`) and no compare beside the gold still at the same size.
- The tabs have no ui-sdk agent-bridge test. The browser test finds them by name and uses the arrow keys.
- `astro dev` fails one tab test that passes on the built site. Cause not found.
