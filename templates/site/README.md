# {{NAME}}

The site for {{NAME}}. web-workshop generated it from `product.json`, the same file app-workshop generates the app from.

## Run

```
npm install
make verify        # seconds: facts, type checks, and lint; it says what it left out
make verify ALL=1  # adds build, budgets, links, canon, browser tests; GitHub runs this
make types         # the type check of every script and test
make lint          # the lint of the same files
make live-check SITE=https://example.org   # reads the live site as a stranger does, and names what its host gets wrong
```

Use the Node version in `.nvmrc` and install Chrome for the browser tests. Expect `npm install` on the pinned Node 22.22.0 to print `EBADENGINE` because `@astrojs/react@7.1.8` requires Node 22.23.4 or newer. Installation and verification both completed with the warning on 2026-12-14. [Astro React integration changelog](https://github.com/withastro/astro/blob/main/packages/integrations/react/CHANGELOG.md#711)

Run `npm run dev` to serve the site at `http://localhost:4321`. The checks serve the built site on a free port of their own, so it can keep running. Press Control-C to stop it, or run `npm run dev -- stop` if you started it with `--background`.

Make the first Git commit before you run `make ci-local` on a new site.

```
git init
git add .
git commit -m "Create the site."
make ci-local
```

`make ci-local` runs the workflow's commands in a fresh clone of the commit and saves a record. You can run `make verify` and `make publish-check` before the first commit. Run `make publish-check` before the site goes live.

A check that does not fit your design may have a switch. `make checks-list` names each one, and says how to turn it off and why the others stay on.

## What is whose

| Owner | Files |
|---|---|
| You | `world.md`, `src/pages/`, `src/content/`, `src/assets/`, `src/components/Mark.astro`, `src/components/hero/`, `src/components/home/`, `src/components/FactTabs.tsx`, `src/world/sky.ts`, `src/world/views.ts`, `public/`, this file |
| The app | `product.json` and `plan.json`. They are copies. Change them in the app, not here. |
| The workshop | everything else. `.web-workshop.json` lists each file with a hash. |

The pages start as the workshop's example. Rewrite `world.md` first, then replace the pages, the notes, the mark, the favicon and the hero demo to match it. `make publish-check` fails while the example's note, mark or hero demo is unchanged, or while a link in `product.json` points at example.com, or while `dist/` was built for another address than `SITE` and `BASE` name, which it reports with both addresses.

## Publish articles for the app

Write Markdown in `src/content/notes/` with the title, summary, and date in the front matter. Astro builds the existing article page at `notes/<id>/`, the raw Markdown body at `notes/<id>.md`, and one index at `notes/index.json`. These paths sit under the site's configured base. Run `make articles FROM=<site address>` in an app with the articles module, or use `FROM=<built site folder>` to seed it from disk.

The index has an integer `version` of `1` and a `posts` array. Each post has `id`, `title`, `summary`, `date`, and `sha256`. The unique ID is the page's slug. It uses lowercase ASCII letters, digits, and hyphens, starts and ends with a letter or digit, and fits in 80 bytes. The date is a Gregorian calendar day in `YYYY-MM-DD`. The hash is lowercase hexadecimal and covers the exact UTF-8 bytes served at `notes/<id>.md`. The build allows 128 posts, a 256 KiB index, a 256 KiB body, and 8 MiB of Markdown across the feed. Use public image URLs served directly from the same HTTPS origin if they should appear in the app.

The feed uses Astro's uncompiled collection body and static endpoints. Both references were read on 2026-12-16. [Content collections](https://docs.astro.build/en/guides/content-collections/) [Static endpoints](https://docs.astro.build/en/guides/endpoints/)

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
