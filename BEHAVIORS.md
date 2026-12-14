<!-- Rendered from tests/behaviors.json by `node scripts/behaviors.mjs`. Edit the JSON. -->

# What this site does for a visitor

A site people like shows the page at once, says where they are, tells the truth, works for everyone, and leaves them in charge. Most of that is a short list of rules a test can check. For each rule, this page says what the site already does, what checks it, and what is left for you. Keep each one true as the site grows.

## Four levels

| Level | What it means | Evidence |
| --- | --- | --- |
| **Great**, baseline | A visitor gets what they came for. Every page loads, reads, and navigates on any device, with or without JavaScript, and every fact on it is true. | Every place renders with no errors, the pages state the product's facts, and the home page and the menu work with JavaScript off. |
| **Outstanding**, baseline | The details hold as conditions change: a narrow screen, a keyboard, dark mode, reduced motion, a slow connection. The site spends little of the visitor's time, attention, battery, and data, and tells no one about the visit. | The weight budgets, the accessibility audit in light and dark, the reduced-motion tests, the security policy test, and the privacy page. |
| **Exceptional**, working method | The builder sees a problem's second effect before it spreads. A problem found twice becomes a rule in this file with a check, and a workshop fix reaches every site through update. | A rule here for each lesson, with the test that holds it. An update that reports a conflict instead of overwriting the site's edit. |
| **Timeless**, goal | The site stays readable and true as browsers, devices, and the product change. It is HTML first, so it outlives its scripts. | Pages that work without JavaScript, facts with one source, and a canon that records why each choice was made. A first release cannot call itself timeless. |

A release has to meet the two baseline levels, and every rule below serves one of them. Exceptional is how to work toward them. Timeless is earned over years.

## Show the page first

### Make every page read and navigate with JavaScript off.

A script that fails or never arrives must not cost the visitor the page.

- **Level:** Great
- **Held by:** `src/layouts/Site.astro`
- **The site:** Every page is HTML from the build. The browser opens the menu on its own, the tabs show every panel, and the hero demo is a still.
- **Checked by:** `tests/site.test.mjs`: "the home page works with JavaScript off", "the menu lists every place and works with JavaScript off, at a desk and on a phone", "the mascot-enabled page navigates and reads with JavaScript off"
- **Still yours:** A page you add is not covered until a test opens it with JavaScript off.

### Give the page's weight a budget, and only lower it.

A page gains weight one small addition at a time, and nobody sees which one made it slow.

- **Level:** Outstanding
- **Held by:** `scripts/budgets.mjs`
- **The site:** `make verify` measures the build against limits for first-load JavaScript, island JavaScript, home images, and first-visit weight. A test fails when a limit rises above its recorded baseline.
- **Checked by:** `tests/budgets.test.mjs`: "budgets stay at or below the baseline"; `scripts/budgets.mjs`
- **Still yours:** The budgets count bytes. Nothing measures loading time on a real phone or a slow network.
- **Source:** [Web Vitals](https://web.dev/articles/vitals), read 2026-12-13: "To provide a good user experience, LCP should occur within 2.5 seconds of when the page first starts loading."

### Load the extras after the page paints, and never for a visitor who turned them off.

The words are why the visitor came. A character or a demo that delays them has cost more than it gives.

- **Level:** Outstanding
- **Held by:** `src/components/MascotLoader.astro`
- **The site:** The hero demo, the tabs, the world, and Dew load after first paint. Dew's code is not fetched for a visitor who turned Dew off, and the build leaves out a module that is switched off.
- **Checked by:** `tests/site.test.mjs`: "Dew draws after the page paints and logs no errors", "the menu's switch turns Dew off, stops its input, and holds on the next page and the next visit"; `tests/budgets.test.mjs`: "the disabled mascot leaves no code in dist"

## Show where they are and what to do next

### Give each page one leading action, and put it first.

When two buttons look equally important, a visitor has to read both to choose.

- **Level:** Great
- **Held by:** `src/styles/site.css`
- **The site:** The leading action is the one filled button on a page. Every other action is outlined, and a chosen tab is ringed.
- **Checked by:** `tests/site.test.mjs`: "a page has at most one filled button, and it comes first"
- **Still yours:** The test counts filled buttons. Whether the filled one is the action most visitors came for is your call.
- **Source:** [Buttons, Human Interface Guidelines](https://developer.apple.com/design/human-interface-guidelines/buttons), read 2026-12-13: "use a button that has a prominent visual style for the most likely action in a view"

### List every place in one menu, and mark the current one.

A visitor who cannot see where they are, or where else they can go, leaves.

- **Level:** Great
- **Held by:** `src/layouts/Site.astro`
- **The site:** The menu at the end of the header lists every place and then the visitor's settings. The current place is underlined and named to a screen reader, and so is each place the world shows. The menu stays inside the window at 320 px, and Escape closes it.
- **Checked by:** `tests/site.test.mjs`: "the menu lists every place and works with JavaScript off, at a desk and on a phone", "the world names each place for a screen reader, after a page change too"
- **Still yours:** A place you add must be added to the menu's list by hand.

### Make a wrong address lead somewhere.

A dead end is the last page a visitor sees.

- **Level:** Great
- **Held by:** `src/pages/404.astro`
- **The site:** The not-found page says so in one line and links home.
- **Checked by:** `tests/site.test.mjs`: "every place renders and logs no errors"
- **Still yours:** The host has to serve this page for an unknown address. Check it once after the first publish.

## Tell the truth

### State each fact from one source.

A fact typed in two places goes stale in one of them.

- **Level:** Great
- **Held by:** `scripts/facts.mjs`
- **The site:** The name, the one line, the status, the links, and the privacy data are written from `product.json` and the app's plan. `make verify` fails when a fact file was edited by hand.
- **Checked by:** `tests/site.test.mjs`: "the pages state the product's facts"; `scripts/facts.mjs`
- **Still yours:** A fact typed into a page by hand is not caught. Read it from `src/data/facts.json`, or keep it true yourself.

### Never publish the workshop's example as your own.

A visitor who meets placeholder text stops trusting every other line.

- **Level:** Great
- **Held by:** `scripts/publish.mjs`
- **The site:** `make publish-check` fails while the example's note, mark, or hero demo is unchanged, or while a link points at example.com.
- **Checked by:** `scripts/publish.mjs`
- **Still yours:** It runs when you run it. Nothing runs it before a deploy.

### Say what the site keeps, and what leaves the browser.

People forgive a site for keeping a setting. They do not forgive finding out later.

- **Level:** Great
- **Held by:** `src/pages/privacy.astro`
- **The site:** The privacy page says the site sets no cookies and runs no analytics, names the menu choices kept in the browser, and lists what the app collects, from the plan.
- **Checked by:** `tests/site.test.mjs`: "the pages state the product's facts"
- **Still yours:** The test reads the app's half of the page. A new setting or a new script on the site needs a new sentence there, by hand.

### Load nothing from another origin, and tell other sites nothing.

Every outside script, font, or image tells its host who visited, and can change what the page does.

- **Level:** Outstanding
- **Held by:** `astro.config.mjs`
- **The site:** A Content-Security-Policy meta tag on every page allows scripts only from the site. The referrer policy is same-origin, so a link out does not say which page the visitor came from.
- **Checked by:** `tests/site.test.mjs`: "every page carries the security policy before anything that runs", "every place renders and logs no errors"
- **Still yours:** A meta tag cannot stop another site from framing a page. Before adding a form or a sign-in, move to a host that sends `frame-ancestors`.

## Work for everyone

### Make everything reachable from the keyboard, with focus in sight.

Some visitors have no pointer, and the rest lose theirs sometimes.

- **Level:** Great
- **Held by:** `src/styles/site.css`
- **The site:** Every control is a link, a button, or the browser's own popover. Focus shows as a 2 px outline, the first link skips to the page, and the arrow keys move between tabs.
- **Checked by:** `tests/site.test.mjs`: "the tabs have names and work from the keyboard", "the menu lists every place and works with JavaScript off, at a desk and on a phone"
- **Still yours:** No test walks a whole page with the Tab key. Do it by hand after adding a control.
- **Source:** [WCAG 2.2, Success Criterion 2.1.1 Keyboard](https://www.w3.org/TR/WCAG22/#keyboard), read 2026-12-13: "All functionality of the content is operable through a keyboard interface"

### Pass the accessibility audit in light and in dark.

A color that reads well in one appearance can vanish in the other.

- **Level:** Outstanding
- **Held by:** `src/styles/tokens.css`
- **The site:** Dark mode follows the system setting and has no toggle. The audit runs on every place in both appearances, and on the open menu. A state shown as a word is in a text color.
- **Checked by:** `tests/site.test.mjs`: "axe finds no violations on any place", "Dew leaves the page accessible in both themes", "the word for a switch that is on is in the text color, in light and in dark"
- **Still yours:** An audit finds what a machine can find. Listen to each page with a screen reader before the first publish.
- **Source:** [WCAG 2.2, Success Criterion 1.4.3 Contrast (Minimum)](https://www.w3.org/TR/WCAG22/#contrast-minimum), read 2026-12-13: "The visual presentation of text and images of text has a contrast ratio of at least 4.5:1"

### Fit a 320 px screen, with targets a thumb can hit.

The smallest phone in use is still someone's only screen.

- **Level:** Great
- **Held by:** `src/styles/site.css`
- **The site:** The menu stays inside the window at 320, 390, and 1440 px, and each of its rows is at least 44 px tall. A long name ends in an ellipsis and leaves the menu button at the end of the header. The hero fits a phone with JavaScript off.
- **Checked by:** `tests/site.test.mjs`: "the menu lists every place and works with JavaScript off, at a desk and on a phone", "a long name leaves the menu button at the end of the header, and the menu on the screen", "the hero still fits a phone with JavaScript off"
- **Still yours:** Only the menu's rows are measured. The stylesheet makes other targets 44 px, and no test checks them.
- **Source:** [WCAG 2.2, Success Criterion 1.4.10 Reflow](https://www.w3.org/TR/WCAG22/#reflow), read 2026-12-13: "Content can be presented without loss of information or functionality, and without requiring scrolling in two dimensions"

### Stop the motion for a visitor who asked for less.

For some people, motion on a page causes nausea. They have already said so in their system settings.

- **Level:** Outstanding
- **Held by:** `src/styles/site.css`
- **The site:** With reduced motion on, the hero demo holds its still frame, the world stops, and Dew stays in place and still answers.
- **Checked by:** `tests/site.test.mjs`: "the hero demo plays, and holds its still frame under reduced motion", "reduced motion stops the world's motion", "Dew stays in place and still answers with reduced motion"
- **Source:** [WCAG 2.2, Success Criterion 2.3.3 Animation from Interactions](https://www.w3.org/TR/WCAG22/#animation-from-interactions), read 2026-12-13: "Motion animation triggered by interaction can be disabled, unless the animation is essential to the functionality or the information being conveyed."

## Leave the visitor in charge

### Give every extra a switch, and remember the answer.

A visitor who cannot stop something leaves to make it stop.

- **Level:** Outstanding
- **Held by:** `src/world/prefs.ts`
- **The site:** Sound and Dew each have a switch in the menu, and sound starts off. The choice is kept in this browser, for this site only, and holds on the next page and the next visit. Dew stays off in a browser that cannot show the menu, and a switch whose module cannot draw is left out.
- **Checked by:** `tests/site.test.mjs`: "the menu's switch turns Dew off, stops its input, and holds on the next page and the next visit", "the sound switch in the menu works on the first page and after a page change", "sound a visitor turned off stays off, however the first gesture arrives", "Dew stays off in a browser that cannot show the menu", "a switch is left out when its module cannot draw, on this page and the next"
- **Source:** [WCAG 2.2, Success Criterion 2.2.2 Pause, Stop, Hide](https://www.w3.org/TR/WCAG22/#pause-stop-hide), read 2026-12-13: "For any moving, blinking or scrolling information that (1) starts automatically, (2) lasts more than five seconds, and (3) is presented in parallel with other content, there is a mechanism for the user to pause, stop, or hide it"

### Keep decoration out of the way of the page.

A character that takes a tap meant for a link has broken the site.

- **Level:** Outstanding
- **Held by:** `src/mascot/index.ts`
- **The site:** Dew takes input only on its body, hears a key only while nothing on the page has focus, and rests clear of the footer's links. The world sits behind the page, and the page stays readable over it.
- **Checked by:** `tests/site.test.mjs`: "Dew lets controls work and cancels only touches that start on its body", "Dew ignores typing in fields and with a modifier key held", "Dew hears nothing typed into a field inside a component, and drops a word when focus moves", "Dew rests clear of the footer's links at the end of a page, at every width", "the world sits behind the page, and the page stays readable over it"

## Keep it one place

### Use only the colors and the words the canon allows.

A site reads as one place when every color and phrase comes from one decision.

- **Level:** Outstanding
- **Held by:** `world.md`
- **The site:** `world.md` lists the palette and the words the site never uses. The tests fail on any other color in the source and on any banned word, emoji, or exclamation mark in the built pages.
- **Checked by:** `tests/canon.test.mjs`: "every color in src and public is canon", "dist speaks only canon words"

### Cut every decoration that shows no state and leads to no action.

Decoration that means nothing teaches a visitor to ignore the parts that mean something.

- **Level:** Outstanding
- **Held by:** `world.md`
- **The site:** The canon bans testimonials, pricing tables, icon grids, eyebrow labels, and fake numbers. A badge marks an exception and never a state that always holds.
- **Checked by:** By hand
- **Still yours:** No test can tell decoration from meaning. Read each page for it before a publish.
- **Source:** [LLM UI Smells](https://gist.github.com/birep/bb865b2799d3f86d55fde62d7911afbb), read 2026-12-13

### End a short page at the bottom of the window.

A footer in the middle of the screen looks like a page that failed to load.

- **Level:** Outstanding
- **Held by:** `src/styles/site.css`
- **The site:** The layout fills the window, so the footer of a short page sits at its foot.
- **Checked by:** `tests/site.test.mjs`: "a short page keeps its footer at the bottom of the window"

## Then watch real people

### Watch five people use the site without your help.

Every rule above is a guess about people until someone is watched.

- **Level:** Great
- **Held by:** `world.md`
- **The site:** Nothing in the site does this for you. Give five people the address and one task, say nothing, and write down where each one stops.
- **Checked by:** By hand
- **Still yours:** Not done until you do it. Record the date and what changed in `world.md`.
