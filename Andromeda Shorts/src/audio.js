// The sound track: voice-over clips placed at their scenes, plus small sound effects made
// here (no sound files needed), mixed into one WAV.
import fs from 'node:fs';
import { run } from './ffmpeg.js';

export const RATE = 48000;

export async function decode(file) {
  const buf = await run(['-i', file, '-f', 'f32le', '-ac', '1', '-ar', String(RATE), 'pipe:1']);
  return new Float32Array(buf.buffer, buf.byteOffset, Math.floor(buf.byteLength / 4)).slice();
}

// deterministic noise so renders are repeatable
function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296) * 2 - 1; }

export const sfx = {
  pop() {
    const n = Math.floor(RATE * 0.09), out = new Float32Array(n);
    let ph = 0;
    for (let i = 0; i < n; i++) { const t = i / RATE; ph += 2 * Math.PI * (900 - 6000 * t) / RATE; out[i] = Math.sin(ph) * Math.exp(-t * 45) * 0.5; }
    return out;
  },
  whoosh() {
    const n = Math.floor(RATE * 0.55), out = new Float32Array(n), r = rng(7);
    let lp = 0, lp2 = 0;
    for (let i = 0; i < n; i++) {
      const t = i / n; const env = Math.sin(Math.PI * t) ** 2;
      const k = 0.02 + 0.12 * t; lp += (r() - lp) * k; lp2 += (lp - lp2) * k;
      out[i] = lp2 * env * 2.2;
    }
    return out;
  },
  thud() {
    const n = Math.floor(RATE * 0.35), out = new Float32Array(n), r = rng(3);
    let ph = 0;
    for (let i = 0; i < n; i++) { const t = i / RATE; ph += 2 * Math.PI * (110 - 120 * t) / RATE; out[i] = (Math.sin(ph) * 0.8 + r() * 0.15 * Math.exp(-t * 40)) * Math.exp(-t * 9) * 0.7; }
    return out;
  },
  ding() {
    const n = Math.floor(RATE * 0.6), out = new Float32Array(n);
    for (let i = 0; i < n; i++) { const t = i / RATE; out[i] = (Math.sin(2 * Math.PI * 1320 * t) * 0.5 + Math.sin(2 * Math.PI * 1980 * t) * 0.2) * Math.exp(-t * 7) * 0.35; }
    return out;
  },
};

/** How much a ducked clip is turned down at time t: 1 away from speech, duckGain under it, 0.15 s ramps. */
export function duckAt(t, ranges, duckGain) {
  const R = 0.15;
  let g = 1;
  for (const [a, b] of ranges) {
    if (t < a - R || t > b + R) continue;
    const k = t < a ? (a - t) / R : t > b ? (t - b) / R : 0;
    g = Math.min(g, duckGain + (1 - duckGain) * k);
  }
  return g;
}

/**
 * clips: [{ samples: Float32Array, at: seconds, gain, duck?: [[start, end]], duckGain? }] →
 * Float32Array of `duration` s. A clip with `duck` is turned down while someone is speaking.
 */
export function mix(clips, duration) {
  const out = new Float32Array(Math.ceil(duration * RATE));
  for (const c of clips) {
    const off = Math.round(c.at * RATE), g = c.gain ?? 1;
    const ranges = c.duck?.length ? c.duck : null;
    let dg = 1;
    for (let i = 0; i < c.samples.length && off + i < out.length; i++) {
      if (off + i < 0) continue;
      if (ranges && i % 480 === 0) dg = duckAt((off + i) / RATE, ranges, c.duckGain ?? 0.5);
      out[off + i] += c.samples[i] * g * dg;
    }
  }
  let peak = 0;
  for (const v of out) peak = Math.max(peak, Math.abs(v));
  const k = peak > 0.97 ? 0.97 / peak : 1;
  if (k !== 1) for (let i = 0; i < out.length; i++) out[i] *= k;
  return out;
}

export function writeWav(file, samples) {
  const data = Buffer.alloc(samples.length * 2);
  for (let i = 0; i < samples.length; i++) data.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(samples[i] * 32767))), i * 2);
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + data.length, 4); h.write('WAVE', 8); h.write('fmt ', 12);
  h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(RATE, 24);
  h.writeUInt32LE(RATE * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(data.length, 40);
  fs.writeFileSync(file, Buffer.concat([h, data]));
}
