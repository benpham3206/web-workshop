# AGENTS.md

## What this is

web-workshop is a starting point for small sites: static pages, a canon in `world.md`, budgets checked by `make verify`, and an optional 3D world. It holds no product. The example site describes web-workshop itself and is a placeholder. Each real site lives in its own repository, copied with this history so it can merge later fixes. README.md says how to copy it and which files each side owns.

Principles it follows live in `principles` (`principles-visual`, `principles-language`, `principles-interaction`, `principles-world`, `principles-code`). This file says how they apply here; it does not restate them.

## Rules

1. **`world.md` first.** Copy, colors, type, motion and new pages trace to a line in it. Change the canon, then the code. `tests/canon.test.mjs` fails on any color or banned word the canon does not allow.
2. **Static by default.** Every page is HTML that reads and navigates with JavaScript off.
3. **Real screenshots, true facts.** On a product site, a feature appears beside a capture from the real product, or it stays off the site. Every fact on the site is true on the day it ships.
4. **Type and marks are chosen.** The system face is a choice with a reason in `world.md`. To change it, compare candidates on the real page and record the new reason. Keep a drawn mark.
5. **Budgets are requirements.** `scripts/budgets.mjs` holds them. Lower a budget when you can; never raise one to pass. `tests/budgets.test.mjs` enforces this.
6. **The world, when on.** `src/site.ts` sets `world`. When it is true, the canvas and chrome carry `transition:persist`, pages name a view with `<body data-view>`, every animated value reads from `src/world/time.ts`, reduced motion stops the world's motion, sound stays off until the visitor turns it on, and the world tests run. When it is false, nothing from `src/world/` ships, and `make verify` checks that.
7. **Boilerplate only.** Nothing product-specific lands here: no product names, screenshots, notes or demos, apart from the list of sites in README.md. A fix a site needs in a workshop-owned file lands here first, then the site merges it. README.md lists which files each side owns.

## Files

```
world.md                   the canon: rules, places, palette, type, motion, voice, and the optional world
src/site.ts                site switches: the name, and whether the 3D world is on
src/layouts/Site.astro     the shell every page shares
src/components/Mark.astro  the example mark; a site replaces it
src/styles/site.css        tokens from world.md, layout, pages
src/components/hero/       the example hero demo: HeroDemo.tsx (a React island) and its CSS; a site replaces it
src/components/ExampleTabs.tsx  tabs over three panels (ui-sdk, a React island); a site renames the panels
vendor/stageshow/          the kit that draws and films the hero demo (MIT, see NOTICE.md); do not edit it
src/pages/                 the places; 404.astro is "not found"
src/content/notes/         notes in Markdown
src/assets/                a site's real screenshots, imported through astro:assets (empty in the example)
src/world/                 the optional world: index.ts (boot, loop), sky.ts (shaders), views.ts, time.ts, sound.ts, prefs.ts
templates/legal/           legal page templates; every App Store app needs a privacy policy and support page URL
scripts/budgets.mjs        weight and image budgets, plus the world's budgets when it is on
tests/canon.test.mjs       palette and voice checked against world.md
tests/site.test.mjs        every place in a real browser; the world's contract when it is on
docs/reference/spark.md    what makes sPARK finished, mapped onto this repo; read before adding forms, analytics or custom controls
```

## Hazards

- **Node:** Astro 7.4.0 is pinned because 7.4.2 and later need Node 22.23.4 or newer. Upgrade Node on every machine before raising it.
- **Screenshots are large.** Import them through `astro:assets` so the build makes sized AVIF and WebP files; the image budget counts what the home page loads.
- **Islands:** the home page has two React islands. Each one loads after first paint, and the page works without them. `scripts/budgets.mjs` counts their JavaScript apart from first-load JavaScript.
- **The hero demo:** after each change, run `node vendor/stageshow/scripts/film.mjs http://localhost:4321/ --gate` on the built site at `--width 1280` and `--width 390`. Each run must print `rehearsal passed`. Then look at the film sheet. A site records the result in `src/components/hero/REHEARSAL.md`.
- **Security policy is a meta tag.** `astro.config.mjs` writes a Content-Security-Policy meta tag on every page: scripts run only from the site or as Astro's hashed inline scripts, and nothing loads from another origin. A static host such as GitHub Pages cannot send headers, so the meta tag cannot stop another site from framing a page (`frame-ancestors`). Before a site adds a form, sign-in, or anything a visitor clicks to act, move it to a host that sends `Content-Security-Policy: frame-ancestors 'none'`. To load anything from another origin, add it to the policy's directives on purpose; a browser test fails on any violation it logs. Inline styles stay allowed, because the islands set style attributes. Shiki is off for the same reason, so code blocks are plain.
- **Links leave quietly.** `<meta name="referrer" content="same-origin">` in the layout: a link to another site never tells it which page the visitor came from.
- **`make verify` uses port 4321.** If a dev server is on that port, the tests run against it and two tests fail. Stop the dev server first.
- **The world, when on:** Astro's default page animation drops frames while the world renders, so keep `transition:animate="none"` on `<html>`. Frame tests need a real GPU. Storage can throw in private windows; read and write preferences only through `src/world/prefs.ts`.

## Verify

```
make verify
```

Type check, build, budgets (weight, images, and no world code while the world is off), the canon check, then a browser run: every place renders without errors and works without JavaScript, the hero demo plays and holds its still frame under reduced motion, the tabs work from the keyboard, and axe finds no accessibility violations in light and dark. With the world on, the world tests also run: it survives 10 navigations within its frame budget, and reduced motion stops it.

## Git

Work on a branch and open a pull request. Never push to `main` without the owner's yes.
