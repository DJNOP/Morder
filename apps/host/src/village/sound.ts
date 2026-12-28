import type { Cue } from "./moment";

// Original foley, generated as samples: coast wind, latch and hinge, boots on stone, a low wooden call.
// One buffer per public moment, so equal public moments give exactly equal sound and relative timing.
const RATE = 24000;

const noise = (seed: number) => {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2147483648 - 1; };
};
const ring = (t: number, hz: number, decay: number) => Math.sin(2 * Math.PI * hz * t) * Math.exp(-t / decay);

const voice = (cue: Cue): { length: number; gain: number; at: (t: number) => number } => {
  const seat = cue.seat ?? 0;
  const next = noise(Math.round(cue.at * 1000) * 31 + seat * 977 + cue.name.length);
  let low = 0; let mid = 0;
  if (cue.name === "step") {
    const hz = 72 + (seat * 13) % 34;
    return { length: 0.16, gain: 0.085, at: (t) => { const n = next(); low += (n - low) * 0.2; mid += (low - mid) * 0.34; return ring(t, hz, 0.022) * 1.1 + (low - mid) * 2.4 * Math.exp(-t / 0.03) + low * 0.5 * Math.exp(-(((t - 0.055) / 0.02) ** 2)); } };
  }
  if (cue.name === "door") {
    const hz = 170 + (seat * 29) % 90;
    let phase = 0;
    return { length: 0.75, gain: 0.075, at: (t) => {
      const n = next(); low += (n - low) * 0.12;
      const latch = ring(t, 310, 0.02) + low * 2 * Math.exp(-t / 0.018);
      phase += (hz + 60 * t + 26 * Math.sin(t * 21)) / RATE;
      const hinge = (phase % 1 < 0.16 ? 1 : -0.16) * Math.sin(Math.PI * Math.min(1, Math.max(0, (t - 0.09) / 0.6))) ** 2;
      mid += (hinge - mid) * 0.2;
      return latch * 0.8 + mid * 0.4;
    } };
  }
  const [hz, decay, gain] = cue.name === "news" ? [128, 0.62, 0.3] : cue.name === "relief" ? [212, 0.3, 0.2] : [256, 0.12, 0.26];
  const again = cue.name === "call" ? 0.24 : cue.name === "news" ? 0.62 : 9;
  const wood = (t: number) => (t < 0 ? 0 : (ring(t, hz, decay) + 0.42 * ring(t, hz * 2.71, decay * 0.35) + 0.2 * ring(t, hz * 5.1, decay * 0.12)) * Math.min(1, t / 0.004));
  return { length: 2.4, gain, at: (t) => { low += (next() - low) * 0.1; return wood(t) + 0.7 * wood(t - again) + low * 0.8 * Math.exp(-t / 0.02); } };
};

const mixed = new Map<string, Float32Array<ArrayBuffer>>();
/** The exact samples a moment plays. Null when the moment is silent. */
export const mixCues = (cues: Cue[]) => {
  if (cues.length === 0) return null;
  const key = JSON.stringify(cues);
  const known = mixed.get(key);
  if (known) return known;
  const parts = cues.map((cue) => ({ from: Math.round(cue.at * RATE), ...voice(cue) }));
  const samples = new Float32Array(Math.max(...parts.map(({ from, length }) => from + Math.ceil(length * RATE))));
  for (const { from, length, gain, at } of parts) {
    const n = Math.ceil(length * RATE);
    for (let i = 0; i < n; i += 1) samples[from + i]! += gain * at(i / RATE) * Math.min(1, (n - i) / (0.02 * RATE));
  }
  for (let i = 0; i < samples.length; i += 1) samples[i] = Math.tanh(samples[i]!);
  mixed.set(key, samples);
  return samples;
};

let coast: Float32Array<ArrayBuffer> | undefined;
/** A quiet twelve-second loop of wind and water, joined without a seam. */
export const coastSamples = () => {
  if (coast) return coast;
  const n = 12 * RATE; const fade = 2 * RATE; const next = noise(20261228); const raw = new Float32Array(n + fade);
  let a = 0; let b = 0; let c = 0;
  for (let i = 0; i < raw.length; i += 1) {
    const turn = (2 * Math.PI * i) / n;
    const gust = 0.55 + 0.25 * Math.sin(turn * 2) + 0.2 * Math.sin(turn * 5 + 1);
    const swell = Math.max(0, Math.sin(turn * 3 + 0.6)) ** 2;
    a += (next() - a) * (0.03 + 0.03 * gust); b += (a - b) * 0.12; c += (next() - c) * 0.22;
    raw[i] = b * gust * 0.62 + (c - a) * swell * 0.02;
  }
  coast = new Float32Array(n);
  for (let i = 0; i < n; i += 1) { const p = i < fade ? i / fade : 1; coast[i] = raw[i]! * Math.sqrt(p) + (i < fade ? raw[n + i]! * Math.sqrt(1 - p) : 0); }
  return coast;
};

export const hashSamples = (samples: Float32Array | null) => {
  let hash = 0x811c9dc5;
  for (const x of samples ?? []) hash = Math.imul(hash ^ (Math.round(x * 32767) & 0xffff), 0x01000193);
  return (hash >>> 0).toString(16).padStart(8, "0");
};

/** Silent until switched on by a gesture. Joins a moment in progress without replaying what has passed. */
export const createSound = () => {
  let context: AudioContext | undefined; let master: GainNode | undefined;
  let on = false; let playing: AudioBufferSourceNode | undefined;
  let current: { samples: Float32Array<ArrayBuffer> | null; startedAt: number } | undefined;
  const source = (samples: Float32Array<ArrayBuffer>, gain: number) => {
    const buffer = context!.createBuffer(1, samples.length, RATE); buffer.copyToChannel(samples, 0);
    const node = context!.createBufferSource(); node.buffer = buffer;
    const level = context!.createGain(); level.gain.value = gain; node.connect(level).connect(master!);
    return node;
  };
  const play = () => {
    playing?.stop(); playing = undefined;
    if (!context || !current?.samples) return;
    const offset = Math.max(0, (performance.now() - current.startedAt) / 1000);
    if (offset * RATE >= current.samples.length) return;
    playing = source(current.samples, 1); playing.start(0, offset);
  };
  return {
    enter: (samples: Float32Array<ArrayBuffer> | null, startedAt: number) => { current = { samples, startedAt }; play(); },
    setOn: (next: boolean) => {
      on = next;
      if (on && !context) {
        context = new AudioContext(); master = context.createGain(); master.gain.value = 0; master.connect(context.destination);
        const loop = source(coastSamples(), 0.5); loop.loop = true; loop.start();
        play();
      }
      if (on) void context?.resume();
      if (context && master) master.gain.setTargetAtTime(on ? 0.9 : 0, context.currentTime, 0.06);
    },
    isOn: () => on,
    close: () => { on = false; void context?.close(); context = undefined; master = undefined; playing = undefined; },
  };
};
