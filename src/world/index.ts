// Boots the world once per tab. The canvas and the chrome persist across page changes
// (transition:persist), so this module runs once; pages only name a view.
import * as THREE from "three";
import { createSky } from "./sky";
import { damp, Timeline } from "./time";
import { firstVisit, reducedMotion, setSoundWanted, soundWanted } from "./prefs";
import { chime, setSound, soundOn, turn } from "./sound";
import { viewFor, type View } from "./views";

declare global {
  interface Window {
    __world?: { inits: number; contextLost: number; dpr: number; view: string };
  }
}

function boot() {
  if (window.__world) {
    window.__world.inits++;
    return;
  }
  const debug = { inits: 1, contextLost: 0, dpr: 1, view: "home" };
  window.__world = debug;

  const canvas = document.getElementById("world") as HTMLCanvasElement | null;
  if (!canvas) return;

  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });
  } catch {
    document.documentElement.classList.add("no-world");
    // Sound belongs to the world. Where the world cannot draw, its switch is left out of the menu,
    // on this page and on each one after it.
    const hideToggle = () => document.getElementById("sound-toggle")?.setAttribute("hidden", "");
    document.addEventListener("astro:page-load", hideToggle);
    hideToggle();
    return;
  }
  document.documentElement.classList.add("has-world");
  canvas.addEventListener("webglcontextlost", (e) => {
    e.preventDefault();
    debug.contextLost++;
  });

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(58, 1, 0.1, 400);
  const sky = createSky(scene);
  const u = sky.uniforms;
  const timeline = new Timeline();
  let motion = !reducedMotion();
  matchMedia("(prefers-reduced-motion: reduce)").addEventListener("change", (e) => (motion = !e.matches));

  // ---- Size and pixel ratio, lowered while frames run long --------------------
  let maxDpr = Math.min(devicePixelRatio, 2);
  let dpr = maxDpr;
  const resize = () => {
    renderer.setPixelRatio(dpr);
    renderer.setSize(innerWidth, innerHeight, false);
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    u.pixelRatio.value = dpr;
    debug.dpr = dpr;
  };
  addEventListener("resize", () => {
    maxDpr = Math.min(devicePixelRatio, 2);
    dpr = Math.min(dpr, maxDpr);
    resize();
  });
  resize();
  let slowFor = 0;

  // ---- Lantern: the pointer as a warm light on the dome ------------------------
  const pointer = new THREE.Vector2(0, -0.1);
  const lanternTarget = new THREE.Vector3();
  let pointerSeen = false;
  addEventListener("pointermove", (e) => {
    pointer.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
    pointerSeen = true;
  }, { passive: true });

  // ---- Views -------------------------------------------------------------------
  const cur = { yaw: 0, pitch: 0.32, fov: 58, lines: 0.25, lantern: 1, dawn: 0 };
  let target: View = viewFor("home");
  const aimFor = (v: View) => ({ yaw: v.yaw, pitch: v.pitch });

  let firstLoad = true;
  const setView = () => {
    const name = document.body.dataset.view ?? "home";
    target = viewFor(name);
    debug.view = name;
    // Each page draws the header again, so the live region is found again each time.
    const live = document.getElementById("world-live");
    if (live) live.textContent = target.label;
    const instant = firstLoad || !motion;
    if (instant) {
      const a = aimFor(target);
      Object.assign(cur, { yaw: a.yaw, pitch: a.pitch, fov: target.fov, lines: target.lines, lantern: target.lantern, dawn: target.dawn });
      if (firstLoad && name === "home" && motion && firstVisit()) {
        u.intro.value = 0;
        timeline.play("intro", 2.6, 0.2);
      } else {
        timeline.finish("intro");
      }
    } else {
      turn(1.6);
    }
    firstLoad = false;
  };
  document.addEventListener("astro:page-load", setView);
  if (document.readyState !== "loading") setView();

  // ---- Chrome: the sound toggle ---------------------------------------------------
  // The switch sits in the menu, which each page draws again. Listen on the document and
  // paint after every page change, so the switch works on the tenth page as on the first.
  // A visitor who left sound on gets it back at their first gesture, because a browser starts
  // audio only after one. Until then the switch already says on, and using the switch ends the wait,
  // so a later press elsewhere can never turn sound on against the visitor's last word.
  let resume: AbortController | undefined;
  const stopWaiting = () => {
    resume?.abort();
    resume = undefined;
  };
  const paintToggle = () => {
    document.getElementById("sound-toggle")?.setAttribute("aria-checked", String(soundOn() || resume !== undefined));
  };
  const onToggle = (target: EventTarget | null) => target instanceof Element && target.closest("#sound-toggle") !== null;
  document.addEventListener("click", (event) => {
    if (!onToggle(event.target)) return;
    const next = !(soundOn() || resume !== undefined);
    stopWaiting();
    setSound(next);
    setSoundWanted(next);
    paintToggle();
    chime(2, 0.1);
  });
  document.addEventListener("astro:page-load", paintToggle);
  if (soundWanted()) {
    resume = new AbortController();
    const start = (event: Event) => {
      // A gesture on the switch itself is the visitor's answer, and the click that follows takes it.
      if (onToggle(event.target)) return;
      // Escape is the one key a browser does not count as a gesture, so audio could not start on it.
      if (event instanceof KeyboardEvent && event.key === "Escape") return;
      stopWaiting();
      setSound(true);
      paintToggle();
    };
    addEventListener("pointerdown", start, { signal: resume.signal });
    addEventListener("keydown", start, { signal: resume.signal });
  }
  paintToggle();

  // ---- One loop ---------------------------------------------------------------
  let last = performance.now();
  renderer.setAnimationLoop((now) => {
    const dt = Math.min((now - last) / 1000, 0.1);
    last = now;
    timeline.tick(dt);
    if (timeline.progress("intro") > 0 || u.intro.value < 1) u.intro.value = Math.max(u.intro.value, timeline.progress("intro"));

    const aim = aimFor(target);
    const k = motion ? 2.6 : 60;
    const sway = motion && pointerSeen ? 0.035 : 0;
    cur.yaw = damp(cur.yaw, aim.yaw + pointer.x * sway, k, dt);
    cur.pitch = damp(cur.pitch, aim.pitch + pointer.y * sway * 0.6, k, dt);
    cur.fov = damp(cur.fov, target.fov, k, dt);
    cur.lines = damp(cur.lines, target.lines, motion ? 1.6 : 60, dt);
    cur.lantern = damp(cur.lantern, pointerSeen ? target.lantern : 0, 4, dt);
    cur.dawn = damp(cur.dawn, target.dawn, motion ? 1.2 : 60, dt);

    camera.fov = cur.fov;
    camera.updateProjectionMatrix();
    camera.lookAt(Math.sin(cur.yaw) * Math.cos(cur.pitch), Math.sin(cur.pitch), -Math.cos(cur.yaw) * Math.cos(cur.pitch));
    camera.updateMatrixWorld();

    lanternTarget.set(pointer.x, pointer.y, 0.5).unproject(camera).normalize();
    u.lantern.value.lerp(lanternTarget, 1 - Math.exp(-14 * dt)).normalize();
    u.lanternK.value = cur.lantern;
    u.reveal.value = cur.lines * 1.04;
    u.dawn.value = cur.dawn;
    u.zoom.value = 58 / cur.fov;

    sky.update(dt, motion);

    renderer.render(scene, camera);

    // Lower resolution if frames run long for two seconds; never below 1.
    if (dt > 0.021) slowFor += dt; else slowFor = Math.max(0, slowFor - dt);
    if (slowFor > 2 && dpr > 1) {
      dpr = Math.max(1, dpr - 0.25);
      slowFor = 0;
      resize();
    }
  });
}

boot();
