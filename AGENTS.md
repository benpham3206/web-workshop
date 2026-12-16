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
8. **Vendored schemas are copies.** `vendor/app-workshop/LOCK.json` pins each one's hash. To take a new version, run `make vendor APP=<app-workshop checkout>`, which copies the files and updates the lock, then run `make verify`. Never edit a copy. The mutant runner, `mutants.py`, is one of them: this repository has no runner of its own.
9. **A test that reads a document has a mutant.** `tooling/mutants.json` breaks a file in a copy of the repository, and `make mutants` fails when the named test still passes. A factory test that reads a Markdown file, the workflow, or `dependabot.yml` needs a mutant that names it, and `tooling/mutants-owed.mjs` finds such tests as they run and fails when one has none. Add the mutant in the same change as the test, and stage a new file before the run, because the runner copies only what Git tracks. A test that nothing can break is a fault in the test.

## Files

```
tooling/site.mjs            the command line: validate, generate, adopt, update
tooling/lib/                schema.mjs (schema check), inputs.mjs (read and check the spec and the plan),
                            render.mjs (every file of one site), manifest.mjs (generate, adopt, update)
tooling/site-files.json     who owns each path
tooling/factory.mk          the factory's make targets; a site has no tooling/, so it has none of them
tooling/tests/              factory tests and the fixture spec and plan from app-workshop
tooling/mutants.json        the breaks `make mutants` makes: a file, an edit, and the test that has to fail on it
tooling/one-test.mjs        the mutant runner's test command: runs one test of a copy, and passes only when that test ran and passed
tooling/mutants-owed.mjs    runs the factory tests and lists each test that reads a document and has no mutant
tooling/document-reads.mjs  the preload that notes which test reads which document
templates/site/             templates for a site's world.md, README.md and AGENTS.md
templates/legal/            legal drafts; the generator fills them into a site's legal/
vendor/app-workshop/        the product and plan schemas and the mutant runner, copied from app-workshop, with LOCK.json
scripts/facts.mjs           builds the fact files; ships with every site so the site can check itself
TEMPLATE_VERSION            the version a site's .web-workshop.json records
docs/reference/spark.md     what makes sPARK finished, mapped onto this repo
```

## Verify

```
make verify
```

The example site's own checks (see `templates/site/AGENTS.md`), then the factory tests: schemas, inputs, ownership of every file, generation into an empty folder, the same bytes twice, adopt, update, and a generated site that builds and passes its fact, budget and canon checks. Then the mutants, about a minute: each check and each document is broken in a copy, and the run fails when its test still passes. It needs Python 3. `make factory` runs the factory tests alone and names each test that reads a document and has no mutant, and `make mutants` runs the mutants alone.

## Git

Work on a branch and open a pull request. Never push to `main` without the owner's yes.

## CI budget

Keep `.github/workflows/verify.yml` on `ubuntu-latest` only (no macOS/Windows runners), with `concurrency` (`cancel-in-progress: true`), `timeout-minutes`, draft-PR skipping, and system Chrome reuse so each run stays under one billed minute. `tooling/tests/factory.test.mjs` checks these rules.

When GitHub does not start the job, `make ci-local` runs the workflow's commands in a fresh clone of the commit and writes a record of what ran (see `templates/site/AGENTS.md`). Put the record in the pull request. `tests/ci-local.test.mjs` holds the workflow file's hash, so any edit to the workflow fails until `scripts/ci-local.mjs` has been read against it. A change to main still needs the record or a passing workflow; a job that did not start is not a pass.
