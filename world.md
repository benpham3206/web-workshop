# World: the example site

The canon for this site. Read it before you write copy, add a page, pick a color, or add motion. Every part of the site traces to a line here. When you make a new site from web-workshop, replace this file first: the code reads its tokens, `make verify` checks the palette and the banned words against it, and agents read its rules.

The example is a placeholder. It describes web-workshop itself, so every fact on it is true. Replace each section with your own site's answer, and keep the section headings: the canon test reads the Palette row and the "Words it never uses" line.

## What this site is

The example site for web-workshop, a starting point for small, quiet sites. It shows the parts a site made from it gets: a canon, a hero demo, tabs, notes, a privacy page and a not-found page. Its look is monochrome, the system face, bold titles, generous space, and one object at a time.

## Rules

1. Show the real thing. On a product site, every feature has a real screenshot beside it. A feature without one stays off the site. The hero demo is the one exception: it is drawn from the site's tokens, and it shows only what the product does.
2. Real facts only. The status says what is true today. No download button until a build exists. No sign-up form without a backend that sends.
3. One accent. Vermilion marks the one thing that changes state. Nothing else has color.
4. Anything real (a link that leaves, privacy, data) is said plainly.
5. Static by default. Every page works without JavaScript. The hero demo and the tabs load after the page paints; without JavaScript the demo is a still and the tabs show every panel. The 3D world is off (see the last section).
6. No testimonials, pricing tables, icon grids, eyebrow labels, or fake numbers.

## Places (routes)

| Route | Name | Shows |
|---|---|---|
| `/` | Home | the name, one line, the status, the hero demo, then one card with tabs |
| `/notes/` | Notes | notes, newest first |
| `/notes/<note>/` | A note | one note |
| `/privacy/` | Privacy | what the site collects |
| `404` | Not found | one line and a link home |

## Senses

| Channel | Choice | Reason |
|---|---|---|
| Palette | white `#FFFFFF`, paper `#F6F3EC`, line `#DCD6C8`, wash `#52504B`, ink `#0E0E0D`, vermilion `#C83E2B`; in dark mode the page is ink, cards are deep `#1C1C1A`, lines are haze `#3A3936`, text is paper, and quiet text is line | black on white, warm paper for surfaces, and one accent. Dark mode follows the system setting and has no toggle |
| Surfaces | page white; cards paper with a 1 px line border and a 24 px radius; buttons are ink pills with white text | one object per card |
| Type | the system face: `system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`; titles bold, body regular | it reads like the visitor's own device, and nothing downloads |
| Type scale | 13, 15, 17, 22, 34, 56 px, set in rem; the display size is fluid from 34 to 56 | a ramp of footnote, subhead, body, title, large title, display. Rem sizes follow the reader's text setting |
| Mark | a paper square in an ink tile with a vermilion dot | a drawn mark, not a letter in a box; replace it with your own |
| Hero demo | a drawn stage in ink, paper and vermilion: `world.md` on one side, the page it makes on the other. A touch sets the accent to vermilion, then turns the page dark, then `make verify` passes. The still frame is the end of that story | it shows the one rule of the workshop: change the canon, then the code. The kit that draws it is in `vendor/stageshow/`, outside `src/`, so the canon check reads only this site's colors |
| Motion | three motions, each with a cause: the hero demo plays while it is in view; pages cross-fade; a card rises 16 px as it scrolls into view. Hover changes color only, 0.24 s on `cubic-bezier(0.22, 1, 0.36, 1)` | the page stays quiet so the demo is the one thing that moves |
| Sound | none | sound belongs to the optional world |
| Spoken equivalents | the hero demo has a label that says what it shows; every image has alt text that says what the frame shows | equal meaning without sight |

## Voice

Calm and exact. Short sentences. Names things by what they are. No exclamation marks, no emoji, no em dashes, no hype.

| Moment | Line |
|---|---|
| One line | A starting point for small, quiet sites. |
| Status | This is the example. Replace it with your own. |
| Empty notes | No notes yet. |
| Not found | This page is not here. |
| Leaving the site | (plain) Opens in a new tab. |

Words it uses: canon, page, budget, test, note.
Words it never uses: content, experience, journey, explore, awesome, users, seamless, effortless, stunning, elevate, unleash.

## Thresholds

| Threshold | What happens |
|---|---|
| Any visit | the page is there at once; the hero demo starts after the page paints |
| Moving between pages | a page load, prefetched on hover, with a cross-fade where the browser supports it |
| Reduced motion | the hero demo shows its still frame, pages do not cross-fade, and cards do not rise |
| No JavaScript | every page and link works; the hero demo is a still and the tabs show all three panels |

## The 3D world (optional)

web-workshop can keep one WebGL canvas behind every page that persists across navigation. This site turns it off with `world: false` in `src/site.ts`; nothing from it ships. When it is on, it loads after the page paints, pages name a view with `<body data-view>`, every animated value reads from one clock, reduced motion stops its motion, and its budgets apply. The example world is a monochrome night sky.

| Channel | Choice |
|---|---|
| World palette | ink `#0E0E0D`, deep `#1C1C1A`, haze `#3A3936`, starlight `#F6F3EC` |
| Light | starlight only, no warm key; the cursor brightens nearby stars |
| Sound | off until the visitor turns it on |
