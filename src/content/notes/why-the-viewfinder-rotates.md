---
title: Why the viewfinder rotates
summary: Locking a camera app to landscape looks simpler. Aperture turns with the device instead, and locks while you record.
date: 2026-10-31
---

Cinema cameras show their picture in landscape, so locking the app to landscape looked like the simple choice.

It is not simpler on current iPhones and iPads. From the iOS 27 SDK, the old full-screen setting no longer stops an app from being resized, on iPad or on iPhone. Apple explains the change in [TN3192](https://developer.apple.com/documentation/technotes/tn3192-migrating-your-app-from-the-deprecated-uirequiresfullscreen-key). A landscape-only app has to handle any window size anyway.

So the viewfinder turns with the device, and the guides turn with it: the long side of a guide follows the long side of the frame. When you press record, the orientation locks until you stop, so a take never flips halfway through. A lock button holds the orientation when you are not recording.
