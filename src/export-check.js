// The check after an export: opens the finished file again and compares it with what was drawn. Finds a wrong number
// of frames, gaps between frames, pictures that don't match the timeline, and long black stretches.
import { demux, SegmentDecoder } from "./decode.js";

export const THUMB_W = 64, THUMB_H = 36;

/** Keeps a tiny copy of some of the drawn frames while the export runs (4 a second). */
export class Drawn {
  constructor(fps, frames) {
    this.every = Math.max(1, Math.round(fps / 4));
    this.frames = frames;
    this.thumbs = new Map(); // frame -> Uint8Array (brightness)
    this.ctx = new OffscreenCanvas(THUMB_W, THUMB_H).getContext("2d", { willReadFrequently: true });
  }
  look(i, canvas) {
    if (i % this.every === 0 || i === this.frames - 1) this.thumbs.set(i, small(this.ctx, canvas));
  }
}

function small(ctx, pic) {
  ctx.drawImage(pic, 0, 0, THUMB_W, THUMB_H);
  const d = ctx.getImageData(0, 0, THUMB_W, THUMB_H).data, out = new Uint8Array(THUMB_W * THUMB_H);
  for (let i = 0; i < out.length; i++) out[i] = (d[i * 4] * 54 + d[i * 4 + 1] * 183 + d[i * 4 + 2] * 19) >> 8;
  return out;
}

/** The biggest difference between two small pictures, over blocks of 8x6 (so a small wrong part still counts). */
export function difference(a, b) {
  let worst = 0;
  for (let y = 0; y < THUMB_H; y += 6) for (let x = 0; x < THUMB_W; x += 8) {
    let sum = 0;
    for (let j = 0; j < 6; j++) for (let i = 0; i < 8; i++) sum += Math.abs(a[(y + j) * THUMB_W + x + i] - b[(y + j) * THUMB_W + x + i]);
    worst = Math.max(worst, sum / 48);
  }
  return worst;
}

/** Stretches of at least `min` seconds that are completely black: [[start, end], ...]. */
export function blackStretches(thumbs, every, fps, min = 0.75) {
  const out = [];
  let from = null, last = null;
  for (const i of [...thumbs.keys()].sort((a, b) => a - b)) {
    const black = thumbs.get(i).every((v) => v < 4);
    if (black && from === null) from = i;
    if (!black && from !== null) { if ((i - from) / fps >= min) out.push([from / fps, i / fps]); from = null; }
    last = i;
  }
  if (from !== null && (last + every - from) / fps >= min) out.push([from / fps, last / fps]);
  return out;
}

/** made = { frames, fps, from, drawn }. Returns { compared, problems: [{ t, label, note }] }, t on the timeline. */
export async function checkExport(media, made, { compare = 40 } = {}) {
  const problems = [], at = (i) => made.from + i / made.fps;
  const say = (t, label, note) => problems.push({ t: +t.toFixed(3), label, note });
  const d = await demux(media);
  if (!d) return { compared: 0, problems: [{ t: made.from, label: "Can't be opened", note: "The finished file can't be read back." }] };
  if (d.samples.length !== made.frames) say(made.from, "Wrong length", `${d.samples.length} frames instead of ${made.frames}`);
  for (let i = 1, n = 0; i < d.samples.length && n < 10; i++) {
    const gap = d.samples[i].ts - d.samples[i - 1].ts;
    if (Math.abs(gap - 1e6 / made.fps) > 2000) { n++; say(at(i), "Gap between frames", `${(gap / 1000).toFixed(1)} ms`); }
  }
  for (const [a, b] of blackStretches(made.drawn.thumbs, made.drawn.every, made.fps)) say(made.from + a, "Black picture", `for ${(b - a).toFixed(1)} s`);
  const kept = [...made.drawn.thumbs.keys()].filter((i) => i < d.samples.length).sort((a, b) => a - b);
  const step = Math.max(1, kept.length / compare), ctx = new OffscreenCanvas(THUMB_W, THUMB_H).getContext("2d", { willReadFrequently: true });
  let compared = 0;
  for (let k = 0; k < kept.length; k += step) {
    const i = kept[Math.floor(k)];
    const dec = new SegmentDecoder(d, (i + 0.25) / made.fps);
    try {
      const pic = await dec.frameAt((i + 0.25) / made.fps);
      if (pic && difference(small(ctx, pic), made.drawn.thumbs.get(i)) > 24) say(at(i), "Picture doesn't match", "The finished file shows something else here than the timeline.");
      compared++;
    } catch (e) { say(at(i), "Can't be played", String(e?.message || e)); } finally { dec.close(); }
  }
  return { compared, problems: problems.sort((a, b) => a.t - b.t) };
}
