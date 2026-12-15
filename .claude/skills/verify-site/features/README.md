# Site verification map

This folder is the maintained list of what a visitor can do on this site, and what proves each thing works. Read this index, then use the matching feature file as the recipe. A fork rewrites these files for its own places.

## Baseline preconditions

- The site is served by `control.sh launch` on `http://127.0.0.1:4399`, and `control.sh doctor` prints `doctor: ok`.
- `$OUT` is a folder printed by `control.sh evidence`.
- Drive only an instance this run started.

## Driving conventions

- Use `drive.mjs` steps with ARIA roles and the names a visitor reads.
- Islands hydrate when they scroll into view. Focus or scroll to an island before waiting on it.
- Wait with `wait:<expression>`, never a fixed sleep.
- Every place sets `<body data-view>`. The JSON's `view` field must match the place.

## Proof and skip reporting

- Capture the action and its result: a `shot:` before and after the step that matters.
- Read `<name>.aria.txt` for state and open `<name>.png` to look at it.
- Report a journey that cannot run with the command, the step that failed, and the unmet precondition. Never report it as verified through a different entry point.

## Feature entry contract

Each file has an H1, one paragraph on what the visitor sees, then four H2s in order: `Sub-features`, `How to get to it (user POV)`, `Driving it with drive.mjs`, `Gotchas`.

## Features

- [Places](./places.md): every page renders, navigates, works without JavaScript, and has its view name.
- [Hero demo](./hero-demo.md): the viewfinder demo plays, and holds a still under reduced motion or without JavaScript.
- [Frame tabs](./frame-tabs.md): the Device and orientation tabs switch captures by pointer and keyboard.
- [Notes](./notes.md): the notes index lists each note and opens it.
