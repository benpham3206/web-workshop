# sPARK as a reference

sPARK is a parking forecast web app for San Jose State University, an independent student project. It holds up end to end, from the data feed to the README. This file names the mechanisms behind that finish, so a site made from web-workshop can use them on purpose.

Snapshot read: [ItaiHammer/sPARK at 0968e64](https://github.com/ItaiHammer/sPARK/tree/0968e6420ef6aef492cd6e6deb7db18f37b5554a), 2026-11-17. Paths below are relative to that commit. sPARK is MIT licensed.

## What it is

- A Next.js app (`web-app/`) that shows live counts and half-hour forecasts for four garages.
- A scraper that reads the SJSU parking page into Supabase.
- Flint, a boosted-tree model trained and replayed in `lab/`, served by a Flask service on Vercel.
- A scheduled job that writes forecasts to a table, so the app reads stored rows and never computes on request.

web-workshop makes small static sites. Most of sPARK's code does not transfer. Its habits do.

## The one idea

Every surface says what is true right now, what it does not know, and what to do next. Each mechanism below is one form of that rule.

## The mechanisms

### 1. State is named, and unknown is not zero

- The garage list labels its mode in words: Live, Paused, Historical, Predicted (`StatusView.jsx`, `modeLabels`).
- A freshness line says how old the data is: "Updated 3m ago", "Snapshot · 9:41 AM", or "Update time unavailable" when the timestamp is bad (`lib/utils/client/parkingFreshness.js`).
- A missing reading stays `null` and renders as unavailable. A forecast of 0 stays 0. A test guards it: "forecast zero remains valid and missing readings remain unknown" (`lib/utils/client/parking.test.mjs`).
- The chart draws a closed hour as `×` and a missing estimate as a long dash. Interpolation stops at a gap or a closed endpoint (`GarageForecast.jsx`, `inspectForecast`).
- The garage list ends with who made it: "Built and maintained by a student. Independent of San Jose State University."
- The model docs report losses beside wins. The README table shows Flint v0.3 worse than v0.2 in spring opening week (20.04 against 8.32 points). The lab README says the beta's accuracy comes from a same-day replay.

Why it works: a reader trusts a number only when the page also says where it came from and when. Naming the unknown costs one label and prevents the one error a reader cannot detect, a stale or invented value shown as current.

### 2. Every failure has a way back

- Each failed load shows one plain sentence and a "Try again" button that retries every request (`StatusView.jsx`, `retry`).
- A partial failure stays local. If walking distances fail, the garages still show, with a notice above them.
- Cached forecasts stay on screen while they refresh (`useParkingData.js`: "Keep cached curves visible while refreshing").
- Every browser feature that can throw is wrapped and still works without it: `localStorage` (`Onboarding.jsx`), `showPicker` (`lib/utils/client/nativePicker.js`), `navigator.vibrate` (`TimeSelectionSheet.jsx`).
- The feedback endpoint never reports success when delivery fails, and never logs the upstream response (`app/api/feedback/route.js`).

Why it works: a failure is a state the reader will reach. Designing its words and its exit is cheaper than the support it prevents.

### 3. One control, every input

The forecast chart (`components/pages/garage/GarageForecast.jsx`) is the clearest example in the repo:

- Mouse: hover reads a bar.
- Touch: a 350 ms hold within 12 px starts a readout, so a quick swipe still scrolls natively with momentum. The `touchmove` listener is registered before contact, and blocks scrolling only after the hold wins.
- Drag at an edge scrolls the chart, with speed scaled by distance into the edge and fractional movement kept across frames.
- Keyboard: arrows move one hour, Home and End jump, Escape hides, Enter and Space show.
- Screen reader: each bar has a label such as "9:30 AM: 64% occupied", and a polite live region announces the readout. A hidden hint describes all of the above.
- A pointer press outside the chart dismisses the readout.
- Every timing and distance is a named constant at the top of the file.

Why it works: the observer chooses the input, not the designer. Writing each path down as a constant and a handler makes the missing ones visible.

### 4. Motion is physical, and it can stop

- One spring for the sheet, in one file: stiffness 410, damping 34, mass 0.8 (`StatusView/sheetMotion.js`).
- Overscroll uses an elastic curve with its exact inverse, so a drag that starts in the elastic zone maps back to the right value (`elasticOffset`, `rawOffset`).
- An interrupted bar animation starts from the height already drawn, not the target (`ForecastBar`).
- Digits roll in 130 ms when the readout changes (`OccupancyDigits`).
- Reduced motion is read in 17 source files. The bar animation listens for a preference change and settles at once.

Why it works: motion that starts from the current drawn state never jumps. Motion that reads the preference live respects a reader who changes it mid-visit.

### 5. Privacy is configuration, not a promise

`instrumentation-client.js` sets the analytics floor:

- Autocapture, heatmaps, dead clicks, rage clicks, session recording and surveys are off.
- No person profiles. GeoIP is disabled on every event.
- Query strings and hashes are cut from every URL. Referrers are reduced to their origin.
- Beyond page views, events record only named actions: sorting, changing the forecast time, opening directions.

The feedback form posts to the app's own route, which checks, in order: same origin (403), JSON content type (415), bot and rate rules (429 when rate limited), a schema on every field (400), configuration present (503), an 8 second upstream timeout, and no redirects. It returns 204 or 502 and no body.

Why it works: a privacy claim is true only when the code cannot collect more than the claim says.

### 6. Fixes go to the cause

The scraper failed TLS because the SJSU server omits an intermediate certificate. The fix adds that one certificate, with its source URL and SHA-256 in a comment, to the default roots. Verification stays on (`rejectUnauthorized: true`), and a test came with it (commit `43d2c9e`, `lib/helpers/sjsu-issuing-certificate.js`, `lib/helpers/scraper.test.mjs`).

Why it works: turning verification off would have fixed the symptom and opened every future request to interception.

### 7. A test names its rule

Tests sit beside the module they check (`*.test.mjs`, `node:test`, no framework) and guard logic where a slip is silent: thresholds, forecast lookup, sorting, walking directions, garage entrances. Names state the rule, such as "status boundaries match the approved occupancy thresholds". The lab has its own `pytest` suite for loaders, features and metrics.

### 8. The README is a product page

- A logo with light and dark sources, one line on what it does, and a link to try it.
- Real screenshots whose alt text states the data shown: "South Garage forecast for Tuesday, November 17, rising from 31 percent occupied at 8 a.m. to 82 percent at noon."
- Features grouped by the task they serve, not by component.
- The method with exact counts and dates: 58,795 readings over 334 days, 9 named features, the error metric written out.
- An architecture diagram in Mermaid.
- An environment table where each variable links to its service.
- A roadmap split into in progress and potential.
- A README at each boundary: the lab, the forecast job, each model and experiment.

### 9. Polish comes from many small, named passes

Work lands on branches by area (`frontend/onboarding`, `frontend/garage-page`, `fix/scraper-tls`, `feature/posthog-analytics`, `docs`) through pull requests. Commits carry one change each and say what the reader sees, for example "Make forecast long-press responsive on mobile" and "Keep the forecast bubble centered and fade inspection on release". The forecast chart reached its current state through a run of such commits, several of them named for behavior on a phone.

## What not to copy

- **A public key as auth.** `proxy.js` gates the API with `INTERNAL_API_KEY`, and the client sends `NEXT_PUBLIC_INTERNAL_API_KEY`, which every visitor can read. It slows casual scraping; it does not authorize anyone.
- **Two token systems.** `app/globals.css` keeps a full set of UI-kit defaults, including a dark theme, beside the `--spark-*` tokens the screens use. Modules repeat hex fallbacks such as `var(--spark-ink, #242424)`. Nothing checks that a color is in the set.
- **No single verify command and no CI.** `package.json` has `dev`, `build`, `start` and `lint`. The `.test.mjs` files have no script that runs them.
- **Admitted gaps.** The README calls the layout "Responsive (ish)".
- **Leftovers.** The package is named `client`. It depends on the deprecated npm `crypto` package, which duplicates Node's built-in module. `next.config.mjs` commits a LAN address in `allowedDevOrigins`.
- **Its voice.** Emoji headings and exclamations suit sPARK's author. A site made from web-workshop takes its voice from its own `world.md`.

Where sPARK drifted, web-workshop already has the guard: the canon test for colors and words, `scripts/budgets.mjs` for weight, and `make verify` as the one command.

## How it maps onto web-workshop

| sPARK mechanism | web-workshop today | Use it as |
|---|---|---|
| Named state, unknown is not zero | `world.md` status line; rule 3, true facts | Any value on a page that can go stale says when it was true |
| Alt text states the data | `world.md` spoken equivalents: alt text says what the frame shows | Alt text names the values and settings visible in the capture |
| Every failure has a way back | `src/world/prefs.ts` wraps storage; `src/world/index.ts` falls back to the page when WebGL fails | Every enhancement fails to the static page, with no error shown to the reader |
| One control, every input | Static pages, few controls | Any custom control, and the world when on, handles pointer, touch, keyboard and screen reader, with timings as named constants |
| Motion starts from the drawn state | `world.md` motion: none on arrival; world motion reads one clock | When motion is added, it starts from the current value and stops when the preference changes |
| Privacy is configuration | No analytics | If a site adds analytics, sPARK's settings are the floor, written into that site's `world.md` |
| Feedback route checks | `world.md` rule 2: no form without a backend that sends | The backend for a form meets the same checks: origin, type, schema, rate, timeout, no false success |
| Fixes go to the cause | `AGENTS.md` rule 5: never raise a budget to pass | The same rule for every check: fix the cause, keep the check |
| Tests name their rule | Test names state the contract | Already shared |
| README as product page | One screenshot and the run steps | A site's README shows the real site, says what it is in one line, and links the live URL |

## Candidates for web-workshop

Ranked by value per cost. None is made in this change.

1. Add to `world.md` spoken equivalents: alt text names the values shown in the capture.
2. Add a forms rule to `AGENTS.md`: a form ships only with a backend that passes the feedback-route checks in mechanism 5.
3. Add an analytics floor to `world.md` for any site that turns analytics on.
4. With the world on, add a browser test that each place renders with storage blocked and with WebGL unavailable.
5. Add a README outline for sites made from web-workshop, following mechanism 8 in the site's own voice.
