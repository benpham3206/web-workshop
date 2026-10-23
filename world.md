# World: the Observatory

The canon for this site. Read it before you write copy, add a page, pick a color, add a sound, or change motion. Every part of the site traces to a line here. When you make a new site from web-workshop, replace this file first: the code reads its tokens, and the agents read its rules.

## What this world is

A small observatory on a hill, kept by one person, open at night. Visitors come to look up. The keeper writes in a log. The dome turns to show different parts of the sky; it never closes while someone is inside.

It is not a space station, a sci-fi interface, or a dashboard. Nothing beeps. Nothing is urgent.

## Rules

1. The sky is always there. Pages are where the dome points, never new places.
2. The visitor's cursor is a lantern: the only warm light in the world. Stars near it warm and brighten.
3. Everything else is cool starlight on ink.
4. Time passes: the sky turns slowly, and a shooting star crosses now and then.
5. The keeper speaks quietly, in first person, in the log. The site never speaks as "we".
6. Anything real (a link that leaves, a download, data, consent) is said plainly, outside the fiction.

## Places (routes) and where the dome points

| Route | Name in the world | Dome |
|---|---|---|
| `/` | The sky | wide view, horizon low, the Kite to the east |
| `/log/` | The log | tilted up toward the Kite; its lines draw in |
| `/log/<entry>/` | A log entry | the same, with the lantern dimmed for reading |
| `/keeper/` | The keeper | lowered to the horizon, a hint of dawn |
| `404` | Uncharted sky | turned to an empty patch, no lines |

## Senses

| Channel | Choice | Reason |
|---|---|---|
| Palette | ink `#0b0d17`, deep `#141a2e`, haze `#2a3350`, starlight `#cfd8ff`, paper `#ece6d8`, ember `#ffb35c` | cool night with one warm key light; no pure black or white |
| Light | one warm source (the lantern), cool fill from the stars, haze brighter at the horizon | one light story |
| Type | IM Fell English for names and headings; Literata for reading; Martian Mono, narrowed, for the instruments | printed plates from an old press, a book the keeper reads by lantern, engraving on brass dials |
| Mark | a dome with its shutter open, a telescope through the slit, and the ember star it points at (`src/components/Mark.astro`) | the whole world in one glyph; the star is the lantern's color |
| Type scale | 13, 15, 18, 24, 40, 72 px | one ratio, no sizes in between |
| Motion | one curve, `cubic-bezier(0.22, 1, 0.36, 1)`; heavy things (the dome) ease over 1.6 s, small things over 0.24 s | the dome is heavy, labels are light |
| Sound | soft sine bells on a pentatonic scale for hover; a low turn of the dome on navigation; off until the visitor turns it on | quiet, like a room at night |
| Spoken equivalents | the dome's view is described in each page's heading and `aria-live` status; sound is never the only signal | equal meaning without sight or sound |

## Voice

The keeper: calm, precise, a little warm. Short sentences. Names things by what they are. No exclamation marks, no emoji, no hype words.

| Moment | Line |
|---|---|
| Greeting | Clear skies tonight. |
| First visit, opening | Opening the dome. |
| Status | log 0042 · clear skies · 21:14 |
| Empty | Nothing recorded here yet. |
| Error, 404 | This part of the sky is uncharted. |
| Waiting | The dome is turning. |
| Sound toggle | sound off / sound on |
| Leaving the site | (plain) Opens in a new tab. |

Words it uses: sky, dome, log, lantern, entry, clear, uncharted, keeper.
Words it never uses: content, experience, journey, explore, awesome, users.

## Inhabitants and depth

- The keeper, present only through the log and the status line.
- The lantern (the cursor).
- Shooting stars, rare.
- One secret: hold the lantern over the Kite's brightest star for three seconds.

## Thresholds

| Threshold | What happens |
|---|---|
| First visit to `/` | the stars rise from the horizon over 2.6 s; the status reads "Opening the dome." |
| Any later visit, or a first visit to any other page | instant; the sky is already there |
| Moving between pages | the page text crossfades in 0.24 s while the dome turns over 1.6 s |
| Reduced motion | no intro, no sky rotation, no shooting stars; the dome cuts to each view |
| No WebGL or no JavaScript | a painted sky in CSS with the same palette; every page and link works |
