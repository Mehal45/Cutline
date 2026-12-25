// Offline audio mix + frame-by-frame MP4 export with WebCodecs.
import { Muxer, ArrayBufferTarget, StreamTarget } from "mp4-muxer";
import { htmlFrameAt, EXPORT_COPIES } from "./html-clip.js";
import { getState, setState, subscribe, layoutMain, projectDuration } from "./store.js";
import {
  drawFrame, renderLock, clipSpeed, activeClips, activeOverlays, exportFrames, seekClipElement, volumeAt, textSounds, visibleSources, compoundView,
} from "./engine.js";
import { demux, SegmentDecoder } from "./decode.js";
import { interpolate } from "./interp.js";
import { buildChain, needsChain, prepareContext, loudnessGain } from "./audiofx.js";
import { decodeParts } from "./media-audio.js";
import { prepareDuck, duckGain } from "./duck.js";
import { openEarlier } from "./export-update.js";
import { Drawn } from "./export-check.js";
import { loadCutout } from "./segment.js";
import { hasKeys } from "./keyframes.js";
import { openNative, hasNative } from "./native-encoder.js";
import { BrowserWriter } from "./browser-writer.js";
import { openReady, readyFits } from "./ready.js";
import { USUAL, rememberedOrder, stopTest, testing, testMethods, testWhenIdle } from "./export-method.js";
import { hasCurve, sourceSpan, rateSamples } from "./speed.js";

/** Every piece of timeline audio: { item, start, buf-source media } — main clips, overlay layers, audio items. */
function audioSources(project, level = 0) {
  const out = [];
  const ts = project.trackState || {};
  for (const seg of layoutMain(project)) out.push({ item: seg, start: seg.start, main: true, track: "main" });
  for (const o of project.overlays || []) out.push({ item: o, start: o.start, track: `overlay:${o.track ?? 0}` });
  for (const a of project.audio || []) out.push({ item: a, start: a.start, track: `audio:${a.track ?? 0}` });
  for (const a of textSounds(project)) out.push({ item: a, start: a.start, track: "text" });
  // Muted items and muted tracks are left out; a hidden picture track keeps its sound (like most editors).
  const kept = out.filter((s) => !s.item.mute && !ts[s.track]?.muted);
  const flat = [];
  for (const s of kept) {
    const media = project.media[s.item.mediaId];
    if (media?.kind !== "compound") { flat.push(s); continue; }
    if (level >= 6 || !media.sequence) continue;
    // The compound clip's own sounds, cut to the part of it that's used and played at its speed and volume.
    const c = s.item, sp = clipSpeed(c), a = c.in || 0, b = a + c.dur * sp, gain = c.audio?.volume ?? 1;
    for (const n of audioSources(compoundView(project, media, c.id), level + 1)) {
      const x = n.item, lo = Math.max(n.start, a), hi = Math.min(n.start + x.dur, b);
      if (hi - lo < 0.01) continue;
      const xs = clipSpeed(x);
      const { speedCurve: _c, ...rest } = x;
      flat.push({ start: s.start + (lo - a) / sp, track: s.track, item: {
        ...rest, in: (x.in || 0) + (lo - n.start) * xs, dur: (hi - lo) / sp, speed: xs * sp,
        audio: { ...x.audio, volume: (x.audio?.volume ?? 1) * gain },
      } });
    }
  }
  return flat;
}

/** Whether an item's volume is anything other than a constant 100%. */
const shapedVolume = (item) => {
  const au = item.audio || {};
  return (au.volume ?? 1) !== 1 || au.fadeIn > 0 || au.fadeOut > 0 || au.duck > 0 || hasKeys(item, "volume");
};

/** Mixes all timeline audio into one AudioBuffer at `sampleRate` with `channels`. part = [from, to]: only that stretch gets its sound (the rest stays silent). */
export async function mixAudio(project, sampleRate = 48000, channels = 2, part = null) {
  const dur = Math.max(0.1, projectDuration(project));
  const ctx = new OfflineAudioContext(channels, Math.ceil(dur * sampleRate), sampleRate);
  const sources = audioSources(project).filter((s) => !part || (s.start < part[1] + 0.5 && s.start + s.item.dur > part[0] - 0.5));
  await prepareDuck(project);
  if (sources.some((s) => needsChain(s.item.audio))) await prepareContext(ctx);
  const used = new Map(); // mediaId -> the parts of it that are heard
  for (const { item } of sources) { const l = used.get(item.mediaId) || []; l.push([item.in || 0, (item.in || 0) + sourceSpan(item)]); used.set(item.mediaId, l); }
  const parts = new Map();
  for (const [id, ranges] of used) if (project.media[id]) parts.set(id, await decodeParts(project.media[id], ranges));
  for (const { item, start } of sources) {
    const buf = parts.get(item.mediaId)?.(item.in || 0);
    if (!buf) continue;
    const at = (item.in || 0) - (buf.from || 0); // where the clip starts inside the decoded part
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const gain = ctx.createGain();
    const end = start + item.dur;
    if (!shapedVolume(item)) {
      // Short fades at cuts avoid clicks.
      gain.gain.setValueAtTime(0, start);
      gain.gain.linearRampToValueAtTime(1, start + 0.01);
      gain.gain.setValueAtTime(1, Math.max(start + 0.01, end - 0.01));
      gain.gain.linearRampToValueAtTime(0, end);
    } else {
      // Volume keyframes and fades, sampled at 200 Hz, with the same anti-click ramps at the ends.
      const n = Math.max(2, Math.ceil(item.dur * 200));
      const curve = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const lt = (i / (n - 1)) * item.dur;
        const edge = Math.min(1, lt / 0.01, (item.dur - lt) / 0.01);
        curve[i] = Math.max(0, volumeAt(item, lt) * duckGain(project, item, start + lt) * Math.max(0, edge));
      }
      gain.gain.setValueAtTime(0, 0);
      gain.gain.setValueCurveAtTime(curve, start, Math.max(0.001, item.dur));
    }
    const speed = clipSpeed(item);
    const span = sourceSpan(item);
    const level = item.audio?.normalize ? loudnessGain(buf, at, at + span) : 1;
    src.connect(gain);
    if (needsChain(item.audio) || level !== 1) {
      const chain = buildChain(ctx, item.audio || {}, level);
      gain.connect(chain.input);
      chain.output.connect(ctx.destination);
    } else {
      gain.connect(ctx.destination);
    }
    // Speed changes pitch in the offline mix (the live preview keeps pitch).
    if (hasCurve(item)) {
      src.playbackRate.setValueAtTime(rateSamples(item, 2)[0], 0);
      src.playbackRate.setValueCurveAtTime(rateSamples(item, Math.ceil(item.dur * 100)), start, Math.max(0.001, item.dur));
    } else src.playbackRate.value = speed;
    src.start(start, Math.max(0, at), span);
  }
  return ctx.startRendering();
}

async function pickAudioCodec(sampleRate, numberOfChannels) {
  for (const [codec, muxCodec] of [["mp4a.40.2", "aac"], ["opus", "opus"]]) {
    const cfg = { codec, sampleRate, numberOfChannels, bitrate: 160_000 };
    if ((await AudioEncoder.isConfigSupported(cfg)).supported) return { cfg, muxCodec };
  }
  return null;
}

/** Video codecs offered in the export dialog, best-compatibility first. */
export const VIDEO_CODECS = {
  avc: { label: "H.264 (plays everywhere)", strings: ["avc1.640034", "avc1.640033", "avc1.640028", "avc1.4d0028", "avc1.42e034", "avc1.42e028", "avc1.42001f"] },
  hevc: { label: "HEVC / H.265 (smaller files)", strings: ["hvc1.1.6.L153.B0", "hvc1.1.6.L150.B0", "hvc1.1.6.L123.B0", "hev1.1.6.L123.B0"] },
  av1: { label: "AV1 (smallest, newer devices)", strings: ["av01.0.12M.08", "av01.0.08M.08", "av01.0.05M.08", "av01.0.04M.08"] },
  vp9: { label: "VP9", strings: ["vp09.00.50.08", "vp09.00.41.08", "vp09.00.40.08", "vp09.00.31.08"] },
};

export const QUALITY = {
  max: { label: "Maximum", bpp: 0.3 },
  high: { label: "High", bpp: 0.13 },
  standard: { label: "Standard", bpp: 0.08 },
  small: { label: "Small file", bpp: 0.045 },
  custom: { label: "Custom bitrate…" },
};

/** Video bitrate in bits/s. `customKbps` is used when quality is "custom" (e.g. 40000 = 40 Mbps). */
export function bitrateFor(width, height, fps, quality = "high", customKbps) {
  if (quality === "custom" && customKbps > 0) return Math.round(customKbps * 1000);
  return Math.round(Math.min(200e6, Math.max(1.5e6, width * height * fps * (QUALITY[quality]?.bpp ?? 0.13))));
}

async function pickVideoCodec(codec, width, height, fps, bitrate, software = false, hardware = false) {
  for (const s of VIDEO_CODECS[codec].strings) {
    const accel = software ? "prefer-software" : hardware ? "prefer-hardware" : null;
    const cfg = { codec: s, width, height, bitrate, framerate: fps, ...(accel ? { hardwareAcceleration: accel } : {}) };
    try { if ((await VideoEncoder.isConfigSupported(cfg)).supported) return cfg; } catch { /* next */ }
  }
  return null;
}

/** Which codecs this computer can encode at a size (for the export dialog). */
export async function supportedCodecs(width, height, fps) {
  const out = {};
  for (const k of Object.keys(VIDEO_CODECS)) out[k] = !!(await pickVideoCodec(k, width, height, fps, bitrateFor(width, height, fps)));
  return out;
}

/**
 * Makes the frame for time t available to drawFrame: decoded VideoFrames where possible,
 * otherwise an exactly-seeked <video>. Decoders of clips and layers that have ended are closed.
 */
const interpCanvases = new Map(); // item id -> 2d context holding its interpolated picture

/** Copies an interpolated picture out of the shared GPU canvas (several clips can be visible at once). */
function keepPicture(id, src) {
  let c = interpCanvases.get(id);
  if (!c) { c = new OffscreenCanvas(src.width, src.height).getContext("2d"); interpCanvases.set(id, c); }
  if (c.canvas.width !== src.width || c.canvas.height !== src.height) { c.canvas.width = src.width; c.canvas.height = src.height; }
  c.drawImage(src, 0, 0);
  return c.canvas;
}

/**
 * Picks (or makes) the picture each video shows at export time t. With `smooth` = { method, blur, fps }, frames
 * that fall between two real frames are interpolated, and `blur` (0..1 of a frame) adds motion blur.
 */
async function prepareFrame(project, t, decoders, smooth, nextT = null, htmlScale = 1, htmlCopies = 1, pics = exportFrames) {
  const visible = visibleSources(project, t);
  const live = new Set(visible.flatMap((c) => [c.item.id, c.item.id + "#matte", c.item.id + "#alpha"]));
  for (const [id, dec] of decoders) {
    if (!live.has(id)) { dec?.close(); decoders.delete(id); pics.delete(id); }
  }
  // HTML layers are drawn by their own pages: ask all of them at once, while the videos decode.
  const htmlJobs = visible.filter((c) => c.media?.kind === "html").map((c) => htmlFrameAt(c.media, c.sourceTime, htmlScale, htmlCopies).then((b) => [c.item.id, b]));
  for (const c of visible) {
    const media = c.media;
    if (!media || media.kind === "audio") continue;
    if (media.kind === "html") continue;
    if (media.kind !== "video") { await seekClipElement(c.item, media, 0); continue; }
    if (!decoders.has(c.item.id)) {
      const d = await demux(media);
      decoders.set(c.item.id, d ? new SegmentDecoder(d, c.sourceTime) : null);
    }
    const dec = decoders.get(c.item.id);
    let frame = null;
    if (dec && smooth && smooth.method !== "off") {
      try {
        const { a, b, alpha } = await dec.pairAt(c.sourceTime);
        frame = a;
        if (a && b) {
          // Blur covers `blur` of an output frame, in units of the gap between the two real frames.
          const gap = (b.timestamp - a.timestamp) / 1e6;
          const span = smooth.blur > 0 ? Math.min(1, (smooth.blur * clipSpeed(c.item)) / smooth.fps / gap) : 0;
          // Only when the export has more frames than the clip (higher frame rate or slow motion).
          const upsampling = clipSpeed(c.item) / smooth.fps < gap * 0.95;
          if (upsampling && ((alpha > 0.02 && alpha < 0.98) || span > 0)) {
            const pic = interpolate(a, b, alpha, { method: smooth.method, span });
            if (pic) frame = keepPicture(c.item.id, pic);
          }
        }
      } catch {
        dec.close();
        decoders.set(c.item.id, null);
      }
    } else if (dec) {
      try {
        frame = await dec.frameAt(c.sourceTime);
      } catch {
        dec.close();
        decoders.set(c.item.id, null); // fall back to seeking for the rest of this clip
      }
    }
    if (frame) pics.set(c.item.id, frame);
    else {
      pics.delete(c.item.id);
      await seekClipElement(c.item, media, c.sourceTime);
    }
    // Transparent WebM (VP8/VP9 alpha): the alpha pictures are decoded in step with the colour ones.
    const own = await demux(media);
    if (own?.alpha) {
      const ak = c.item.id + "#alpha";
      if (!decoders.has(ak)) decoders.set(ak, new SegmentDecoder(own.alpha, c.sourceTime));
      const af = await decoders.get(ak).frameAt(c.sourceTime).catch(() => null);
      if (af) pics.set(ak, af); else pics.delete(ak);
    }
    // A mask video for this clip (matte cut-out, or the speaker's mask for texts behind the person).
    const matteId = c.item.cutout?.mode === "matte" ? c.item.cutout.mediaId : c.item.personMatte?.mediaId;
    const matte = matteId && project.media[matteId];
    if (matte) {
      const mk = c.item.id + "#matte";
      if (!decoders.has(mk)) { const d = await demux(matte); decoders.set(mk, d ? new SegmentDecoder(d, c.sourceTime) : null); }
      const md = decoders.get(mk);
      const mf = md && await md.frameAt(c.sourceTime).catch(() => null);
      if (mf) pics.set(mk, mf); else pics.delete(mk);
    }
  }
  for (const [id, b] of await Promise.all(htmlJobs)) pics.set(id, b);
  // Start the next frame's HTML pictures now; they're ready by the time this frame is encoded.
  // (nextT: one time or a list; each page has several windows, so several frames are seeked at once.)
  for (const nt of [].concat(nextT ?? [])) {
    for (const c of visibleSources(project, nt)) if (c.media?.kind === "html") htmlFrameAt(c.media, c.sourceTime, htmlScale, htmlCopies).catch(() => {});
  }
}

/**
 * Renders the project to an MP4 Blob. `onProgress(0..1)` is called per frame.
 * opts = { width, height, fps, codec: "avc"|"hevc"|"av1"|"vp9", quality } (defaults: project size, H.264, high).
 */
export async function exportMp4(project, onProgress, signal, opts = {}) {
  asked++; // from here on nothing is made in advance: two at once would draw into each other's pictures
  try {
    await stopReady();
    return await exportAny(project, onProgress, signal, opts);
  } finally { asked--; }
}

let sound = null; // { project, mix }: the whole video's sound, mixed while the export window is open

/** The export window opened (or closed: null): the sound is mixed while the person picks a name. */
export function prepareSound(project) {
  if (!project || projectDuration(project) <= 0) { sound = null; return; }
  if (sound?.project === project) return;
  const mix = mixAudio(project, 48000, 2, [0, projectDuration(project)]);
  mix.catch(() => {}); // the export mixes it again and reports what's wrong
  sound = { project, mix };
}
let asked = 0; // exports the person is waiting for

async function exportAny(project, onProgress, signal, opts) {
  // Draft (review copies): half size, small file; HTML layers are drawn at that size too.
  if (opts.draft) {
    const k = Math.min(1, 960 / Math.max(project.width, project.height));
    opts = { quality: "small", ...opts, width: opts.width ?? Math.round(project.width * k / 2) * 2, height: opts.height ?? Math.round(project.height * k / 2) * 2 };
  }
  // The quickest way on this computer first (see export-method.js). Whatever goes wrong there, the next one takes over.
  let ways = opts.software ? ["software"] : await waysFor(project, signal, opts);
  while (ways.length) {
    const way = ways[0], state = {};
    try {
      return await exportOnce(project, onProgress, signal, { ...opts, native: way === "native", software: way === "software", state });
    } catch (e) {
      if (e?.name === "AbortError") throw e;
      if (state.kept) { // with pieces made in advance: once more, all made new
        console.warn("Export: again without the pieces made in advance", e);
        opts = { ...opts, ready: false };
        await opts.sink?.restart?.();
        continue;
      }
      ways = ways.slice(1);
      if (way !== "native" || !state.native) {
        // No fast writer here: that was the browser's encoder. It sometimes stops part-way (driver hiccup).
        if (way === "native") ways = ways.filter((w) => w !== "browser");
        if (!/encode|encoder|codec/i.test(String(e?.message || e))) throw e;
      }
      if (!ways.length) throw e;
      console.warn(`Export: ${way} failed, trying ${ways[0]}`, e);
      await opts.sink?.restart?.();
    }
  }
}

/** What the encoders are asked for in this export. */
function writerJob(project, opts) {
  const codec = opts.codec ?? "avc", width = opts.width ?? project.width, height = opts.height ?? project.height, fps = opts.fps ?? project.fps;
  const cfg = { codec, width, height, fps, bitrate: bitrateFor(width, height, fps, opts.quality, opts.customKbps) };
  const pick = (software, hardware) => pickVideoCodec(codec, width, height, fps, cfg.bitrate, software, hardware);
  return { cfg, configFor: async (software) => (!software && opts.encoder === "hardware" && await pick(false, true)) || pick(software) };
}

/** The order to try the ways of writing. An export long enough to be worth it tests this computer first (once). */
async function waysFor(project, signal, opts) {
  await stopTest();
  if (opts.base || opts.native === false) return ["browser", "software"];
  if (opts.encoder === "hardware") return USUAL; // the person's own choice
  const { cfg, configFor } = writerJob(project, opts);
  const known = await rememberedOrder(cfg).catch(() => USUAL);
  if (known) return known;
  const seconds = Math.min(projectDuration(project), opts.to ?? Infinity) - (+opts.from || 0);
  if (!signal || seconds < 60 || opts.ready) return USUAL; // scripts (no signal) and short videos don't wait for a test
  renderLock.exporting = true; // nothing else may use the graphics card meanwhile
  try { return await testMethods(cfg, configFor, signal); }
  finally { renderLock.exporting = false; if (signal.aborted) throw new DOMException("Export cancelled", "AbortError"); }
}

/** Finds this computer's quickest way in a quiet moment, so the first export needn't. choice() = the export settings of now. */
export function prepareExports(choice) {
  testWhenIdle(() => {
    const s = getState();
    return !s.playing && !asked && !making && !renderLock.exporting && !document.hidden && !Object.values(s.proxies || {}).some((x) => x.state === "building");
  }, () => {
    const o = choice();
    return o && projectDuration(o.project) > 0 ? writerJob(o.project, o) : null;
  });
}

let making = null; // { stop, done }: pieces being made in advance right now

/** Ends the making of pieces and waits until the graphics card is free again. */
export async function stopReady() { making?.stop.abort(); renderLock.making = false; await making?.done; }

/**
 * Makes the export in advance while the person isn't doing anything: starts a moment after the last click, key or
 * change, and stops at once when they go on. choice() = the project and the export settings of now, or null.
 */
export function readyWhenIdle(choice) {
  if (!readyFits()) return;
  let touched = performance.now(), last = null, finished = "", failures = 0, plugged = true, seen = getState();
  const touch = () => { touched = performance.now(); making?.stop.abort(); renderLock.making = false; };
  for (const e of ["pointerdown", "keydown", "wheel"]) window.addEventListener(e, touch, { passive: true, capture: true });
  document.addEventListener("visibilitychange", touch); // a phone must stop when the app is out of sight
  subscribe(() => {
    const s = getState();
    if (s.project !== seen.project || s.time !== seen.time || s.playing !== seen.playing || s.hoverTime !== seen.hoverTime) touch();
    seen = s;
  });
  navigator.getBattery?.().then((b) => { const f = () => { plugged = b.charging || b.level > 0.4; if (!plugged && making) touch(); }; b.addEventListener("chargingchange", f); b.addEventListener("levelchange", f); f(); }, () => {});
  setInterval(async () => {
    const s = getState();
    if (making || asked || failures > 2 || !plugged || s.playing || s.home || renderLock.exporting || testing() || document.hidden || performance.now() - touched < 1500
      || Object.values(s.proxies || {}).some((x) => x.state === "building")) return;
    const o = choice();
    if (!o || projectDuration(o.project) <= 0) return;
    const { project, ...how } = o, key = JSON.stringify(how);
    if (last === s.project && finished === key) return; // (inside a compound clip the whole project is a new object each time)
    const stop = new AbortController();
    const done = makeReady(project, how, stop.signal, (part) => { if (getState().readyPart !== part) setState({ readyPart: part }); })
      .then(() => { if (!stop.signal.aborted) { last = s.project; finished = key; failures = 0; } }, (e) => { failures++; console.warn("Preparing the export", e); })
      .finally(() => { making = null; });
    making = { stop, done };
  }, 500);
}

/** A part-frame at the end still gets its frame, but 2383.00002 (a rounded length) is 2383 frames, not 2384. */
export const frameCount = (duration, fps) => Math.max(1, Math.ceil(duration * fps - 0.01));

/** Waits until the encoder takes a frame. A graphics driver that has stopped never does: that's an error, not a wait for ever. */
function encoderStep(venc, failed, limit = 60000) {
  return new Promise((resolve, reject) => {
    const end = Date.now() + limit;
    const next = () => { clearInterval(timer); venc.removeEventListener("dequeue", next); resolve(); };
    const timer = setInterval(() => {
      if (!failed() && venc.state !== "closed" && Date.now() < end) return;
      clearInterval(timer);
      venc.removeEventListener("dequeue", next);
      reject(failed() || new Error("The video encoder stopped (the graphics card didn't answer)"));
    }, 1000);
    venc.addEventListener("dequeue", next);
  });
}

const bytesOf = (b) => (b instanceof Uint8Array ? b : b ? new Uint8Array(b.buffer ?? b, b.byteOffset ?? 0, b.byteLength) : new Uint8Array(0));
/** What the file says about the pictures: the codec's name and the colours. */
const infoOf = ({ decoderConfig: d }) => {
  const c = d.colorSpace;
  return { codec: d.codec, ...(c ? { colorSpace: { primaries: c.primaries, transfer: c.transfer, matrix: c.matrix, fullRange: c.fullRange } } : {}) };
};
const wayName = (fast, opts) => (fast ? "native" : opts.encoder === "hardware" ? "browser-hardware" : "browser");

/**
 * Puts the packets of an export in order: new ones from the encoder, whole pieces from ready.js in between. New pieces
 * are kept for the next export as soon as they're whole.
 */
class Pieces {
  constructor(o) { Object.assign(this, o); this.packets = new Map(); this.next = 0; this.error = null; this.config = null; this.told = false; this.job = Promise.resolve(); this.saving = new Set(); }
  put(n, data, key, meta) {
    if (meta) this.sameSetup(meta.decoderConfig.description, infoOf(meta));
    if (this.ready && n % this.ready.G === 0 && !key) { // this encoder starts groups where it likes: nothing can be joined
      if (this.kept.size) throw new Error("The video encoder didn't start a new group");
      this.loose = true;
    }
    this.packets.set(n, [data, key, meta]);
    this.pump().catch(() => {});
  }
  /** Pieces only fit together when the encoder was set up the same way each time. */
  sameSetup(config, info) {
    this.info ||= info;
    config = bytesOf(config);
    this.config ||= config;
    if (config.length !== this.config.length || config.some((v, i) => v !== this.config[i])) throw new Error("The pieces made in advance don't fit this export");
  }
  pump() { return (this.job = this.job.then(() => this.drain()).catch((e) => { this.error ||= e; throw this.error; })); }
  async drain() {
    const { ready, frames } = this;
    while (this.next < frames) {
      const k = ready ? Math.floor(this.next / ready.G) : -1;
      if (this.kept.has(k)) {
        const piece = await ready.read(k), first = this.next;
        if (!piece) throw new Error("A piece made in advance can't be read");
        this.sameSetup(piece.config, piece.info);
        for (const [i, t] of piece.thumbs) this.drawn.add(first + i, t, piece.luma);
        for (let i = 0; i < piece.packets.length; i++) await this.write(piece.packets[i], i === 0, first + i);
        this.next += piece.packets.length;
        continue;
      }
      const p = this.packets.get(this.next);
      if (!p) return;
      await this.write(p[0], p[1], this.next);
      this.next++;
      if (!ready) this.packets.delete(this.next - 1);
      else if (this.next % ready.G === 0 || this.next === frames) this.keep(k);
    }
  }
  write(data, key, n) {
    const meta = this.told ? undefined : { decoderConfig: { ...this.info, codedWidth: this.width, codedHeight: this.height, ...(this.config?.length ? { description: this.config } : {}) } };
    this.told = true;
    return this.add(data, key, n, meta);
  }
  keep(k) {
    const { ready, drawn } = this, first = k * ready.G, packets = [], thumbs = [];
    for (let i = first; i < this.next; i++) { packets.push(this.packets.get(i)?.[0]); this.packets.delete(i); }
    // The tiny copies for the check come from other threads, a moment after the packets.
    if (this.loose) return;
    const job = new Promise((r) => setTimeout(r, 300)).then(() => {
      drawn.settle();
      for (let i = 0; i < packets.length; i++) if (drawn.thumbs.has(first + i)) thumbs.push([i, drawn.thumbs.get(first + i)]);
      return ready.keep(k, { config: this.config, info: this.info, packets, thumbs, luma: drawn.luma });
    }).catch((e) => console.warn("keeping a piece", e)).finally(() => this.saving.delete(job));
    this.saving.add(job);
  }
  async finish() {
    await this.pump();
    if (this.next < this.frames) throw new Error("The video encoder left pictures out");
  }
}

/**
 * Makes missing pieces of the export in advance until `signal` says stop. Returns the part of the video that is ready
 * (0..1). Uses exactly the drawing and the encoder of a real export.
 */
export async function makeReady(project, opts, signal, onPart) {
  const { cfg, configFor } = writerJob(project, opts);
  const order = opts.encoder === "hardware" ? USUAL : (await rememberedOrder(cfg).catch(() => null)) || USUAL;
  if (order[0] === "software") return 0;
  const fast = order[0] === "native" && await hasNative(cfg);
  const ready = await openReady(project, { ...cfg, way: wayName(fast, opts) });
  if (!ready) return 0;
  onPart?.(ready.part());
  const todo = ready.missing();
  const vcfg = fast || !todo.length ? null : await configFor(false);
  if (!todo.length || signal.aborted || !(fast || vcfg)) return ready.part();
  const usesCutout = [...project.main, ...(project.overlays || [])].some((x) => x.cutout?.mode === "person") || ((project.texts || []).some((x) => x.behind) && !project.main.every((x) => x.personMatte));
  if (usesCutout && !(await loadCutout())) return ready.part();
  const frames = frameCount(projectDuration(project), cfg.fps), decoders = new Map(), drawn = new Drawn(cfg.fps, frames);
  const canvas = new OffscreenCanvas(cfg.width, cfg.height), ctx = canvas.getContext("2d");
  const packets = new Map(), saving = [];
  let config = null, info = null, native = null;
  const pics = new Map(); // its own: the preview must never see them
  try {
    const packet = (data, key, n, meta) => {
      if (meta) { config = bytesOf(meta.decoderConfig.description); info = infoOf(meta); }
      if (n % ready.G === 0 && !key) throw new Error("The video encoder didn't start a new group");
      packets.set(n, data);
      const k = Math.floor(n / ready.G), first = k * ready.G, end = Math.min(frames, first + ready.G);
      if (n !== end - 1) return;
      const list = [];
      for (let i = first; i < end; i++) { list.push(packets.get(i)); packets.delete(i); }
      saving.push(new Promise((r) => setTimeout(r, 300)).then(() => {
        drawn.settle();
        const thumbs = [];
        for (let i = first; i < end; i++) if (drawn.thumbs.has(i)) { thumbs.push([i - first, drawn.thumbs.get(i)]); drawn.thumbs.delete(i); }
        return ready.keep(k, { config, info, packets: list, thumbs, luma: drawn.luma });
      }).then(() => onPart?.(ready.part())).catch((e) => console.warn("making a piece", e)));
    };
    native = fast ? await openNative(cfg, drawn, packet) : new BrowserWriter(vcfg, cfg.fps, drawn, packet);
    if (!native || signal.aborted || asked || renderLock.exporting) return ready.part();
    renderLock.making = true; // the still preview needn't be drawn again and again meanwhile (touch() ends that at once)
    for (const [j, k] of todo.entries()) {
      if (j && k !== todo[j - 1] + 1) { decoders.forEach((d) => d?.close()); decoders.clear(); pics.clear(); }
      for (let i = k * ready.G; i < Math.min(frames, (k + 1) * ready.G); i++) {
      if (signal.aborted) return ready.part();
      const t = i / cfg.fps;
      await prepareFrame(project, t, decoders, null, [], 1, 1, pics);
      if (signal.aborted) return ready.part();
      if ([...decoders.values()].includes(null)) return ready.part(); // a file only the preview's own player can show
      renderLock.exporting = true;
      for (const [id, pic] of pics) exportFrames.set(id, pic);
      try { drawFrame(ctx, project, t); } finally { exportFrames.clear(); renderLock.exporting = false; }
      await native.encode(canvas, i % ready.G === 0, i);
      }
    }
    await native.flush();
  } finally {
    native?.close();
    renderLock.making = false;
    decoders.forEach((d) => d?.close());
    await Promise.all(saving);
  }
  return ready.part();
}

async function exportOnce(project, onProgress, signal, opts = {}) {
  const width = opts.width ?? project.width, height = opts.height ?? project.height, fps = opts.fps ?? project.fps;
  // opts.from / opts.to (seconds): export only that part, e.g. to re-make just the stretch that changed.
  const from = Math.max(0, +opts.from || 0);
  const duration = Math.max(0, Math.min(projectDuration(project), opts.to ?? Infinity) - from);
  if (duration <= 0) throw new Error("Nothing to export — add a clip first.");

  const codec = opts.codec ?? "avc";
  const bitrate = bitrateFor(width, height, fps, opts.quality, opts.customKbps);
  const vcfg = (await pickVideoCodec(codec, width, height, fps, bitrate, opts.software, opts.encoder === "hardware"))
    || (opts.encoder === "hardware" ? await pickVideoCodec(codec, width, height, fps, bitrate) : null); // no GPU encoder for this format
  if (!vcfg) {
    if (await pickVideoCodec(codec, width, height, fps, 8e6)) {
      throw new Error(`This computer's ${VIDEO_CODECS[codec].label.split(" (")[0]} encoder doesn't accept ${Math.round(bitrate / 1000).toLocaleString()} kbps at ${width}×${height}. Try a lower bitrate.`);
    }
    if (codec === "avc") throw new Error("This browser cannot encode H.264 video. Try Chrome or Edge.");
    throw new Error(`This computer can't encode ${VIDEO_CODECS[codec].label.split(" (")[0]} at ${width}×${height}. Pick H.264 or a smaller size.`);
  }
  // The built-in person model is needed only where no mask video is given.
  const usesCutout = [...project.main, ...(project.overlays || [])].some((x) => x.cutout?.mode === "person")
    || ((project.texts || []).some((x) => x.behind) && !project.main.every((x) => x.personMatte));
  if (usesCutout && !(await loadCutout())) throw new Error("Background removal couldn't load (check your internet connection).");
  const audio = await pickAudioCodec(48000, 2);
  // Desktop: the file is written to disk as it's made (opts.sink), so long or high-bitrate videos never have
  // to fit in memory. Browser: the whole file is built in memory, then downloaded.
  const sink = opts.sink;
  let writing = Promise.resolve(), queued = 0, writeError = null;
  const target = sink
    ? new StreamTarget({
      chunked: true, chunkSize: 8 * 2 ** 20,
      onData: (data, position) => {
        const copy = data.slice();
        queued += copy.byteLength;
        writing = writing.then(() => sink.write(copy, position)).then(() => { queued -= copy.byteLength; }, (e) => { writeError ||= e; });
      },
    })
    : new ArrayBufferTarget();
  const muxer = new Muxer({
    target,
    video: { codec, width, height, frameRate: fps },
    audio: audio ? { codec: audio.muxCodec, numberOfChannels: 2, sampleRate: 48000 } : undefined,
    fastStart: sink ? false : "in-memory",
  });

  let encodeError = null;
  const frames = frameCount(duration, fps);
  // opts.base = an earlier export of this project (a path), opts.ranges = [[from, to], ...] seconds that changed.
  const earlier = opts.base ? await openEarlier(opts.base, (opts.ranges || []).map(([a, b]) => [a - from, b - from]), { frames, fps, width, height }) : null;
  const drawn = new Drawn(fps, frames);
  // A part put into an earlier video needs pauses in the encoder: that stays with the browser's.
  const cfg = { codec, width, height, fps, bitrate };
  const smoothing = !!opts.smooth && opts.smooth.method !== "off";
  // Pieces of this video that were made before (ready.js) are copied, only the others are drawn.
  const fast = !!opts.native && !earlier && await hasNative(cfg);
  const ready = opts.ready && !opts.software && !earlier && from === 0 && !smoothing && Number.isInteger(fps) ? await openReady(project, { ...cfg, way: wayName(fast, opts) }).catch(() => null) : null;
  const kept = new Set();
  if (ready) for (let k = 0; k * ready.G < frames; k++) if (ready.has(k)) kept.add(k);
  if (kept.size && opts.state) opts.state.kept = true;
  const lay = new Pieces({ ready, kept, frames, fps, drawn, codec, width, height,
    add: async (data, key, n, meta) => {
      if (queued > 96 * 2 ** 20) await writing;
      muxer.addVideoChunkRaw(data, key ? "key" : "delta", Math.round((n * 1e6) / fps), Math.round(1e6 / fps), meta);
    } });
  const all = !!ready && kept.size * ready.G >= frames;
  const packet = (data, key, n, meta) => lay.put(n, data, key, meta);
  let native = fast && !all ? await openNative(cfg, drawn, packet) : null;
  if (native && opts.state) opts.state.native = true;
  if (ready && !fast && !all) native = new BrowserWriter(vcfg, fps, drawn, packet);
  if (kept.size && !all && !native) throw new Error("The fast video encoder isn't available");
  const venc = native || all ? null : new VideoEncoder({
    output: (chunk, meta) => {
      try { earlier?.check(meta?.decoderConfig); } catch (e) { encodeError ||= e; return; }
      muxer.addVideoChunk(chunk, meta);
    },
    error: (e) => (encodeError = e),
  });
  venc?.configure(vcfg);

  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext("2d");
  if (opts.made) Object.assign(opts.made, { writer: native ? native.name : all ? "made in advance" : "browser", frames, fps, from, drawn, copied: kept.size ? Math.min(frames, kept.size * ready.G) : earlier ? earlier.fresh.reduce((n, x) => n + !x, 0) : 0 });
  // The audio is mixed while the first pictures are drawn, then encoded alongside the video (a little ahead of it),
  // so the file can be written out as it goes.
  const a0 = Math.round(from * 48000);
  let aenc = null, audioAt = a0, mix = null, L, R, mixError = null, mixing = null;
  if (audio) {
    const mixNow = () => mixAudio(project, 48000, 2, [from, from + duration]);
    const whole = sound?.project === project && from === 0 && duration === projectDuration(project);
    mixing = (whole ? sound.mix.catch(mixNow) : mixNow()).then((m) => { mix = m; L = m.getChannelData(0); R = m.getChannelData(1); }, (e) => { mixError = e; });
    aenc = new AudioEncoder({ output: (chunk, meta) => muxer.addAudioChunk(chunk, meta), error: (e) => (encodeError = e) });
    aenc.configure(audio.cfg);
  }
  const encodeAudioUntil = (sec) => {
    if (!aenc || !mix) return;
    const end = Math.min(mix.length, a0 + Math.ceil(Math.min(sec, duration) * 48000));
    const block = 4800;
    while (audioAt < end) {
      const n = Math.min(block, end - audioAt);
      const planar = new Float32Array(n * 2);
      planar.set(L.subarray(audioAt, audioAt + n), 0);
      planar.set(R.subarray(audioAt, audioAt + n), n);
      const data = new AudioData({
        format: "f32-planar", sampleRate: 48000, numberOfFrames: n, numberOfChannels: 2,
        timestamp: Math.round(((audioAt - a0) / 48000) * 1e6), data: planar,
      });
      aenc.encode(data);
      data.close();
      audioAt += n;
    }
  };
  const decoders = new Map(); // item id -> SegmentDecoder | null (null = seek fallback)
  const smooth = opts.smooth && opts.smooth.method !== "off" ? { ...opts.smooth, fps } : null;
  // HTML layers are captured at the output size (a 540-wide draft captures a quarter of the pixels).
  const htmlScale = Math.min(1, Math.max(width / project.width, height / project.height));
  renderLock.exporting = true;
  try {
    for (let i = 0; i < frames; i++) {
      if (signal?.aborted) throw new DOMException("Export cancelled", "AbortError");
      if (encodeError) throw encodeError;
      if (writeError) throw writeError;
      if (mixError) throw mixError;
      if (lay.error) throw lay.error;
      const t = from + i / fps;
      encodeAudioUntil(i / fps + 1);
      if (ready && kept.has(Math.floor(i / ready.G))) {
        i += ready.G - 1;
        decoders.forEach((d) => d?.close()); // the next picture is somewhere else in the clips
        decoders.clear(); exportFrames.clear();
        if (!native) await lay.pump();
        onProgress?.(Math.min(1, (i + 1) / frames) * 0.99);
        continue;
      }
      if (queued > 96 * 2 ** 20) await writing; // the disk is behind: let it catch up
      if (earlier && !earlier.fresh[i]) { // unchanged: the picture is copied from the earlier video
        if (i && earlier.fresh[i - 1]) await venc.flush();
        if (encodeError) throw encodeError;
        const s = await earlier.sample(i);
        muxer.addVideoChunkRaw(s.data, s.key ? "key" : "delta", Math.round((i * 1e6) / fps), Math.round(1e6 / fps),
          i === 0 ? { decoderConfig: { ...earlier.config, ...(earlier.colorSpace ? { colorSpace: earlier.colorSpace } : {}) } } : undefined);
        onProgress?.((i + 1) / frames * 0.99);
        continue;
      }
      const ahead = [];
      for (let j = 1; j <= EXPORT_COPIES && i + j < frames; j++) if ((!earlier || earlier.fresh[i + j]) && !(ready && kept.has(Math.floor((i + j) / ready.G)))) ahead.push(from + (i + j) / fps);
      await prepareFrame(project, t, decoders, smooth, ahead, htmlScale, EXPORT_COPIES);
      drawFrame(ctx, project, t);
      if (native) {
        await native.encode(canvas, i % (fps * 2) === 0, i);
        onProgress?.((i + 1) / frames * 0.99);
        continue;
      }
      if (encodeError || venc.state === "closed") throw encodeError || new Error("The video encoder stopped");
      const frame = new VideoFrame(canvas, { timestamp: Math.round((i * 1e6) / fps), duration: Math.round(1e6 / fps) });
      venc.encode(frame, { keyFrame: i % (fps * 2) === 0 || (!!earlier && i > 0 && !earlier.fresh[i - 1]) });
      frame.close();
      drawn.look(i, canvas);
      while (venc.encodeQueueSize > 8) await encoderStep(venc, () => encodeError);
      onProgress?.((i + 1) / frames * 0.99);
    }
    await (native || venc)?.flush();
    if (native || all) await lay.finish();
    if (opts.made) opts.made.saved = Promise.all(lay.saving);
    drawn.settle();
    await mixing;
    if (mixError) throw mixError;
  } catch (e) {
    if (aenc && aenc.state !== "closed") aenc.close();
    throw e;
  } finally {
    native?.close();
    if (venc && venc.state !== "closed") venc.close();
    renderLock.exporting = false;
    decoders.forEach((d) => d?.close());
    exportFrames.clear();
    interpCanvases.clear();
  }

  if (aenc) {
    encodeAudioUntil(Infinity);
    await aenc.flush();
    if (encodeError) throw encodeError;
  }
  muxer.finalize();
  if (sink) {
    await writing;
    if (writeError) throw writeError;
    await sink.close();
    onProgress?.(1);
    return null; // the file is on disk
  }
  onProgress?.(1);
  return new Blob([target.buffer], { type: "video/mp4" });
}

/** The timeline's audio as a 16-bit stereo WAV file. */
export async function exportWav(project) {
  if (projectDuration(project) <= 0) throw new Error("Nothing to export — add a clip first.");
  return wavBlob(await mixAudio(project, 48000, 2));
}

/** Encodes an AudioBuffer as a 16-bit PCM WAV Blob. */
export function wavBlob(buf) {
  const ch = buf.numberOfChannels, n = buf.length, sr = buf.sampleRate;
  const data = new DataView(new ArrayBuffer(44 + n * ch * 2));
  const str = (o, s) => [...s].forEach((c, i) => data.setUint8(o + i, c.charCodeAt(0)));
  str(0, "RIFF"); data.setUint32(4, 36 + n * ch * 2, true); str(8, "WAVE");
  str(12, "fmt "); data.setUint32(16, 16, true); data.setUint16(20, 1, true); data.setUint16(22, ch, true);
  data.setUint32(24, sr, true); data.setUint32(28, sr * ch * 2, true); data.setUint16(32, ch * 2, true); data.setUint16(34, 16, true);
  str(36, "data"); data.setUint32(40, n * ch * 2, true);
  const chans = [...Array(ch)].map((_, i) => buf.getChannelData(i));
  let o = 44;
  for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) { data.setInt16(o, Math.max(-1, Math.min(1, chans[c][i])) * 0x7fff, true); o += 2; }
  return new Blob([data.buffer], { type: "audio/wav" });
}

/** The frame at time t as a full-resolution PNG. */
export async function exportFrame(project, t) {
  const canvas = new OffscreenCanvas(project.width, project.height);
  const decoders = new Map();
  asked++;
  await stopReady();
  renderLock.exporting = true;
  try {
    await prepareFrame(project, t, decoders);
    drawFrame(canvas.getContext("2d"), project, t);
  } finally {
    asked--;
    renderLock.exporting = false;
    decoders.forEach((d) => d?.close());
    exportFrames.clear();
  }
  return canvas.convertToBlob({ type: "image/png" });
}
