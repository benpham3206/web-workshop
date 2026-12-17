# AGENTS.md

## Purpose and goal

web-workshop exists so a builder can publish a site that is complete, current, and their own. The goal is the most comprehensive and modern boilerplate for sites, with room for the builder's own ideas, world, and experience. `docs/GUIDE.md` says this in full. For your work it means:

- Add what a published site needs, with a current source and the day you read it. Add nothing from memory.
- Write each check as a floor, a minimum with a reason. Never turn one into a closed list of what a builder may choose.
- Keep this repository separate from app-workshop. It shares `product.json`, and keeps copies of app-workshop's schemas and design coverage data under `vendor/app-workshop/`. It shares no code. It cannot make a site alone yet, because only app-workshop writes `plan.json`. Do not add another thing a builder needs from app-workshop to generate a site.

## What this is

web-workshop is a site factory. It takes a product's `product.json` and the app's resolved `plan.json`, both written by app-workshop, and generates a small static site with a canon, budgets, and legal drafts. The 3D world and Dew the mascot are optional. The factory turns Dew on when the product selects the `mascot` module. Its update carries later workshop fixes and later product facts into a site without touching a file the site edited.

It holds no product. The site at the repository root is the example: it is what the generator copies from, and it must pass `make verify` itself.

Principles it follows live in `principles` (`principles-visual`, `principles-language`, `principles-interaction`, `principles-world`, `principles-code`).

## Two rule sets

- **Site rules** are in `templates/site/AGENTS.md`. Every generated site gets that file, and the example at the root follows it too. Read it before touching `src/`, `world.md`, `scripts/` or `tests/`.
- **Factory rules** are below.

## Factory rules

1. **Boilerplate only.** Nothing product-specific lands here: no product names, screenshots, notes or demos, apart from the list of sites in `docs/GUIDE.md`.
2. **Every file has one owner.** `tooling/site-files.json` puts each tracked path in one list: workshop, site, facts, or internal. A new file goes into a list in the same change, or `make verify` fails.
3. **Generate never overwrites.** It writes into an empty folder or refuses. Adopt writes only paths that are absent. Update replaces a file only when its hash still matches `.web-workshop.json`, reads it again right before the write and leaves it when it changed meanwhile, reports every other difference with a diff, and deletes nothing.
4. **Inputs are data.** `product.json` and `plan.json` are checked against the schemas in `vendor/app-workshop/` and never executed. A plan whose digest does not match its spec is refused.
5. **The same inputs give the same site,** byte for byte.
6. **No workshop internals in a site.** `tooling/`, `templates/`, `docs/` and `vendor/app-workshop/` stay here.
7. **The example is a render.** `world.md`, `src/site.ts`, `src/data/facts.json` and `src/styles/tokens.css` at the root are what the templates give for the example's facts. Change the template or `scripts/facts.mjs`, then the root file; a test compares them.
8. **Vendored schemas are copies.** `vendor/app-workshop/LOCK.json` pins each one's hash. To take a new version, run `make vendor APP=<app-workshop checkout>`, which copies the files and updates the lock, then run `make verify`. Never edit a copy.


## Files

```
tooling/site.mjs            the command line: validate, generate, adopt, update
tooling/lib/                schema.mjs (schema check), inputs.mjs (read and check the spec and the plan),
                            render.mjs (every file of one site), manifest.mjs (generate, adopt, update)
tooling/site-files.json     who owns each path
tooling/factory.mk          the factory's make targets; a site has no tooling/, so it has none of them
tooling/review.mjs          make review, push-check, and hooks; tooling/pre-push.sh is the hook, docs/REVIEW-BRIEF.md the brief
tooling/tests/              factory tests and the fixture spec and plan from app-workshop
biome.json                  the linter's rules: what it keeps because it finds faults, and what is off as taste
scripts/biome/              the linter's one rule of this repository's own: no catch that drops its error
templates/site/             templates for a site's world.md, README.md and AGENTS.md
templates/legal/            legal drafts; the generator fills them into a site's legal/
vendor/app-workshop/        the product and plan schemas, copied from app-workshop, with LOCK.json
scripts/facts.mjs           builds the fact files; ships with every site so the site can check itself
TEMPLATE_VERSION            the version a site's .web-workshop.json records
docs/reference/spark.md     what makes sPARK finished, mapped onto this repo
```

## Verify

Run `make check` for [website coverage](docs/workshop-coverage.md). Its inventory and example specs live under `tooling/coverage/`.

```
make verify          # seconds: the checks, the facts, the types, the lint, and the factory tests that build no site
make verify ALL=1    # adds the build, the budgets, the links, the browser tests, and the tests that build a whole site
make verify AGAIN=1  # runs the full check and the workflow linters, which use uv
```

The everyday run ends by saying what it left out. Before a release, run `make verify AGAIN=1`. The lint is Biome, pinned in `package.json`. It reads every page, component, script, and style and keeps the rules that find faults. `biome.json` gives the reason for each rule that is off. A deliberate hit carries a `biome-ignore` comment with its reason beside it.

The tests are few, and each one protects something a builder cannot easily get back: update and adopt leave a builder's edits alone, no tracked file names a private folder, a site generates and builds, the pages work without JavaScript and pass an accessibility scan, the first paint does not wait, and the policy names every script. A test that checked wording, read a script's source, tested another test, or said what another says does not belong here.

## Git

Work on a branch and open a pull request. Never push to `main` without the owner's yes.

## Review before a push to road-to-1.0

A push to `road-to-1.0` carries reviewed work: a model other than the maker read the diff and passed it. Commit the work, run `make review`, and read the findings in `.reviews/<commit>.md`. Fix each finding or say in the pull request why it stands, commit, and review again. Push only when `make push-check` passes. The reviewer command comes from `REVIEWER` or `git config workshop.reviewer`, and `docs/GUIDE.md` gives the two reviewer commands for this Mac and says which one has run. Never write a review file by hand, and never report a review that did not finish as a pass.

## CI budget

Keep `.github/workflows/verify.yml` on `ubuntu-latest` only (no macOS/Windows runners), with `concurrency` (`cancel-in-progress: true`), `timeout-minutes`, and system Chrome reuse so each run stays short. It runs on drafts too, because this repository is public and its runs are free.

The example, factory checks, four generated sites, and workflow linters run side by side. The required `verify` job needs every job to succeed. A generated-site case can cite an earlier pass on matching inputs. A change is tested in Safari's engine on the example alone, because every site shares that layout. Nightly runs from `main`, version tags, and the manual `again` option run every case, with Safari's engine on each site. A generated site gets its own workflow from `templates/site/verify.yml`.

When GitHub does not start the job, `make ci-local` runs the workflow's commands in a fresh clone of the commit and writes a record of what ran (see `templates/site/AGENTS.md`). Put the record in the pull request. `tests/ci-local.test.mjs` holds the workflow file's hash, so any edit to the workflow fails until `scripts/ci-local.mjs` has been read against it. A change to main still needs the record or a passing workflow; a job that did not start is not a pass.
