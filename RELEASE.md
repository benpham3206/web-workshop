# Release definition: web-workshop 0.1

Web-workshop 0.1 turns one `product.json` and its plan into a site that passes its own checks and is live for one real product. This file says what has to be true before the repository gets the tag `v0.1.0`. `TEMPLATE_VERSION` already reads 0.1.0.

Items marked "Decision" belong to the owner. An agent does not make them.

## In 0.1

- `make generate` writes a site from `product.json` and the app's plan.
- `make verify` checks the facts, the canon in `world.md`, the page budgets, accessibility, and the browser tests.
- `make update` and `make adopt` carry workshop changes into a site and can be interrupted and run again.
- Legal drafts for the privacy policy, the support page, and the terms.
- Light and dark mode, pages that work without JavaScript, and the optional 3D world.

## Not in 0.1

Messaging, sign-in, payments, a content system beyond notes, and hosting set up by the workshop. They come after 0.1.

## Checks that must pass

| Check | How | Today |
| --- | --- | --- |
| Site and factory tests | `make verify` | Passes. 10 site tests pass and 4 are skipped, and 19 factory tests pass |
| The copies of app-workshop's schemas match their sources | `APP_WORKSHOP=path make factory` | Passes against app-workshop main on 2026-12-13 |
| A fresh site passes its own checks | `make generate`, then `make verify` in the new site | A factory test covers the build and the static checks. The browser tests are not run on a fresh site |
| No builder instructions reach a visitor | A check that runs before publishing | Missing. `src/content/notes/start-here.md` tells the builder how to replace it, and nothing stops it shipping |
| Pages state facts from `src/data/facts.json` | Read the pages | Not done. A page that states a fact is kept true by hand |
| One real product's site is published | Open the URL | Not confirmed. `benpham3206/aperture-site` exists |
| That site takes this version | `make update` in the site | Not run |

## Decisions

- Decision: whether the publish check blocks 0.1 or the example note is replaced by hand for the first site.
- Decision: where the first site is hosted.
