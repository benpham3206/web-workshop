# web-workshop

A starting point for small, quiet sites with a canon and budgets. It holds no product: the example site describes web-workshop itself, and every site made from it lives in its own repository.

![The example site](docs/example-site.png)

Every site made from it gets:

- A canon. `world.md` holds the rules, palette, type, motion and voice. Code reads its tokens, agents read its rules, and `make verify` checks the palette and the banned words against it.
- Static pages on the system face. They work without JavaScript and download no web fonts.
- A hero demo. The example draws `world.md` beside the page it makes, with the `stageshow` kit in `vendor/stageshow/`. It loads after first paint and shows a still frame without JavaScript or with reduced motion.
- Tabs that work from the keyboard and show every panel without JavaScript.
- Light and dark mode from the system setting.
- Budgets. `make verify` fails when a page's weight, its images, or its accessibility break a limit.
- Legal page templates in `templates/legal/` for an app's privacy policy, support page and terms.
- An optional 3D world: one WebGL canvas that stays behind every page as you move between them. The example keeps it off; `src/site.ts` turns it on.

## Run

```
npm install
npm run dev        # http://localhost:4321
make verify        # type check, build, budgets, canon, browser tests
```

Requires Node 22.22 or newer, and Chrome for the browser tests.

## Make a new site

A site is a copy of this repository with its history, so it can take later fixes with a plain `git merge`. GitHub's "Use this template" button starts a new history, and a fork of your own repository is not allowed, so copy it by hand:

```
# 1. Create an empty repository on GitHub, for example my-site. Then:
git clone https://github.com/benpham3206/web-workshop my-site
cd my-site
git remote rename origin upstream
git remote add origin https://github.com/benpham3206/my-site
git push -u origin main
```

2. Rewrite `world.md`: what the site is, its rules, places, senses and voice.
3. Replace the site's own files (below): pages, notes, the mark, the hero demo and the tabs. Add real screenshots to `src/assets/`.
4. Decide on the world in `src/site.ts`. If you turn it on, replace `src/world/sky.ts` and `src/world/views.ts` with your own world.
5. Run `make verify` until it passes.

## Keep sites and the workshop in step

Each file has one owner, so merges stay clean.

| Owner | Files |
|---|---|
| The site | `world.md`, `src/site.ts`, `src/pages/`, `src/content/`, `src/assets/`, `src/components/Mark.astro`, `src/components/hero/`, `src/components/ExampleTabs.tsx`, `src/world/sky.ts`, `src/world/views.ts`, `public/`, `README.md`, `docs/` |
| The workshop | everything else: `src/layouts/`, `src/styles/`, `src/lib/`, the rest of `src/world/`, `scripts/`, `tests/`, `vendor/`, `templates/`, `astro.config.mjs`, `Makefile`, `package.json`, `AGENTS.md` |

- **A fix to a workshop file** goes into web-workshop first, in its own pull request.
- **A site takes it** with `git fetch upstream` and `git merge upstream/main`. A conflict in a site-owned file means the site keeps its own version.
- **A fix found while building a site** goes back up: commit it on its own in the site, then `git cherry-pick <commit>` on a web-workshop branch. Keep site words and workshop code in separate commits so this stays possible.
- **A site changes a workshop file only when it must,** and says why in the commit. Each such change is a merge conflict to resolve later.

## Sites made from it

| Site | Repository |
|---|---|
| Aperture | `benpham3206/aperture-site` |

[AGENTS.md](AGENTS.md) has the rules, file map and hazards.
