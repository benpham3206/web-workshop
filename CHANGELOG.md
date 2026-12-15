# Changelog

This file tells a builder on an older version what changed and what an update asks of them. Each line says what a builder can now do or must now change, and names the pull request. A line that starts with "Change:" asks the builder to act. `RELEASE.md` says which change raises which number.

To take a new version, run `make update PROJECT=path/to/site` from the workshop checkout to list the changes, then add `APPLY=1` to write them. Update replaces a file only when the site never edited it, and reports every other difference.

## Unreleased

- The hero's phone has its final size before its script runs. On a screen under 388 pixels wide it was cut off at the right until the script started, and then it shrank and everything under it moved up, by 112 pixels on a 320 pixel screen. If you drew your own demo in `AppDemo.tsx` with another `STAGE`, give `.ad` and `.ad .ss-stage` in `hero.css` the same size.
- The checks that read your built pages now read them as a browser does: names in capitals, values in single quotes or none, and a `>` inside a value count, and a tag inside a script's text does not. `make budgets` also counts a script with `blocking="render"`, `@IMPORT` in capitals, and what a module that holds the paint imports.
- `make publish-check` and `make live-check` decode the whole share picture, not only its header. A picture cut short has a whole header that states 1200 by 600, and both passed it; `public/share.png` that sharp cannot decode now fails `make publish-check` with sharp's reason, and the `share-picture` rule of `make live-check` reports the same reason for the picture the site serves.
- The iPhone banner and the App Store badge now come only from an https link on `apps.apple.com` or `itunes.apple.com`, with no port and no login. Before, any host whose path ended in `/id` and digits made both. `make publish-check` names a `links.app_store` that is not one, with the two hosts that are. A link on another host still shows where `links.app_store` is used, and a site on another store link loses its banner and its badge.
- `make publish-check` no longer says a site is ready when `dist/` was built for another address. It compares each page's canonical link and `og:url`, `sitemap.xml`, and `robots.txt` with `SITE` and `BASE`, and names the address it found and the address it expected. Before, it only looked for a canonical link. It also names a sitemap that `robots.txt` points to and `dist/` does not hold. Build again with the `SITE` and `BASE` you mean to publish under.
- `make live-check` no longer passes a site that lets another one frame it. The `frame-ancestors` line passes only when every source is `'none'`, `'self'`, or the site's own origin, or when the page sends several policies that no other site meets all of, and `X-Frame-Options` passes with `DENY` or `SAMEORIGIN`. Any other source fails the line, and the line names it, such as `https://partner.example`, a wildcard host, `*`, or `https:`. Before, any host passed.
- The build no longer cuts a custom property that a condition reads. A property named in `@container style(--x: 1)`, `@supports (--x: 1)`, or `if(style(--x: 1): ...)` stays, as one named in `var(--x)` always did, and one that only a rule the build cut named goes with that rule. `@property` registers a property and does not count as a read.
- The build no longer cuts a CSS rule that only a script in the page itself uses. It read a script file for a class or a value the script joins from parts, such as `"is-" + state`, and read the page's own `<script>` as markup, so a rule only that script reached was cut. It now reads each inline script as it reads a file, and under the page router it reads the inline scripts of every page, since they run in any one.
- `make budgets` counts a file that an `@import` pulls into the first paint. It reads each `<style>` of the home page and each stylesheet the page waits for, follows an `@import` into a file of `dist/` and the `@import` inside that file, adds the bytes to the first paint and the file to the paint-blocking files, and fails on an address outside the site or a file `dist/` does not hold, naming it. Before, an `@import` hid a file from the budget. If the page imports a font or a stylesheet, put it in the page or in a file of this site.
- The note that ends `make verify` for a check you turned off now says when that check's test skipped itself, or its options skipped it, and it did not run, where before it said the check had passed or that no test of it ran.
- `make mutants` now says a break was not run, and fails, when its test was skipped, was not found, or could not start, or when the build before it failed. Before, a build or an import that failed on purpose counted as a catch. A test a mutant names has to run and fail on the break.
- `make update` with `--product` writes `product.json` and `plan.json` together or not at all. When either is a link, a folder, or under one, and does not already hold the new text, it writes nothing, exits with an error, and names it, where before it wrote the other and left a site whose `make verify` failed. Replace the link with a plain file, or update without `PRODUCT`.
- `make live-check` no longer follows a redirect into your machine or your network. When the posted address is public, it refuses any loopback, private, link-local, unique-local, or unspecified address, in IPv4, IPv6, or IPv4 inside IPv6, whether the URL writes the address or a name resolves to it, and the new rule `public-hops` names the refused address. When the posted address is local, it reads only that host and port and the `HTTP=` address beside it.
- Change: a site made with no app now refuses any field of `product.json` that holds something and that a site alone does not read, such as `first_run`, `options`, `philosophy`, `checks_off`, or `sketch`. Before, it listed the fields it knew to refuse, so a page could say "The app collects nothing" while `first_run` sent an answer somewhere. The error names the field. Remove the field from `product.json`, or pass the app's plan with `--plan`; a field set to `[]`, `{}`, or `""` is still accepted. A field the product schema gains later is refused the same way until `SITE_SPEC_FIELDS` in `tooling/lib/site-plan.mjs` lists it.
- Change: `privacy.collected` in `src/data/facts.json` now holds only what leaves the device, and what stays on it is in the new `privacy.on_device`. A site made by `v0.2.1` listed device-only data as collected on its privacy page and its home page. Those pages are yours and update never writes them, but they read `privacy.collected`, so after `make update` they say what is true with no edit. To say what stays on the device, read `privacy.on_device` as the workshop's `src/pages/privacy.astro` and `src/components/home/PageHome.astro` now do. If your own code reads `item.device_only`, read `privacy.on_device` instead; the flag is gone from the facts.
- `make site` and every other make target now ignore the `CDPATH` of your shell. With `CDPATH` set, `cd` could go to a folder of the same name elsewhere and run `npm ci` in another project. After an update, the `Makefile` you did not edit has the fix; if you edited it, add `unexport CDPATH` near the top.
- `make update` and `make adopt` leave a file you edit while they run. Each one reads a file again right before it writes it, reports one that changed as a conflict, and records only what it wrote. Every page follows from `product.json` and `plan.json`, so an edit to either one before the pages are written stops the run and nothing is written, and an edit after that makes the run fail at its end and ask you to run update again. A save in the instant between that read and the write can still be lost. When you edit the site's `product.json` or `plan.json` while `make update` runs, it writes nothing and says to run it again, because every page follows from them.
- Turn off a site check you are not using: name its id and a reason of at least 12 characters under `site.checks_off` in `product.json`, run `make update`, and `make verify` skips it. The eight checks that hold taste or layout have a switch, `make checks-list` says which and why the rest have none, and every run ends by naming each check that is off with its reason. A failing check now says which id turns it off. One more check has no switch: with JavaScript off, links a visitor can see must reach every place, whatever menu you draw. The site also states data that stays on the device (`device_only` in the plan) as kept there and never as collected.
- Break the workshop's own checks on purpose: `make verify` now runs `make mutants`, which breaks each check and each document a test reads in a copy and fails when the test still passes. It needs Python 3.
- Check the live site: `make live-check SITE=https://example.org` reads your site as a stranger does and names each way its host makes it slow, hard to find, or unsafe, with what to change. It checks HTTP/2, compression, redirects, caching, the first TLS records, the share picture, `robots.txt`, the sitemap, the not-found answer, and three safety headers. A rule your host cannot meet is advice and not a failure, so add `HOST=github-pages` on GitHub Pages. The prose under "What a host must do" in `AGENTS.md` now points at the command.
- Make a site with no app: `make site PRODUCT=path/to/product.json OUTPUT=path/to/new-site` makes it from `product.json` and runs its `make verify`. app-workshop's plan wins wherever there is one, and `make update` moves a site with no app to it.
- Change: the example now looks like Apple's own pages, with new default colors, and a main button filled in your accent. Links and button labels now work out a readable color from any accent you set. After an update run `npm ci`; with no `tokens` in your `product.json`, also copy the new Palette row from the workshop's `world.md` into yours or set your old colors under `tokens`; and write a class name your script builds as a start and a part (`"is-" + state`), because the build now cuts CSS a page cannot use (`scripts/prune-page.mjs`).
- Change: the home page arrives as one document and paints sooner from a link in a post. `make verify` now fails when it names a stylesheet or script that holds its first paint, or passes 20 KB gzipped before it can paint, so take the file it names out of the page. `make budgets` tells you when the page passes 14 KB, the most that arrives in one trip.
- Keep a site as one package of several. `make test` now finds the Astro that a parent folder installed, and says to run `npm ci` when there is none.
- Change: the `verify` workflow installs WebKit, so GitHub runs the test that times the first paint in Safari's engine and fails without that engine. If you changed the workflow, add its `Install WebKit` step to yours.
- `make verify`, `make test-browsers`, and `make ci-local` serve the built site on a free port, so your dev server can keep running, and two sites can be checked at once. The tests read the address Astro says it serves, because it moves to another port when its own was just taken.
- Change: the `verify` workflow may run for 20 minutes instead of 10. If you changed the workflow, set `timeout-minutes: 20` in yours.
- Change: `make verify` now type-checks and lints every `.mjs` file outside `vendor/`. Fix what `make types` and `make lint` report in your own files.
- Change: a link to your site now shows a picture, and a search engine and an iPhone know the app. Build with `SITE` set to your final https address, and add `BASE` if the site lives under a path, so the build can write the canonical link, `og:url`, `sitemap.xml`, `robots.txt` (only at `BASE=/`), and a 1200 by 600 `share.png` drawn from your name, one line, colors, and mark. Put your own 2:1 picture at `public/share.png`, with its description in `public/share-alt.txt`, to replace the drawn one. A `robots.txt` or `sitemap.xml` of your own in `public/` stays as you wrote it. The App Store banner needs `links.app_store` to end in `id` and digits, and the badge needs your own `public/app-store-badge.svg` from Apple, because its license is non-transferable. The build also writes `dist/notices.txt` from what `dist/` holds, and stops when code or a font in it has no license. After an update run `npm ci`, because `sharp` is now a direct dependency, and run `make publish-check`, which names what is still missing.

## 0.2.1

The tag `v0.2.1` goes on the commit that merges pull request #29. Pull requests #25, #27, and #28 are the fixes from the reviews of 0.2.0, and #29 is the housekeeping.

- Run `make ci-local` to run the workflow's commands in a fresh clone and keep a record of what ran. (#23)
- Read the workshop's purpose and goal at the top of `README.md` and `AGENTS.md`. (#24)
- The `verify` workflow runs on every change, so a pull request that touches only `RELEASE.md`, `STATUS.md`, or `CHANGELOG.md` still gets the check that main requires. (#26)
- The 3D world and Dew load after the browser reports the page's first paint, or after 3 seconds when it reports none. (#25)
- Change: `make verify` now checks that every link, image, script, and fragment in `dist/` leads to a file or an id. Fix a broken link before the site's next check. (#27)
- The shared layout takes its theme color from the facts, the skip link stays hidden until it has focus at any text size, and the footer no longer says "Made with web-workshop." (#27)
- `make ci-local POST=1` posts its record as a commit comment, never as a passing check. (#27)
- Dew's timing tests skip on a machine whose Chrome draws WebGL in software, and say so. Set `SOFTWARE_WEBGL=1` to run them there by hand. (#28)

From pull request #29:

- A new site passes `make verify` outside Git and before its first commit. Its README puts the first commit before `make ci-local`.
- Change: a browser test fails when the home page logs an error while it hydrates. Fix the error the test names.
- The site's `AGENTS.md` gives each exit code of the Stageshow film check, and records a run on a hero the server renders as inconclusive.
- `README.md` says the repository has no license yet, and `GOAL.md` holds a draft of the non-goals for the owner to decide.
- The repository has this changelog, and `RELEASE.md` holds the release rules.
- `SECURITY.md` says where to report a security hole and who answers for which files. Dependabot proposes dependency updates once a month.
- Dew's tests wait for Dew's own draws, so they pass or fail the same way on a slow renderer. Two checks that nothing happens still wait a fixed time. A site with Dew on gets the new `tests/site.test.mjs` on its next update.
- `RELEASE.md` holds checkpoints 0.2.1 and 0.3, each with its pieces, checks, review, decisions, and tag.
- `make test-browsers` runs the site's browser tests in WebKit and then Firefox, and `make ci-local BROWSERS=1` adds it to the record. `make verify` still runs Chromium only. A site gets both on its next update.

## 0.2.0

Tagged `v0.2.0` on `1adf901` and released on 2026-12-14. The [release notes](https://github.com/benpham3206/web-workshop/releases/tag/v0.2.0) list what was checked and what was not. A site made from 0.2.0 reads specs and plans from app-workshop 0.2.0.

- A site's `verify` workflow keeps each run under one billed minute on `ubuntu-latest`. (#15)
- Change: `make publish-check` stops a site whose note, mark, or hero demo is still the workshop's example, or that links to example.com. Replace each one it names before you publish. (#16)
- Select the `mascot` module in `product.json` to get Dew, a mascot a visitor can turn off. (#17)
- Each page has one leading action, and the header has a three-line menu that opens without JavaScript. A support page joins the legal pages, and the footer stays at the foot of a short page. (#18)
- The workflow's actions are pinned to reviewed commits, and a test reads the content security policy. (#18)
- Change: the copies of app-workshop's schemas are locked to app-workshop 0.2.0. A spec or plan that those schemas refuse is refused. A product with badges, a mascot, a philosophy, or a chosen design now generates a site. (#19)
- When a schema refuses a spec or a plan written by another app-workshop version, the refusal names both versions and the command that renews the older side. (#19)
- The XML parser takes its fix, and `RELEASE.md` records the advisories that remain. (#20)
- The ten findings of the independent review are fixed, and the spec digest follows RFC 8785, so it matches the bytes app-workshop writes. (#21)

## 0.1.0

Never tagged. `TEMPLATE_VERSION` read 0.1.0 when #14 defined the release. Whether to tag it is the owner's decision, listed in `RELEASE.md`.

- Run `make generate` to write a site from `product.json` and the app's plan. (#10)
- A site's facts come from the spec and the plan, and its range runs from function to form. (#11)
- `make update` and `make adopt` carry workshop changes into a site, and can be cut short and run again. (#12)
- A generated site has two rules against decoration and leaked copy. (#13)
- Legal drafts for the privacy policy, the support page, and the terms. (#3)
- `make verify` checks the facts, the canon in `world.md`, the page budgets, accessibility, and the browser tests, and CI runs it. (#9)
- The repository is boilerplate only, with an example site that describes no product. (#7)
- Earlier pull requests built the first example site and its hero demo. (#1, #2, #4, #5)
