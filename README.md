# web-workshop

A starting point for websites that feel like a place, not a page.

![The Observatory, the example world](docs/observatory.png)

Every site made from it gets:

- **One world that never reloads.** A single WebGL canvas sits behind real static pages and persists across navigation. Pages only say where the world should look.
- **A canon.** `world.md` holds the rules, palette, type, motion, sound and voice. Code reads its tokens; agents read its rules before they write.
- **Craft with budgets.** One timeline drives all motion, and CSS animates only opacity and transform. Sound is synthesized in the browser and stays off until the visitor turns it on. The world loads after the page paints. `make verify` fails when a size, frame, or accessibility budget breaks.
- **Respect for every visitor.** It respects reduced motion, works with the keyboard, and has a painted fallback for browsers without WebGL. Each view has a spoken label.

The example world is **the Observatory**: a small observatory on a hill, open at night. Your cursor is a lantern, the only warm light. Each page turns the dome to a different part of the sky, and there is one secret.

## Run

```
npm install
npm run dev        # http://localhost:4321
make verify        # type check, build, budgets, browser tests
```

Requires Node 22.22 or newer, and Chrome for the browser tests.

## Make a new site

1. Copy this repo.
2. Rewrite `world.md`: what the world is, its rules, places, senses and voice.
3. Replace `src/world/sky.ts` and `views.ts` with your world, and the mark in `src/components/Mark.astro`.
4. Write the pages and content in the world's voice.
5. Run `make verify` until it passes.

[AGENTS.md](AGENTS.md) has the rules, file map and hazards.
