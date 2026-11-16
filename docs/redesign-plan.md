# Plan: redesign the Aperture example site

Status: checkpoint, 2026-11-16. Steps 1 to 6 are built and `make verify` passes. Steps 7 and 8 are open. Branch: `redesign/stageshow-ui-sdk`, not pushed.

Decisions (Ben, 2026-11-16): the full plan with tabs; the island budget is 130 KB (measured 103.1 KB, over the 100 KB estimate below).

Changed from this plan: the ratio control is a menu, and the controls hide during a take, because the app's source says so. The story is now: pick 2.39 from the menu, record, stop, pick 1.43.

Open:
- Ben said the first render looked like slop. One pass is done (no fake horizon, no outline on the dark page, tighter titles). The main cause stays: the site has no picture from a real camera. One 16:9 frame from a device would fix more than any CSS.
- The stageshow rehearsal is not complete. See `src/components/hero/REHEARSAL.md`.
- Step 7: `AGENTS.md`, `README.md` and its screenshot do not describe the islands yet.
- Step 8: the pull request.

## The question

Can the home page carry one stageshow demo and one ui-sdk control and still pass `make verify` with first-load JavaScript at or below 15 KB?

## What is true today

- `make verify` passes on `main` (run 2026-11-13: 5 pass, 2 skipped world tests).
- The site is not loose. `world.md` is a canon, and tests enforce it: palette, banned words, no-JS pages, axe, weight budgets.
- The canon says "no motion on arrival" and "every feature has a real screenshot". The request conflicts with both lines. The canon must change before the code.
- stageshow needs React. ui-sdk (`vercel-labs/ui`, `@ui-sdk/react` 0.1.0-beta.1) needs React 19. The site ships about 3 KB of JavaScript now.
- The note "Frames, not crops" says the guides are lines and shading inside the 16:9 picture. A drawn demo can show that truthfully.

## Kill criteria

Stop and report if one of these is true. Do not raise a budget to pass.

1. First-load JS on the home page goes above 15 KB gzipped.
2. The lazy island JS (React, the kit, the tabs) goes above 100 KB gzipped. This number is an estimate. Measure it in step 2, then set the budget at 1.25 times the measured value.
3. The home page does not show a complete still of the demo and all four screenshots with JavaScript off.
4. axe reports a violation in light or dark mode.
5. The demo looks emptier or flatter than the closest stageshow gold example at the same size.

## Decisions for Ben

| # | Decision | Recommendation |
|---|---|---|
| 1 | Change the canon to allow motion: one hero demo, a page cross-fade, cards that rise on scroll. Reduced motion stops all three. | Yes. Without it the request cannot ship. |
| 2 | Add React as a lazy island with its own budget row, the same pattern the 3D world uses. First-load budget stays at 15 KB. | Yes. |
| 3 | The hero is a drawn demo, not a screenshot. Canon rule 1 gets one exception: "the hero demo is drawn from the app's tokens; feature sections keep real captures". | Yes. |
| 4 | Dark mode from the system setting. It uses the four dark colors already in the canon. No toggle. | Yes. |
| 5 | Merge three feature cards into one card with tabs (Landscape, Portrait, iPad). | Yes, but this is the weakest part. Tabs hide two captures until a press. The alternative is a bento grid with no ui-sdk control. |
| 6 | Keep the stageshow kit in `vendor/stageshow/`, outside `src/`, so the palette test does not read the kit's own colors. The demo maps kit tokens to canon colors. | Yes. Record it in `world.md`. |

## Design

**Hero.** The name and the one line stay. Below them, one wide dark stage: the app's landscape viewfinder, drawn at full container width (about 1040 by 478). It is the screen itself, with no device frame and no plate.

Story, 12 to 14 seconds, touch cursor:

1. Opens on the 1.43 IMAX guide with the thirds grid.
2. Three taps on the ratio pill: 1.90, 1.85, 2.39. The guide resizes, the shading follows, the label changes.
3. A tap on record. The tally turns vermilion, the lock closes, the timer counts.
4. A tap stops the take. One more tap on the pill returns to 1.43. The loop has a seen cause.

Poster frame: recording at 2.39, timer at 00:00:04. Compact design at 358 wide for phones.

**Features.** Card 1: "Frame for IMAX" with the 1.43 capture. Card 2: "Widescreen, too" with ui-sdk Tabs over the three 2.39 captures. Panels use `keepMounted`, and `@media (scripting: none)` shows all three with JavaScript off.

**CSS.**

- Tokens with `light-dark()`, `color-scheme` on `:root` and in a meta tag.
- Font sizes in `rem`, a fluid display size with `clamp()`, `text-wrap: balance` on titles and `pretty` on prose.
- `@view-transition { navigation: auto }` inside `prefers-reduced-motion: no-preference`.
- Scroll reveal with `animation-timeline: view()` inside `@supports`.
- `fetchpriority="high"` on the first capture, `loading="lazy"` on the others.

## Steps

Each step ends in a check. Do not start a step before the last check passes.

| # | Step | Check |
|---|---|---|
| 1 | Update `world.md`: motion, the drawn demo, dark colors in the palette row, type scale. | `node --test tests/canon.test.mjs` passes. |
| 2 | Add `@astrojs/react`, mount an empty island, add the island budget row to `scripts/budgets.mjs`. | `make budgets` prints first-load at or below 15 KB and a measured island size. |
| 3 | Build the hero still (one frame, no motion) at 1440 and 390. | Screenshot beside stageshow `dark-hero`. Kill criterion 5. |
| 4 | Add the script, the poster and the compact design. | Film the loop. Read each frame. No-JS page shows the still. |
| 5 | Build the tabs card. | Keyboard test: arrow keys move, panels switch. No-JS shows three captures. ui-sdk agent test finds the tabs by name. |
| 6 | Rewrite `site.css`: tokens, dark mode, type, transitions, reveal. | Screenshots of all five places, light and dark. axe in both. |
| 7 | Update `tests/site.test.mjs`, `AGENTS.md`, `README.md` and its screenshot. | `make verify` exits 0. |
| 8 | Open a pull request with a before and after image. Do not merge. | PR link. |

## Not in this plan

- Notes, privacy and 404 get the new tokens and type only. Their layout stays.
- No theme toggle, no sticky header, no web fonts, no AI chat. "Vercel's AI UI SDK" is read as the `ui-sdk` skill (`vercel-labs/ui`). If you meant the AI SDK chat hooks, say so: a chat needs a backend, and canon rule 2 forbids a form with no backend.
- The 3D world stays off.

## Working tree now

Not committed, on the branch:

- `package.json`, `package-lock.json`: React 19, `@astrojs/react` 7.1.8, `@ui-sdk/core` and `@ui-sdk/react` 0.1.0-beta.1, `lucide-react` 0.468.0, React types.
- `vendor/stageshow/`: the kit, with its MIT license and notices (868 KB of source).
- `docs/redesign-plan.md`: this file.

`main` is untouched. Nothing is pushed.
