# web-workshop

## Purpose and goal

web-workshop exists so a builder can publish a site that is complete, current, and their own.

The goal is the most comprehensive and modern boilerplate for sites. Comprehensive means a generated site has what a published site needs. It does not yet. `RELEASE.md` names the gaps, and each release closes some of them on the way to 1.0. Modern means the pages are static HTML that works without JavaScript, use current browser features with a fallback, and stay inside size budgets. Neither limits what the builder can make. The site's world, words, and pages belong to the builder, who rewrites `world.md` first. The workshop holds no product. Every check is a floor, a minimum with a reason, and never a closed list of what a site may be.

web-workshop and [app-workshop](https://github.com/benpham3206/app-workshop) are separate repositories, and neither imports the other's code. They work in tandem. The same `product.json` generates the app there and its site here. The goal is that each also works alone. This one does not yet. A site needs a `plan.json`, and only app-workshop writes one. `RELEASE.md` lists that under what 0.2 leaves out.

## License

This repository has no license yet, so nobody else may reuse its code until the owner chooses one. The owner has not decided which license that will be.

## What it is

A factory for small, quiet sites with a canon and budgets. It generates a product's site from the same `product.json` that [app-workshop](https://github.com/benpham3206/app-workshop) generates the app from, and later carries workshop fixes and product changes into that site without touching what the site edited. It holds no product: the example site describes web-workshop itself.

![The example site](docs/example-site.png)

Every site made from it gets:

- Facts from one source. The name, status, colors, links and privacy data come from `product.json` and the app's resolved plan, and `make verify` fails when the site's copy drifts.
- A canon. `world.md` holds the rules, palette, type, motion and voice. Agents read its rules, and `make verify` checks the palette and the banned words against it.
- Static pages on the system face. They work without JavaScript and download no web fonts.
- A hero demo. The example draws `world.md` beside the page it makes, with the `stageshow` kit in `vendor/stageshow/`. It loads after first paint and shows a still frame without JavaScript or with reduced motion.
- Tabs that work from the keyboard and show every panel without JavaScript.
- Light and dark mode from the system setting.
- Budgets. `make verify` fails when a page's weight, its images, or its accessibility break a limit.
- Legal drafts in `legal/` for the privacy policy, support page and terms, with the collected data filled from the plan.
- An optional 3D world: one WebGL canvas that stays behind every page as you move between them. It is off unless `site.world` is true in `product.json`.

## Run

```
npm install
make verify        # facts, type checks, lint, build, budgets, links, canon, browser tests, factory tests
make types         # the type check of every script and test
make lint          # the lint of the same files
make ci-local      # the workflow's checks in a fresh clone of the commit, with a record of what ran
make factory       # the factory tests, including browser tests on a generated site
make first-paint   # times the home page's first paint in WebKit on a modelled phone network
```

Use the Node version in `.nvmrc` and install Chrome for the browser tests. Expect `npm install` on the pinned Node 22.22.0 to print `EBADENGINE` because `@astrojs/react@7.1.8` requires Node 22.23.4 or newer. Installation and verification both completed with the warning on 2026-12-14. [Astro React integration changelog](https://github.com/withastro/astro/blob/main/packages/integrations/react/CHANGELOG.md#711)

Run `npm run dev` to serve the example at `http://localhost:4321`. The checks serve the built site on a free port of their own, so it can keep running. Press Control-C to stop it, or run `npm run dev -- stop` if you started it with `--background`.

## Make a new site

A site is generated from two files that app-workshop writes: `product.json`, the product's selection, and the app's `resources/plan.json`, what that selection needs.

```
make generate PRODUCT=path/to/app/product.json PLAN=path/to/app/resources/plan.json OUTPUT=path/to/new-site
cd path/to/new-site
npm install
make verify
git init
git add .
git commit -m "Create the site."
make ci-local
```

`make verify` and `make publish-check` work before the first commit. `make ci-local` needs a commit because it runs the workflow's commands in a fresh clone of that commit.

For a product with no generated app yet, app-workshop prints the plan: `python3 tooling/scaffold.py plan --config product.json --output plan.json`.

Generation needs an empty folder. The new site holds:

- The name, the one line, the status, the six colors, the links and the privacy data, in `src/site.ts`, `src/data/facts.json` and `src/styles/tokens.css`. The site's `make verify` fails when one is edited by hand.
- `world.md`, started from the product's facts and the workshop's defaults.
- The example's pages, notes, mark and hero demo, as a starting point.
- `legal/`: drafts of the privacy policy and the support page, plus the terms of use when the plan asks for them. The collected data and its recipients are filled from the plan.
- `.web-workshop.json`: the template version and a hash for each file the workshop owns.
- `.web-workshop-placeholders.json`: a hash of the example's note, mark and hero demo. The site's `make publish-check` fails while one of them is unchanged, or while a link points at example.com.

Then rewrite `world.md`, and replace the pages, notes, mark and hero demo to match it. The pages do not read `src/data/facts.json` yet; until they do, a page that states a fact must be kept true by hand.

## Keep sites and the workshop in step

Each file has one owner. `tooling/site-files.json` is the list.

| Owner | Files | On update |
|---|---|---|
| The site | `world.md`, `README.md`, `src/pages/`, `src/content/`, `src/assets/`, `src/components/Mark.astro`, `src/components/hero/`, `src/components/home/`, `src/components/FactTabs.tsx`, `src/world/sky.ts`, `src/world/views.ts`, `public/` | never read, never written |
| The workshop | `src/layouts/`, `src/styles/site.css`, `src/lib/`, the rest of `src/world/`, `scripts/`, `tests/`, `vendor/stageshow/`, `astro.config.mjs`, `Makefile`, `package.json`, `AGENTS.md`, the fact files, and the `legal/` drafts | replaced while its hash matches the record; reported with both texts once the site has edited it |
| The app | `product.json`, `plan.json` | replaced only when you pass new ones |

```
make update PROJECT=path/to/site                 # report only
make update PROJECT=path/to/site APPLY=1         # replace files the site never edited
make update PROJECT=path/to/site PRODUCT=path/to/app/product.json PLAN=path/to/app/resources/plan.json APPLY=1
```

The last form carries a changed product into the site: new facts, new colors, new privacy data in the drafts. Update never deletes a file and never writes through a link.

- **A fix to a workshop file** goes into web-workshop first, in its own pull request. Sites take it with `make update`.
- **A site that edits a workshop file** keeps its version. Every later update reports that file until the site deletes it, which accepts the workshop's.
- **A site made at 0.2.0** owns its pages, so its next update leaves them as they are and brings two new checks. `make verify` runs a link check. The canon test fails a sensor section that says a sensor "is off until you turn it on", because the facts carry no switch. Replace that sentence in `src/pages/privacy.astro` and `src/components/home/PageHome.astro` with "The app reads each of these for the reason given with it."
- **A site copied by hand before this**, such as one made with `git clone`, comes under update with `make adopt PROJECT=path/to/site PRODUCT=... PLAN=...`. Adopt writes only paths that are absent and changes no file the site has.

## The contract with app-workshop

`vendor/app-workshop/` holds copies of app-workshop's product schema and plan schema, and `LOCK.json` pins their hashes and the app-workshop version. Inputs are checked against them. A plan carries the digest of the spec it was resolved from; a plan and a spec that do not match are refused. `APP_WORKSHOP=path/to/app-workshop make factory` also compares the copies with their sources.

## Sites made from it

| Site | Repository |
|---|---|
| Aperture | `benpham3206/aperture-site` |

[AGENTS.md](AGENTS.md) has the rules, file map and hazards.

[SECURITY.md](SECURITY.md) says where to report a security hole and what a generated site's owner answers for.
