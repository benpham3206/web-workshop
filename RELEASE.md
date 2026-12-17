# Release definition: web-workshop 0.2

Web-workshop 0.2 makes a site that cannot publish with the workshop's example content, gives every page one leading action and a menu, and reads the product spec that app-workshop 0.2 writes. This file says what had to be true before the repository got the tag `v0.2.0`, and its checkpoints say the same for each version after it. `TEMPLATE_VERSION` reads 0.2.1.

Items marked "Decision" belong to the owner. An agent does not make them.

## What every checkpoint holds

A checkpoint is a tagged point release of both workshops, written down before its work starts, so the work has a fixed bar. The checkpoints are at the end of this file. Each one has these six parts, and `tooling/tests/checkpoints.test.mjs` fails when one is missing.

1. **A builder can.** What a builder can do at this version that they could not do before, in one sentence.
2. **Pieces.** The pieces of work, each with the test that fails without it.
3. **Checks.** The checks that ran, where they ran, and what did not run.
4. **Review.** Who read the work, what they found, and how each finding was answered.
5. **Decisions.** The owner's decisions, each marked Decision. An agent does not make them.
6. **The tag.** The owner's yes for the tag.

## In 0.2

- Everything in 0.1: `make generate`, `make verify`, `make update`, `make adopt`, the legal drafts, light and dark mode, pages that work without JavaScript, and the optional 3D world.
- `make publish-check` stops a site whose note, mark, or hero demo is still the workshop's example, or that links to example.com.
- Each page has one leading action. The header has a three-line menu that opens without JavaScript and holds the page links and the visitor's settings.
- A support page, and a footer that stays at the foot of the window on a short page.
- Dew, an optional mascot a visitor can turn off. It never rests on a link at the end of a page.
- The workflow's actions are pinned to reviewed commits, and a test reads the content security policy.
- The copies of app-workshop's schemas are locked to app-workshop 0.2.0, so a product with badges, a mascot, a philosophy, or a chosen design generates a site.
- When a schema refuses a spec or a plan, and the plan was written by a different app-workshop version, the refusal names both versions and the command that renews the older side. A plan from another version that still fits the schemas is accepted.

Dew and the menu were planned for 0.3 and landed early. 0.3 keeps what is still missing: a site's four levels and its behaviors as data, and one real product's site with its own content.

## Not in 0.2

Messaging, sign-in, payments, a content system beyond notes, and hosting set up by the workshop.

A site made without app-workshop. A site needs a `plan.json`, and only app-workshop's resolver writes one. The goal is that each workshop works alone, so this is owed before 1.0.

## Release rules

These rules tell a builder on an older version whether an update can hurt their site. Each rule says whether code holds it or the owner still has to decide it.

### What the code already holds

- `product.json` and `plan.json` are checked against the copies of app-workshop's schemas in `vendor/app-workshop/`, and `vendor/app-workshop/LOCK.json` names the app-workshop version they came from. `tooling/lib/inputs.mjs` holds this.
- A plan from another app-workshop version is read when it still fits those schemas. When a schema refuses a spec or a plan, and the plan came from another version, the refusal names both versions and the command that renews the older side. `tooling/tests/factory.test.mjs` tests both.
- A plan resolved from a different `product.json` is refused, with the command that renews it.
- `make update` replaces a file only when its hash still matches `.web-workshop.json`, reports every other difference with a diff, and deletes nothing. `.web-workshop.json` records the `TEMPLATE_VERSION` the site was made from.
- `CHANGELOG.md` starts with Unreleased or the version in `TEMPLATE_VERSION`, and that version and every tagged version have a section. `tooling/tests/changelog.test.mjs` holds this.

### Proposals

- Decision: which number a change raises. A fix that asks nothing of the builder raises the last number. A new feature raises the middle number. Before 1.0, a breaking change also raises the middle number. From 1.0 on, it raises the first.
- Decision: what breaks `product.json` and `plan.json` for a site. New copies of app-workshop's schemas break them when the copies refuse a spec or a plan the old copies accepted. A release that takes such copies names the app-workshop version it now reads, and the command that renews an older app.
- Decision: what breaks a generated site. A change breaks it when the site's `make verify` or `make publish-check` fails after `make update` where it passed before, or when the builder has to edit a file the site owns.
- Decision: what a builder is told. Each breaking change has a line in `CHANGELOG.md` that starts with "Change:". The line names the file or command, says what now fails, and gives the command or edit that fixes it. The release notes repeat those lines under "Before you use it".
- Decision: the order of a release. One commit sets `TEMPLATE_VERSION` and renames the Unreleased section to that version. The tag goes on the commit that merges it.

## Checks that must pass

| Check | How | Today |
| --- | --- | --- |
| Site and factory tests | `make verify` | Passes at `b3f7c9a` on 2026-12-14, on one Mac. 41 site tests pass and 29 are skipped with the modules off, and 27 factory tests pass. One of the 27 generates a site with Dew on and runs every site test in it. That test runs unless Chrome reports a software renderer. On GitHub's runner, which draws WebGL in software, it is skipped and says so, so no run on GitHub covers Dew's tests. The world's tests are skipped everywhere but by hand. A count here names its commit, and a test fails when one does not |
| Dew's tests on a slow renderer | A site with Dew on, run three times as it is and three times with `SOFTWARE_WEBGL=1` | Passes at `afdc345` on 2026-12-14, on one Mac. In each of the six runs, 37 site tests pass and 8 are skipped. Dew's tests now read the draw that answered an action, or ask Dew for one more draw, so those tests no longer depend on how fast a frame arrives. Two checks still wait a fixed time, 220 ms for a hidden tab and 620 ms for a repeated section caption, because each checks that nothing happens. Each changed test fails against a copy with one matching break. The factory still skips its Dew run where Chrome reports a software renderer. Lifting that skip needs a run on GitHub, which is planned for 2027-01-01 or later |
| The same on GitHub | The `verify` workflow | Passes on main at `c46e163` on 2026-12-14 (UTC), the first run after the repository became public. 26 site tests pass, 25 are skipped with the modules off, and 23 factory tests pass. It did not run on the tagged commit `1adf901`, which was checked on one Mac |
| The copies of app-workshop's schemas match their sources | `APP_WORKSHOP=path make factory` | Passes against app-workshop main at 0.2.0 on 2026-12-13 |
| A fresh site passes its own checks | `make generate`, then `make verify` in the new site | Passed for an existing product's spec with badges and the mascot on, with web-workshop 0.2.0, on 2026-12-13. No count is given for that run: the note from that day does not match the number of tests in the suite at `1adf901`, and the run's commit was not recorded. On 2026-12-14, the factory fixture passed outside Git and in a repository before its first commit. |
| The film check completes on a hero the server renders | Run the Stageshow film check at both widths | Inconclusive on 2026-12-14. [`vendor/stageshow/scripts/verification.mjs:24`](vendor/stageshow/scripts/verification.mjs#L24) writes `data-ss-verification-stage` before React hydrates. React logs a mismatch, and the film check exits 2 until Stageshow fixes the marker. The owner can decide whether to report it to the kit's author. |
| No example content reaches a visitor | `make publish-check` in the site | Works. It stops that product's generated site and names the example note, mark, and hero demo |
| An independent review of each change | A separate reviewer | Done on 2026-12-13 for the publish check, Dew, the menu, and the version advice. The review's ten site findings are fixed. The new browser tests fail on the source before the fixes. The other two changes are a corrected line in this file and a pinned digest test, and those tests pass before and after |
| A site opened from a link in a post paints soon | `make verify` holds it, and `make first-paint` times it | The budgets and the Safari paint test passed at `40a0eb1` on 2026-12-14, on one Mac. On a modelled phone network with one redirect, the example's first contentful paint in WebKit was 1268 ms against 1783 ms before the change (medians of five cold runs, 16 KB TLS records). In Chrome with a 4x slower CPU it was about 120 ms later with 16 KB records and about 200 ms sooner with 4 KB records. Not run on a real iPhone or in the X app, and no host is set up |
| Safari, Firefox, and a real phone | By hand | Not run. The browser tests use Chromium |
| Dependencies have no known advisory | `npm audit` | Four moderate findings on 2026-12-14, after `npm ci` at `7ec3359`. Astro 7.4.0 has two advisories. [GHSA-mh32-jxcr-mh9f](https://github.com/advisories/GHSA-mh32-jxcr-mh9f), on dynamic tag names, is fixed after 7.4.4. [GHSA-r3h5-4585-7x3w](https://github.com/advisories/GHSA-r3h5-4585-7x3w), on the Node server's image endpoint, is fixed after 7.4.6. Every Astro from 7.4.2 needs Node 22.23.4, so both fixes wait on the Node move. A generated site uses neither feature. css-what 7.0.0 has three advisories, fixed in 8.1.0. It comes through svgo 4.1.0, which Astro requires, and css-select 6.0.0 is flagged only because it uses it. svgo 4.1.0 is the latest release and asks for css-what ^7.0.0 and css-select ^6.0.0, so that fix waits on a new svgo release. A lockfile with Astro 7.5.1 still reports the css-what findings, and `npm audit` then offers Astro 5.15.9, a downgrade |
| A hole can be reported privately | `SECURITY.md`, and GitHub's private reporting | The file is written. Private reporting was off on both workshops' repositories early on 2026-12-14. The owner said yes that day, and GitHub's API has reported it on for both since: `gh api repos/benpham3206/web-workshop/private-vulnerability-reporting` returns `{"enabled":true}`, and the same for app-workshop |
| Updates arrive as proposals | `.github/dependabot.yml`, monthly, minor and patch in one pull request and major in another, for npm and for the workflow's actions | Not run. The file is not on main yet |
| Pages state facts from `src/data/facts.json` | Read the pages | Not done. A page that states a fact is kept true by hand |
| One real product's site is published | Open the URL | Not confirmed. `benpham3206/aperture-site` exists |
| That site takes this version | `make update` in the site | Not run |

## Decisions

- Decided on 2026-12-13: `v0.2.0` is tagged on `1adf901` and released.
- Decided on 2026-12-13: the repository is public. GitHub now runs the workflow, and a rule on main requires its `verify` check.
- Decision: the tag `v0.1.0`, on the last commit whose version file reads 0.1.0.
- Decided on 2026-12-14: private vulnerability reporting is on in each repository's settings, under Advanced Security. `SECURITY.md` points reporters there. [Configuring private vulnerability reporting](https://docs.github.com/en/code-security/security-advisories/working-with-repository-security-advisories/configuring-private-vulnerability-reporting-for-a-repository), read on 2026-12-14.
- Decision: a license. Until one is added, all rights are reserved.
- Decision: where the first site is hosted.
- The owner decides when every machine moves to Node 22.23.4 or newer and Astro can move to 7.5.1. Until then, `.github/dependabot.yml` holds back `astro` 7.4.2 and later and `@astrojs/react` after 7.1.8, because npm lists Node 22.23.4 as their minimum. The move removes those entries. On 2026-12-14, the install and site checks completed on the Node 22.22.0 pin despite the `EBADENGINE` warning from `@astrojs/react@7.1.8`. [Astro React integration changelog](https://github.com/withastro/astro/blob/main/packages/integrations/react/CHANGELOG.md#711)

## Checkpoint 0.2.1

**A builder can** trust what 0.2.0 shipped, and read how each repository is run.

### Pieces

The state of each piece was read from `git log` and GitHub's pull requests on 2026-12-14. Every piece that is done is on branch `chore/0.2.1-housekeeping`. The branch is pushed, and pull request #29 holds it.

| Piece | The test that fails without it | State on 2026-12-14 |
| --- | --- | --- |
| The faults from the two principles reviews of 0.2.0 | Each fix's test is named in its pull request | Merged here in #25, #27, and #28. app-workshop's fixes are merged in its #45 and #46 |
| F1. A new site passes its first checks outside Git and before its first commit | "a generated site outside Git passes make verify" in `tooling/tests/factory.test.mjs`, "the home page logs no errors through hydration" in `tests/site.test.mjs`, and "ci-local requires a commit and refuses when the browser test port is busy" in `tests/ci-local.test.mjs` | Done at `7ec3359` |
| H1. The README says there is no license, and `GOAL.md` drafts the non-goals | `tooling/tests/license.test.mjs` | Done at `63c9901` |
| H2. A changelog and the release rules | `tooling/tests/changelog.test.mjs` | Done at `24c625b` |
| H5. A security file, and monthly proposals for dependency updates | `tooling/tests/security.test.mjs` | Done at `44eada7` |
| H6. The site's tests in WebKit and Firefox | "the suite runs in the engine ENGINE names" in `tests/site.test.mjs`, and "the browser engines run only when asked, and read as not run otherwise" in `tests/ci-local.test.mjs` | Done at `4be1b0b` |
| H7. Dew's tests stop depending on a fast frame | Dew's tests, passing on a machine that draws frames slowly | Done at `afdc345` |
| H8. A cold run of the documents by someone who had not seen them | A run, not a test. The faults it found are F1 and F2 | Done on 2026-12-14. It wrote a report and changed no file in either repository |

app-workshop's `RELEASE.md` lists its own pieces: H1 to H5, F2, and Aperture taking the update.

### Checks

- At the tag, `make ci-local` runs on main on one Mac, and GitHub's `Verify` workflow runs on main. app-workshop runs its own `make ci-local XCODE=1 SPECS=1` and its CI workflow.
- None of these has run, because the pieces are not on main.
- On the branch, `make ci-local BROWSERS=1` passed at `33e587f` on 2026-12-14, on one Mac. In `make verify`, 87 passed and 30 were skipped. In `make test-browsers`, 34 passed and 60 were skipped across WebKit and Firefox.
- Known and not fixed at the tag. No run on GitHub covers Dew's tests or the world's tests. A real phone and a screen reader have not seen the site.
- `make test-browsers` ran the site's browser tests at `4be1b0b` on 2026-12-14, on one Mac, in Playwright 1.64.1's WebKit 27.2 and Firefox 157.0. GitHub's workflow does not run it, and `make ci-local BROWSERS=1` does. The generated site is the factory's every-field fixture with the `mascot` module added. Neither engine showed a fault in the site. Four tests had assumed Chromium, and `4be1b0b` fixes them.

| Site at `4be1b0b` | Engine | Passed | Skipped, and why | Failed |
| --- | --- | --- | --- | --- |
| The example, Dew off | WebKit | 17 | 30. Dew is off for 22, the world is off for 7, and 1 is for a home that is a place | 0 |
| The example, Dew off | Firefox | 17 | 30, for the same reasons | 0 |
| A generated site, Dew on | WebKit | 38 | 9. The world is off for 7, 1 is for a home that is a place, and 1 drags a touch through Chrome's DevTools protocol, which only Chromium has | 0 |
| A generated site, Dew on | Firefox | 38 | 9, for the same reasons | 0 |

### Review

- The faults fixed in #25, #27, and #28 came from two principles reviews of 0.2.0.
- A separate reviewer read the housekeeping branch at `ea4736c` on 2026-12-14 and found twelve faults: two ways the browser check could pass without running both engines, seven document tests that passed with their subject removed, and three sentences the code did not support. `33e587f` fixes them, and each changed test fails on the break the reviewer made. Nobody has reviewed the fixes themselves.

### Decisions

- Decided on 2026-12-14: a version is tagged when its checkpoint holds. The owner first said to wait, then said to tag each version once it satisfies its checkpoint, without asking again.
- Decision: the non-goals list that H1 drafted in `GOAL.md`.

### The tag

Given in advance on 2026-12-14, for the commit on main that passes the checks above. The tag does not exist yet.

## Checkpoint 0.3, the look

**A builder can** choose how their product looks in the browser, and get an app and a site in that look.

### Pieces

| Piece | What it is | The test that fails without it |
| --- | --- | --- |
| Shadow Box, with app-workshop | What was generated, each check with its result, and what did not run, on one page. | A check that is skipped shows on the page as not run, with its reason. |
| Prism Box, with app-workshop | The release list, the package, the site's publish check, and the way back to the last version. | The page for a product that fails its publish check names what is missing. |
| The site takes the look | The site reads the chosen direction from the same spec as the app. | An app and a site built from one spec have the same accent and the same type. |
| The workshops go first, with app-workshop | The workshops have their own `product.json`, philosophy, direction, mark, and icon, made through this flow. | The starter's default look is the chosen one, and the placeholder's values are gone from a generated product. |
| The example site feels like Apple's own pages | The owner said on 2026-12-14 that the site should feel like Apple for now. The example's type, space, color, motion, and controls follow Apple's Human Interface Guidelines and the pages Apple publishes, each choice with its page and the day it was read. It copies no Apple artwork and serves no Apple font. The hero's phone keeps the frame the owner chose on 2026-12-14, which draws Apple's Dynamic Island; `src/components/hero/AppDemo.tsx` says what each frame takes on and names the generic ones. | The canon test reads the new palette from `world.md`. On the example, browser tests hold the type scale, the header, contrast, motion, the space under the header, and that six other colors reach every part. |
| First paint on any stack | The one rule for every site is measured on the served build in a browser, on a slowed phone profile. | The check fails a page that paints late, and it reads no Astro file. |
| Checks as named sets | The access, no-JavaScript, and privacy checks become sets that a site's spec turns on, each with a reason when it is off. | A site with a set off skips those tests and says why. A site with the set on runs them. |

app-workshop's `RELEASE.md` holds the rest of 0.3: Light Box, where the builder draws in Sketch and a step reads the document into the project, and the app's speed before a product exists.

- Waits on the mockups of Shadow Box, Prism Box, and the page that shows what was read from Sketch, and on the owner's yes on how they feel.
- An audit of Apple's design sources on 2026-12-14 found candidates the owner has not ordered yet. The one for this repository is the site's drawn iPhone.
- Not in 0.3. The three kinds of site the factory does not make yet each need a first real example, and they come in 0.3.x.

### Checks

Three pieces are built, in draft pull request #35: the example site's new look, `make first-paint`, which measures a served build and reads no Astro file, and switches in `product.json` that turn one check off with a reason. `make checks-list` names each switch. The other pieces have not started.

### Review

Not done. A reviewer who did not make the board or a starter screen sees them beside the owner's UI smells list and three well-known boilerplates, and says which one is ours.

### Decisions

- Decision: the workshops' philosophy, direction, mark, and icon. Sol draws options and the owner chooses.
- Decision: where the workshops' own site lives.
- Decided on 2026-12-14: the hero keeps today's phone frame for now. Four frames were shown to the owner that day.
- Decided on 2026-12-14: the purpose in `GOAL.md`. The example site feels like Apple's own pages for now, and a builder's own expression replaces that default.

### The tag

Not given.

## Checkpoint 1.0

**A builder can** put a product's site on the web, with or without an app, and keep it up to date from this repository without losing what they changed.

The bar was written down on 2026-12-13: two real products are live, each an app on the App Store with its site, made and updated by the workshops. Every check in this file has dated evidence. A change to a contract after 1.0 ships with a migration. app-workshop's `RELEASE.md` holds the app's part.

### Pieces

Draft pull request #35 holds every piece that says "on the branch". None of them is on main.

| Piece | The test that fails without it | State on 2026-12-15 |
| --- | --- | --- |
| Two sites are live | `make live-check SITE=https://...` reads the published site as a stranger does | The check is on the branch. It has read a public page and never a site of this workshop, because none is on a host |
| A site made from `product.json` alone, with or without an app | `tooling/tests/site-only.test.mjs` | On the branch |
| A link opens fast in another app's browser | `make budgets` fails a first paint over 20 KB, and `make first-paint` times it | On the branch. X's own browser and a real iPhone have not been tried |
| An update keeps every edit, also when it is stopped partway | `tooling/tests/recovery.test.mjs` and `lost-edit.test.mjs` | On the branch |
| The site reads and writes a person's results | Not written | Not started. It follows the app's sync |
| A change to a contract ships with a migration | Not written | Not started |

### Checks

None has run for this checkpoint. Each runs on the commit that gets the tag.

- `make ci-local` on a Mac and the `Verify` workflow on GitHub. GitHub's runner draws no WebGL on a GPU, so the tests for Dew and the world run only on a Mac.
- `make live-check` on both sites.
- Each site in Safari on a real iPhone, and opened from a post, by a person.
- Windows, which has not run this branch.

### Review

Independent reviewers read the branch six times on 2026-12-15. Pull request #35 lists what each found and the commit that fixed it.

### Decisions

- Decision: a license.
- Decision: where the workshops' own site lives, and which host the two products use.
- Decision: whether the share picture carries words.

### The tag

Not given. It waits for the owner's yes.
