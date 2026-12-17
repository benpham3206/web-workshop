# AGENTS.md

## What this is

The site for {{NAME}} has static pages, a canon in `world.md`, budgets checked by `make verify`, an optional 3D world, and an optional mascot. web-workshop generated it from `product.json`, the file app-workshop generates the app from. README.md says which files are the site's, which are the workshop's, and how to take a workshop update.

Principles it follows live in `principles` (`principles-visual`, `principles-language`, `principles-interaction`, `principles-world`, `principles-code`). This file says how they apply here; it does not restate them.

## Rules

1. **`world.md` first.** Copy, colors, type, motion and new pages trace to a line in it. Change the canon, then the code. `tests/canon.test.mjs` fails on any color or banned word the canon does not allow.
2. **Static by default.** Every page is HTML that reads and navigates with JavaScript off.
3. **Real screenshots, true facts.** On a product site, a feature appears beside a capture from the real product, or it stays off the site. Every fact on the site is true on the day it ships.
4. **Type and marks are chosen.** The system face is a choice with a reason in `world.md`. To change it, compare candidates on the real page and record the new reason. Keep a drawn mark.
5. **Budgets are requirements.** `scripts/budgets.mjs` holds them. Lower a budget when you can; never raise one to pass. `tests/budgets.test.mjs` enforces this.
6. **The world, when on.** `src/site.ts` sets `world`. When it is true, the canvas and chrome carry `transition:persist`, pages name a view with `<body data-view>`, every animated value reads from `src/world/time.ts`, reduced motion stops the world's motion, sound stays off until the visitor turns it on (a visitor who left it on gets it back at their first gesture, and using the switch ends that wait), and the world tests run. When it is false, nothing from `src/world/` ships, and `make verify` checks that.
7. **Facts come from `product.json`.** The name, the one line, the status, the six colors, the links and the privacy data are written into `src/site.ts`, `src/data/facts.json` and `src/styles/tokens.css`. Never edit those three files, `product.json` or `plan.json` here: change `product.json` in the app, then run the workshop's update. `make verify` fails when a fact file no longer matches. A page that states one of these facts reads it from `src/data/facts.json`.
8. **Workshop files stay the workshop's.** A fix a workshop-owned file needs goes into web-workshop first and arrives here through its update. An edit made here turns that file into a conflict on every later update.
9. **Every flourish has a cause.** A badge, a border, a gradient or an animation shows a state or leads to an action. If it does neither, remove it. A badge marks an exception, such as an error, and never a state that always holds. Space and type separate groups before a card does.
10. **Copy is for the visitor.** A page says what the visitor can do or what the product does, in the visitor's words. It never names the tools that built it, repeats the control beside it, or explains the site's own files. `tests/canon.test.mjs` catches the banned words, emoji and exclamation marks; the rest is yours to read. Rules 9 and 10 come from [LLM UI Smells](https://gist.github.com/birep/bb865b2799d3f86d55fde62d7911afbb), public domain, read 2026-12-13.
11. **Dew, when on.** The `mascot` module in `product.json` sets `site.mascot`. Dew loads after the page paints and stays through page changes. Dew takes input only on its body and yields to page controls. Dew hears a key only while nothing on the page has focus, so nothing typed into a field reaches it, and a word half typed is dropped when focus moves. The footer's links stop short of the corner where Dew rests. Reduced motion keeps Dew in place. When the switch is off, the build excludes the mascot. A visitor can turn Dew off in the menu. In a browser that cannot show the menu, Dew stays off, and where Dew cannot draw, its switch is left out. The choice is kept in the browser, and Dew's code is not fetched for a visitor who turned Dew off.
12. **One leading action, and one menu.** The action most visitors came for is the one filled button on a page, and it comes first; every other action is outlined, and a chosen tab is ringed. The menu at the end of the header lists every place and then the visitor's settings, and it works with JavaScript off. A new setting goes in the menu, never in the header. `world.md` quotes Apple's Buttons page for the reason.
13. **Say what is kept.** A setting kept in the browser is named on the privacy page. Nothing about a visitor leaves the browser unless the privacy page says where it goes.
14. **A check holding taste may be refused, and one holding a visitor may not.** So a site can go below a floor for a reason of its own, `scripts/checks.json` lists every check by id. The four that hold taste or layout have a switch: add `{ "id": "<id>", "why": "<at least 12 characters>" }` to `site.checks_off` in `product.json` (in the app, when the site has one), and run the workshop's update. A check that protects a visitor has no switch, and `make checks-list` says why. A check that is off still runs. `make verify` ends by naming each one with its reason and saying whether it would have passed, and never counts it as passed. Do not edit a workshop test to switch a check off: that edit is a conflict on every update.

## Files

```
world.md                   the canon, including the optional world and mascot
product.json, plan.json    copies of the app's selection and its resolved plan; inputs, never edited here
src/site.ts                the name and the world and mascot switches, written from product.json
src/data/facts.json        the facts pages may state: name, one line, status, links, privacy data; written from the plan
src/styles/tokens.css      the six colors, light and dark; written from product.json
src/layouts/Site.astro     the shell every page shares
src/components/Mark.astro  the example mark; a site replaces it
src/styles/site.css        type, layout, pages
src/components/hero/       the hero demo: AppDemo.tsx (a React island, the app on a phone) and its CSS; a site makes it its own
src/components/home/       the two home pages: PageHome.astro (states the product) and PlaceHome.astro (the world as the page)
src/components/FactTabs.tsx  three facts as tabs (ui-sdk, a React island): devices, sensors, privacy
vendor/stageshow/          the kit that draws and films the hero demo (MIT, see NOTICE.md); do not edit it
src/pages/                 the places; 404.astro is "not found"
src/content/notes/         notes in Markdown
src/assets/                a site's real screenshots, imported through astro:assets (empty in the example)
src/world/                 the optional world: index.ts (boot, loop), sky.ts (shaders), views.ts, time.ts, sound.ts, prefs.ts
src/mascot/                Dew's renderer, input, motion, and lines
legal/                     drafts of the privacy policy, support page and terms, filled from the plan; finish and review them
scripts/facts.mjs          builds the fact files; `--check` is the first step of `make verify`
scripts/budgets.mjs        first-paint, weight, and image budgets, plus budgets for the world and mascot when enabled
scripts/links.mjs          every link, image, script, and #fragment in the built pages leads to a file or an id in dist/
scripts/live-check.mjs     `make live-check`: reads the live site and names what its host gets wrong, with what to change
scripts/checks.json        every check a site is held to, by id; the ones a builder may refuse have a switch, the rest say why they have none
scripts/checks.mjs         reads `site.checks_off`, refuses a wrong entry, and prints each check that is off; `make checks-list` lists them all
.web-workshop.json         the workshop's record: template version and a hash for each file it owns
tests/canon.test.mjs       palette and voice checked against world.md
tests/site.test.mjs        browser checks for each place: no errors, JavaScript off, the policy, the first paint, and accessibility
tests/check.mjs            `check(id, name, run)`: a test for a check with a switch, skipped with its reason when product.json turns it off
```

## Hazards

- **Node:** Astro 7.4.0 is pinned because 7.4.2 and later need Node 22.23.4 or newer. Upgrade Node on every machine before raising it.
- **What a host must do.** The site ships no hosting setup, so after each deploy run `make live-check SITE=https://your-address`, which reads the live site as a stranger does and names each way its host makes the site slow, hard to find, or unsafe, with what to change, and a site on GitHub Pages adds `HOST=github-pages` so that a rule its host cannot meet is advice and not a failure.
- **Screenshots are large.** Import them through `astro:assets` so the build makes sized AVIF and WebP files; the image budget counts what the home page loads.
- **Islands:** the home page has two React islands. Each one loads after first paint, and the page works without them. `scripts/budgets.mjs` counts their JavaScript apart from first-load JavaScript.
- **Film the hero demo.** After a change, start `make dev` and run `node vendor/stageshow/scripts/film.mjs http://localhost:4321/ --gate` at `--width 1280` and `--width 390`. Give each run a different `--out` path so you keep both film sheets. Use the dev server because the build puts the kit's styles and the site's styles in one file, and the gate then reports the kit's own rules as `kit override`.

  Exit 0 means the scan completed. Check for `rehearsal passed` and review the film sheet before you approve the run. Exit 1 with `--strict` means the completed scan found issues. Exit 2 means the tool could not complete the scan. These outcomes follow Stageshow's reporting code, read on 2026-12-14. [Film output](vendor/stageshow/scripts/film.mjs#L513) [Exit code calculation](vendor/stageshow/scripts/verification.mjs#L65)

  On a hero the server renders, Stageshow adds `data-ss-verification-stage` before React hydrates. React logs one hydration error that names the marker, and the film ends `inconclusive` with exit 2. Check that the marker mismatch is the only error, read the film sheet, and record the run as inconclusive in `src/components/hero/REHEARSAL.md` with the reason. Include any sampling gaps or other errors the run reports. An inconclusive run never counts as a pass, even if the gate prints `rehearsal passed`. The cold run reproduced this on 2026-12-14. [Stageshow's marker](vendor/stageshow/scripts/verification.mjs#L24)
- **Security policy is a meta tag.** `astro.config.mjs` writes a Content-Security-Policy meta tag on every page: scripts run only from the site or as Astro's hashed inline scripts, and nothing loads from another origin. A meta tag cannot carry `frame-ancestors` ([MDN](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/frame-ancestors), read 2026-12-14), so only a header can stop another site from framing a page, and `make live-check` fails when a site with a form sends none, or sends one that lets another site frame the page: only `'none'`, `'self'`, or the site's own address pass, and the line names any other source. To load anything from another origin, add it to the policy's directives on purpose; a browser test fails on any violation it logs. Inline styles stay allowed, because the build writes the stylesheets into each page and the islands set style attributes. Shiki is off because its themes bring colors `world.md` does not name, so code blocks are plain.
- **Links leave quietly.** `<meta name="referrer" content="same-origin">` in the layout: a link to another site never tells it which page the visitor came from.
- **The world, when on:** Astro's default page animation drops frames while the world renders, so keep `transition:animate="none"` on `<html>`. Frame tests need a real GPU. Storage can throw in private windows; read and write preferences only through `src/world/prefs.ts`. Each key carries the site's base path, so two sites on one origin do not share a setting.

## Verify

```
make verify          # seconds
make verify ALL=1    # adds the build, budgets, links, canon, and browser tests
```

The first command takes seconds. It checks the fact files, the types, and the lint of every page, script, and style, and ends by saying what it left out. `make verify ALL=1` adds the build, the budgets, the links between the built pages, canon, and the browser tests, and GitHub runs that. The link check follows no link off the site. The browser tests cover that every place loads without an error, reads and navigates with JavaScript off, takes no script the policy does not name, paints before what is still loading, and passes an accessibility scan in light and dark. The lint is Biome. Its rules are in `biome.json`, and a hit that is deliberate carries a `biome-ignore` comment with its reason.

It ends by naming each check that `site.checks_off` turns off, with its reason, so that list is the last thing you read, even when another check failed. `make publish-check` prints the same list, and `make ci-local` copies it into its record. When a check fails, its message names the check's id and the entry that turns it off.

`make verify ALL=1` runs the browser tests in Chromium. To see the site in Safari's engine and in Firefox's before it ships, run:

```
npx playwright install webkit firefox   # once on each machine
make test-browsers                      # builds, then runs tests/site.test.mjs in WebKit and then Firefox
```

It fails when either engine fails, and serves on a free port like `make verify ALL=1`. `ENGINE=webkit` or `ENGINE=firefox` picks the engine for one run of `make test`. A test that needs Chromium is skipped in the other engines with a reason that names what is missing.

When GitHub cannot run the workflow, or before a push, run the same commands here:

```
make ci-local          # the workflow's commands, in a fresh clone of the commit
make ci-local POST=1   # also leaves the record as a comment on the commit on GitHub
make ci-local BROWSERS=1   # also runs make test-browsers, which the workflow does not
```

Without `BROWSERS=1`, the record lists `make test-browsers` as not run.

It writes a record under `.ci-local/` that names each step as passed, failed, or not run, and counts the skipped tests. Paste the record into the pull request. It tests the commit, so commit first. It also lists how this machine differs from the workflow's, such as the Node version. The workflow file and `scripts/ci-local.mjs` change together: a test holds the workflow's hash, so an edit to one without the other fails `make verify`. One machine ran it and GitHub did not, so the record says so, and a check that did not run is never written as passed.

## Git

Work on a branch and open a pull request. Never push to `main` without the owner's yes.
