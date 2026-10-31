---
title: Frames, not crops
summary: The guides show the IMAX or widescreen frame inside the whole picture, and the clip keeps all of it.
date: 2026-10-31
---

Aperture records the whole 16:9 frame the camera gives it. The guides for 1.43, 1.85, 1.90 and 2.39 are lines and shading on the viewfinder, not a crop.

So a choice made while shooting can change later. A take framed for 2.39 still holds the picture above and below the lines.

The guide sits in the middle of the frame. When the ratio is wider than 16:9, the guide spans the width and leaves bars above and below. When it is narrower, like IMAX at 1.43, it spans the height and leaves bars at the sides:

```
r >= 16/9:  guide = width       by  width / r
r <  16/9:  guide = height * r  by  height
```

On a 1920 by 1080 frame, the 1.43 guide is 1544 by 1080 and the 2.39 guide is 1920 by 803.

The thirds grid sits inside the guide, not across the whole sensor, so it divides the frame you chose.
