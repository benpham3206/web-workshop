// The browser runs these readings in its own animation frame, before the next paint.
export function watchMotion() {
  const floor = 24;
  const late = 50;
  const opaque = 0.95;
  const clear = 0.05;
  /** @typedef {{ rect: DOMRect, opacity: number, painted: boolean, onScreen: boolean, x: number, y: number }} Sample */
  /** @typedef {{ node: Node | null, previousRect: DOMRectReadOnly, currentRect: DOMRectReadOnly }} ShiftSource */
  /** @typedef {PerformanceEntry & { sources: ShiftSource[], hadRecentInput: boolean }} LayoutShift */
  /** @type {Map<Element, Sample>} */
  let older = new Map();
  /** @type {Map<Element, Sample>} */
  let previous = new Map();
  const findings = new Set();
  const exceptions = new Set();
  let frames = 0;
  let previousAt = -Infinity;
  let olderAt = -Infinity;
  let viewport = "";
  let body = document.body;
  let running = true;
  let keyAt = -Infinity;
  /** @type {{ target: Element, at: number } | undefined} */
  let press;
  /** @type {{ target: Element, x: number, y: number } | undefined} */
  let drag;
  /** @type {{ x: number, y: number } | undefined} */
  let dragged;
  /** @type {{ target: Element, x: number, y: number } | undefined} */
  let previousDrag;

  addEventListener("keydown", (event) => {
    if (event.isTrusted) keyAt = performance.now();
  }, true);
  for (const type of /** @type {const} */ (["pointerdown", "click"])) {
    addEventListener(type, (event) => {
      if (!event.isTrusted || !(event.target instanceof Element)) return;
      const target = event.target.closest("button, a, input, summary");
      if (target) press = { target, at: performance.now() };
      if (type === "pointerdown") drag = { target: event.target, x: event.clientX, y: event.clientY };
    }, true);
  }
  addEventListener("pointermove", (event) => {
    if (event.isTrusted && event.buttons && drag) dragged = { x: event.clientX - drag.x, y: event.clientY - drag.y };
  }, true);
  for (const type of ["pointerup", "pointercancel"]) {
    addEventListener(type, () => { drag = undefined; dragged = undefined; }, true);
  }

  /** @param {Element} node @param {number} at */
  function answersInput(node, at) {
    const sinceKey = at - keyAt;
    if (sinceKey >= 0 && sinceKey < 45) return true;
    const sincePress = at - (press?.at ?? -Infinity);
    return press && sincePress >= 0 && sincePress < 45 && press.target.contains(node);
  }

  /** @param {Element} node @param {DOMRectReadOnly} a @param {DOMRectReadOnly} b */
  function followsPointer(node, a, b) {
    return previousDrag && node.contains(previousDrag.target)
      && Math.abs(b.left - a.left - previousDrag.x) < 3 && Math.abs(b.top - a.top - previousDrag.y) < 3;
  }

  /** @param {DOMRectReadOnly} a @param {DOMRectReadOnly} b @param {number} [x] @param {number} [y] */
  const distance = (a, b, x = 0, y = 0) => Math.max(
    Math.abs(b.left - a.left + x), Math.abs(b.right - a.right + x),
    Math.abs(b.top - a.top + y), Math.abs(b.bottom - a.bottom + y),
  );

  /** @param {Sample} a @param {Sample} b */
  const movement = (a, b) => Math.min(distance(a.rect, b.rect), distance(a.rect, b.rect, b.x - a.x, b.y - a.y));

  /** @param {Element} node @param {string} action @param {number} size */
  function report(node, action, size) {
    const words = node.querySelector("h1, h2, h3")?.textContent
      ?? Array.from(node.childNodes, (child) => child.nodeType === Node.TEXT_NODE ? child.textContent : "").join(" ");
    const label = (node.getAttribute("aria-label") || node.getAttribute("alt") || words).trim().replace(/\s+/g, " ").slice(0, 70);
    const classes = node.classList.length ? `.${[...node.classList].join(".")}` : "";
    const where = `${node.localName}${node.id ? `#${node.id}` : ""}${classes}${label ? ` "${label}"` : ""}`;
    const reason = node.closest("[data-motion-allow]")?.getAttribute("data-motion-allow")?.trim();
    if (reason && reason.length >= 12) {
      exceptions.add(`${where} is allowed to change immediately. ${reason}`);
    } else {
      findings.add(`${location.pathname} ${where} ${action} ${Math.round(size)} px in one frame.`);
    }
  }

  /** @type {LayoutShift[]} */
  const layoutShifts = [];
  /** @param {PerformanceEntry[]} entries */
  const collect = (entries) => layoutShifts.push(.../** @type {LayoutShift[]} */ (entries));
  const observer = PerformanceObserver.supportedEntryTypes?.includes("layout-shift")
    ? new PerformanceObserver((list) => collect(list.getEntries())) : undefined;
  observer?.observe({ type: "layout-shift", buffered: true });

  function inspectLayout() {
    for (const entry of layoutShifts.splice(0)) {
      for (const source of entry.sources) {
        const { currentRect, previousRect } = source;
        const node = source.node instanceof Element ? source.node : source.node?.parentElement;
        if (!node || (entry.hadRecentInput && answersInput(node, entry.startTime))) continue;
        if (!(previousRect.width && previousRect.height && currentRect.width && currentRect.height)) continue;
        const move = distance(previousRect, currentRect);
        if (move >= floor && !followsPointer(node, previousRect, currentRect)) report(node, "shifted in the layout by", move);
      }
    }
  }

  /** @param {number} at */
  function read(at) {
    const width = innerWidth;
    const height = innerHeight;
    const size = `${width} ${height}`;
    if (viewport !== size || body !== document.body) {
      body = document.body;
      viewport = size;
      older.clear();
      previous.clear();
      layoutShifts.length = 0;
    }
    if (!body) return;
    /** @type {Map<Element, Sample>} */
    const current = new Map();
    /** @typedef {{ left: number, top: number, right: number, bottom: number }} Clip */
    /** @type {Map<Element, { opacity: number, x: number, y: number, clip: Clip }>} */
    const parents = new Map();
    const origin = { opacity: 1, x: scrollX, y: scrollY, clip: { left: 0, top: 0, right: width, bottom: height } };
    for (const node of body.querySelectorAll("*")) {
      if (node.matches("script, style, template, link, meta, svg *")) continue;
      const parent = node.parentElement && parents.get(node.parentElement) || origin;
      const css = getComputedStyle(node);
      const alpha = parent.opacity * Number(css.opacity) * (css.display === "none" ? 0 : 1);
      const { x, y, clip } = parent;
      const rect = node.getBoundingClientRect();
      const visibleWidth = Math.min(rect.right, clip.right) - Math.max(rect.left, clip.left);
      const visibleHeight = Math.min(rect.bottom, clip.bottom) - Math.max(rect.top, clip.top);
      const clippedX = css.overflowX !== "visible";
      const clippedY = css.overflowY !== "visible";
      const childClip = clippedX || clippedY ? {
        left: clippedX ? Math.max(rect.left, clip.left) : clip.left,
        right: clippedX ? Math.min(rect.right, clip.right) : clip.right,
        top: clippedY ? Math.max(rect.top, clip.top) : clip.top,
        bottom: clippedY ? Math.min(rect.bottom, clip.bottom) : clip.bottom,
      } : clip;
      parents.set(node, { opacity: alpha, x: x + node.scrollLeft, y: y + node.scrollTop, clip: childClip });
      const onScreen = visibleWidth > 0 && visibleHeight > 0;
      const opacity = css.visibility === "visible" ? alpha : 0;
      const painted = onScreen && (
        node.matches("img, canvas, video, svg, input, button, select, textarea, hr")
        || css.backgroundImage !== "none" || css.backgroundColor !== "rgba(0, 0, 0, 0)"
        || Array.from(node.childNodes).some((child) => child.nodeType === Node.TEXT_NODE && child.textContent?.trim())
      );
      current.set(node, { rect, opacity, painted, onScreen, x, y });
    }
    if (previous.size) {
      for (const [node, after] of current) {
        const middle = previous.get(node);
        if (!middle?.painted || middle.opacity < opaque) continue;
        const before = older.get(node);
        // While the page is still loading, new content arrives as the browser reads it, and that is not a jump. A move
        // during loading still is.
        if (document.readyState === "complete" && older.size && (!before || before.opacity <= clear || !before.rect.width || !before.rect.height)
            && Math.max(middle.rect.width, middle.rect.height) >= floor && !answersInput(node, previousAt)) {
          report(node, "appeared across", Math.max(middle.rect.width, middle.rect.height));
        } else if (before?.onScreen && before.opacity > clear && after.onScreen && after.opacity > clear
            && movement(middle, after) < floor && !answersInput(node, previousAt) && !followsPointer(node, before.rect, middle.rect)) {
          // The floor is a speed: 24 px in a sixtieth of a second. A slow machine's longer frame lets a smooth motion
          // cover more ground in one, so the allowance grows with it, up to the late frame that resets the comparison.
          const frame = previousAt - olderAt;
          const shift = movement(before, middle);
          if (shift >= floor * Math.max(1, frame / (1000 / 60))) {
            report(node, `moved or changed size in a frame of ${Math.round(frame)} ms by`, shift);
          }
        }
      }
      for (const [node, before] of previous) {
        const after = current.get(node);
        if (before.painted && before.opacity >= opaque && (!after || after.opacity <= clear || !after.rect.width || !after.rect.height)
            && Math.max(before.rect.width, before.rect.height) >= floor && !answersInput(node, at)) {
          report(node, "vanished across", Math.max(before.rect.width, before.rect.height));
        }
      }
    }
    inspectLayout();
    olderAt = previousAt;
    previousAt = at;
    older = previous;
    previous = current;
    frames += Number(current.size > 0 && older.size > 0);
  }

  /** @param {number} at */
  function tick(at) {
    if (!running) return;
    // A busy machine drops frames, and a smooth motion then crosses in one frame what it should cross in several. What
    // happened during a late frame cannot be told from a jump, so the comparison starts again after it.
    if (at - previousAt > late) {
      older.clear();
      previous.clear();
    }
    read(at);
    previousDrag = drag && dragged && { target: drag.target, ...dragged };
    if (drag && dragged) drag = { target: drag.target, x: drag.x + dragged.x, y: drag.y + dragged.y };
    dragged = undefined;
    requestAnimationFrame(tick);
  }

  window.readMotion = async () => {
    // A late frame starts the comparison again, and a busy machine has many, so wait for three frames that compared,
    // for up to five seconds. A page that never gets them still fails, with the count.
    const until = performance.now() + 5000;
    for (let count = 0; (count < 3 || frames < 3) && performance.now() < until; count += 1) {
      await new Promise(requestAnimationFrame);
    }
    collect(observer?.takeRecords() ?? []);
    inspectLayout();
    running = false;
    observer?.disconnect();
    // A machine that drew no three frames on time could not show a jump, so the page was not measured: never passed.
    return { frames, measured: frames >= 3, findings: [...findings], exceptions: [...exceptions] };
  };
  requestAnimationFrame(tick);
}

// Text that a box cuts off, or that runs out of the box drawn around it. One pass over every line of text on the page, run
// once the page has settled. Text the page hides on purpose is skipped: what is not displayed or not visible, what is clipped
// to nothing for screen readers only, and what sits in something that scrolls, where the rest is a scroll away.
export function readTextFit() {
  const slack = 1;
  const minimumReason = 12;
  /** @typedef {{ left: number, top: number, right: number, bottom: number }} Edges */
  /** @typedef {{ skip: boolean, clip: Edges, clipper: Element | null, box: DOMRect | null, boxer: Element | null }} Place */
  /** @type {Map<Element, Place>} */
  const places = new Map();
  const page = { left: 0, top: -Infinity, right: innerWidth, bottom: Infinity };
  /** @type {Place} */
  const top = { skip: false, clip: page, clipper: null, box: null, boxer: null };
  const findings = new Set();
  const exceptions = new Set();
  const cuts = (/** @type {string} */ value) => value === "hidden" || value === "clip";
  const scrolls = (/** @type {string} */ value) => value === "auto" || value === "scroll";
  const name = (/** @type {Element | null} */ node) => node
    ? `${node.localName}${node.id ? `#${node.id}` : ""}${node.classList.length ? `.${[...node.classList].join(".")}` : ""}`
    : "the window";

  /** @param {Element} node @returns {Place} */
  function place(node) {
    const known = places.get(node);
    if (known) return known;
    const parent = node.parentElement && node !== document.body ? place(node.parentElement) : top;
    const css = getComputedStyle(node);
    const rect = node.getBoundingClientRect();
    const skip = parent.skip || css.display === "none" || css.visibility !== "visible" || Number(css.opacity) === 0
      || css.clip === "rect(0px, 0px, 0px, 0px)" || /inset\(50%\)/.test(css.clipPath)
      || node.matches("svg, script, style, template, noscript, [hidden]");
    let { clip, clipper, box, boxer } = parent;
    if (!skip) {
      const free = { ...clip };
      if (scrolls(css.overflowX)) { free.left = -Infinity; free.right = Infinity; }
      if (scrolls(css.overflowY)) { free.top = -Infinity; free.bottom = Infinity; }
      const cut = {
        left: cuts(css.overflowX) ? Math.max(free.left, rect.left) : free.left,
        right: cuts(css.overflowX) ? Math.min(free.right, rect.right) : free.right,
        top: cuts(css.overflowY) ? Math.max(free.top, rect.top) : free.top,
        bottom: cuts(css.overflowY) ? Math.min(free.bottom, rect.bottom) : free.bottom,
      };
      if (cuts(css.overflowX) || cuts(css.overflowY)) clipper = node;
      clip = cut;
      const draws = node !== document.body && (
        ["Top", "Right", "Bottom", "Left"].some((side) => parseFloat(css.getPropertyValue(`border-${side.toLowerCase()}-width`)) > 0
          && css.getPropertyValue(`border-${side.toLowerCase()}-style`) !== "none")
        || !/rgba\(\d+, \d+, \d+, 0\)|transparent/.test(css.backgroundColor)
        || css.backgroundImage !== "none" || css.boxShadow !== "none");
      if (draws) { box = rect; boxer = node; }
      else if (css.position === "absolute" || css.position === "fixed" || scrolls(css.overflowX) || scrolls(css.overflowY)) {
        box = null; boxer = null;
      }
    }
    const here = { skip, clip, clipper, box, boxer };
    places.set(node, here);
    return here;
  }

  /** @param {Element} node @param {string} words @param {string} what */
  function report(node, words, what) {
    const reason = node.closest("[data-clip-allow]")?.getAttribute("data-clip-allow")?.trim();
    const line = `${location.pathname} at ${innerWidth} px: "${words}" in ${name(node)} ${what}`;
    if (reason && reason.length >= minimumReason) exceptions.add(`${line}. Allowed: ${reason}`);
    else findings.add(`${line}.`);
  }

  const range = document.createRange();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let text = walker.nextNode(); text; text = walker.nextNode()) {
    const node = text.parentElement;
    const words = text.textContent?.trim().replace(/\s+/g, " ");
    if (!node || !words) continue;
    const where = place(node);
    if (where.skip) continue;
    range.selectNodeContents(text);
    const short = words.slice(0, 50);
    for (const line of range.getClientRects()) {
      if (!line.width || !line.height) continue;
      const { clip, box } = where;
      const cut = Math.max(clip.left - line.left, line.right - clip.right, clip.top - line.top, line.bottom - clip.bottom);
      if (cut > slack) {
        report(node, short, `is cut off by ${Math.round(cut)} px at the edge of ${name(where.clipper)}`);
        break;
      }
      if (box) {
        const out = Math.max(box.left - line.left, line.right - box.right, box.top - line.top, line.bottom - box.bottom);
        if (out > slack) {
          report(node, short, `runs ${Math.round(out)} px out of the box ${name(where.boxer)} draws`);
          break;
        }
      }
    }
  }
  return { findings: [...findings], exceptions: [...exceptions] };
}
