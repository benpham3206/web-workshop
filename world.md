# World: the example site

The canon for this site. Read it before you write copy, add a page, pick a color, or add motion. Every part of the site traces to a line here. It is yours to rewrite: `make verify` checks the palette and the banned words against it, and agents read its rules. The facts it repeats (the name, the one line, the status, the six colors) come from `product.json`; change them there first.

The example is a placeholder. It describes web-workshop itself, so every fact on it is true. Replace each section with your own site's answer, and keep the section headings: the canon test reads the Palette row and the "Words it never uses" line.

## What this site is

The example site for web-workshop, a starting point for small, quiet sites. It shows the parts a site made from it gets: a canon, a hero demo, tabs, notes, a support page, a privacy page and a not-found page. Its look is monochrome, the system face, bold titles, generous space, and one object at a time.

## Rules

1. Show the real thing. On a product site, every feature has a real screenshot beside it. A feature without one stays off the site. The hero demo is the one exception: it is drawn from the site's tokens, and it shows only what the product does.
2. Real facts only. The status says what is true today. No download button until a build exists. No sign-up form without a backend that sends.
3. One accent. The accent marks the one thing that changes state. Nothing else has color.
4. Anything real (a link that leaves, privacy, data) is said plainly.
5. Static by default. Every page works without JavaScript. The hero demo and the tabs load after the page paints; without JavaScript the demo is a still and the tabs show every panel. The 3D world and mascot each have a switch.
6. No testimonials, pricing tables, icon grids, eyebrow labels, or fake numbers.

## Places (routes)

| Route | Name | Shows |
|---|---|---|
| `/` | Home | as a page: the name, one line, the next action, the status, the hero demo, then one card with three facts as tabs (devices, sensors, privacy). As a place (`site.home`): the world, the name, the places to go, and the status, on one screen |
| `/notes/` | Notes | notes, newest first |
| `/notes/<note>/` | A note | one note |
| `/support/` | Support | how to get help, the devices the app runs on, and the way to the privacy page. The App Store asks every app for a support address; this is the page to give it |
| `/privacy/` | Privacy | what the site collects |
| `404` | Not found | one line and a link home |

Getting around: the header names the places when there is room. The menu, three lines at the end of the header, lists every place and then the visitor's settings (sound when the world is on, Dew when the mascot is on). On a narrow screen the places leave the header and the menu is the way around. The menu opens and closes with JavaScript off. The current place is underlined.

One leading action: the action most visitors came for is the one filled button on a page, and it comes first. Every other action is outlined. Apple's Buttons page, read 2026-12-13: "use a button that has a prominent visual style for the most likely action in a view" and "Use style, not size, to visually distinguish the preferred choice among multiple options."

## Senses

| Channel | Choice | Reason |
|---|---|---|
| Palette | page `#FFFFFF`, surface `#F6F3EC`, line `#DCD6C8`, quiet `#52504B`, text `#0E0E0D`, accent `#C83E2B`; in dark mode page `#0E0E0D`, surface `#1C1C1A`, line `#3A3936`, quiet `#DCD6C8`, text `#F6F3EC`, accent `#C83E2B` | one page color, one surface, one line, and one accent. Dark mode follows the system setting and has no toggle. `src/styles/tokens.css` holds the same colors, written from `tokens` in `product.json` |
| Surfaces | the page in the page color; cards in the surface color with a 1 px line border and a 24 px radius; the leading action is a pill filled in the text color with page-colored text, every other action is an outlined pill, and a chosen tab is ringed | one object per card, and one filled button per page |
| Type | the system face: `system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`; titles bold, body regular | it reads like the visitor's own device, and nothing downloads |
| Type scale | 13, 15, 17, 22, 34, 56 px, set in rem; the display size is fluid from 34 to 56. The name on the home page alone grows past it, to the largest size up to 88 px that keeps it on one line | a ramp of footnote, subhead, body, title, large title, display. Rem sizes follow the reader's text setting |
| Mark | a paper square and a paper dot in an ink tile, with no accent | a drawn mark, not a letter in a box; replace it with your own |
| Hero demo | an iPhone drawn in the site's six colors, showing the app's list. A touch presses Start, a row says Working, the result arrives at the top, and a swipe deletes it. The still frame is the result in place. No plate behind the phone: the page is its ground | it shows the app doing its one task. The kit that draws it is in `vendor/stageshow/`, outside `src/`, so the canon check reads only this site's colors |
| Motion | five motions, each with a cause: the hero demo plays while it is in view; pages cross-fade; a card rises 16 px as it scrolls into view; the menu opens from its button in 0.15 s; a pressed button shrinks to 0.97 so the press is answered at once. Hover changes color only, 0.24 s on `cubic-bezier(0.22, 1, 0.36, 1)`, and only for a pointer | the page stays quiet so the demo is the one thing that moves |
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
Words it never uses: content, experience, journey, explore, awesome, users, seamless, effortless, stunning, elevate, unleash, supercharge, streamline, empower, intuitive.

## Thresholds

| Threshold | What happens |
|---|---|
| Any visit | the page is there at once; the hero demo starts after the page paints |
| Moving between pages | a page load, prefetched on hover, with a cross-fade where the browser supports it |
| Reduced motion | the hero demo shows its still frame, pages do not cross-fade, and cards do not rise |
| No JavaScript | every page and link works; the hero demo is a still of the app at rest and the tabs show all three panels |

## From function to form

Two settings under `site` in `product.json` say how far the site leans from stating the product to being a place. The pages, the facts, and the checks are the same at every point.

| `site.world` | `site.home` | The site |
|---|---|---|
| off | `page` | Function. A plain page in the visitor's light or dark: the name, the app at work, three facts. Nothing from the world ships. |
| on | `page` | In between. The same page over the night sky. The page takes its dark colors, because the sky is night. |
| on | `place` | Form. The home page is the world: the name, the places to go in the largest words on the screen, and one status line. It does not scroll. Every other page is a page over the sky. |

`place` with the world off is refused when the plan is resolved: a place is drawn by the world.

## The 3D world (optional)

web-workshop can keep one WebGL canvas behind every page that persists across navigation. It is off here, so nothing from it ships. `src/site.ts` holds the switch, written from `site.world` in `product.json`. When it is on, it loads after the page paints, pages name a view with `<body data-view>`, every animated value reads from one clock, reduced motion stops its motion, and its budgets apply. The example world is a monochrome night sky.

| Channel | Choice |
|---|---|
| World palette | ink `#0E0E0D`, deep `#1C1C1A`, haze `#3A3936`, starlight `#F6F3EC` |
| Light | starlight only, no warm key; the cursor brightens nearby stars |
| Sound | off until the visitor turns it on |

## Dew the mascot (optional)

Dew is off here, so its code does not ship. Add `mascot` to `modules` in `product.json` to turn Dew on. Dew loads after the page paints and stays through page changes. The glass orb reacts to touch and drag, looks at the pointer, and answers in captions. Reduced motion keeps the orb in place and shows its face and captions.

Set `data-dew-says` on a section to have Dew say its line the first time the section scrolls into view.

| Channel | Choice |
|---|---|
| Mascot palette | eyes `#0B1026`, blush `#FF7AA8`, glass tint `#D8F3FF`, highlights `#FFFFFF`, shadow `#000000`, sparkles and party tint `#9FF3FF`, `#FFD36B`, `#FF9AB8`, `#B9A8FF`, `#8FF5C4` |
| Glow | the site's accent token in every mood |
| Input | boop, drag or throw the orb; double-click to frost or melt it; type a greeting or Dew's name, type `summon` or `party`, or enter the Konami code for party mode |
