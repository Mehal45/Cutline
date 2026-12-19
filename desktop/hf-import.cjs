// "Open a HyperFrames project": turns a HyperFrames composition (index.html) into a Cutline project that
// exports in minutes instead of a screenshot render.
//
// - Big footage videos and transparent cut-outs (WebM with alpha) play natively in Cutline. Their position,
//   scale, rotation and opacity are read from the page for every frame (camera moves, punch-ins, shakes).
// - Everything else stays HyperFrames: the page itself becomes HTML-clip layers (desktop/html-clip.cjs). With a
//   cut-out there are two: what paints behind the cut-out, and what paints in front of it.
// - Small videos inside cards stay in the HTML layers, so their masks, corners and borders stay exact.
// - <audio> elements (and videos with data-has-audio) become audio clips.
const fs = require("node:fs");
const path = require("node:path");
const { openHtmlClip, closeHtmlClip, htmlClipEval } = require("./html-clip.cjs");

/** True when a WebM declares an alpha channel (Matroska AlphaMode element 0x53C0 = 1). */
function webmHasAlpha(file) {
  if (!/\.webm$/i.test(file) || !fs.existsSync(file)) return false;
  const fd = fs.openSync(file, "r");
  try {
    const buf = Buffer.alloc(64 * 1024);
    const n = fs.readSync(fd, buf, 0, buf.length, 0);
    for (let i = 0; i < n - 3; i++) if (buf[i] === 0x53 && buf[i + 1] === 0xc0 && buf[i + 2] === 0x81 && buf[i + 3] === 1) return true;
    return false;
  } finally { fs.closeSync(fd); }
}

// Runs in the page: what's in it, and a unique selector for any element.
const SCAN = `(() => {
  const root = document.querySelector("[data-composition-id]") || document.body;
  const sel = (el) => {
    if (el.id) return "#" + CSS.escape(el.id);
    const parts = [];
    for (let e = el; e && e !== document.body && e.parentElement; e = e.parentElement) {
      if (e.id) { parts.unshift("#" + CSS.escape(e.id)); break; }
      parts.unshift(e.tagName.toLowerCase() + ":nth-child(" + ([...e.parentElement.children].indexOf(e) + 1) + ")");
    }
    return parts.join(" > ");
  };
  window.__cutlineSel = sel;
  const num = (el, a, d) => { const v = parseFloat(el.getAttribute(a)); return Number.isFinite(v) ? v : d; };
  const media = [...document.querySelectorAll("video, audio")].map((el) => ({
    sel: sel(el), id: el.id || "", tag: el.tagName.toLowerCase(), src: el.getAttribute("src") || el.querySelector("source")?.getAttribute("src") || "",
    start: num(el, "data-start", 0), dur: num(el, "data-duration", NaN), mediaStart: num(el, "data-media-start", 0),
    volume: num(el, "data-volume", el.volume ?? 1), hasAudio: el.tagName === "AUDIO" || el.getAttribute("data-has-audio") === "true",
    duration: el.duration || 0, vw: el.videoWidth || 0, vh: el.videoHeight || 0,
  }));
  // Scenes: compositions inside the main one, and elements the page names itself (data-marker="Intro").
  const named = [...root.querySelectorAll("[data-composition-id][data-start], [data-composition-src][data-start], [data-marker]")].filter((el) => el !== root)
    .map((el) => ({ t: num(el, "data-start", NaN), label: el.getAttribute("data-marker") || el.getAttribute("data-label") || el.id || el.getAttribute("data-composition-id") || "Scene" }))
    .filter((m) => Number.isFinite(m.t));
  return { markers: named, width: num(root, "data-width", 1920), fps: num(root, "data-fps", 0), height: num(root, "data-height", 1080), duration: num(root, "data-duration", window.__player?.getDuration?.() || 0), media };
})()`;

// Runs in the page: where a video's picture is at the current time (its natural frame mapped through every
// transform), as Cutline's x / y (fractions), scale, rotation (degrees), opacity and crop.
const PLACE = `((selectors, W, H) => {
  const rootRect = (document.querySelector("[data-composition-id]") || document.body).getBoundingClientRect();
  const k = rootRect.width / W || 1;
  return selectors.map((s) => {
    const el = document.querySelector(s);
    if (!el) return null;
    let probe = el.__cutlineProbe;
    if (!probe) {
      probe = document.createElement("div");
      probe.dataset.cutlineProbe = "1";
      probe.style.cssText = "position:absolute;pointer-events:none;visibility:hidden;margin:0;padding:0;border:0";
      for (const [x, y] of [[0, 0], [1, 0], [0, 1]]) {
        const c = document.createElement("i");
        c.style.cssText = "position:absolute;width:0;height:0;left:" + x * 100 + "%;top:" + y * 100 + "%";
        probe.appendChild(c);
      }
      el.parentElement.appendChild(probe);
      el.__cutlineProbe = probe;
    }
    const cs = getComputedStyle(el);
    Object.assign(probe.style, { left: el.offsetLeft + "px", top: el.offsetTop + "px", width: el.offsetWidth + "px", height: el.offsetHeight + "px",
      transform: cs.transform, transformOrigin: cs.transformOrigin });
    const p = [...probe.children].map((c) => { const r = c.getBoundingClientRect(); return [(r.left - rootRect.left) / k, (r.top - rootRect.top) / k]; });
    let opacity = 1, shown = true, blur2 = 0, other = "";
    // A box around the video that cuts part of it off (a rounded card, a strip): only the page can draw it like that.
    const r0 = el.getBoundingClientRect(), on = { l: Math.max(r0.left, rootRect.left), t: Math.max(r0.top, rootRect.top), r: Math.min(r0.right, rootRect.right), b: Math.min(r0.bottom, rootRect.bottom) };
    let cut = false;
    for (let e = el.parentElement; e && !e.hasAttribute("data-composition-id") && e !== document.body; e = e.parentElement) {
      const s3 = getComputedStyle(e);
      if (s3.overflowX === "visible" && s3.overflowY === "visible" && s3.clipPath === "none") continue;
      const b = e.getBoundingClientRect(), m = 2 * k;
      if (b.left > on.l + m || b.top > on.t + m || b.right < on.r - m || b.bottom < on.b - m) cut = true;
    }
    for (let e = el; e && e.nodeType === 1; e = e.parentElement) {
      const s2 = getComputedStyle(e);
      opacity *= parseFloat(s2.opacity);
      if (s2.display === "none" || s2.visibility === "hidden") shown = false;
      // CSS blur on the video or any parent (camera whips): blurs add up like Gaussians.
      if (s2.filter && s2.filter !== "none") for (const m of s2.filter.matchAll(/([a-z-]+)\\(([^)]*)\\)/g)) {
        if (m[1] === "blur") blur2 += parseFloat(m[2]) ** 2; else other ||= m[0];
      }
    }
    return { p, opacity: shown ? opacity : 0, box: [el.offsetWidth, el.offsetHeight], fit: cs.objectFit, blur: Math.sqrt(blur2), other, cut: cut && shown && opacity > 0 && on.r > on.l && on.b > on.t };
  });
})`;

// Runs in the page: which elements paint behind / in front of the cut-out (approximating CSS stacking by
// z-index and document order at each level of the cut-out's ancestor chain).
const SPLIT = `((cutSel) => {
  const cut = document.querySelector(cutSel);
  const root = document.querySelector("[data-composition-id]") || document.body;
  const z = (e) => { const v = parseInt(getComputedStyle(e).zIndex, 10); return Number.isFinite(v) ? v : 0; };
  const above = [], below = [], holders = [];
  for (let node = cut; node && node !== root && node.parentElement; node = node.parentElement) {
    const sibs = [...node.parentElement.children];
    const me = sibs.indexOf(node);
    sibs.forEach((s, i) => {
      if (s === node || /^(SCRIPT|STYLE|TEMPLATE|LINK|META|AUDIO)$/.test(s.tagName) || s.dataset.cutlineProbe) return;
      if (s.tagName === "VIDEO" && s.__cutlineNative) return;
      const isAbove = z(s) > z(node) || (z(s) === z(node) && i > me);
      (isAbove ? above : below).push(window.__cutlineSel(s));
    });
    if (node.parentElement === root) break;
    holders.push(window.__cutlineSel(node.parentElement));
  }
  return { above, below, holders };
})`;

const decompose = (pl, sw, sh, W, H) => {
  const [p0, p1, p3] = pl.p;
  const u = [p1[0] - p0[0], p1[1] - p0[1]], v = [p3[0] - p0[0], p3[1] - p0[1]];
  const bw = Math.hypot(...u), bh = Math.hypot(...v);
  const rot = (Math.atan2(u[1], u[0]) * 180) / Math.PI;
  const cx = p0[0] + (u[0] + v[0]) / 2, cy = p0[1] + (u[1] + v[1]) / 2;
  // The picture inside the box (object-fit), centred, in screen pixels.
  const [boxW, boxH] = pl.box;
  const kx = bw / (boxW || 1);
  let cwBox = boxW, chBox = boxH;
  if (pl.fit === "cover" || pl.fit === "contain") {
    const c = pl.fit === "cover" ? Math.max(boxW / sw, boxH / sh) : Math.min(boxW / sw, boxH / sh);
    cwBox = sw * c; chBox = sh * c;
  }
  const fit = Math.min(W / sw, H / sh);
  const crop = { l: Math.max(0, (cwBox - boxW) / 2 / cwBox), r: Math.max(0, (cwBox - boxW) / 2 / cwBox), t: Math.max(0, (chBox - boxH) / 2 / chBox), b: Math.max(0, (chBox - boxH) / 2 / chBox) };
  // The blur is drawn at the size the video appears (a parent's blur grows with the camera zoom).
  return { x: cx / W, y: cy / H, scale: (cwBox * kx) / (sw * fit), rotation: rot, opacity: pl.opacity, crop, area: bw * bh, blur: pl.blur * kx, other: pl.other };
};

/** Builds the Cutline project (plain object) for a HyperFrames index.html. opts.audio: extra audio file(s). */
async function importHyperframes(indexPath, opts = {}, log = () => {}) {
  indexPath = path.resolve(indexPath);
  const dir = path.dirname(indexPath);
  const full = await openHtmlClip(indexPath, {});
  try {
    // Wait for the media's sizes and lengths.
    let info = null;
    for (let i = 0; i < 100; i++) {
      // Opening the page drew its videos on canvases and hid the videos themselves (html-clip.cjs): measure the page as it was written.
      await htmlClipEval(full.id, `document.querySelectorAll("canvas[data-cutline-video]").forEach((c) => c.remove()); document.querySelectorAll("video[data-cutline-drawn]").forEach((v) => v.removeAttribute("data-cutline-drawn")); 0`);
      info = await htmlClipEval(full.id, SCAN);
      if (info.media.every((m) => m.tag === "audio" ? m.duration > 0 : m.vw > 0)) break;
      await new Promise((r) => setTimeout(r, 150));
    }
    const W = info.width, H = info.height, DUR = info.duration || full.duration, FPS = opts.fps || (info.fps >= 10 && info.fps <= 120 ? info.fps : 30); // the page's own frame rate (data-fps)
    const abs = (src) => path.resolve(dir, decodeURI(src.replace(/^\.?\//, "")));
    const videos = info.media.filter((m) => m.tag === "video" && m.src && fs.existsSync(abs(m.src)));
    for (const v of videos) { v.file = abs(v.src); v.alpha = webmHasAlpha(v.file); if (!Number.isFinite(v.dur)) v.dur = Math.max(0, (v.duration || DUR) - v.mediaStart); }

    // Sample every video's placement on every frame of its time on screen.
    const frames = Math.round(DUR * FPS);
    const tracks = new Map(videos.map((v) => [v.sel, []]));
    for (let f = 0; f < frames; f++) {
      const t = f / FPS;
      const live = videos.filter((v) => t >= v.start - 1e-6 && t < v.start + v.dur);
      if (!live.length) continue;
      await htmlClipEval(full.id, `(window.__hf && typeof window.__hf.seek === "function") ? window.__hf.seek(${t}) : window.__player.renderSeek(${t}); 0`);
      const res = await htmlClipEval(full.id, `${PLACE}(${JSON.stringify(live.map((v) => v.sel))}, ${W}, ${H})`);
      live.forEach((v, i) => { if (!res[i]) return; tracks.get(v.sel).push({ t, ...decompose(res[i], v.vw || W, v.vh || H, W, H) }); if (res[i].cut) v.cut = true; });
      if (f % 150 === 0) log(`PROGRESS_IMPORT ${(f / frames).toFixed(3)}`);
    }

    // Native in Cutline: transparent cut-outs, and footage that fills most of the frame at some point.
    const candidates = videos.filter((v) => v.id && (v.alpha || !v.cut && Math.max(0, ...tracks.get(v.sel).map((s) => s.area)) >= 0.85 * W * H));
    await htmlClipEval(full.id, `${JSON.stringify(candidates.map((v) => v.sel))}.forEach((s) => { const e = document.querySelector(s); if (e) e.__cutlineNative = true; }); 0`);
    // Footage plays natively only when nothing in the page paints under it (Cutline draws it below every
    // layer); a full-screen B-roll on top of the speaker stays in the HTML layer, in its HyperFrames order.
    const footage = [];
    for (const v of candidates.filter((x) => !x.alpha)) {
      const sp = await htmlClipEval(full.id, `${SPLIT}(${JSON.stringify(v.sel)})`);
      if (!sp.below.length) footage.push(v);
      else await htmlClipEval(full.id, `document.querySelector(${JSON.stringify(v.sel)}).__cutlineNative = false; 0`);
    }
    const cutouts = candidates.filter((v) => v.alpha);
    const native = [...footage, ...cutouts];
    const split = cutouts.length ? await htmlClipEval(full.id, `${SPLIT}(${JSON.stringify(cutouts[0].sel)})`) : null;

    const media = {}, main = [], overlays = [], audio = [];
    let n = 0;
    const uid = (p) => `${p}${(++n).toString(36)}`;
    const addMedia = (file, kind, extra = {}) => {
      const id = uid("m");
      media[id] = { id, name: path.basename(file), kind, path: file, size: fs.statSync(file).size, ...extra };
      return id;
    };
    const NOANIM = { in: { type: "none", dur: 0.4 }, out: { type: "none", dur: 0.4 } };
    const keys = (samples, start) => {
      const out = { x: [], y: [], scale: [], rotation: [], opacity: [], blur: [] };
      for (const s of samples) for (const k of Object.keys(out)) out[k].push({ t: +(s.t - start).toFixed(4), v: +s[k].toFixed(5), ease: "linear" });
      // Drop keys that change nothing (a still layer keeps one key).
      for (const k of Object.keys(out)) if (out[k].every((x) => Math.abs(x.v - out[k][0].v) < 1e-4)) out[k] = out[k].slice(0, 1);
      return out;
    };
    const clipFor = (v, track) => {
      const s = tracks.get(v.sel);
      const first = s[0] || { x: 0.5, y: 0.5, scale: 1, rotation: 0, opacity: 1, crop: { l: 0, r: 0, t: 0, b: 0 } };
      const mid = addMedia(v.file, "video", { duration: v.duration || v.dur + v.mediaStart, w: v.vw, h: v.vh });
      const crop = first.crop;
      return {
        id: uid("c"), mediaId: mid, in: v.mediaStart, dur: +v.dur.toFixed(4), start: +v.start.toFixed(4), track, anim: NOANIM, transition: null,
        transform: { x: first.x, y: first.y, scale: first.scale, rotation: first.rotation },
        ...(crop.l + crop.r + crop.t + crop.b > 0.001 ? { crop } : {}),
        keyframes: keys(s, v.start),
        audio: { volume: v.hasAudio ? v.volume : 0 },
      };
    };
    // Footage: the first one from 0 is the main track (texts behind the person work on it); the rest are layers.
    footage.sort((a, b) => a.start - b.start);
    let track = 0;
    for (const v of footage) {
      const c = clipFor(v, track);
      if (!main.length && v.start < 0.05) { delete c.start; delete c.track; main.push(c); } else { overlays.push(c); track++; }
    }
    const html = (layer, tr) => {
      const mid = addMedia(indexPath, "html", { duration: DUR, w: W, h: H, layer });
      overlays.push({ id: uid("c"), mediaId: mid, in: 0, dur: DUR, start: 0, track: tr, anim: NOANIM, transform: { x: 0.5, y: 0.5, scale: 1, rotation: 0 } });
    };
    const drop = native.map((v) => v.id);
    if (split) {
      html({ drop, hide: split.above }, track++);
      for (const v of cutouts) overlays.push(clipFor(v, track));
      track++;
      // The boxes the cut-out sits in are in both layers; in the front one their own background would cover it.
      html({ drop, hide: split.below, clear: split.holders }, track++);
    } else html({ drop, hide: [], ...(native.length ? {} : { opaque: true }) }, track++); // the whole page: with its own background
    // Sound.
    let at = 0;
    for (const a of info.media.filter((m) => m.tag === "audio" && m.src && fs.existsSync(abs(m.src)))) {
      const f = abs(a.src);
      const dur = Number.isFinite(a.dur) ? a.dur : Math.max(0, a.duration - a.mediaStart);
      audio.push({ id: uid("a"), mediaId: addMedia(f, "audio", { duration: a.duration, w: 0, h: 0 }), track: at++, start: a.start, in: a.mediaStart, dur, audio: { volume: a.volume } });
    }
    for (const f of [].concat(opts.audio || [])) {
      const file = path.resolve(f);
      audio.push({ id: uid("a"), mediaId: addMedia(file, "audio", { duration: DUR, w: 0, h: 0 }), track: at++, start: 0, in: 0, dur: DUR, audio: { volume: 1 } });
    }
    const markers = [];
    for (const m of [...(info.markers || [])].sort((a, b) => a.t - b.t)) {
      if (m.t < DUR && !markers.some((x) => Math.abs(x.t - m.t) < 0.02)) markers.push({ id: uid("k"), t: +m.t.toFixed(4), label: String(m.label).slice(0, 60) });
    }
    log(`IMPORTED ${footage.length} footage, ${cutouts.length} cut-out, ${split ? 2 : 1} HTML layer(s), ${audio.length} audio`);
    return { app: "Cutline", version: 1, savedAt: new Date().toISOString(), project: { width: W, height: H, fps: FPS, media, main, texts: [], overlays, audio, effects: [], backgrounds: [], ...(markers.length ? { markers } : {}) } };
  } finally {
    closeHtmlClip(full.id);
  }
}

module.exports = { importHyperframes, webmHasAlpha };
