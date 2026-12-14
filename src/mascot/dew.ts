import * as THREE from "three";
import { GLSL_FRAG, GLSL_NOISE, GLSL_VERT, MAX_IMPULSES } from "./glass";
import { lines } from "./lines";

const DROPS = 18;
const SPARKS = 120;
const GLASS = new THREE.Color("#D8F3FF");
const EYE = new THREE.Color("#0B1026");
const BLUSH = new THREE.Color("#FF7AA8");
const WHITE = new THREE.Color("#FFFFFF");
const SPARK_COLORS = [WHITE, ...["#9FF3FF", "#FFD36B", "#FF9AB8", "#B9A8FF", "#8FF5C4"].map((hex) => new THREE.Color(hex))];

type State = "gather" | "idle" | "glide" | "drag" | "fall" | "sleep";
type Mood = "idle" | "happy" | "love" | "dizzy" | "cold";
interface Stage {
  scene: THREE.Scene;
  width: number;
  height: number;
  worldPerPx: (z: number) => number;
  screenToWorld: (x: number, y: number, z: number, out: THREE.Vector3) => THREE.Vector3;
}
interface Options {
  reduced: boolean;
  say: (line: string, ms: number) => void;
}

const approach = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);
const clamp = THREE.MathUtils.clamp;
const up = new THREE.Vector3(0, 1, 0.3).normalize();

export function createDew(stage: Stage, { reduced, say }: Options) {
  const { scene } = stage;
  const U = {
    uTime: { value: 0 },
    uLiquid: { value: 1 },
    uFrost: { value: 0 },
    uFrostDir: { value: up.clone() },
    uRim: { value: EYE },
    uImp: { value: Array.from({ length: MAX_IMPULSES }, () => new THREE.Vector4(0, 0, 1, 99)) },
    uImpAmp: { value: new Array<number>(MAX_IMPULSES).fill(0) },
  };

  const orbMat = new THREE.MeshPhysicalMaterial({
    color: WHITE, roughness: 0.04, metalness: 0, transmission: 1, thickness: 0.6,
    ior: 1.4, dispersion: 3, clearcoat: 1, clearcoatRoughness: 0.04,
    iridescence: 0.35, iridescenceIOR: 1.25, iridescenceThicknessRange: [180, 620],
    attenuationColor: GLASS.clone(), attenuationDistance: 3, envMapIntensity: 0.65, specularIntensity: 0.8,
    premultipliedAlpha: true,
  });
  orbMat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, U);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\n${GLSL_NOISE}\n${GLSL_VERT}`)
      .replace("#include <beginnormal_vertex>", "vec3 dPos; vec3 objectNormal = dewSurface(normalize(position), dPos); vObjN = normalize(position);")
      .replace("#include <begin_vertex>", "vec3 transformed = dPos;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${GLSL_NOISE}\n${GLSL_FRAG}`)
      .replace("#include <roughnessmap_fragment>",
        `float frostMask = dewFrostMask(vObjN);
         float crystal = vnoise(vObjN * 26.0) * 0.6 + vnoise(vObjN * 61.0) * 0.4;
         float roughnessFactor = mix(roughness, 0.2 + 0.24 * crystal, frostMask);`)
      .replace("#include <normal_fragment_maps>",
        `#include <normal_fragment_maps>
         vec3 fj = vec3(vnoise(vObjN * 48.0), vnoise(vObjN * 48.0 + 7.1), vnoise(vObjN * 48.0 + 13.7)) - 0.5;
         normal = normalize(normal + frostMask * 0.22 * fj);`)
      .replace("#include <transmission_fragment>",
        THREE.ShaderChunk.transmission_fragment.replace(
          "material.transmission = transmission;",
          "material.transmission = transmission * (1.0 - 0.07 * frostMask);",
        ));
    shader.fragmentShader = shader.fragmentShader.replace("#include <opaque_fragment>",
      `#include <opaque_fragment>
       float rim = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 2.2);
       gl_FragColor.rgb = mix(gl_FragColor.rgb, uRim, 0.2 * rim + 0.035);
       gl_FragColor.a *= mix(0.52, 1.0, max(rim, frostMask * 0.85));`);
  };

  const outer = new THREE.Group();
  outer.matrixAutoUpdate = false;
  scene.add(outer);
  outer.add(new THREE.Mesh(new THREE.SphereGeometry(1, 72, 56), orbMat));

  const face = new THREE.Group();
  outer.add(face);
  const overlay = { transparent: true, depthTest: false, depthWrite: false };
  const eyeMat = new THREE.MeshBasicMaterial({ color: EYE, opacity: 0.94, ...overlay });
  const glintMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2, 2, 2), ...overlay });
  const eyeGeo = new THREE.CapsuleGeometry(0.088, 0.17, 8, 20);
  const happyGeo = new THREE.TorusGeometry(0.11, 0.042, 10, 28, Math.PI);
  const glintGeo = new THREE.CircleGeometry(0.032, 16);
  const eyes = [-1, 1].map((side) => {
    const group = new THREE.Group();
    group.position.set(side * 0.24, 0.08, 0.6);
    const open = new THREE.Mesh(eyeGeo, eyeMat);
    const happy = new THREE.Mesh(happyGeo, eyeMat);
    const glint = new THREE.Mesh(glintGeo, glintMat);
    glint.position.set(0.03, 0.07, 0.02);
    open.add(glint);
    open.renderOrder = happy.renderOrder = 12;
    glint.renderOrder = 13;
    group.add(open, happy);
    face.add(group);
    return { group, open, happy };
  });
  const blushMat = new THREE.MeshBasicMaterial({ color: BLUSH.clone().multiplyScalar(1.3), opacity: 0.85, ...overlay });
  const blushGeo = new THREE.SphereGeometry(0.075, 20, 12);
  const cheeks = [-1, 1].map((side) => {
    const cheek = new THREE.Mesh(blushGeo, blushMat);
    cheek.position.set(side * 0.4, -0.1, 0.5);
    cheek.renderOrder = 11;
    face.add(cheek);
    return cheek;
  });
  const coreMat = new THREE.MeshBasicMaterial({
    map: radialTexture([[0, "rgba(255,255,255,1)"], [0.35, "rgba(255,255,255,.35)"], [1, "rgba(255,255,255,0)"]]),
    ...overlay,
  });
  const core = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 1.9), coreMat);
  core.position.set(0, -0.05, 0);
  core.renderOrder = 10;
  const coreLight = new THREE.PointLight(WHITE, 0.4, 4, 1.5);
  outer.add(core, coreLight);

  const dropMat = new THREE.MeshPhysicalMaterial({
    color: WHITE, roughness: 0.04, transmission: 1, thickness: 0.3, ior: 1.33, dispersion: 4,
    clearcoat: 1, iridescence: 0.5, iridescenceIOR: 1.25, envMapIntensity: 1.5,
    premultipliedAlpha: true,
  });
  const dropMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 32, 24), dropMat, DROPS);
  dropMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  dropMesh.frustumCulled = false;
  scene.add(dropMesh);
  const drops = Array.from({ length: DROPS }, () => ({ position: new THREE.Vector2(), velocity: new THREE.Vector2(), radius: 0, alive: false, pull: 0 }));

  const sparkMesh = new THREE.InstancedMesh(
    new THREE.OctahedronGeometry(1, 0),
    new THREE.MeshBasicMaterial({ color: WHITE, toneMapped: false }),
    SPARKS,
  );
  sparkMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  sparkMesh.frustumCulled = false;
  const sparks = Array.from({ length: SPARKS }, (_, i) => {
    sparkMesh.setColorAt(i, SPARK_COLORS[i % SPARK_COLORS.length].clone().multiplyScalar(2.2));
    return { position: new THREE.Vector2(), velocity: new THREE.Vector2(), life: 0, size: 1, rotation: Math.random() * 6 };
  });
  scene.add(sparkMesh);
  let sparkCursor = 0;

  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({
      map: radialTexture([[0, "rgba(0,0,0,.6)"], [0.55, "rgba(0,0,0,.2)"], [1, "rgba(0,0,0,0)"]]),
      transparent: true, depthWrite: false,
    }),
  );
  const caustic = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({
      map: coreMat.map, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
    }),
  );
  scene.add(shadow, caustic);

  let state: State = "idle";
  let stateTime = 0;
  let mood: Mood = "idle";
  let moodUntil = 0;
  let time = 0;
  let lastInput = 0;
  let boops = 0;
  let radius = 0;
  let form = 1;
  let firstGather = !reduced;
  let userFrost = false;
  let frost = 0;
  let hover = false;
  let party = false;
  let nextParty = 0;
  let partyTime = 0;
  let squash = 0;
  let squashVelocity = 0;
  let spin = 0;
  let restTime = 0;
  let blinkAge = 0.15;
  let nextBlink = 2.5;
  let impulseCursor = 0;
  let grab: { start: THREE.Vector2; offset: THREE.Vector2; last: number; moved: boolean } | undefined;

  const pos = new THREE.Vector2();
  const home = new THREE.Vector2();
  const velocity = new THREE.Vector2();
  const pointer = new THREE.Vector2();
  const pointerVelocity = new THREE.Vector2();
  const look = new THREE.Vector2();
  const lookTarget = new THREE.Vector2();
  const delta = new THREE.Vector2();
  const matrix = new THREE.Matrix4();
  const stretchMatrix = new THREE.Matrix4();
  const position3 = new THREE.Vector3();
  const vector3 = new THREE.Vector3();
  const quaternion = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const partyTint = new THREE.Color();
  const hitMatrix = new THREE.Matrix3();

  function changeState(next: State) {
    state = next;
    stateTime = 0;
  }

  function speak(key: keyof typeof lines, ms: number) {
    const choices = lines[key];
    say(choices[Math.floor(Math.random() * choices.length)], ms);
  }

  function setMood(next: Mood, duration: number) {
    mood = next;
    moodUntil = time + duration;
  }

  function setHome() {
    const { width, height } = stage;
    const narrow = width < 768;
    radius = Math.min(narrow ? 34 : clamp(width * 0.033, 38, 49), width * 0.13, height * 0.15);
    home.set(width - radius - (narrow ? 19 : 38), height - radius - (narrow ? 32 : 42));
    if (reduced || state === "sleep" || !pos.lengthSq()) pos.copy(home);
    else if (state === "idle" && pos.distanceToSquared(home) > 0.1) changeState("glide");
  }

  function directionAt(x: number, y: number) {
    const dx = (x - pos.x) / radius, dy = (pos.y - y) / radius;
    return new THREE.Vector3(dx, dy, Math.sqrt(1 - Math.min(0.98, dx * dx + dy * dy))).normalize();
  }

  function impulse(direction: THREE.Vector3, amplitude: number) {
    if (reduced) return;
    const i = impulseCursor++ % MAX_IMPULSES;
    U.uImp.value[i].set(direction.x, direction.y, direction.z, 0);
    U.uImpAmp.value[i] = amplitude * (1 - frost * 0.75);
  }

  function nudge(amp = 0.15) {
    if (form > 0.9) impulse(new THREE.Vector3(Math.random() - 0.5, 0.6, 0.6).normalize(), amp);
  }

  function wake() {
    lastInput = time;
    if (state !== "sleep") return;
    changeState(reduced || pos.equals(home) ? "idle" : "glide");
    nextBlink = time + 2;
    squashVelocity = reduced ? 0 : -8;
    setMood("happy", 1.5);
    speak("wake", 1500);
  }

  function burst(count: number) {
    if (reduced) return;
    for (let i = 0; i < count; i++) {
      const spark = sparks[sparkCursor++ % SPARKS];
      const angle = Math.random() * Math.PI * 2;
      const speed = (260 + Math.random() * 520) * (radius / 90 + 0.25);
      spark.position.set(pos.x + Math.cos(angle) * radius * 0.6, pos.y + Math.sin(angle) * radius * 0.6);
      spark.velocity.set(Math.cos(angle) * speed, Math.sin(angle) * speed - 300);
      spark.life = 0.9 + Math.random() * 0.7;
      spark.size = (2 + Math.random() * 4) * (radius / 90 + 0.3);
    }
  }

  function boop(x: number, y: number) {
    boops++;
    impulse(directionAt(x, y), 1);
    if (!reduced) {
      squashVelocity = -11;
      velocity.y = -520 * (radius / 90);
      if (state === "idle") {
        changeState("fall");
        restTime = 0.2;
      }
    }
    burst(10 + Math.min(30, boops * 2));
    setMood(boops % 5 === 0 ? "love" : "happy", 1.6);
    const line = boops === 1 ? "firstBoop" : boops === 10 ? "tenthBoop" : boops === 25 ? "twentyFifthBoop" : frost > 0.5 ? "frostyBoop" : "boop";
    speak(line, 1400);
  }

  function togglePhase(direction = up) {
    userFrost = !userFrost;
    U.uFrostDir.value.copy(direction);
    impulse(direction, 0.6);
    setMood(userFrost ? "cold" : "happy", 2);
    speak(userFrost ? "frost" : "melt", 1600);
  }

  function startGather(intro: boolean) {
    changeState("gather");
    stateTime = intro ? 0.55 : 0;
    form = 0;
    drops.forEach((drop, i) => {
      const angle = intro ? Math.random() * Math.PI * 2 : i / DROPS * Math.PI * 2 + Math.random() * 0.4;
      const distance = intro ? radius * (2.5 + Math.random() * 3) : radius * 0.4;
      drop.alive = true;
      drop.pull = 0;
      drop.radius = radius * (0.22 + Math.random() * 0.2);
      drop.position.set(pos.x + Math.cos(angle) * distance, pos.y + Math.sin(angle) * distance * 0.7);
      if (intro) drop.velocity.set(-Math.sin(angle) * 400, Math.cos(angle) * 300);
      else drop.velocity.set(Math.cos(angle) * (500 + Math.random() * 900), -Math.abs(Math.sin(angle)) * 600 - 500 - Math.random() * 700);
    });
    if (!intro) {
      burst(30);
      setMood("dizzy", 3.5);
      speak("splash", 1200);
    }
  }

  function move(x: number, y: number, at: number, over: boolean) {
    delta.set(x, y).sub(pointer);
    if (grab && at > grab.last) {
      const sample = delta.multiplyScalar(1000 / (at - grab.last));
      pointerVelocity.lerp(sample, 0.65);
      grab.last = at;
    }
    pointer.set(x, y);
    if (over && !hover && state === "idle") {
      impulse(directionAt(x, y), 0.35);
      if (Math.random() < 0.3) speak("hover", 1500);
    }
    hover = over;
    if (grab && !grab.moved && grab.start.distanceToSquared(pointer) > 36) {
      grab.moved = true;
      if (!reduced) changeState("drag");
      speak("drag", 1300);
      setMood("happy", 2);
    }
  }

  function start(x: number, y: number, at: number) {
    const wasSleeping = state === "sleep";
    wake();
    pointer.set(x, y);
    pointerVelocity.set(0, 0);
    grab = { start: pointer.clone(), offset: pos.clone().sub(pointer), last: at, moved: false };
    return wasSleeping;
  }

  function release(x: number, y: number, at: number, action: "boop" | "toggle" | "none") {
    const tapped = Boolean(grab && !grab.moved);
    if (state === "drag" && grab) {
      velocity.copy(pointerVelocity).multiplyScalar(Math.exp(-Math.max(0, at - grab.last) / 65)).clampLength(0, 3400);
      restTime = 1.6;
      changeState("fall");
    } else if (tapped && action !== "none") {
      if (action === "toggle") togglePhase(directionAt(x, y));
      else boop(x, y);
    }
    grab = undefined;
    return tapped;
  }

  function cancel() {
    grab = undefined;
    if (state === "drag") {
      velocity.set(0, 0);
      changeState("glide");
    }
  }

  function greet() {
    wake();
    setMood("love", 2.6);
    if (!reduced) {
      squashVelocity = -10;
      spin = Math.PI * 2;
    }
    burst(14);
    speak("greet", 2000);
  }

  function name() {
    wake();
    setMood("love", 2.4);
    if (!reduced) squashVelocity = -9;
    speak("name", 1600);
  }

  function summon() {
    if (state === "gather" || grab) return;
    wake();
    if (!reduced) {
      pos.set(stage.width * (0.3 + Math.random() * 0.4), -radius);
      velocity.set((Math.random() - 0.5) * 900, 200);
      restTime = 1.2;
      changeState("fall");
    }
    speak("summon", 1600);
  }

  function toggleParty() {
    wake();
    party = !party;
    if (party) {
      nextParty = time + 0.5;
      partyTime = 0;
      burst(50);
      if (!reduced) {
        squashVelocity = -12;
        spin = Math.PI * 4;
      }
    }
    speak(party ? "party" : "partyOff", party ? 1800 : 1400);
  }

  function setReduced(next: boolean) {
    reduced = next;
    if (!next) return;
    cancel();
    pos.copy(home);
    velocity.set(0, 0);
    form = 1;
    if (firstGather) speak("intro", 3200);
    firstGather = false;
    for (const drop of drops) drop.alive = false;
    for (const spark of sparks) spark.life = 0;
    U.uImpAmp.value.fill(0);
    squash = squashVelocity = spin = 0;
    if (state !== "sleep") changeState("idle");
  }

  function fall(dt: number) {
    velocity.y += 3000 * dt;
    velocity.x *= Math.pow(0.7, dt);
    pos.addScaledVector(velocity, dt);
    const hit = (direction: THREE.Vector3, speed: number) => {
      impulse(direction.normalize(), Math.min(1.4, speed / 1200));
      if (speed > 1250 && frost < 0.5) {
        startGather(false);
        return true;
      }
      else if (speed > 1500) {
        speak("clink", 1300);
        burst(12);
      }
      return false;
    };
    const ceiling = radius + Math.min(48, home.y - radius);
    if (pos.x < radius || pos.x > stage.width - radius) {
      const side = pos.x < radius ? -1 : 1;
      pos.x = clamp(pos.x, radius, stage.width - radius);
      if (hit(new THREE.Vector3(side, 0, 0.3), Math.abs(velocity.x))) return;
      velocity.x *= -0.55;
    }
    if (pos.y < ceiling && velocity.y < 0) {
      pos.y = ceiling;
      if (hit(new THREE.Vector3(0, 1, 0.3), -velocity.y)) return;
      velocity.y *= -0.4;
    }
    if (pos.y < home.y) return;
    pos.y = home.y;
    if (velocity.y > 220) {
      if (hit(new THREE.Vector3(0, -1, 0.2), velocity.y)) return;
      squashVelocity = -Math.min(26, velocity.y / 70);
      velocity.y *= frost > 0.5 ? -0.55 : -0.38;
      velocity.x *= 0.85;
    } else {
      velocity.set(0, 0);
      restTime -= dt;
      if (restTime <= 0) {
        changeState("glide");
        if (Math.random() < 0.5) speak("land", 1400);
      }
    }
  }

  function gather(dt: number) {
    let remaining = 0;
    for (const drop of drops) {
      if (!drop.alive) continue;
      const { position, velocity: speed, radius: r } = drop;
      if (stateTime < 0.9) {
        speed.y += 2600 * dt;
        speed.multiplyScalar(Math.pow(0.6, dt));
        position.addScaledVector(speed, dt);
        if (position.y > home.y + radius - r) {
          position.y = home.y + radius - r;
          speed.y *= -0.35;
          speed.x *= 0.8;
        }
        if (position.x < r || position.x > stage.width - r) {
          position.x = clamp(position.x, r, stage.width - r);
          speed.x *= -0.6;
        }
      } else {
        delta.copy(firstGather ? home : pos).sub(position);
        drop.pull = Math.min(1, drop.pull + dt * 1.2);
        speed.addScaledVector(delta, (18 + 60 * drop.pull) * dt).multiplyScalar(1 - Math.min(1, 6 * dt));
        position.addScaledVector(speed, dt);
        if (delta.lengthSq() < (radius * 0.55) ** 2 || stateTime > 3) drop.alive = false;
      }
      if (drop.alive) remaining++;
    }
    form += (1 - remaining / DROPS - form) * approach(7.6, dt);
    if (remaining || form < 0.97) return;
    form = 1;
    impulse(up, 1);
    impulse(new THREE.Vector3(0.6, -0.3, 0.6).normalize(), 0.7);
    squashVelocity = -12;
    velocity.set(0, 0);
    changeState("glide");
    speak(firstGather ? "intro" : "gather", firstGather ? 3200 : 1700);
    if (firstGather) setMood("happy", 2.4);
    else setMood("dizzy", 1.5);
    firstGather = false;
  }

  function step(now: number, dt: number) {
    time = now;
    stateTime += dt;
    if (moodUntil <= time) mood = "idle";

    if (state === "idle" && !grab && !party && time - lastInput >= 25) {
      changeState("sleep");
      U.uFrostDir.value.set(0.2, 1, 0.3).normalize();
      speak("sleep", 2200);
    }
    if (state === "fall") fall(dt);
    if (state === "gather") gather(dt);
    if (state === "glide") {
      delta.copy(home).sub(pos);
      velocity.addScaledVector(delta, 40 * dt).multiplyScalar(1 - Math.min(1, 2 * Math.sqrt(40) * dt));
      pos.addScaledVector(velocity, dt);
      if (delta.lengthSq() < 4 && velocity.lengthSq() < 200) {
        pos.copy(home);
        velocity.set(0, 0);
        changeState("idle");
        squashVelocity = -5;
      }
    }
    if (state === "drag" && grab) {
      delta.copy(pointer).add(grab.offset).sub(pos);
      pos.addScaledVector(delta, approach(28, dt));
      velocity.copy(delta).multiplyScalar(28);
    }
    if (party && !reduced && time >= nextParty) {
      nextParty = time + 0.6 + Math.random() * 0.6;
      squashVelocity = -10;
      burst(6);
      nudge(0.7);
    }
    if (party && !reduced) partyTime += dt;

    const frostTarget = userFrost || state === "sleep" ? 1 : 0;
    frost += (frostTarget - frost) * approach(2.5, dt);
    if (reduced || Math.abs(frostTarget - frost) < 0.008) frost = frostTarget;
    U.uFrost.value = frost;
    U.uLiquid.value = (1 - frost * 0.8) * (hover ? 1.8 : 1) * (party ? 2.2 : 1);
    for (let i = 0; i < MAX_IMPULSES; i++) {
      U.uImp.value[i].w += dt;
      if (U.uImp.value[i].w >= 3.2) U.uImpAmp.value[i] = 0;
    }
    squashVelocity += (-220 * squash - 9 * squashVelocity) * dt;
    squash += squashVelocity * dt;
    spin *= Math.exp(-3.9 * dt);

    lookTarget.set(clamp((pointer.x - pos.x) / 600, -1, 1), clamp((pointer.y - pos.y) / 450, -1, 1));
    if (state === "sleep") lookTarget.set(0, 0.5);
    if (state === "drag" || state === "fall") lookTarget.set(clamp(velocity.x / 1500, -1, 1), clamp(velocity.y / 1500, -1, 1));
    look.lerp(lookTarget, reduced ? 1 : approach(8, dt));
    face.rotation.set(look.y * 0.5, look.x * 0.7 + spin, -look.x * 0.08);

    if (!reduced && state !== "sleep" && time >= nextBlink) {
      blinkAge = 0;
      nextBlink = time + (Math.random() < 0.2 ? 0.24 : 2 + Math.random() * 4);
    }
    blinkAge = Math.min(0.15, blinkAge + dt);
    const happy = mood === "happy" || mood === "love" || (hover && state !== "drag");
    const eyeY = state === "sleep" ? 0.12 : 1 - Math.sin(blinkAge / 0.15 * Math.PI) * 0.92;
    for (const eye of eyes) {
      eye.open.visible = !happy || state === "sleep";
      eye.happy.visible = happy && state !== "sleep";
      eye.open.scale.y = eyeY;
      eye.happy.scale.y = eyeY;
      eye.group.scale.setScalar(mood === "dizzy" ? 0.8 + (reduced ? 0 : Math.sin(now * 20) * 0.1) : 1);
    }
    eyeMat.opacity = THREE.MathUtils.lerp(0.94, 0.55, frost);
    glintMat.opacity = 1 - frost * 0.6;
    const blush = mood === "love" ? 1.15 : hover ? 1 : 0.6;
    for (const cheek of cheeks) cheek.scale.lerp(vector3.set(blush, blush * 0.45, blush * 0.3), reduced ? 1 : approach(5.3, dt));

    return !reduced && (
      (state !== "idle" && state !== "sleep") || party || blinkAge < 0.15 ||
      look.distanceToSquared(lookTarget) > 0.0001 || U.uImpAmp.value.some(Boolean) ||
      frost !== frostTarget || Math.abs(squashVelocity) > 0.025 || Math.abs(squash) > 0.005 ||
      Math.abs(spin) > 0.01 || sparks.some((spark) => spark.life > 0) || mood === "dizzy"
    );
  }

  function draw(dt: number, accent: THREE.Color) {
    U.uTime.value += reduced ? 0 : dt;
    coreMat.color.copy(accent);
    coreMat.opacity = (state === "sleep" ? 0.2 : mood === "love" ? 0.5 : 0.34) * (1 - frost * 0.45);
    coreLight.color.copy(accent);
    coreLight.intensity = 0.4 * form;
    caustic.material.color.copy(accent).lerp(WHITE, 0.35);
    const partyIndex = partyTime * 2 % SPARK_COLORS.length;
    partyTint.copy(SPARK_COLORS[Math.floor(partyIndex)]).lerp(SPARK_COLORS[(Math.floor(partyIndex) + 1) % SPARK_COLORS.length], partyIndex % 1);
    orbMat.attenuationColor.copy(party ? partyTint : GLASS);
    orbMat.iridescence = party ? 1 : 0.35;
    const wpp = stage.worldPerPx(0);
    const r = radius * wpp * Math.cbrt(Math.max(0.0001, form));
    orbMat.thickness = r * 1.1;
    matrix.makeScale(r, r, r);
    const stretch = state === "gather" ? 0 : clamp(velocity.length() / 3000, 0, 0.32);
    if (stretch > 0.001) matrix.premultiply(stretchAlong(stretchMatrix, vector3.set(velocity.x, -velocity.y, 0).normalize(), stretch));
    matrix.premultiply(stretchAlong(stretchMatrix, vector3.set(0, 1, 0), clamp(squash * 0.035, -0.4, 0.4)));
    hitMatrix.setFromMatrix4(matrix).invert();
    matrix.setPosition(stage.screenToWorld(pos.x, pos.y, 0, position3));
    outer.matrix.copy(matrix);
    outer.matrixWorldNeedsUpdate = true;
    outer.visible = form > 0.01;

    const near = clamp(1 - Math.max(0, home.y - pos.y) / (radius * 5), 0.1, 1);
    shadow.position.copy(stage.screenToWorld(pos.x, home.y + radius * 1.08, -radius * wpp * 0.3, position3));
    shadow.scale.set(radius * wpp * 2.4 * (0.5 + near * 0.5), radius * wpp * 0.45 * (0.5 + near * 0.5), 1);
    shadow.material.opacity = near * form;
    caustic.position.copy(shadow.position);
    caustic.position.z += 0.01;
    caustic.scale.set(radius * wpp * 0.9 * (0.4 + near * 0.6), radius * wpp * 0.16, 1);
    caustic.material.opacity = near * form * (0.55 + 0.45 * (1 - frost));

    let dropCount = 0;
    for (const drop of drops) {
      if (!drop.alive) continue;
      const size = drop.radius * wpp * (1 - drop.pull * 0.3);
      const speed = drop.velocity.length();
      matrix.makeScale(size, size, size);
      if (speed > 50) matrix.premultiply(stretchAlong(stretchMatrix, vector3.set(drop.velocity.x, -drop.velocity.y, 0).normalize(), Math.min(0.5, speed / 2500)));
      matrix.setPosition(stage.screenToWorld(drop.position.x, drop.position.y, 0, position3));
      dropMesh.setMatrixAt(dropCount++, matrix);
    }
    dropMesh.count = dropCount;
    dropMesh.instanceMatrix.needsUpdate = true;
    dropMat.roughness = 0.04 + frost * 0.4;

    sparks.forEach((spark, i) => {
      spark.life = Math.max(0, spark.life - dt);
      if (spark.life > 0) {
        spark.velocity.y += 900 * dt;
        spark.velocity.multiplyScalar(Math.pow(0.3, dt));
        spark.position.addScaledVector(spark.velocity, dt);
        spark.rotation += dt * 6;
        const p = stage.screenToWorld(spark.position.x, spark.position.y, 0.2, position3);
        const size = spark.size * wpp * Math.min(1, spark.life * 2.5);
        quaternion.setFromEuler(euler.set(spark.rotation, spark.rotation * 0.7, 0));
        matrix.compose(p, quaternion, vector3.set(size, size * 1.6, size));
      } else matrix.makeScale(0, 0, 0);
      sparkMesh.setMatrixAt(i, matrix);
    });
    sparkMesh.visible = sparks.some((spark) => spark.life > 0);
    sparkMesh.instanceMatrix.needsUpdate = true;
  }

  setHome();
  pointer.copy(home);
  if (reduced) speak("intro", 3200);
  else startGather(true);

  return {
    draw, step, setHome, setReduced, move, start, release, cancel, wake, greet, name, summon, toggleParty,
    togglePhase, nudge, say,
    get state() { return state; },
    get frost() { return frost; },
    get mood() { return mood; },
    get party() { return party; },
    get center() { return pos; },
    get radius() { return radius; },
    get formed() { return form > 0.97 && state !== "gather"; },
    get nextEvent() {
      const doze = state === "idle" && !grab && !party ? lastInput + 25 : Infinity;
      const blink = state !== "sleep" && !reduced ? nextBlink : Infinity;
      return Math.min(doze, blink, mood === "idle" ? Infinity : moodUntil);
    },
    setTime(now: number) { time = now; },
    hit(x: number, y: number) {
      if (form < 0.97 || state === "gather") return false;
      return vector3.set(x - pos.x, pos.y - y, 0).multiplyScalar(stage.worldPerPx(0)).applyMatrix3(hitMatrix).lengthSq() < 1;
    },
  };
}

function stretchAlong(matrix: THREE.Matrix4, u: THREE.Vector3, k: number) {
  const along = 1 + k;
  const across = 1 / Math.sqrt(Math.max(0.2, along));
  const d = along - across;
  const { x, y, z } = u;
  return matrix.set(
    across + d * x * x, d * x * y, d * x * z, 0,
    d * y * x, across + d * y * y, d * y * z, 0,
    d * z * x, d * z * y, across + d * z * z, 0,
    0, 0, 0, 1,
  );
}

function radialTexture(stops: [number, string][]) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext("2d")!;
  const gradient = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (const [offset, color] of stops) gradient.addColorStop(offset, color);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 128, 128);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}
