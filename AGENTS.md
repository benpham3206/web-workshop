# AGENTS.md

## What this is

web-workshop is a starting point for websites that feel like a place: one 3D world that never reloads, real static pages, a canon in `world.md`, and budgets checked by `make verify`. The example world is the Observatory. To start a new site, copy the repo, rewrite `world.md` first, then replace the world and the pages to match it.

Principles it follows live in `principles` (`principles-world`, `principles-visual`, `principles-interaction`, `principles-sound`, `principles-code`). This file says how they apply here; it does not restate them.

## Rules

1. **`world.md` first.** Copy, colors, type, motion, sound and new pages trace to a line in it. Change the canon, then the code.
2. **The world persists.** The canvas and the chrome carry `transition:persist`. A page never sets up or tears down the world; it names a view with `<body data-view>`.
3. **One clock.** Every animated value in the world reads from `src/world/time.ts` (`Timeline`, `damp`). CSS animates only `opacity` and `transform`, with `--curve`.
4. **The page works without the world.** Every page is static HTML, readable and navigable with JavaScript or WebGL off. The painted sky in `world.css` is the fallback.
5. **Respect the visitor.** Sound stays off until they turn it on. Reduced motion stops the intro, the sky's turning and shooting stars. Meaning never depends on sight or sound alone; each view has a spoken label.
6. **Budgets are requirements.** `scripts/budgets.mjs` holds them. Lower a budget when you can; never raise one to pass.
7. **Type and marks are chosen, not defaulted.** Pick each typeface for a role in the canon, compare candidates side by side on the real page, and keep a drawn mark for the site.

## Files

```
world.md                 the canon: rules, places, palette, type, motion, sound, voice
src/world/               the world: index.ts (boot, loop), sky.ts (shaders), views.ts (where the dome points),
                         time.ts (timeline, damp), sound.ts (Web Audio kit), prefs.ts (stored preferences)
src/layouts/World.astro  the shell every page shares; persists canvas and chrome
src/components/Mark.astro the lettermark
src/styles/world.css     tokens from world.md, chrome, pages, fallbacks
templates/legal/         legal page templates; every App Store app needs a privacy policy and support page URL
src/pages/               the places; 404.astro is the uncharted sky
src/content/log/         log entries in Markdown
scripts/budgets.mjs      size and frame budgets
tests/world.test.mjs     the world's contract in a real browser
```

## Hazards

- **Node:** Astro 7.4.0 is pinned because 7.4.2 and later need Node 22.23.4 or newer. Upgrade Node on every machine before raising it.
- **Page transitions:** Astro's default page animation drops frames while the world renders; keep `transition:animate="none"` on `<html>`.
- **Frame tests need a real GPU.** `make verify` uses the installed Chrome. CI without a GPU skips nothing but may run slower; read frame failures there with that in mind.
- **Storage can throw** in private windows. Read and write preferences only through `src/world/prefs.ts`.

## Verify

```
make verify
```

Type check, build, size budgets, then a browser run: every place renders without errors, the world survives 10 navigations within its frame budget, reduced motion and no-JavaScript paths work, and axe finds no accessibility violations.

## Git

Work on a branch and open a pull request. Never push to `main` without the owner's yes.
