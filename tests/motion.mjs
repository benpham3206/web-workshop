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
    const where = `${node.localName}${node.id ? `#${node.id}` : ""}${label ? ` "${label}"` : ""}`;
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
        if (move >= floor && !followsPointer(node, previousRect, currentRect)) report(node, "moved or changed size by", move);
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
        if (older.size && (!before || before.opacity <= clear || !before.rect.width || !before.rect.height)
            && Math.max(middle.rect.width, middle.rect.height) >= floor && !answersInput(node, previousAt)) {
          report(node, "appeared across", Math.max(middle.rect.width, middle.rect.height));
        } else if (before?.onScreen && before.opacity > clear && after.onScreen && after.opacity > clear
            && movement(middle, after) < floor && !answersInput(node, previousAt) && !followsPointer(node, before.rect, middle.rect)) {
          const shift = movement(before, middle);
          if (shift >= floor) report(node, "moved or changed size by", shift);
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
    for (let count = 0; count < 3; count += 1) await new Promise(requestAnimationFrame);
    collect(observer?.takeRecords() ?? []);
    inspectLayout();
    running = false;
    observer?.disconnect();
    return { frames, findings: [...findings], exceptions: [...exceptions] };
  };
  requestAnimationFrame(tick);
}
