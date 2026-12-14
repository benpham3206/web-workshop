# {{NAME}}

The site for {{NAME}}. web-workshop generated it from `product.json`, the same file app-workshop generates the app from.

## Run

```
npm install
npm run dev        # http://localhost:4321
make verify        # facts, type check, build, budgets, links, canon, browser tests
make ci-local      # the workflow's checks in a fresh clone of the commit, with a record of what ran
make publish-check # run before the site goes live
```

Requires Node 22.22 or newer, and Chrome for the browser tests.

## What is whose

| Owner | Files |
|---|---|
| You | `world.md`, `src/pages/`, `src/content/`, `src/assets/`, `src/components/Mark.astro`, `src/components/hero/`, `src/components/home/`, `src/components/FactTabs.tsx`, `src/world/sky.ts`, `src/world/views.ts`, `public/`, this file |
| The app | `product.json` and `plan.json`. They are copies. Change them in the app, not here. |
| The workshop | everything else. `.web-workshop.json` lists each file with a hash. |

The pages start as the workshop's example. Rewrite `world.md` first, then replace the pages, the notes, the mark, the favicon and the hero demo to match it. `make publish-check` fails while the example's note, mark or hero demo is unchanged, or while a link in `product.json` points at example.com.

## Change a fact

The name, the one line, the status, the six colors, the links and the privacy data come from `product.json` and `plan.json`. They land in `src/site.ts`, `src/data/facts.json` and `src/styles/tokens.css`. `make verify` fails if one of those files is edited by hand.

1. Change `product.json` in the app and run app-workshop's update there.
2. From a web-workshop checkout: `make update PROJECT=path/to/this/site PRODUCT=path/to/app/product.json PLAN=path/to/app/resources/plan.json APPLY=1`.

## Take workshop fixes

From a web-workshop checkout:

```
make update PROJECT=path/to/this/site            # report only
make update PROJECT=path/to/this/site APPLY=1    # replace files you never edited
```

A file you edited is reported with a diff and left alone. Nothing is deleted.

## Before the App Store

`legal/` holds drafts of the privacy policy and the support page{{TERMS_NOTE}}. The collected data in them comes from the plan. Every `[bracket]` is a fact only you know. Fill them, have each page reviewed, and publish each at its own URL. They are drafts, not legal advice.
