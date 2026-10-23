// The sound kit, synthesized with Web Audio: nothing to download. Off until the visitor
// turns it on (browsers also require a gesture before audio can start).

const PENTATONIC = [392.0, 440.0, 523.25, 587.33, 659.25, 783.99];

let ctx: AudioContext | null = null;
let out: GainNode | null = null;
let on = false;

function ensure(): AudioContext | null {
  if (ctx) return ctx;
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  ctx = new Ctor();
  // A small room: a filtered feedback delay behind the dry signal.
  out = ctx.createGain();
  out.gain.value = 0.5;
  const delay = ctx.createDelay(1);
  delay.delayTime.value = 0.23;
  const feedback = ctx.createGain();
  feedback.gain.value = 0.32;
  const tone = ctx.createBiquadFilter();
  tone.type = "lowpass";
  tone.frequency.value = 2200;
  out.connect(ctx.destination);
  out.connect(delay);
  delay.connect(tone);
  tone.connect(feedback);
  feedback.connect(delay);
  tone.connect(ctx.destination);
  return ctx;
}

export function setSound(enabled: boolean) {
  on = enabled;
  if (enabled) void ensure()?.resume();
  else void ctx?.suspend();
}

export const soundOn = () => on;

/** A soft bell. `step` picks the note, so neighbors in a list sound like a scale. */
export function chime(step = 0, level = 0.12) {
  if (!on || !ensure() || !ctx || !out) return;
  const t = ctx.currentTime;
  const f = PENTATONIC[((step % PENTATONIC.length) + PENTATONIC.length) % PENTATONIC.length];
  for (const [ratio, gain, decay] of [[1, level, 1.4], [2.76, level * 0.18, 0.5]] as const) {
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = f * ratio;
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(gain, t + 0.008);
    env.gain.exponentialRampToValueAtTime(0.0001, t + decay);
    osc.connect(env).connect(out);
    osc.start(t);
    osc.stop(t + decay + 0.05);
  }
}

/** The dome turning: low filtered air and a quiet fundamental, as long as the turn. */
export function turn(seconds = 1.6) {
  if (!on || !ensure() || !ctx || !out) return;
  const t = ctx.currentTime;
  const len = Math.ceil(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  const noise = ctx.createBufferSource();
  noise.buffer = buf;
  const band = ctx.createBiquadFilter();
  band.type = "bandpass";
  band.Q.value = 0.8;
  band.frequency.setValueAtTime(420, t);
  band.frequency.exponentialRampToValueAtTime(110, t + seconds);
  const env = ctx.createGain();
  env.gain.setValueAtTime(0, t);
  env.gain.linearRampToValueAtTime(0.09, t + seconds * 0.3);
  env.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
  noise.connect(band).connect(env).connect(out);
  noise.start(t);
  const hum = ctx.createOscillator();
  const humEnv = ctx.createGain();
  hum.frequency.value = 65.4;
  humEnv.gain.setValueAtTime(0, t);
  humEnv.gain.linearRampToValueAtTime(0.05, t + seconds * 0.4);
  humEnv.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
  hum.connect(humEnv).connect(out);
  hum.start(t);
  hum.stop(t + seconds + 0.05);
}
