// Runs inside an HTML clip's page. Seeking a <video> for every picture is slow: each jump makes the graphics card's
// video unit decode several frames, and the export's encoder needs that same unit (it waited over 100 ms per frame
// behind a page with a few videos). So here a page's MP4s are read front to back with WebCodecs on the processor, and
// only the frames that are shown are decoded. The <video> stays in the page, but it isn't moved any more: it only
// says which time it should show, and the canvas that stands in for it (DRAW_VIDEOS in html-clip.cjs) gets our frame.
// The first picture of every video is made both ways and compared; a video that doesn't match keeps being seeked.
import { demux, ensureData, releaseData } from "/__cutline/src/decode.js";

globalThis.CUTLINE_LAZY_BYTES = 0; // index the file and read its frames piece by piece
const raw = window.__cutlineRaw;
// parked: not on screen yet, so it isn't moved at all; check: compare once; fast: our frames; slow: seeked as before
const states = new Map(); // video -> { src, mode, reader, frame, time }
const IDLE = 90;          // a video that wasn't shown for this many pictures gives its decoder back
let picture = 0;

/** Frames of one video by time. Forward steps go on decoding; a jump starts at the nearest keyframe. */
class Reader {
  constructor(d) {
    this.d = d;
    // Whole microseconds, rounded like Chromium's own reader does.
    this.ts = d.samples.map((s) => Math.round(s.ts));
    this.order = this.ts.map((_, i) => i).sort((a, b) => this.ts[a] - this.ts[b]); // decode order -> shown order
    this.keyAt = []; // for each sample: the last keyframe at or before it
    let k = 0;
    d.samples.forEach((s, i) => { if (s.key) k = i; this.keyAt.push(k); });
    this.out = new Map(); // timestamp -> VideoFrame
    this.next = -1;       // next sample to decode; -1: start over at a keyframe
    this.run = 0;         // the keyframe this stretch of decoding started at
    this.gone = -1;       // the last frame that was let go of
  }
  open() {
    if (this.dec && this.dec.state !== "closed") return;
    this.error = null;
    this.dec = new VideoDecoder({ output: (f) => { this.out.set(f.timestamp, f); this.wake?.(); }, error: (e) => { this.error = e; this.wake?.(); } });
    this.dec.addEventListener("dequeue", () => this.wake?.());
    this.dec.configure({ ...this.d.config, hardwareAcceleration: "prefer-software" });
    this.next = -1;
  }
  clear(before = Infinity) {
    for (const [ts, f] of this.out) if (ts < before) { f.close(); this.out.delete(ts); if (ts > this.gone) this.gone = ts; }
  }
  /**
   * The sample a <video> shows at time t (seconds): the last one that has started. Chromium looks for a keyframe with
   * the time rounded to the file's own time units, so a keyframe that starts a few microseconds later counts too.
   */
  sampleAt(t) {
    const us = Math.trunc(t * 1e6), o = this.order;
    let lo = 0, hi = o.length - 1;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (this.ts[o[m]] <= us) lo = m; else hi = m - 1; }
    const n = o[lo + 1], unit = this.d.samples[0].unit;
    return n !== undefined && unit && this.d.samples[n].key && Math.round(us / unit) * unit + 0.6 >= this.ts[n] ? n : o[lo];
  }
  /** The frame at time t. It stays ours: use it before the next call. */
  async frameAt(t) {
    const want = this.sampleAt(t), ts = this.ts[want], S = this.d.samples;
    this.clear(ts);
    if (this.out.has(ts)) return this.out.get(ts);
    this.open();
    const key = this.keyAt[want];
    // Already sent to the decoder and not let go of: it's on its way out.
    const coming = this.next > want && want >= this.run && ts > this.gone;
    if (!coming && (this.next < 0 || this.next > want || this.next < key)) {
      // Going on from here can't (or needn't) reach it: start at its keyframe.
      if (this.next > want) { this.dec.reset(); this.clear(); this.gone = -1; this.dec.configure({ ...this.d.config, hardwareAcceleration: "prefer-software" }); }
      if (this.next >= 0 && this.next < key) releaseData(this.d, this.next, key);
      this.next = this.run = key;
    }
    const end = performance.now() + 20000;
    let flushed = false;
    while (!this.out.has(ts)) {
      if (this.error) throw this.error;
      if (performance.now() > end) throw new Error("the video decoder didn't answer");
      const more = this.next < S.length && !(this.next > want && S[this.next].key);
      if (more && this.dec.decodeQueueSize < 8) {
        const from = this.next, to = Math.min(S.length, Math.max(from + 1, Math.min(want + 1, from + 8)));
        await ensureData(this.d, from, to);
        for (let i = from; i < to; i++) {
          const s = S[i];
          this.dec.decode(new EncodedVideoChunk({ type: s.key ? "key" : "delta", timestamp: this.ts[i], duration: Math.round(s.dur), data: s.data }));
        }
        releaseData(this.d, from, to);
        this.next = to;
        continue;
      }
      if (!more) {
        // The last frames before a keyframe (or the end) only come out when asked for.
        if (flushed) throw new Error("the frame at " + t + " s never came");
        flushed = true;
        await this.dec.flush();
        continue;
      }
      await new Promise((r) => { const timer = setTimeout(r, 100); this.wake = () => { clearTimeout(timer); r(); }; });
      this.wake = null;
      this.clear(ts);
    }
    this.clear(ts);
    return this.out.get(ts);
  }
  close() {
    this.clear();
    if (this.dec && this.dec.state !== "closed") this.dec.close();
    this.dec = null;
    this.next = this.gone = -1;
  }
}

/** An MP4 from the page's own folder that the page doesn't draw into a canvas itself. */
function canRead(v) {
  if (window.__cutlineUsedByPage?.has(v) || v.srcObject || !v.currentSrc) return false;
  const url = new URL(v.currentSrc);
  return url.origin === location.origin && /\.(mp4|m4v|mov)$/i.test(url.pathname);
}
const shown = (v) => v.offsetWidth && v.offsetHeight && getComputedStyle(v).visibility === "visible" && v.videoWidth && v.videoHeight;

/** Takes a video over: moving it only notes the time. */
function takeOver(v) {
  let at = v.currentTime;
  Object.defineProperty(v, "currentTime", { configurable: true, get: () => at, set: (t) => { at = Math.max(0, Math.min(Number(t) || 0, v.duration || Infinity)); } });
  Object.defineProperty(v, "seeking", { configurable: true, get: () => false });
}
/** Gives it back (the next seek moves the real video again). */
function giveBack(v, st) {
  if (st.mode === "fast" || st.mode === "parked") { delete v.currentTime; delete v.seeking; }
  st.reader?.close();
  st.reader = st.frame = null;
  st.mode = "slow";
}

/** A parked video that comes on screen: move the real one to its time, and wait for that frame. */
async function unpark(v) {
  const t = v.currentTime;
  delete v.currentTime; delete v.seeking;
  if (v.preload !== "auto") v.preload = "auto";
  const events = ["seeked", "loadedmetadata", "loadeddata", "canplay", "error"], end = performance.now() + 5000;
  if (v.readyState >= 1) v.currentTime = t;
  let moved = v.readyState >= 1;
  for (;;) {
    if (v.error || performance.now() > end) throw new Error("it didn't load in time");
    if (!moved && v.readyState >= 1) { v.currentTime = t; moved = true; }
    if (moved && !v.seeking && v.readyState >= 2) {
      const f = new raw.VideoFrame(v), from = f.timestamp, long = f.duration, now = v.currentTime * 1e6;
      f.close();
      if (!(long > 0) || now >= v.duration * 1e6 - long || (now > from - 1500 && now < from + long + 1500)) return;
    }
    await new Promise((r) => {
      const go = () => { clearTimeout(timer); events.forEach((e) => v.removeEventListener(e, go)); r(); }, timer = setTimeout(go, 8);
      events.forEach((e) => v.addEventListener(e, go));
    });
  }
}

function pixels(source, w, h) {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const g = c.getContext("2d");
  raw.drawImage.call(g, source, 0, 0, w, h);
  return new Uint32Array(g.getImageData(0, 0, w, h).data.buffer);
}
/** Whether two pictures are the same: no colour more than 3 steps of 255 apart, and hardly any difference on average. */
function same(a, b) {
  let most = 0, sum = 0;
  for (let i = 0; i < a.length; i++) {
    const x = a[i], y = b[i];
    if (x === y) continue;
    for (let s = 0; s < 32; s += 8) { const d = Math.abs(((x >>> s) & 255) - ((y >>> s) & 255)); sum += d; if (d > most) most = d; }
  }
  window.__cutlineVideoDiff = Math.max(window.__cutlineVideoDiff || 0, most);
  return most <= 3 && sum / (a.length * 3) < 0.5;
}

/** Called for every picture, after the page's seek: gets the frame of each video on screen. */
async function prepare() {
  picture++;
  const jobs = [];
  for (const v of document.querySelectorAll("video")) {
    let st = states.get(v);
    if (st && st.src !== v.currentSrc) { giveBack(v, st); states.delete(v); st = null; }
    if (st?.mode === "slow") continue;
    if (!shown(v)) {
      if (st?.reader?.dec && picture - st.used > IDLE) st.reader.close();
      if (st) st.frame = null;
      else if (v.readyState >= 1 && canRead(v)) { takeOver(v); states.set(v, { src: v.currentSrc, mode: "parked", reader: null, frame: null }); }
      continue;
    }
    if (!st) { st = { src: v.currentSrc, mode: "check", reader: null, frame: null }; states.set(v, st); }
    st.used = picture;
    jobs.push((async () => {
      try {
        if (!canRead(v)) throw new Error("not an MP4 in the page's folder, or the page draws it itself");
        if (st.mode === "fast") {
          st.time = v.currentTime;
          st.frame = await st.reader.frameAt(st.time);
          return;
        }
        if (st.mode === "parked") { st.mode = "check"; await unpark(v); }
        if (v.readyState < 2) return; // nothing to compare with yet
        const d = await demux({ id: st.src, name: new URL(st.src).pathname, url: st.src });
        if (!d) throw new Error("can't be read");
        const reader = st.reader = new Reader(d), frame = await reader.frameAt(v.currentTime);
        const w = v.videoWidth, h = v.videoHeight;
        if (frame.displayWidth !== w || frame.displayHeight !== h) throw new Error("another size");
        const real = new raw.VideoFrame(v), off = Math.abs(real.timestamp - frame.timestamp);
        real.close();
        if (off > 1000) throw new Error("another frame"); // a still or plain picture can't show this
        if (!same(pixels(v, w, h), pixels(frame, w, h))) throw new Error("another picture");
        st.time = v.currentTime;
        st.frame = frame;
        takeOver(v);
        st.mode = "fast";
      } catch (e) {
        window.__cutlineRedo = true; // this picture again, with the real video
        giveBack(v, st);
        console.info("Cutline: seeking " + st.src.split("/").pop() + " (" + (e?.message || e) + ")");
      }
    })());
  }
  await Promise.all(jobs);
}

window.__cutlineFast = {
  prepare,
  /** Not seeked for real, so there's no frame of its own to wait for. */
  ours: (v) => ["fast", "parked"].includes(states.get(v)?.mode),
  /** What to draw for a video now: our frame, the video itself, or null when our frame isn't there (yet). */
  source: (v) => { const st = states.get(v); return st?.mode !== "fast" ? v : st.frame && st.time === v.currentTime ? st.frame : null; },
  release: (v) => { const st = states.get(v); if (st?.mode === "fast" || st?.mode === "parked") { giveBack(v, st); window.__cutlineRedo = true; } },
  count: () => { const n = {}; for (const s of states.values()) n[s.mode] = (n[s.mode] || 0) + 1; return n; },
};
