---
name: fast-first-paint
description: Make a web page paint from its HTML response and reduce the wait after a tap on the next page.
---

# Fast first paint

Use this when people wait for the first useful content or the next page after a tap. Use `animation-performance` for dropped frames after the page is visible. Start with a cold trace of the built page and mark the first contentful paint, the files it waited for, and the requests already using the connection.

1. Render the first useful view and navigation in HTML. Inline its compact CSS and use system fonts or inline assets as the design allows. Follow every CSS `@import` and blocking script in the built output. A small HTML file can still wait for a long chain. With JavaScript off, open the page and follow the main links.
2. Move optional scripts, heavy art, and interactive demos after the first contentful paint. Keep an accessible static view so the page is useful before the code arrives. Use the [measurement procedure](references/measure.md) to count bytes and test that early requests do not compete with the paint.
3. After the first page paints and settles, prefetch a bounded set of likely next pages. Use only same-origin pages known to be safe to read. Exclude action URLs, downloads, queries, other targets, and opt-outs, and honor data saving where supported. Test the request log with data saving and opt-outs and confirm it never fetches a link that changes state before the tap.
4. Check cache reuse on the host. An early download can still lead to a network wait if the response must revalidate. Compare the same next-page tap with prefetch off and on and inspect whether the tap issued a new request. Check a fast tap before prefetch too. Normal navigation must still work.

Finish with blocking request count, compressed bytes, tap-to-paint time, and next-page timing or the named measure for an in-document transition. Keep the original trace and report the test conditions.
