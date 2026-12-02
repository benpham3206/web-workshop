---
name: verify-site
description: Drive this repo's built static site in a real browser the way a visitor does, and save screenshots, ARIA snapshots and JSON as proof. Use to verify any change to pages, styles, islands, the hero demo or the world, before calling it done or opening a PR.
---

# Verify the site

This repo is a static Astro site. A visitor loads places (pages), reads them with or without JavaScript, uses two React islands (the hero demo and the frame tabs), and may turn on the optional 3D world. This skill serves the built `dist/` on its own port and drives it with Playwright. Run every command from the repo root.

`make verify` is the regression gate: type check, build, budgets, canon, and the browser tests. This skill is for proving the one change you made, with artifacts a reviewer can open. Run both before a PR.

The skill is generic on purpose. A fork (a product site made from this repo) keeps it, and the feature map under `features/` is the part a fork rewrites.

## Launch

```sh
.claude/skills/verify-site/control.sh launch
```

It installs dependencies when `node_modules/` is missing, builds with `astro build`, then serves `dist/` with `astro preview --ignore-lock` on `127.0.0.1:4399`. Ready means the home page answers with a `data-view` attribute; the script prints `ready: <url> (pid N)`. It refuses a port that something else serves.

- Set `VERIFY_PORT` to run a second instance side by side. Each port gets its own pid file.
- It builds every time. A change is only visible after a fresh `launch`, so `stop` then `launch` after each edit.
- It never uses 4321. `make verify` and `astro dev` own that port, and the browser tests run against whatever answers there.

## Doctor

```sh
.claude/skills/verify-site/control.sh doctor
```

Read-only. It checks Node 22.22 or newer, that Playwright imports, that the server on the port is the one this script started, that the home page serves the site, and that `dist/` is newer than every file in `src/`, `public/` and `world.md`. It ends with `doctor: ok` or `doctor: not ready` and exits 1. Run it first whenever a result looks wrong.

## Drive

```sh
OUT=$(.claude/skills/verify-site/control.sh evidence)
node .claude/skills/verify-site/drive.mjs <path> --out "$OUT" [--name label] \
  [--width 390 --height 844] [--no-js] [--reduced-motion] [--dark] \
  [--step focus:tab:Landscape] [--step 'wait:<js expression>'] [--step press:ArrowRight] \
  [--step click:link:Notes] [--step shot:label]
```

- It opens `http://127.0.0.1:$VERIFY_PORT<path>` in a fresh browser context, runs the steps in order, then saves a full-page screenshot.
- Steps find elements by ARIA role and accessible name (`click:<role>:<name>`, `focus:<role>:<name>`). The name matches when it contains the text, case-insensitive, and the first match in page order wins. Use the names a visitor reads, never CSS classes or coordinates.
- `wait:` takes a JavaScript expression and waits up to 15 s for it to be truthy. Use it instead of sleeps.
- It exits 1 when navigation or a step fails. Console and page errors are recorded, not judged: read them.
- It launches installed Chrome by default, as the repo's tests do. Set `VERIFY_BROWSER=bundled` (or `CI=1`) to use Playwright's own Chromium.

Pick the journey from the feature map in `features/README.md`. Drive the entry point the change touched, not a convenient neighbor.

## Evidence

`control.sh evidence` prints a new folder at `~/.cache/verify-site/<repo>/<timestamp>/` (override the root with `VERIFY_OUT`). It sits outside the repo, so proof never ends up in a commit and cleanup never removes it.

For each drive, `<name>.png` is the end state, `<name>.<label>.png` is each `shot:` step, `<name>.aria.txt` is the accessibility tree, and `<name>.json` holds the URL, HTTP status, `data-view` at load (`view`) and after the steps (`finalView`), title, errors, each step's result and the commit.

Proof standards:

- Capture the action and its result, not only the final screen. Add a `shot:` before and after the step that matters.
- Read the ARIA snapshot for state (`[selected]`, `[expanded]`, names). Open the screenshot and look at it. A passing exit code alone is not proof.
- Prove the visitor's path. Use links, tabs and keys, not `page.evaluate` setters.
- For a change that should work without JavaScript, drive it with `--no-js` too. For motion, drive it with `--reduced-motion` too. For color, drive it with `--dark` too.
- In the PR, paste the drive command, its one-line JSON summary, and the evidence folder.

## Cleanup

```sh
.claude/skills/verify-site/control.sh stop
```

It stops only the server whose pid this script recorded, waits for it to exit, and deletes the pid file. It never kills by process name and never touches the evidence folder. Run it after every failed attempt too.

## Helpers

- `control.sh launch | doctor | stop | evidence` starts, checks, stops and names the evidence folder. Run it with no argument for usage.
- `drive.mjs` drives one page and writes the artifacts. Run it with no argument for usage.

Both read `VERIFY_PORT` (default 4399). `drive.mjs` also reads `VERIFY_URL`, to drive a deployed preview instead, for example `VERIFY_URL=https://<preview-host>`.

## Keep it current

When a place, island or control changes, update its file in `features/`. When a fork replaces the pages, rewrite `features/` to match its own places and keep `SKILL.md` as it is. pstack's `/maintain-verification-skill` audits the map against the code and the running site.
