# web-workshop

A starting point for small, quiet sites with a canon and budgets. The example is the site for Aperture, a camera app in development.

![Aperture's site, the example](docs/aperture-site.png)

Every site made from it gets:

- A canon. `world.md` holds the rules, palette, type, motion and voice. Code reads its tokens, agents read its rules, and `make verify` checks the palette and the banned words against it.
- Static pages on the system face. They work without JavaScript and download no web fonts.
- A hero demo. The example draws the app's viewfinder and plays it with the `stageshow` kit in `vendor/stageshow/`. It loads after first paint and shows a still frame without JavaScript or with reduced motion.
- Light and dark mode from the system setting.
- Budgets. `make verify` fails when a page's weight, its images, or its accessibility break a limit.
- An optional 3D world: one WebGL canvas that stays behind every page as you move between them. The example keeps it off; `src/site.ts` turns it on.

## Run

```
npm install
npm run dev        # http://localhost:4321
make verify        # type check, build, budgets, canon, browser tests
```

Requires Node 22.22 or newer, and Chrome for the browser tests.

## Make a new site

1. Copy this repo.
2. Rewrite `world.md`: what the site is, its rules, places, senses and voice.
3. Replace the pages, the notes in `src/content/notes/`, the screenshots in `src/assets/screens/`, and the mark in `src/components/Mark.astro`.
4. Decide on the world in `src/site.ts`. If you turn it on, replace `src/world/sky.ts` and `src/world/views.ts` with your own world.
5. Run `make verify` until it passes.

[AGENTS.md](AGENTS.md) has the rules, file map and hazards.
