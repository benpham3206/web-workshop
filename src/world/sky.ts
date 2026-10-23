// The sky: a backdrop dome (gradient, hill ridge, galaxy band, lantern haze), the stars,
// the Kite's lines, and the occasional shooting star. Everything is drawn by shaders on a
// handful of meshes, so the whole world costs four draw calls.
import * as THREE from "three";
import { KITE, KITE_SECRET, KITE_STARS } from "./views";

const INK = new THREE.Color("#0b0d17");
const DEEP = new THREE.Color("#141a2e");
const HAZE = new THREE.Color("#2a3350");
const STARLIGHT = new THREE.Color("#cfd8ff");
const EMBER = new THREE.Color("#ffb35c");
const GROUND = new THREE.Color("#06070d");

// The hill's silhouette, shared by the backdrop and the stars so stars set behind it.
const RIDGE = /* glsl */ `
float ridge(float az) {
  return 0.035 + 0.022 * sin(az * 3.0 + 1.3) + 0.013 * sin(az * 7.0 + 0.4) + 0.006 * sin(az * 17.0 + 2.1);
}`;

const NOISE = /* glsl */ `
float hash3(vec3 p) { return fract(sin(dot(p, vec3(17.1, 113.7, 271.9))) * 43758.5453); }
float vnoise(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash3(i), hash3(i + vec3(1,0,0)), f.x), mix(hash3(i + vec3(0,1,0)), hash3(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash3(i + vec3(0,0,1)), hash3(i + vec3(1,0,1)), f.x), mix(hash3(i + vec3(0,1,1)), hash3(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float fbm(vec3 p) { return 0.55 * vnoise(p) + 0.3 * vnoise(p * 2.1) + 0.15 * vnoise(p * 4.3); }`;

export interface SkyUniforms {
  time: { value: number };
  intro: { value: number };
  lantern: { value: THREE.Vector3 };
  lanternK: { value: number };
  dawn: { value: number };
  reveal: { value: number };
  zoom: { value: number };
  pixelRatio: { value: number };
  skyRot: { value: THREE.Matrix3 };
}

export function createSky(scene: THREE.Scene) {
  const u: SkyUniforms = {
    time: { value: 0 },
    intro: { value: 1 },
    lantern: { value: new THREE.Vector3(0, 0.3, -1).normalize() },
    lanternK: { value: 1 },
    dawn: { value: 0 },
    reveal: { value: 0 },
    zoom: { value: 1 },
    pixelRatio: { value: 1 },
    skyRot: { value: new THREE.Matrix3() },
  };

  // The celestial sphere turns; the backdrop and hill stay put.
  const celestial = new THREE.Group();
  celestial.rotation.order = "ZXY";
  celestial.rotation.z = 0.42;
  scene.add(celestial);

  // ---- Backdrop dome ------------------------------------------------------------
  const backdrop = new THREE.Mesh(
    new THREE.SphereGeometry(100, 64, 32),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uInk: { value: INK }, uDeep: { value: DEEP }, uHaze: { value: HAZE },
        uStar: { value: STARLIGHT }, uEmber: { value: EMBER }, uGround: { value: GROUND },
        uIntro: u.intro, uLantern: u.lantern, uLanternK: u.lanternK, uDawn: u.dawn, uSkyRot: u.skyRot,
      },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uInk, uDeep, uHaze, uStar, uEmber, uGround, uLantern;
        uniform float uIntro, uLanternK, uDawn;
        uniform mat3 uSkyRot;
        varying vec3 vDir;
        ${RIDGE}
        ${NOISE}
        void main() {
          vec3 d = normalize(vDir);
          float alt = d.y;
          float az = atan(d.z, d.x);
          float h = 1.0 - clamp(alt, 0.0, 1.0);

          vec3 col = mix(uInk, uDeep, smoothstep(0.0, 0.7, pow(h, 2.0)));
          col = mix(col, uHaze, pow(h, 7.0) * 0.85);
          col += uHaze * exp(-max(alt, 0.0) * 14.0) * 0.35;

          // Galaxy band: a soft, mottled river along a great circle of the turning sky.
          vec3 s = uSkyRot * d;
          float band = exp(-pow(s.z / 0.24, 2.0));
          float core = exp(-pow(s.z / 0.08, 2.0));
          float mottle = fbm(s * 3.2 + 4.0);
          float dust = smoothstep(0.45, 0.75, fbm(s * 6.0 + 11.0)) * core;
          float glow = band * (0.03 + 0.11 * mottle * mottle) + core * 0.035;
          col += mix(uStar, vec3(1.0, 0.93, 0.85), 0.25) * glow * (1.0 - 0.7 * dust) * smoothstep(-0.02, 0.3, alt);

          // Dawn: warmth gathering at one part of the horizon.
          vec3 east = normalize(vec3(-0.89, 0.0, -0.45));
          float toward = pow(max(dot(normalize(vec3(d.x, 0.0, d.z)), east), 0.0), 3.0);
          col += uEmber * uDawn * toward * exp(-max(alt, 0.0) * 7.0) * 0.32;

          // Lantern haze: the visitor's warm light in the air.
          float l = max(dot(d, uLantern), 0.0);
          vec3 warm = mix(uEmber, vec3(1.0, 0.92, 0.8), 0.45);
          col += warm * uLanternK * (pow(l, 220.0) * 0.05 + pow(l, 40.0) * 0.005);

          // The hill, rim-lit by the horizon glow.
          float r = ridge(az);
          if (alt < r) {
            float rim = smoothstep(r - 0.05, r, alt);
            col = mix(uGround, uHaze * 0.32, rim * 0.6) + uEmber * uLanternK * pow(l, 14.0) * 0.03;
          }

          col *= mix(0.35, 1.0, uIntro);
          // Dither so the gradient never bands.
          col += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;
          gl_FragColor = vec4(col, 1.0);
        }`,
    }),
  );
  backdrop.renderOrder = -1;
  scene.add(backdrop);

  // ---- Stars --------------------------------------------------------------------
  const COUNT = 9000;
  const pos = new Float32Array(COUNT * 3);
  const size = new Float32Array(COUNT);
  const temp = new Float32Array(COUNT);
  const phase = new Float32Array(COUNT);
  const v = new THREE.Vector3();
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < COUNT; i++) {
    // Two in five stars crowd the galaxy band (the celestial equator here).
    if (i % 5 < 2) {
      const a = rand() * Math.PI * 2;
      const spread = (rand() + rand() + rand() - 1.5) * 0.22;
      v.set(Math.cos(a), Math.sin(a), spread).normalize();
    } else {
      v.set(rand() * 2 - 1, rand() * 2 - 1, rand() * 2 - 1);
      if (v.lengthSq() > 1 || v.lengthSq() < 0.01) { i--; continue; }
      v.normalize();
    }
    v.toArray(pos, i * 3);
    pos[i * 3] *= 90; pos[i * 3 + 1] *= 90; pos[i * 3 + 2] *= 90;
    size[i] = 1.25 + Math.pow(rand(), 8) * 7; // a few bright, many faint
    temp[i] = rand();
    phase[i] = rand();
  }
  // The Kite's stars, brightest of all. The last one hides the secret.
  const kiteStars = KITE_STARS;
  const total = COUNT + kiteStars.length;
  const all = (a: Float32Array, n: number) => { const b = new Float32Array(total * n); b.set(a); return b; };
  const P = all(pos, 3), S = all(size, 1), T = all(temp, 1), F = all(phase, 1);
  kiteStars.forEach((k, j) => {
    const i = COUNT + j;
    v.set(...k).normalize().multiplyScalar(90).toArray(P, i * 3);
    S[i] = j === 2 ? 9.5 : j < 4 ? 7 : 5;
    T[i] = 0.3;
    F[i] = j / 7;
  });

  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute("position", new THREE.BufferAttribute(P, 3));
  starGeo.setAttribute("aSize", new THREE.BufferAttribute(S, 1));
  starGeo.setAttribute("aTemp", new THREE.BufferAttribute(T, 1));
  starGeo.setAttribute("aPhase", new THREE.BufferAttribute(F, 1));
  const stars = new THREE.Points(
    starGeo,
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: u.time, uIntro: u.intro, uLantern: u.lantern, uLanternK: u.lanternK,
        uZoom: u.zoom, uPR: u.pixelRatio, uStar: { value: STARLIGHT }, uEmber: { value: EMBER },
      },
      vertexShader: /* glsl */ `
        attribute float aSize, aTemp, aPhase;
        uniform float uTime, uIntro, uLanternK, uZoom, uPR;
        uniform vec3 uLantern;
        varying float vAlpha, vWarm, vTemp;
        ${RIDGE}
        void main() {
          vec4 world = modelMatrix * vec4(position, 1.0);
          vec3 d = normalize(world.xyz);
          float alt = d.y;
          float horizon = smoothstep(0.0, 0.05, alt - ridge(atan(d.z, d.x)));
          float rise = smoothstep(alt - 0.08, alt, mix(-0.2, 1.1, uIntro));
          float extinction = mix(0.35, 1.0, smoothstep(0.0, 0.35, alt));
          float twinkle = 0.82 + 0.18 * sin(uTime * (1.3 + aPhase * 2.4) + aPhase * 40.0);
          float lantern = smoothstep(0.986, 0.9995, dot(d, uLantern)) * uLanternK;
          vWarm = lantern;
          vTemp = aTemp;
          vAlpha = horizon * rise * extinction * twinkle * (0.8 + 0.6 * lantern);
          gl_PointSize = aSize * uPR * uZoom * (1.0 + 0.9 * lantern);
          gl_Position = projectionMatrix * viewMatrix * world;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uStar, uEmber;
        varying float vAlpha, vWarm, vTemp;
        void main() {
          float r = length(gl_PointCoord - 0.5) * 2.0;
          if (r > 1.0) discard;
          float core = pow(1.0 - r, 3.0) + 0.25 * pow(1.0 - r, 1.2);
          vec3 cool = mix(uStar, vec3(1.0), vTemp * 0.6);
          vec3 col = mix(cool, uEmber * 1.2, max(vWarm, step(0.97, vTemp) * 0.55));
          gl_FragColor = vec4(col * core * vAlpha, 1.0);
        }`,
    }),
  );
  celestial.add(stars);

  // ---- The Kite's lines ---------------------------------------------------------
  const linePos: number[] = [];
  const lineT: number[] = [];
  for (let i = 0; i < KITE.length - 1; i++) {
    const a = new THREE.Vector3(...KITE[i]).normalize().multiplyScalar(88);
    const b = new THREE.Vector3(...KITE[i + 1]).normalize().multiplyScalar(88);
    linePos.push(...a.toArray(), ...b.toArray());
    lineT.push(i / (KITE.length - 1), (i + 1) / (KITE.length - 1));
  }
  const lineGeo = new THREE.BufferGeometry();
  lineGeo.setAttribute("position", new THREE.Float32BufferAttribute(linePos, 3));
  lineGeo.setAttribute("aT", new THREE.Float32BufferAttribute(lineT, 1));
  const lines = new THREE.LineSegments(
    lineGeo,
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uReveal: u.reveal, uStar: { value: STARLIGHT }, uIntro: u.intro },
      vertexShader: /* glsl */ `
        attribute float aT; varying float vT;
        void main() { vT = aT; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform float uReveal, uIntro; uniform vec3 uStar; varying float vT;
        void main() {
          float shown = 1.0 - smoothstep(uReveal - 0.04, uReveal, vT);
          gl_FragColor = vec4(uStar * 0.45 * shown * uIntro, 1.0);
        }`,
    }),
  );
  celestial.add(lines);

  // ---- Shooting star ------------------------------------------------------------
  const meteorU = { head: { value: 2 }, from: { value: new THREE.Vector3() }, to: { value: new THREE.Vector3() } };
  const meteorGeo = new THREE.BufferGeometry();
  meteorGeo.setAttribute("position", new THREE.Float32BufferAttribute([0, 0, 0, 0, 0, 0], 3));
  meteorGeo.setAttribute("aEnd", new THREE.Float32BufferAttribute([0, 1], 1));
  const meteor = new THREE.Line(
    meteorGeo,
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uHead: meteorU.head, uFrom: meteorU.from, uTo: meteorU.to, uStar: { value: STARLIGHT } },
      vertexShader: /* glsl */ `
        attribute float aEnd; uniform float uHead; uniform vec3 uFrom, uTo; varying float vA;
        void main() {
          float t = clamp(uHead - (1.0 - aEnd) * 0.22, 0.0, 1.0);
          vec3 p = normalize(mix(uFrom, uTo, t)) * 85.0;
          vA = aEnd * sin(clamp(uHead, 0.0, 1.0) * 3.14159);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uStar; varying float vA;
        void main() { gl_FragColor = vec4(uStar * vA * 0.9, 1.0); }`,
    }),
  );
  meteor.frustumCulled = false;
  scene.add(meteor);
  let nextMeteor = 9 + Math.random() * 14;

  /** Advance the sky. `motion` is false under reduced motion: no turning, no meteors. */
  function update(dt: number, motion: boolean) {
    u.time.value += dt;
    if (motion) celestial.rotation.y += dt * 0.006;
    celestial.updateMatrixWorld();
    u.skyRot.value.setFromMatrix4(celestial.matrixWorld).invert();

    if (motion) {
      nextMeteor -= dt;
      if (nextMeteor <= 0) {
        const a = Math.random() * Math.PI * 2;
        meteorU.from.value.set(Math.cos(a), 0.55 + Math.random() * 0.3, Math.sin(a)).normalize();
        meteorU.to.value.set(Math.cos(a + 0.35), 0.3 + Math.random() * 0.15, Math.sin(a + 0.35)).normalize();
        meteorU.head.value = 0;
        nextMeteor = 18 + Math.random() * 30;
      }
      meteorU.head.value += dt * 1.6;
    }
  }

  // World-space directions as the sky turns: the Kite's center (for aiming the dome)
  // and its last star (the secret).
  const turning = new THREE.Matrix4();
  const kiteLocal = KITE.slice(0, 4).reduce((s, k) => s.add(new THREE.Vector3(...k).normalize()), new THREE.Vector3()).normalize();
  const secretLocal = new THREE.Vector3(...KITE_SECRET).normalize();
  const kiteDir = (out: THREE.Vector3) => out.copy(kiteLocal).applyMatrix4(turning.extractRotation(celestial.matrixWorld));
  const secretDir = (out: THREE.Vector3) => out.copy(secretLocal).applyMatrix4(turning.extractRotation(celestial.matrixWorld));

  return { uniforms: u, update, kiteDir, secretDir };
}
