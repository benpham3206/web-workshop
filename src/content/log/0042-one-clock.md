---
number: 42
title: One clock for everything
summary: Every moving thing reads from the same timeline, so nothing drifts out of step.
date: 2026-10-22
---

Motion falls apart when every part keeps its own time. Here there is one loop and one clock. The intro, the turn of the dome, the drawing of the Kite and the lantern's warmth all read from it.

Values do not jump to where they are going. They approach it, a fixed share of the remaining distance each second:

```ts
current + (target - current) * (1 - Math.exp(-speed * dt))
```

Because the step depends on the time that passed, the sky moves the same on a sixty-hertz screen and on a hundred-and-twenty.

The page itself animates only two things: opacity and position. Both are handled by the compositor, so the words arrive without asking the browser to lay out the page again.
