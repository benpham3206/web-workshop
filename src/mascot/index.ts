import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { createDew } from "./dew";
import "./mascot.css";

const INTERACTIVE = "a[href], button, input, textarea, select, label, summary, form, [contenteditable], [tabindex]:not([tabindex='-1']), [role='button'], [role='link']";
const EDITABLE = "input, textarea, select, [contenteditable], [role='textbox']";
const KONAMI = ["ArrowUp", "ArrowUp", "ArrowDown", "ArrowDown", "ArrowLeft", "ArrowRight", "ArrowLeft", "ArrowRight", "KeyB", "KeyA"];
const matches = (target: EventTarget | null, selector: string) => target instanceof Element && Boolean(target.closest(selector));

let speak: ((line: string, ms: number) => void) | undefined;

export function say(line: string, ms = 2600) {
  speak?.(line, ms);
}

function boot(root: HTMLElement) {
  const canvas = root.querySelector("canvas")!;
  const caption = root.querySelector<HTMLElement>("[data-dew-caption]")!;
  const sleep = root.querySelector<HTMLElement>("[data-dew-sleep]")!;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const scheme = matchMedia("(prefers-color-scheme: dark)");
  const context = canvas.getContext("webgl2", { alpha: true, antialias: true });
  if (!context) {
    // Nothing can draw Dew here, so the menu leaves its switch out.
    root.dataset.unavailable = "true";
    document.dispatchEvent(new CustomEvent("dew:unavailable"));
    return;
  }
  root.hidden = false;

  const renderer = new THREE.WebGLRenderer({ canvas, context, alpha: true, antialias: true });
  renderer.transmissionResolutionScale = 0.5;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.setClearColor(0, 0);
  const scene = new THREE.Scene();
  const distance = 12;
  const unit = 0.014;
  const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 100);
  camera.position.z = distance;

  let environment: THREE.WebGLRenderTarget | undefined;
  function lightRoom() {
    environment?.dispose();
    const room = new RoomEnvironment();
    const pmrem = new THREE.PMREMGenerator(renderer);
    environment = pmrem.fromScene(room, 0.04);
    scene.environment = environment.texture;
    pmrem.dispose();
    room.dispose();
  }
  lightRoom();
  const key = new THREE.DirectionalLight(0xffffff, 2.2);
  key.position.set(-3, 5, 7);
  scene.add(key);

  const accent = new THREE.Color();
  const stage = {
    scene,
    width: innerWidth,
    height: innerHeight,
    worldPerPx: (z: number) => unit * (distance - z) / distance,
    screenToWorld(x: number, y: number, z: number, out: THREE.Vector3) {
      const scale = this.worldPerPx(z);
      return out.set((x - this.width / 2) * scale, (this.height / 2 - y) * scale, z);
    },
  };

  let elapsed = 0;
  let visibleSince = document.hidden ? null : performance.now();
  const clock = () => elapsed + (visibleSince === null ? 0 : (performance.now() - visibleSince) / 1000);
  let captionUntil = Infinity;
  function writeCaption(line: string, ms: number) {
    caption.textContent = line;
    captionUntil = clock() + ms / 1000;
  }
  const dew = createDew(stage, { reduced: reduced.matches, say: writeCaption });
  speak = (line, ms) => {
    dew.say(line, ms);
    requestFrame();
  };

  let lastFrame: number | undefined;
  let frame = 0;
  let timer = 0;
  let lost = false;
  // The visitor can turn Dew off in the menu. Off means no drawing, no input, and no captions.
  let shown = root.dataset.shown !== "false";
  const pageCaptions: { key: string; line: string; at: number }[] = [];
  const seen = new Set<string>();

  function requestFrame() {
    clearTimeout(timer);
    if (!frame && visibleSince !== null && !lost && shown) frame = requestAnimationFrame(draw);
  }

  function draw(stamp: number) {
    frame = 0;
    const now = clock();
    const dt = lastFrame === undefined ? 1 / 60 : Math.min(0.08, (stamp - lastFrame) / 1000);
    lastFrame = stamp;
    const steps = Math.max(1, Math.ceil(dt * 60));
    let moving = false;
    for (let step = 0; step < steps; step++) moving = dew.step(now, dt / steps);

    if (captionUntil <= now) {
      captionUntil = Infinity;
      caption.textContent = "";
    }
    const nextCaption = pageCaptions[0];
    if (nextCaption && nextCaption.at <= now && dew.formed && captionUntil === Infinity) {
      dew.say(nextCaption.line, 2600);
      seen.add(nextCaption.key);
      pageCaptions.shift();
    }

    if (dew.state === "sleep" && root.dataset.state !== "sleep" && !reduced.matches) sleep.textContent = "z z z";
    if (sleep.textContent && (dew.state !== "sleep" || reduced.matches)) sleep.textContent = "";
    root.dataset.state = dew.state;
    root.dataset.frost = dew.frost.toFixed(3);
    root.dataset.mood = dew.mood;
    root.dataset.party = String(dew.party);
    root.dataset.ready = String(dew.formed);
    root.style.setProperty("--dew-x", `${dew.center.x}px`);
    root.style.setProperty("--dew-y", `${dew.center.y}px`);
    root.style.setProperty("--dew-radius", `${dew.radius}px`);
    caption.hidden = !dew.formed || captionUntil === Infinity || dew.center.y < dew.radius + 50;
    dew.draw(dt, accent);
    renderer.render(scene, camera);
    if (moving) requestFrame();
    else {
      lastFrame = undefined;
      const next = Math.min(dew.nextEvent, captionUntil, captionUntil === Infinity ? nextCaption?.at ?? Infinity : Infinity);
      if (Number.isFinite(next)) timer = window.setTimeout(requestFrame, Math.max(1, (next - now) * 1000));
    }
  }

  function resize() {
    stage.width = innerWidth;
    stage.height = innerHeight;
    renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
    renderer.setSize(stage.width, stage.height, false);
    camera.aspect = stage.width / stage.height;
    camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(stage.height * unit / (2 * distance)));
    camera.updateProjectionMatrix();
    dew.setHome();
    theme();
  }
  function theme() {
    accent.setStyle(getComputedStyle(root).color);
    requestFrame();
  }

  function pause() {
    cancelAnimationFrame(frame);
    clearTimeout(timer);
    frame = timer = 0;
    lastFrame = undefined;
  }

  let active: { kind: "mouse" | "touch"; id: number; waking: boolean } | undefined;
  let click: { at: number; x: number; y: number; kind: "mouse" | "touch" } | undefined;
  function begin(kind: "mouse" | "touch", id: number, x: number, y: number, at: number, target: EventTarget | null) {
    if (!shown || active || matches(target, INTERACTIVE) || !dew.hit(x, y)) return false;
    dew.setTime(clock());
    active = { kind, id, waking: dew.start(x, y, at) };
    requestFrame();
    return true;
  }

  function move(x: number, y: number, at: number, target: EventTarget | null) {
    if (!shown) return;
    dew.setTime(clock());
    if (dew.state !== "sleep") dew.wake();
    dew.move(x, y, at, !matches(target, INTERACTIVE) && dew.hit(x, y));
    requestFrame();
  }

  function end(x: number, y: number, at: number) {
    if (!active) return;
    dew.setTime(clock());
    const { kind, waking } = active;
    const double = click && kind === click.kind && at - click.at < 360 && Math.hypot(x - click.x, y - click.y) < 26;
    const tapped = dew.release(x, y, at, waking ? "none" : double ? "toggle" : "boop");
    click = tapped && !waking && !double ? { at, x, y, kind } : undefined;
    active = undefined;
    requestFrame();
  }

  function cancel() {
    if (!active) return;
    active = click = undefined;
    dew.cancel();
    requestFrame();
  }

  addEventListener("pointerdown", (event) => {
    if (event.pointerType === "touch" || event.button !== 0) return;
    if (begin("mouse", event.pointerId, event.clientX, event.clientY, event.timeStamp, event.target)) event.preventDefault();
  });
  addEventListener("pointermove", (event) => {
    if (event.pointerType === "touch" || (active && (active.kind !== "mouse" || active.id !== event.pointerId))) return;
    move(event.clientX, event.clientY, event.timeStamp, event.target);
  }, { passive: true });
  addEventListener("pointerup", (event) => {
    if (active?.kind === "mouse" && event.pointerId === active.id) end(event.clientX, event.clientY, event.timeStamp);
  });
  addEventListener("pointercancel", (event) => {
    if (active?.kind === "mouse" && event.pointerId === active.id) cancel();
  });

  // The canvas never takes pointer input. Cancel only a touch that starts on Dew.
  addEventListener("touchstart", (event) => {
    const touch = event.changedTouches[0];
    if (event.touches.length === 1 && event.cancelable && begin("touch", touch.identifier, touch.clientX, touch.clientY, event.timeStamp, touch.target)) event.preventDefault();
  }, { passive: false, capture: true });
  const activeTouch = (event: TouchEvent) => active?.kind === "touch" &&
    Array.from(event.changedTouches).find((touch) => touch.identifier === active?.id);
  addEventListener("touchmove", (event) => {
    const touch = activeTouch(event);
    if (!touch) return;
    if (event.cancelable) event.preventDefault();
    move(touch.clientX, touch.clientY, event.timeStamp, touch.target);
  }, { passive: false, capture: true });
  addEventListener("touchend", (event) => {
    const touch = activeTouch(event);
    if (touch) end(touch.clientX, touch.clientY, event.timeStamp);
  });
  addEventListener("touchcancel", (event) => { if (activeTouch(event)) cancel(); });
  addEventListener("blur", cancel);

  let typed = "";
  let lastKey = -Infinity;
  let combo = 0;
  const forget = () => {
    typed = "";
    combo = 0;
  };
  // Dew hears a key only while nothing on the page has focus. A focused field can sit inside a
  // component's shadow root, where the page sees the component and not the field, so any focused
  // element ends the listening, and what was typed so far is dropped when focus moves.
  const pageHasFocus = () => !document.activeElement || document.activeElement === document.body || document.activeElement === document.documentElement;
  addEventListener("focusin", forget);
  addEventListener("keydown", (event) => {
    if (!shown || event.defaultPrevented || event.isComposing || event.repeat ||
        event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || !pageHasFocus() || matches(event.target, EDITABLE)) {
      forget();
      return;
    }
    if (event.timeStamp - lastKey > 1600) {
      typed = "";
      combo = 0;
    }
    lastKey = event.timeStamp;
    combo = event.code === KONAMI[combo] ? combo + 1 : Number(event.code === KONAMI[0]);
    dew.setTime(clock());
    if (combo === KONAMI.length) {
      combo = 0;
      typed = "";
      dew.toggleParty();
    } else if (event.key.length === 1) {
      dew.wake();
      dew.nudge(0.12);
      typed = (typed + event.key.toLowerCase()).slice(-12);
      if (/(^|\W)(hi|hey|hello|yo)$/.test(typed)) dew.greet();
      else if (typed.endsWith("dew")) dew.name();
      else if (/(^|\W)summon$/.test(typed)) dew.summon();
      else if (/(^|\W)party$/.test(typed)) dew.toggleParty();
      else {
        requestFrame();
        return;
      }
      typed = "";
    }
    requestFrame();
  });

  const keys = new WeakMap<Element, string>();
  const observer = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      const key = keys.get(entry.target);
      const line = entry.target.getAttribute("data-dew-says")?.trim();
      if (!entry.isIntersecting || entry.intersectionRatio < 0.45 || !key || !line || seen.has(key)) continue;
      observer.unobserve(entry.target);
      pageCaptions.push({ key, line, at: clock() + 0.5 });
      requestFrame();
    }
  }, { threshold: 0.45 });
  function pageChanged() {
    observer.disconnect();
    document.querySelectorAll("[data-dew-says]").forEach((section, index) => {
      const key = `${location.pathname}:${section.id || index}`;
      if (seen.has(key)) return;
      keys.set(section, key);
      observer.observe(section);
    });
    theme();
  }

  document.addEventListener("dew:shown", (event) => {
    shown = (event as CustomEvent<boolean>).detail;
    if (shown) requestFrame();
    else {
      cancel();
      pause();
    }
  });
  document.addEventListener("astro:before-swap", () => {
    cancel();
    observer.disconnect();
    pageCaptions.length = 0;
  });
  document.addEventListener("astro:page-load", pageChanged);
  document.addEventListener("visibilitychange", () => {
    root.toggleAttribute("data-paused", document.hidden);
    if (document.hidden) {
      elapsed = clock();
      visibleSince = null;
      cancel();
      pause();
    } else {
      visibleSince = performance.now();
      requestFrame();
    }
  });
  canvas.addEventListener("webglcontextlost", (event) => {
    event.preventDefault();
    lost = true;
    pause();
  });
  canvas.addEventListener("webglcontextrestored", () => {
    lost = false;
    lightRoom();
    requestFrame();
  });

  addEventListener("resize", resize);
  sleep.addEventListener("animationend", () => { sleep.textContent = ""; });
  reduced.addEventListener("change", () => {
    dew.setReduced(reduced.matches);
    if (reduced.matches) cancel();
    requestFrame();
  });
  scheme.addEventListener("change", theme);
  resize();
  pageChanged();
}

const root = document.querySelector<HTMLElement>("#dew");
if (root) boot(root);
