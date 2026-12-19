// The sums behind "Lower under voice" (duck.js), on their own so they can be tested without the app.
export const STEP = 0.02;     // s: one talking / not talking answer per step
const JOIN = 0.9;      // s: pauses shorter than this don't bring the music back (no pumping between words)
const DOWN = 0.25;     // s: the music is down by the time the voice starts
const UP = 0.7;        // s: and comes back this slowly
const SHORTEST = 0.08; // s: clicks are not speech

/** Where a sound is loud enough to be talking: a 0/1 per STEP, measured against its own loud parts. */
export function talkingMap(channels, sampleRate) {
  const size = Math.max(1, Math.round(sampleRate * STEP)), n = Math.floor((channels[0]?.length || 0) / size);
  const level = new Float32Array(n), skip = Math.max(1, Math.round(sampleRate / 12000));
  for (let i = 0; i < n; i++) {
    let sum = 0, count = 0;
    for (const c of channels) for (let k = i * size, end = k + size; k < end; k += skip) { sum += c[k] * c[k]; count++; }
    level[i] = 10 * Math.log10(sum / Math.max(1, count) + 1e-12);
  }
  const loud = Float32Array.from(level).sort()[Math.floor(n * 0.95)] ?? -120;
  const limit = Math.max(-50, loud - 22);
  return Uint8Array.from(level, (x) => (x > limit ? 1 : 0));
}

/** Joins talking steps into stretches: [[start, end], ...] in seconds, sorted, short pauses filled. */
export function stretches(marks) {
  const list = marks.filter(([a, b]) => b - a >= SHORTEST).sort((x, y) => x[0] - y[0]), out = [];
  for (const [a, b] of list) {
    const last = out[out.length - 1];
    if (last && a - last[1] < JOIN) last[1] = Math.max(last[1], b); else out.push([a, b]);
  }
  return out;
}

/** How far down the music is at time t: 0 (normal) to 1 (all the way down). */
export function duckAmount(list, t) {
  let lo = 0, hi = list.length; // first stretch that ends after t - UP
  while (lo < hi) { const m = (lo + hi) >> 1; if (list[m][1] + UP > t) hi = m; else lo = m + 1; }
  let k = 0;
  for (let i = lo; i < list.length && list[i][0] - DOWN < t; i++) {
    const [a, b] = list[i];
    k = Math.max(k, t < a ? (t - a + DOWN) / DOWN : t <= b ? 1 : 1 - (t - b) / UP);
  }
  return k;
}
