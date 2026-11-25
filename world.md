# World: Aperture's site

The canon for this site. Read it before you write copy, add a page, pick a color, or add motion. Every part of the site traces to a line here. When you make a new site from web-workshop, replace this file first: the code reads its tokens, `make verify` checks the palette and the banned words against it, and agents read its rules.

## What this site is

The site for Aperture, a camera app for iPhone and iPad that frames for IMAX and widescreen. Aperture is a working name, and the app is in development. The site shows the app at work in one drawn demo and in its own screenshots, and keeps short build notes. Its look follows Easlo's apps: monochrome, the system face, bold titles, generous space, and one object at a time.

## Rules

1. Show the app at work. Every feature on the site has a real screenshot from the app beside it. A feature without a screenshot stays off the site. The hero demo is the one exception: it is drawn from the app's tokens, and it shows only what the app does.
2. Real facts only. The status says what is true today. No download button until a build exists. No sign-up form without a backend that sends.
3. One accent. Vermilion marks recording, in the app and on the site. Nothing else has color.
4. The site and the app share tokens: ink, paper, vermilion, and the system face.
5. Anything real (a link that leaves, privacy, data) is said plainly.
6. Static by default. Every page works without JavaScript. The hero demo and the tabs load after the page paints; without JavaScript the demo is a still and the tabs show every capture. The 3D world is off (see the last section).
7. No testimonials, pricing tables, icon grids, eyebrow labels, or fake numbers.

## Places (routes)

| Route | Name | Shows |
|---|---|---|
| `/` | Home | the name, one line, the status, the hero demo, then the features, each with a screenshot |
| `/notes/` | Notes | build notes, newest first |
| `/notes/<note>/` | A note | one note |
| `/privacy/` | Privacy | what the app collects and where clips go |
| `404` | Not found | one line and a link home |

## Senses

| Channel | Choice | Reason |
|---|---|---|
| Palette | white `#FFFFFF`, paper `#F6F3EC`, line `#DCD6C8`, wash `#52504B`, ink `#0E0E0D`, vermilion `#C83E2B`; in dark mode the page is ink, cards are deep `#1C1C1A`, lines are haze `#3A3936`, text is paper, and quiet text is line | Easlo's black on white, with the app's paper for surfaces and its one accent. Dark mode follows the system setting and has no toggle; its colors are the app's own dark screen |
| Surfaces | page white; cards paper with a 1 px line border and a 24 px radius; buttons are ink pills with white text | Easlo's cards and pills; paper ties the cards to the app's light surface |
| Type | the system face: `system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`; titles bold, body regular | Easlo's apps use SF Pro; on Apple devices the site reads like the app, and nothing downloads |
| Type scale | 13, 15, 17, 22, 34, 56 px, set in rem; the display size is fluid from 34 to 56 | Apple's text ramp: footnote, subhead, body, title, large title, display. Rem sizes follow the reader's text setting |
| Mark | the app icon's object: a 1.43:1 body, 2.39:1 frame-line corners, a vermilion tally light | the site's mark is the app's icon |
| Screenshots | real captures from the app, in a device frame, on a paper card | rule 1 |
| Hero demo | the landscape viewfinder, drawn at the app's sizes in ink, paper and vermilion, with no device frame. The camera's picture is a drawn dusk over three ridges in the same grays, because no photograph from the app exists yet. The picture runs to three edges of the screen and the control band has the fourth. A touch picks 2.39 from the ratio menu, records a take, stops, and picks 1.43 again. The still frame is the take at 2.39 | the guides are the product, and a still cannot show a guide change. Rule 1 names this exception. The kit that draws it is in `vendor/stageshow/`, outside `src/`, so the canon check reads only this site's colors |
| Motion | three motions, each with a cause: the hero demo plays while it is in view; pages cross-fade; a card rises 16 px as it scrolls into view. Hover changes color only, 0.24 s on `cubic-bezier(0.22, 1, 0.36, 1)` | the page stays quiet so the demo is the one thing that moves |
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
| Any visit | the page is there at once; the hero demo starts after the page paints |
| Moving between pages | a page load, prefetched on hover, with a cross-fade where the browser supports it |
| Reduced motion | the hero demo shows its still frame, pages do not cross-fade, and cards do not rise |
| No JavaScript | every page, link and screenshot works; the hero demo is a still and the tabs show all three captures |

## The 3D world (optional)

web-workshop can keep one WebGL canvas behind every page that persists across navigation. This site turns it off with `world: false` in `src/site.ts`; nothing from it ships. When it is on, it loads after the page paints, pages name a view with `<body data-view>`, every animated value reads from one clock, reduced motion stops its motion, and its budgets apply. The example world is a monochrome night sky.

| Channel | Choice |
|---|---|
| World palette | ink `#0E0E0D`, deep `#1C1C1A`, haze `#3A3936`, starlight `#F6F3EC` |
| Light | starlight only, no warm key; the cursor brightens nearby stars |
| Sound | off until the visitor turns it on |
