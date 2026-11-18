# World: Aperture's site

The canon for this site. Read it before you write copy, add a page, pick a color, or add motion. Every part of the site traces to a line here. When you make a new site from web-workshop, replace this file first: the code reads its tokens, `make verify` checks the palette and the banned words against it, and agents read its rules.

## What this site is

The site for Aperture, a camera app for iPhone and iPad that frames for IMAX and widescreen. Aperture is a working name, and the app is in development. The site shows the app at work in its own screenshots and keeps short build notes. Its look follows Easlo's apps: monochrome, the system face, bold titles, generous space, and one object at a time. Its Prism gallery shows this repository's mark, CSS patterns and tokens, with links to outside libraries; it is a workshop reference, not an installed component package.

## Rules

1. Show the app at work. Every feature on the site has a real screenshot from the app beside it. A feature without a screenshot stays off the site.
2. Real facts only. The status says what is true today. No download button until a build exists. No sign-up form without a backend that sends.
3. One accent. Vermilion marks recording, in the app and on the site. Nothing else has color.
4. The site and the app share tokens: ink, paper, vermilion, and the system face.
5. Anything real (a link that leaves, privacy, data) is said plainly.
6. Static by default. Every page works without JavaScript. The 3D world is off (see the last section).
7. No testimonials, pricing tables, icon grids, eyebrow labels, or fake numbers.
8. Code examples stay visible and selectable without JavaScript; copy buttons only enhance them.

## Places (routes)

| Route | Name | Shows |
|---|---|---|
| `/` | Home | the name, one line, the status, then one section per feature, each with a screenshot |
| `/gallery/` | Prism | this repository's mark, CSS patterns, tokens, and outside library references |
| `/notes/` | Notes | build notes, newest first |
| `/notes/<note>/` | A note | one note |
| `/privacy/` | Privacy | what the app collects and where clips go |
| `404` | Not found | one line and a link home |

## Senses

| Channel | Choice | Reason |
|---|---|---|
| Palette | white `#FFFFFF`, paper `#F6F3EC`, line `#DCD6C8`, wash `#52504B`, ink `#0E0E0D`, vermilion `#C83E2B` | Easlo's black on white, with the app's paper for surfaces and its one accent |
| Surfaces | page white; cards paper with a 1 px line border and a 24 px radius; buttons are ink pills with white text; gallery code panels are ink with white text | Easlo's cards and pills; paper ties the cards to the app's light surface |
| Type | the system face: `system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`; titles bold, body regular; code uses the platform monospace face | Easlo's apps use SF Pro; on Apple devices the site reads like the app, code stays distinct, and nothing downloads |
| Type scale | 13, 15, 17, 22, 34, 56 px | Apple's text ramp: footnote, subhead, body, title, large title, display |
| Mark | the app icon's object: a 1.43:1 body, 2.39:1 frame-line corners, a vermilion tally light | the site's mark is the app's icon |
| Screenshots | real captures from the app, in a device frame, on a paper card | rule 1 |
| Motion | none on arrival; hover changes color only, 0.24 s on `cubic-bezier(0.22, 1, 0.36, 1)` | a still page, like Easlo's |
| Sound | none | a product site; sound belongs to the optional world |
| Spoken equivalents | every screenshot has alt text that says what the frame shows | equal meaning without sight |

## Voice

Calm and exact, like a good camera assistant. Short sentences. Names things by what they are. No exclamation marks, no emoji, no em dashes, no hype.

| Moment | Line |
|---|---|
| One line | A camera for iPhone and iPad that frames for IMAX and widescreen. |
| Status | In development. Not on the App Store yet. |
| Empty notes | No notes yet. |
| Not found | This page is not here. |
| Leaving the site | (plain) Opens in a new tab. |

Words it uses: frame, guide, ratio, clip, take, record.
Words it never uses: content, experience, journey, explore, awesome, users, seamless, effortless, stunning, elevate, unleash, cinematic.

## Thresholds

| Threshold | What happens |
|---|---|
| Any visit | the page is there at once; nothing animates in |
| Moving between pages | an ordinary page load, prefetched on hover |
| Reduced motion | nothing changes; there is no motion to stop |
| No JavaScript | every page, link and screenshot works |

## The 3D world (optional)

web-workshop can keep one WebGL canvas behind every page that persists across navigation. This site turns it off with `world: false` in `src/site.ts`; nothing from it ships. When it is on, it loads after the page paints, pages name a view with `<body data-view>`, every animated value reads from one clock, reduced motion stops its motion, and its budgets apply. The example world is a monochrome night sky.

| Channel | Choice |
|---|---|
| World palette | ink `#0E0E0D`, deep `#1C1C1A`, haze `#3A3936`, starlight `#F6F3EC` |
| Light | starlight only, no warm key; the cursor brightens nearby stars |
| Sound | off until the visitor turns it on |
