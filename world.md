# World: the example site

The canon for this site. Read it before you write copy, add a page, pick a color, or add motion. Every part of the site traces to a line here. It is yours to rewrite: `make verify` checks the palette and the banned words against it, and agents read its rules. The facts it repeats (the name, the one line, the status, the six colors) come from `product.json`; change them there first.

The example is a placeholder. It describes web-workshop itself, so every fact on it is true. Replace each section with your own site's answer, and keep the section headings: the canon test reads the Palette row and the "Words it never uses" line.

## What this site is

The example site for web-workshop, a starting point for small, quiet sites. It shows the parts a site made from it gets: a canon, a hero demo, tabs, notes, a support page, a privacy page and a not-found page. Its look is monochrome, the system face, bold titles, generous space, and one object at a time.

## Rules

1. Show the real thing. On a product site, every feature has a real screenshot beside it. A feature without one stays off the site. The hero demo is the one exception: it is drawn from the site's tokens, and it shows only what the product does.
2. Real facts only. The status says what is true today. No download button until a build exists. No sign-up form without a backend that sends.
3. One accent, for what a visitor can act on: the leading action, a link in running text, and the focus ring. Nothing else has color.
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

One leading action: the action most visitors came for is the one button filled in the accent on a page, and it comes first. Every other action is outlined. Apple's Buttons page, read 2026-12-13: "use a button that has a prominent visual style for the most likely action in a view" and "Use style, not size, to visually distinguish the preferred choice among multiple options."

## Senses

| Channel | Choice | Reason |
|---|---|---|
| Palette | page `#FFFFFF`, surface `#F5F5F6`, line `#D9D9DE`, quiet `#515157`, text `#1C1C1F`, accent `#C83E2B`; in dark mode page `#000000`, surface `#18181A`, line `#3A3A3F`, quiet `#A9A9B0`, text `#F4F4F6`, accent `#FF705C` | a neutral page, surface, and ink, and one accent for what can be acted on. Apple's [Color page](https://developer.apple.com/design/human-interface-guidelines/color), read 2026-12-14: "in apps with primarily monochromatic content or backgrounds, choosing your brand color as the app accent color can be an effective way to tailor your app experience and reflect your company's identity". The red is web-workshop's own. Dark mode follows the system setting and has no toggle. Where the accent is read as text it moves toward the text color, as far as 4.5 to 1 needs and no further, and the label on a filled button is black or white, whichever reads better, so any accent works. With increased contrast, quiet text takes the text color and lines move most of the way there. `src/styles/tokens.css` holds the same colors, written from `tokens` in `product.json` |
| Surfaces | the page in the page color. A tile is filled in the surface color, with an 18 px radius and no border until the visitor asks for more contrast. The header is a bar 52 px tall, 48 on a phone, that stays at the top: translucent and blurred where the browser can, solid where it cannot or where the visitor reduces transparency. The leading action is a pill filled in the accent, every other action is an outlined pill, and a chosen tab is ringed | Apple's [Materials page](https://developer.apple.com/design/human-interface-guidelines/materials), read 2026-12-14, keeps translucent material for controls and navigation and away from what is being read. The bar's 80 percent fill and blur, and the filled 18 px tile with no border, follow what [developer.apple.com/design](https://developer.apple.com/design/) did that day. Its [Buttons page](https://developer.apple.com/design/human-interface-guidelines/buttons) asks for a prominent style on the most likely action |
| Type | the system face: `system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`. Headings weigh 600 and are tracked -0.01em; body text is regular and untracked | the visitor's own system face, so nothing downloads and no Apple font is served; on an Apple device it is Apple's. Apple's [Typography page](https://developer.apple.com/design/human-interface-guidelines/typography), read 2026-12-14, says to avoid light weights. The 600 follows apple.com and developer.apple.com, read that day. The -0.01em is our match for the letter spacing [support.apple.com](https://support.apple.com/iphone) set that day on its headings |
| Type scale | 13, 15, 17, 21, 28, 40, 64 px, set in rem. A page title runs fluid from 40 to 64 and a section title from 28 to 40. Body text is 17 on 25, and a heading's line is its size plus 4 px. The name on the home page alone grows past the scale, to the largest size up to 80 px that keeps it on one line | footnote, subhead, body, lead, section, title, display. The sizes and the line heights follow apple.com, developer.apple.com, and support.apple.com, read 2026-12-14; 17 is also the body size on Apple's Typography page. Rem sizes follow the reader's text setting |
| Space | sections 48 to 68 px apart, gutters 24 to 48 px, and running text at most 65 characters wide | developer.apple.com and support.apple.com put 68 px between sections on 2026-12-14. Apple's [Layout page](https://developer.apple.com/design/human-interface-guidelines/layout), read that day, restricts the width of text for readability. The 65 characters are our number |
| Mark | a paper square and a paper dot in an ink tile, drawn in the site's colors, with no accent | a drawn mark, not a letter in a box; replace it with your own |
| Hero demo | a phone drawn in the site's six colors, showing the app's list. A touch presses Start, a row says Working, the result arrives at the top, and a swipe deletes it. The still frame is the result in place. No plate behind the phone: the page is its ground. Which frame draws it is one line in `src/components/hero/AppDemo.tsx`, with what each frame takes on written beside it | it shows the app doing its one task. The kit that draws it is in `vendor/stageshow/`, outside `src/`, so the canon check reads only this site's colors |
| Motion | five motions, each with a cause: the hero demo plays while it is in view; pages cross-fade; a tile rises 16 px as it scrolls into view; the menu opens from its button in 0.15 s; a pressed control darkens and shrinks to 0.97. Hover changes color only, 0.32 s on `cubic-bezier(0.4, 0, 0.6, 1)`, and only for a pointer | Apple's [Motion page](https://developer.apple.com/design/human-interface-guidelines/motion), read 2026-12-14: "Add motion purposefully". The Buttons page: "Always include a press state for a custom button." The hover curve and time are apple.com's that day. The rise and the 0.97 are ours. With reduced motion each has a gentler equal, listed under Thresholds |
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
| Moving between pages | a page load, with a cross-fade where the browser supports it. The pages this one links to load once it has settled, so a tap opens one from the browser's cache |
| Reduced motion | the hero demo shows its still frame, pages still cross-fade, a tile's color fades in without moving, the menu fades without growing, and a press darkens without shrinking |
| Increased contrast | quiet text takes the text color, lines and tile edges grow stronger, the accent leans toward the text color, and the header is solid |
| Reduced transparency | the header is solid |
| Larger text | every size is in rem and follows the reader's setting |
| No JavaScript | every page and link works; the hero demo is a still of the app at rest and the tabs show all three panels |

## Motion checks

The browser tests read every built page while it loads and read the shared menu and home tabs as they are used. They compare visible boxes on successive animation frames and read layout shift entries where the engine supplies them. The floor is 24 CSS pixels for a layout shift, or 24 CSS pixels in a sixtieth of a second for a change in a visible box. A longer frame gives a smooth motion room to travel farther. The floor sits below the 31 point jump seen during a refresh on iPhone and above the site's entire 16 pixel tile rise. A transform can move an element without adding a layout shift entry. New content counts as an appearance once the document has loaded. Abrupt moves count during loading too. A visit with fewer than three comparable frame samples is reported as skipped if it found no jump. In the hero demo, the opening row reveals along the same edge that moves the earlier rows. The fact tabs reserve the height of their tallest panel from the first paint. Their panels fade at the same position. Dew and the world fade in when their drawing surfaces are ready.

A busy machine paints a page before it has read all of it, and a jump can show only there. `CPU_SLOWDOWN=12 make verify` runs Chromium twelve times slower to see on this machine what a CI runner sees.

Give a deliberate exception a reason of at least 12 characters in `data-motion-allow` on the element that needs it. The browser test prints the reason if it sees that element jump. A recording still has to show what happens inside canvas and SVG, what changes below the geometry floor, and how the page responds when someone interrupts a transition. Read the same controls with Reduce Motion on.

The [Layout Instability specification](https://wicg.github.io/layout-instability/) and the [animation frame API](https://html.spec.whatwg.org/multipage/imagebitmap-and-animations.html#animation-frames) were read on 2026-12-16.

## Text checks

The same browser pass reads every line of text on every built page once it has settled: at 1440 pixels and at 320, and on the home page with the menu open and with each tab chosen. A line fails when a box with hidden or clipped overflow cuts it, and when it runs out of the nearest box drawn around it, meaning a border, a background, or a shadow. A truncating ellipsis and a line clamp count as cut. Text that is not shown, text clipped to nothing for screen readers, and text inside something that scrolls are skipped, because a person can reach all of it. One pass takes a few milliseconds a page.

Give a deliberate exception a reason of at least 12 characters in `data-clip-allow` on the element that needs it. The browser test prints the reason each time.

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
