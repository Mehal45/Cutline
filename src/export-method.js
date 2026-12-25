// Which way of writing the video is the quickest on THIS computer: the fast writer (native-encoder.js), the browser's
// own encoder, or the processor. A few seconds of a made-up moving picture go through each, at the size, frame rate
// and bitrate asked for; the order is remembered until the graphics card, its driver or Cutline changes. Only the order
// of trying changes, never the settings of the video, and a way whose picture came out worse is never put forward.
// Windows only: elsewhere there is no fast writer (a Mac's chip already runs at full speed through the browser), and the usual order stays.
import { openNative } from "./native-encoder.js";

export const USUAL = ["native", "browser", "software"];
const LOOKS = [40, 50, 59]; // pictures compared with what was drawn
const WARM = 20, LEAST = 60, MOST = 200, SECONDS = 1, LIMIT = 6000;
const desktop = typeof window !== "undefined" ? window.cutlineDesktop : null;

/**
 * The order to try, from { native, browser, software } = { fps, psnr, size } | null (didn't work).
 * Another way than the usual one has to be clearly quicker (10%), look as good (half a dB) and not make bigger files (size 1 = the bitrate asked for).
 */
export function orderFrom(r) {
  const base = r.browser || r.native;
  if (!base) return USUAL;
  const good = (m) => r[m] && r[m].psnr >= base.psnr - 0.5 && r[m].size <= 1.25 * Math.max(1, base.size);
  const order = USUAL.filter(good);
  let best = order[0];
  for (const m of order) if (r[m].fps > r[best].fps * 1.1) best = m;
  return best ? [best, ...USUAL.filter((m) => m !== best)] : USUAL;
}

/** Sizes that behave alike share one result. */
export const kindOf = ({ codec, width, height }) => {
  const px = width * height;
  return `${codec} ${px <= 1300 * 730 ? "small" : px <= 1.25 * 1920 * 1080 ? "1080p" : px <= 1.25 * 2560 * 1440 ? "1440p" : "4k"}${width % 4 || height % 2 ? " odd" : ""}`;
};

/** This computer: graphics card, driver, Cutline version. Null where nothing is to be tested. */
async function computer() {
  const about = desktop?.encoder && await desktop.encoder("about", 0).catch(() => null);
  return about?.gpu ? `${about.version} ${about.gpu}` : null;
}
const load = async () => { try { return (await desktop.loadPrefs())?.exportMethods || {}; } catch { return {}; } };

/** The remembered order for this kind of video, or null when it hasn't been tested on this computer yet. */
export async function rememberedOrder(cfg) {
  const pc = await computer();
  if (!pc) return USUAL;
  const all = await load();
  const known = all.pc === pc && all.kinds?.[kindOf(cfg)];
  return known ? orderFrom(known) : null;
}

/** A made-up picture with fine detail, movement and sharp edges, the same for every way. */
function painter(width, height) {
  const tile = new OffscreenCanvas(256, 256), x = tile.getContext("2d"), d = x.createImageData(256, 256);
  for (let i = 0, s = 7; i < d.data.length; i += 4) {
    s = (s * 48271) % 2147483647;
    const v = 90 + (s % 60) + 40 * Math.sin(i / 900);
    d.data[i] = v; d.data[i + 1] = v * 0.9 + 20; d.data[i + 2] = v * 0.6; d.data[i + 3] = 255;
  }
  x.putImageData(d, 0, 0);
  const canvas = new OffscreenCanvas(width, height), c = canvas.getContext("2d");
  const pattern = c.createPattern(tile, "repeat");
  return {
    canvas,
    draw(n) {
      c.setTransform(1.5, 0, 0, 1.5, -((n * 5) % 384), -((n * 2) % 384));
      c.fillStyle = pattern; c.fillRect(0, 0, width + 384, height + 384);
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.fillStyle = `hsl(${n * 3} 70% 50%)`; c.fillRect((n * 9) % width, height * 0.3, width * 0.2, height * 0.25);
      c.fillStyle = "#fff"; c.font = `bold ${Math.round(height / 9)}px sans-serif`; c.fillText(`Cutline ${n}`, width * 0.3, height * 0.55);
    },
  };
}
/** The middle of a picture, pixel for pixel. */
function middle(pic, width, height) {
  const w = Math.min(640, width), h = Math.min(360, height), c = new OffscreenCanvas(w, h).getContext("2d", { willReadFrequently: true });
  c.drawImage(pic, -Math.round((width - w) / 2), -Math.round((height - h) / 2), width, height);
  return c.getImageData(0, 0, w, h).data;
}
function psnr(a, b) {
  let e = 0;
  for (let i = 0; i < a.length; i += 4) for (let k = 0; k < 3; k++) e += (a[i + k] - b[i + k]) ** 2;
  return 10 * Math.log10(65025 / Math.max(1e-6, e / (a.length * 0.75)));
}
/** The fast writer only says "avc" or "hevc"; a decoder wants the full name. */
const codecName = ({ codec, description }) => {
  if (codec === "hevc") return "hvc1.1.6.L183.B0";
  return codec === "avc" ? "avc1." + [...new Uint8Array(description.buffer || description, description.byteOffset || 0).slice(1, 4)].map((x) => x.toString(16).padStart(2, "0")).join("") : codec;
};
/** How close the written pictures are to the drawn ones. */
async function closeness(packets, config, cfg, paint) {
  const got = new Map();
  let bad = null;
  const dec = new VideoDecoder({ output: (f) => { const n = Math.round(f.timestamp / 1000); if (LOOKS.includes(n)) got.set(n, middle(f, cfg.width, cfg.height)); f.close(); }, error: (e) => { bad = e; } });
  try {
    dec.configure({ ...config, codec: codecName(config) });
    for (const p of packets.slice(0, LOOKS.at(-1) + 1)) dec.decode(new EncodedVideoChunk({ type: p.key ? "key" : "delta", timestamp: p.n * 1000, data: p.data }));
    await dec.flush();
  } finally { if (dec.state !== "closed") dec.close(); }
  if (bad || got.size < LOOKS.length) throw bad || new Error("pictures missing");
  let worst = Infinity;
  for (const [n, pic] of got) { paint.draw(n); worst = Math.min(worst, psnr(middle(paint.canvas, cfg.width, cfg.height), pic)); }
  return worst;
}

/** Times one way: { fps, psnr, size }. Throws when it doesn't work here. */
async function time(way, cfg, configFor, paint, signal) {
  const packets = [], every = Math.max(1, Math.round(cfg.fps * 2));
  let config = null, enc = null, failed = null;
  const stop = () => { if (signal?.aborted) throw new DOMException("Stopped", "AbortError"); if (failed) throw failed; };
  const keep = (data, key, n, c) => { config ||= c; packets.push({ data, key, n }); };
  try {
    let put, flush;
    if (way === "native") {
      enc = await openNative(cfg, { wants: () => false, add() {} }, (data, key, n, meta) => keep(data, key, n, meta?.decoderConfig));
      if (!enc) throw new Error("not here");
      put = (n) => enc.encode(paint.canvas, n % every === 0); flush = () => enc.flush();
    } else {
      const c = await configFor(way === "software");
      if (!c) throw new Error("not here");
      enc = new VideoEncoder({ output: (chunk, meta) => { const data = new Uint8Array(chunk.byteLength); chunk.copyTo(data); keep(data, chunk.type === "key", Math.round(chunk.timestamp / 1000), meta?.decoderConfig); }, error: (e) => { failed = e; } });
      enc.configure(c);
      put = async (n) => {
        const f = new VideoFrame(paint.canvas, { timestamp: n * 1000, duration: 1000 });
        enc.encode(f, { keyFrame: n % every === 0 }); f.close();
        while (enc.encodeQueueSize > 8 && !failed && !signal?.aborted) await new Promise((r) => { const t = setTimeout(r, 500); enc.addEventListener("dequeue", () => { clearTimeout(t); r(); }, { once: true }); });
      };
      flush = () => enc.flush();
    }
    const start = performance.now();
    let t0 = 0, n = 0;
    for (; n < MOST; n++) {
      stop();
      if (n === WARM) t0 = performance.now();
      if (n >= LEAST && performance.now() - t0 > SECONDS * 1000) break;
      if (performance.now() - start > LIMIT) throw new Error("too slow to be worth it");
      paint.draw(n);
      await put(n);
    }
    await flush();
    stop();
    const fps = (n - WARM) / ((performance.now() - t0) / 1000);
    enc.close(); enc = null;
    return { fps: +fps.toFixed(1), psnr: +(await closeness(packets, config, cfg, paint)).toFixed(2), size: +((packets.reduce((s, p) => s + p.data.byteLength, 0) * 8 * cfg.fps) / n / cfg.bitrate).toFixed(2) };
  } finally { if (enc && enc.state !== "closed") enc.close(); }
}

let running = null; // { stop, done }
/** Stops a test that is still going (an export is about to start, or the person is back). */
export async function stopTest() { running?.stop.abort(); await running?.done; }
export const testing = () => !!running;

/**
 * Tests this kind of video and remembers the result. cfg = { codec, width, height, fps, bitrate },
 * configFor(software) = the browser encoder's settings or null. Resolves to the order (USUAL when stopped).
 */
export async function testMethods(cfg, configFor, signal) {
  await stopTest();
  const pc = await computer();
  if (!pc) return USUAL;
  const stop = new AbortController(), cancel = () => stop.abort();
  signal?.addEventListener("abort", cancel);
  let finished;
  running = { stop, done: new Promise((r) => { finished = r; }) };
  try {
    const paint = painter(cfg.width, cfg.height), result = {};
    for (const way of USUAL) {
      try { result[way] = await time(way, cfg, configFor, paint, stop.signal); }
      catch (e) { if (e?.name === "AbortError" || stop.signal.aborted) return USUAL; result[way] = null; console.info(`Export test, ${way}: ${e?.message || e}`); }
    }
    if (stop.signal.aborted) return USUAL;
    const prefs = (await desktop.loadPrefs()) || {}, old = prefs.exportMethods;
    await desktop.savePrefs({ ...prefs, exportMethods: { pc, kinds: { ...(old?.pc === pc ? old.kinds : {}), [kindOf(cfg)]: result } } });
    console.info("Export test " + JSON.stringify(result) + " -> " + orderFrom(result).join(", "));
    return orderFrom(result);
  } catch (e) { console.warn("Export test", e); return USUAL; } finally {
    signal?.removeEventListener("abort", cancel);
    running = null;
    finished();
  }
}

/**
 * Runs the test once the person has left the computer alone for a moment after opening Cutline. quiet() = nothing is
 * playing, exporting or being built; next() = { cfg, configFor } of the video that would be exported now, or null.
 */
export function testWhenIdle(quiet, next) {
  if (!desktop?.encoder) return;
  let touched = performance.now(), tries = 0, busy = false;
  const touch = () => { touched = performance.now(); if (busy) running?.stop.abort(); };
  const events = ["pointerdown", "pointermove", "keydown", "wheel"];
  for (const e of events) window.addEventListener(e, touch, { passive: true, capture: true });
  const over = () => { clearInterval(timer); for (const e of events) window.removeEventListener(e, touch, { capture: true }); };
  const timer = setInterval(async () => {
    if (busy || running || performance.now() - touched < 8000 || !quiet()) return;
    busy = true;
    try {
      const job = await next();
      if (!job) return;
      if (!(await rememberedOrder(job.cfg))) { tries++; await testMethods(job.cfg, job.configFor); }
      if (tries >= 5 || (await rememberedOrder(job.cfg))) over();
    } catch (e) { console.warn("Export test", e); over(); } finally { busy = false; }
  }, 2000);
}
