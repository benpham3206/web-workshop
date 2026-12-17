# The guide

[The README](../README.md) is the short version. This is the rest.

- [Purpose and goal](#purpose-and-goal)
- [What a site gets](#what-a-site-gets)
- [What `make site` does](#what-make-site-does)
- [With an app from app-workshop](#with-an-app-from-app-workshop)
- [What the new site holds](#what-the-new-site-holds)
- [Run the workshop](#run-the-workshop)
- [Keep sites and the workshop in step](#keep-sites-and-the-workshop-in-step)
- [The contract with app-workshop](#the-contract-with-app-workshop)
- [Sites made from it](#sites-made-from-it)

## Purpose and goal

web-workshop exists so a builder can publish a site that is complete, current, and their own.

The goal is the most comprehensive and modern boilerplate for sites. Comprehensive means a generated site has what a published site needs. It does not yet. `RELEASE.md` names the gaps, and each release closes some of them on the way to 1.0. Modern means the pages are static HTML that works without JavaScript, use current browser features with a fallback, and stay inside size budgets. Neither limits what the builder can make. The site's world, words, and pages belong to the builder, who rewrites `world.md` first. The workshop holds no product. Every check is a floor, a minimum with a reason, and never a closed list of what a site may be.

web-workshop and [app-workshop](https://github.com/benpham3206/app-workshop) are separate repositories, and neither imports the other's code. They work in tandem. The same `product.json` generates the app there and its site here. The goal is that each also works alone. A site can be made from `product.json` alone, as the [quick start](../README.md#quick-start) shows. What only an app has, such as the data it collects, still comes from app-workshop's plan.

## What a site gets

A factory for small, quiet sites with a canon and budgets. It generates a product's site from the same `product.json` that [app-workshop](https://github.com/benpham3206/app-workshop) generates the app from, and later carries workshop fixes and product changes into that site without touching what the site edited. It holds no product: the example site describes web-workshop itself.

Every site made from it gets:

- Facts from one source. The name, status, colors, links and privacy data come from `product.json` and a `plan.json`, the app's or the one the site writes, and `make verify` fails when the site's copy drifts.
- A canon. `world.md` holds the rules, palette, type, motion and voice. Agents read its rules, and `make verify` checks the palette and the banned words against it.
- Static pages on the system face. They work without JavaScript and download no web fonts.
- A hero demo. The example draws `world.md` beside the page it makes, with the `stageshow` kit in `vendor/stageshow/`. It loads after first paint and shows a still frame without JavaScript or with reduced motion.
- Tabs that work from the keyboard and show every panel without JavaScript.
- Light and dark mode from the system setting.
- `make verify ALL=1` checks size budgets and accessibility.
- Legal drafts in `legal/` for the privacy policy, support page and terms, with the collected data filled from the plan.
- An optional 3D world: one WebGL canvas that stays behind every page as you move between them. It is off unless `site.world` is true in `product.json`.

## What `make site` does

The command writes the site into a new or empty folder, installs its packages, and runs the site's `make verify`. It needs the Node version in `.nvmrc` and Chrome, and the workshop's own packages, which `npm ci` installs.

Every page states the product's status, what it collects, and which sensors it reads, so `product.json` states all three. `"data": []` says it collects nothing, and `"sensors": {}` says it reads no sensor. When one is missing, the command stops and says what to add. Any other fact you leave out, such as a publisher, a support address, or a store link, stays off the page. The shared schema requires `identity`, which a site does not read.

A site with no app takes the `mascot` module and no other, and cannot list collected data or sensors, because only app-workshop has Apple's names for them. It also refuses any other field of `product.json` that holds something, such as `first_run`, because a page could not say what the app does with it, and it names the field and what to do. For those, use the app's plan.

To change a fact later, edit `product.json` in the site, then run `make update PROJECT=path/to/new-site APPLY=1` from the web-workshop checkout.

## With an app from app-workshop

app-workshop writes `resources/plan.json` in each app, and its plan wins wherever there is one. The same command finds it beside the app's `product.json`, and `PLAN=path` names one somewhere else.

```
make site PRODUCT=path/to/app/product.json OUTPUT=path/to/new-site
```

For a product with no generated app yet, app-workshop prints the plan: `python3 tooling/scaffold.py plan --config product.json --output plan.json`.

A site made with no app moves to the app with one command. It replaces the plan and the facts, and leaves the pages you edited as they are.

```
make update PROJECT=path/to/site PRODUCT=path/to/app/product.json APPLY=1
```

## What the new site holds

- The name, the one line, the status, the six colors, the links and the privacy data, in `src/site.ts`, `src/data/facts.json` and `src/styles/tokens.css`. The site's `make verify` fails when one is edited by hand.
- `world.md`, started from the product's facts and the workshop's defaults.
- The example's pages, notes, mark and hero demo, as a starting point.
- A [static article feed](../templates/site/README.md#publish-articles-for-the-app) from the same Markdown as the notes pages.
- `legal/`: drafts of the privacy policy and the support page, plus the terms of use when the plan asks for them. The collected data and its recipients are filled from the plan.
- `.web-workshop.json`: the template version and a hash for each file the workshop owns.
- `.web-workshop-placeholders.json`: a hash of the example's note, mark and hero demo. The site's `make publish-check` fails while one of them is unchanged, or while a link points at example.com.

Then rewrite `world.md`, and replace the pages, notes, mark and hero demo to match it. The starter pages read `src/data/facts.json`.

Before the first commit, `make verify` and `make publish-check` already work in the site. `make ci-local` needs a commit, because it runs the workflow's commands in a fresh clone of that commit:

```
cd path/to/new-site
git init
git add .
git commit -m "Create the site."
make ci-local
```

## Run the workshop

```
npm install
make verify        # seconds: facts, types, lint, and the factory tests that build no site; it says what it left out
make verify ALL=1  # adds the build, budgets, links, canon, browser tests, and the tests that build a whole site
make verify AGAIN=1 # runs the full check and the workflow linters, which use uv
make types         # the type check of every script and test
make lint          # Biome over every page, component, script, and style
make checks-list   # every check, and which of them a site may turn off
make ci-local      # the workflow's checks in a fresh clone of the commit, with a record of what ran
make live-check SITE=https://example.org   # reads the live site as a stranger does, and names what its host gets wrong
make factory       # the factory tests; ALL=1 includes the ones that build a site and run its browser tests
make first-paint   # times the home page's first paint in WebKit on a modelled phone network; THEN=/support/ times the next page too
```

Use the Node version in `.nvmrc` and install Chrome for the browser tests. Expect `npm install` on the pinned Node 22.22.0 to print `EBADENGINE` because `@astrojs/react@7.1.8` requires Node 22.23.4 or newer. Installation and verification both completed with the warning on 2026-12-14. [Astro React integration changelog](https://github.com/withastro/astro/blob/main/packages/integrations/react/CHANGELOG.md#711)

Run `npm run dev` to serve the example at `http://localhost:4321`. The checks serve the built site on a free port of their own, so it can keep running. Press Control-C to stop it, or run `npm run dev -- stop` if you started it with `--background`.

## Review before a push to road-to-1.0

Work reaches `road-to-1.0` only after a second model has read it. `make review` makes that a check you can run instead of a step to remember. It belongs to the workshop, and a generated site does not get it.

1. Commit everything. `make review` refuses while a tracked file has uncommitted changes, because a review names one commit.
2. Set the reviewer once per clone. It is a command that reads the review on stdin and prints findings that end in a Verdict line. Pick a model other than the one that wrote the change:

   ```sh
   git config workshop.reviewer 'codex exec -m gpt-6.2-sol -s read-only --ephemeral --color never -'
   git config workshop.reviewer 'claude -p --safe-mode --model opus --no-session-persistence --tools=Read,Grep,Glob'
   ```

   `REVIEWER='...'` in the environment overrides it for one run. On the make command line, write a dollar sign in it as `$$`. The Claude line ran a review of this workshop with `--model haiku` in place of `opus`. The Codex line comes from `codex exec --help` and has not run yet. Its read-only sandbox lets the reviewer read files and change none; the help names no separate switch for network access.
3. Run `make review`. It compares HEAD with its upstream branch, or with `origin/road-to-1.0`, or with the default branch, whichever first lacks HEAD. `REVIEW_BASE` names another. It sends `docs/REVIEW-BRIEF.md`, `AGENTS.md`, the commit messages, and the diff. It refuses to send a diff or message that holds a key shape, or that touches a secret or signing file. The shapes are copied from app-workshop's tracked-secret scan into `tooling/review.mjs`, because this workshop has no scan of its own. The scan covers what `make review` sends. Both reviewer commands can also read files in the clone, ignored ones such as `.env` included, so keep keys outside it. It stops the reviewer after `REVIEW_TIMEOUT` seconds, 1200 by default.
4. Read `.reviews/<commit>.md`. It names the reviewer, the model, the date, the range of commits, and the findings, and ends with `Verdict: pass` or `Verdict: changes requested`, as the reviewer decided. A reviewer that fails, times out, prints nothing, or ends on any other line writes no record, and an earlier record of the same commit stays as it was. The records stay in this worktree's `.reviews/` and out of Git, because committing one would make a new commit that it does not name.
5. `make push-check` fails unless HEAD has a passing review that covers every commit `origin/road-to-1.0` lacks. When it cannot check that range, because this clone has no `origin/road-to-1.0` or the push creates the branch, it fails and says why. `make hooks` installs `tooling/pre-push.sh` as the clone's pre-push hook, which runs the same check on a push to `road-to-1.0` and leaves other branches alone. The hook is optional, and `git push --no-verify` skips it.

## Keep sites and the workshop in step

Each file has one owner. `tooling/site-files.json` is the list.

| Owner | Files | On update |
|---|---|---|
| The site | `world.md`, `README.md`, `src/pages/`, `src/content/`, `src/assets/`, `src/components/Mark.astro`, `src/components/hero/`, `src/components/home/`, `src/components/FactTabs.tsx`, `src/world/sky.ts`, `src/world/views.ts`, `public/` | never read, never written |
| The workshop | `src/layouts/`, `src/styles/site.css`, `src/lib/`, the rest of `src/world/`, `scripts/`, `tests/`, `vendor/stageshow/`, `astro.config.mjs`, `Makefile`, `package.json`, `AGENTS.md`, the fact files, and the `legal/` drafts | replaced while its hash matches the record; reported with both texts once the site has edited it |
| The app, or you in a site with no app | `product.json`, `plan.json` | replaced only when you pass new ones. In a site with no app, update writes `plan.json` again from your `product.json` |

```
make update PROJECT=path/to/site                 # report only
make update PROJECT=path/to/site APPLY=1         # replace files the site never edited
make update PROJECT=path/to/site PRODUCT=path/to/app/product.json PLAN=path/to/app/resources/plan.json APPLY=1
```

The last form carries a changed product into the site: new facts, new colors, new privacy data in the drafts. Update never deletes a file and never writes through a link.

- **A fix to a workshop file** goes into web-workshop first, in its own pull request. Sites take it with `make update`.
- **A site that edits a workshop file** keeps its version. Every later update reports that file until the site deletes it, which accepts the workshop's.
- **A site made at 0.2.0** owns its pages, so its next update leaves them as they are and brings two new checks. `make verify ALL=1` runs a link check. The canon test fails a sensor section that says a sensor "is off until you turn it on", because the facts carry no switch. Replace that sentence in `src/pages/privacy.astro` and `src/components/home/PageHome.astro` with "The app reads each of these for the reason given with it."
- **A site copied by hand before this**, such as one made with `git clone`, comes under update with `make adopt PROJECT=path/to/site PRODUCT=... PLAN=...`. Adopt writes only paths that are absent and changes no file the site has.

## The contract with app-workshop

`vendor/app-workshop/` holds copies of app-workshop's product schema and plan schema, and `LOCK.json` pins their hashes and the app-workshop version. Inputs are checked against them. A plan carries the digest of the spec it was resolved from; a plan and a spec that do not match are refused. A plan the site writes holds only the fields a site reads and the mark `written_by`, and each field is checked against the same plan schema. `APP_WORKSHOP=path/to/app-workshop make factory` also compares the copies with their sources.

## Sites made from it

| Site | Repository |
|---|---|
| Aperture | `benpham3206/aperture-site` |
