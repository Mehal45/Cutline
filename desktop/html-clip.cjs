// HTML clips: a HyperFrames composition (index.html + its assets) used as a layer on the timeline.
// Each one opens in a hidden, transparent, offscreen window. For a frame, the page is seeked with the
// HyperFrames runtime (window.__hf.seek), we wait until it has settled (fonts, video frames), and the
// picture is captured with its transparency. The runtime (vendor/hyperframe.runtime.iife.js, Apache-2.0,
// from the hyperframes npm package 0.9.72) is injected into the page the same way the HyperFrames CLI does.
const { BrowserWindow, ipcMain } = require("electron");
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { Worker } = require("node:worker_threads");

const RUNTIME = path.join(__dirname, "vendor", "hyperframe.runtime.iife.js");
// Videos inside a page are read by page-videos.js, which uses the editor's own reader (src/decode.js). Both are served
// to the page under /__cutline/; "mp4box" is the same file the editor itself loads (see the import map in index.html).
const HOME = path.join(__dirname, "..");
const OURS = { "/__cutline/page-videos.js": "desktop/page-videos.js", "/__cutline/src/decode.js": "src/decode.js", "/__cutline/src/bigfile.js": "src/bigfile.js" };
let mp4box = null;
async function ourModule(rel) {
  mp4box ??= /"mp4box":\s*"([^"]+)"/.exec(await fs.promises.readFile(path.join(HOME, "index.html"), "utf8"))?.[1] || "mp4box";
  return (await fs.promises.readFile(path.join(HOME, OURS[rel]), "utf8")).replace(/from "mp4box"/g, `from "${mp4box}"`);
}
// Before the page's own scripts: note which videos the page draws itself (into a canvas, WebGL...). Those have to be
// really seeked, so they are never taken over.
const WATCH_VIDEOS = `<script>(() => {
  const used = window.__cutlineUsedByPage = new WeakSet(), raw = window.__cutlineRaw = { drawImage: CanvasRenderingContext2D.prototype.drawImage, VideoFrame: window.VideoFrame };
  const see = (args) => { for (const a of args) { const v = a instanceof HTMLVideoElement ? a : a && a.source instanceof HTMLVideoElement ? a.source : null; if (v && !used.has(v)) { used.add(v); window.__cutlineFast?.release(v); } } };
  const watch = (type, names) => { const p = window[type]?.prototype; if (p) for (const n of names) { const f = p[n]; if (typeof f === "function") p[n] = function (...a) { see(a); return f.apply(this, a); }; } };
  for (const t of ["CanvasRenderingContext2D", "OffscreenCanvasRenderingContext2D"]) watch(t, ["drawImage", "createPattern"]);
  for (const t of ["WebGLRenderingContext", "WebGL2RenderingContext"]) watch(t, ["texImage2D", "texSubImage2D", "texImage3D", "texSubImage3D"]);
  watch("GPUDevice", ["importExternalTexture"]); watch("GPUQueue", ["copyExternalImageToTexture"]);
  watch("HTMLVideoElement", ["captureStream"]);
  const bitmap = window.createImageBitmap;
  window.createImageBitmap = function (...a) { see(a); return bitmap.apply(this, a); };
  if (raw.VideoFrame) window.VideoFrame = new Proxy(raw.VideoFrame, { construct(t, a, n) { see(a); return Reflect.construct(t, a, n === window.VideoFrame ? t : n); } });
})()</script>`;
const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json",
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif", ".svg": "image/svg+xml",
  ".mp4": "video/mp4", ".webm": "video/webm", ".mov": "video/quicktime", ".mp3": "audio/mpeg", ".wav": "audio/wav", ".m4a": "audio/mp4",
  ".woff": "font/woff", ".woff2": "font/woff2", ".ttf": "font/ttf", ".otf": "font/otf", ".lottie": "application/zip",
};

// Premultiplied BGRA -> straight-alpha RGBA, a whole pixel at a time (clear and solid pixels only swap R and B).
// Runs on worker threads: on the main thread it would hold up every other window's capture.
const CONVERT = `
const { parentPort } = require("node:worker_threads");
parentPort.on("message", ({ job, buf, width, height }) => {
  const src = new Uint32Array(buf);
  // Only the part with something drawn in it is sent on (text and cards leave most of a layer clear).
  let x0 = width, y0 = height, x1 = -1, y1 = -1;
  for (let y = 0; y < height; y++) {
    const row = y * width;
    let first = -1, last = -1;
    for (let x = 0; x < width; x++) if (src[row + x] >>> 24) { first = x; break; }
    if (first < 0) continue;
    for (let x = width - 1; x >= first; x--) if (src[row + x] >>> 24) { last = x; break; }
    if (first < x0) x0 = first;
    if (last > x1) x1 = last;
    if (y < y0) y0 = y;
    y1 = y;
  }
  if (x1 < 0) return parentPort.postMessage({ job, x: 0, y: 0, w: 0, h: 0, buf: new ArrayBuffer(0) });
  const w = x1 - x0 + 1, h = y1 - y0 + 1, dst = new Uint32Array(w * h);
  // Premultiplied BGRA -> straight-alpha RGBA, a whole pixel at a time (clear and solid pixels only swap R and B).
  for (let y = 0; y < h; y++) {
    const from = (y0 + y) * width + x0, to = y * w;
    for (let x = 0; x < w; x++) {
      const v = src[from + x], a = v >>> 24;
      if (a === 0) continue;
      if (a === 255) { dst[to + x] = (v & 0xff00ff00) | ((v >>> 16) & 0xff) | ((v & 0xff) << 16); continue; }
      const k = 255 / a;
      const r = Math.min(255, ((v >>> 16) & 0xff) * k), g = Math.min(255, ((v >>> 8) & 0xff) * k), bl = Math.min(255, (v & 0xff) * k);
      dst[to + x] = ((a << 24) | (bl << 16) | (g << 8) | r) >>> 0;
    }
  }
  parentPort.postMessage({ job, x: x0, y: y0, w, h, buf: dst.buffer }, [dst.buffer]);
});`;
const workers = [];
let jobs = 0;
const waiting = new Map(); // job -> resolve
function convert(bgra, width, height) {
  if (!workers.length) {
    for (let i = 0; i < 2; i++) {
      const w = new Worker(CONVERT, { eval: true });
      w.on("message", ({ job, buf, x, y, w: cw, h: ch }) => { waiting.get(job)?.({ x, y, w: cw, h: ch, data: Buffer.from(buf) }); waiting.delete(job); w.load--; });
      w.unref();
      w.load = 0;
      workers.push(w);
    }
  }
  const w = workers.reduce((a, b) => (b.load < a.load ? b : a));
  const job = ++jobs;
  // The worker takes the buffer over (a copy when it's part of a bigger, shared one).
  const buf = bgra.byteOffset === 0 && bgra.buffer.byteLength === bgra.length ? bgra.buffer : bgra.buffer.slice(bgra.byteOffset, bgra.byteOffset + bgra.length);
  w.load++;
  return new Promise((resolve) => { waiting.set(job, resolve); w.postMessage({ job, buf, width, height }, [buf]); });
}

const clips = new Map(); // id -> { win, server, root, entry, width, height, duration }

/**
 * Makes the page transparent and loads the runtime first, before the composition's own scripts.
 * layer = { hide: [css selectors], drop: [element ids] } turns a full composition into one layer of it: hidden
 * elements stay in the page (their animations still run) but don't paint; dropped elements (usually <video>s
 * that Cutline plays itself) are removed so the page never decodes them; clear: [css selectors] keep their
 * children but lose their own background, border and shadow (boxes around something Cutline draws behind this layer).
 */
function prepareHtml(html, layer = {}) {
  for (const id of layer.drop || []) {
    const safe = String(id).replace(/[^\w-]/g, "");
    html = html.replace(new RegExp(`<(video|audio|img)\\b[^>]*\\bid="${safe}"[^>]*>(\\s*</\\1>)?`, "gi"), "");
  }
  const safeList = (l) => (l || []).filter((x) => typeof x === "string" && !/[{}<]/.test(x));
  const hide = safeList(layer.hide), clear = safeList(layer.clear);
  const head = `${WATCH_VIDEOS}<script src="/__cutline_hf_runtime.js"></script><style>${layer.opaque ? "" : "html,body,#root,[data-composition-id]{background:transparent!important}"}video[data-cutline-drawn]{opacity:0!important}`
    + (hide.length ? `${hide.join(",")}{opacity:0!important}` : "")
    + (clear.length ? `${clear.join(",")}{background:none!important;border-color:transparent!important;box-shadow:none!important;outline-color:transparent!important;backdrop-filter:none!important}${clear.map((x) => x + "::before").join(",")}{opacity:0!important}` : "")
    + `</style>`;
  return /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, (m) => m + head) : head + html;
}

/** A static server for the composition's folder (pages need http for modules, fonts and media ranges). */
function serveFolder(root, entry, layer) {
  const server = http.createServer(async (req, res) => {
    try {
      let rel = decodeURIComponent(new URL(req.url, "http://x").pathname);
      if (rel === "/__cutline_hf_runtime.js") {
        res.writeHead(200, { "Content-Type": "text/javascript" });
        return fs.createReadStream(RUNTIME).pipe(res);
      }
      if (OURS[rel]) {
        res.writeHead(200, { "Content-Type": "text/javascript", "Cache-Control": "no-store" });
        return res.end(await ourModule(rel));
      }
      if (rel === "/") rel = "/" + entry;
      const file = path.resolve(root, "." + rel);
      if (!file.startsWith(path.resolve(root))) { res.writeHead(403); return res.end(); }
      const stat = await fs.promises.stat(file).catch(() => null);
      if (!stat?.isFile()) { res.writeHead(404); return res.end(); }
      const type = TYPES[path.extname(file).toLowerCase()] || "application/octet-stream";
      if (type.startsWith("text/html")) {
        const html = prepareHtml(await fs.promises.readFile(file, "utf8"), rel === "/" + entry ? layer : {});
        res.writeHead(200, { "Content-Type": type, "Cache-Control": "no-store" });
        return res.end(html);
      }
      const range = /bytes=(\d*)-(\d*)/.exec(req.headers.range || "");
      if (range) {
        const start = range[1] ? +range[1] : 0, end = range[2] ? Math.min(+range[2], stat.size - 1) : stat.size - 1;
        res.writeHead(206, { "Content-Type": type, "Accept-Ranges": "bytes", "Content-Range": `bytes ${start}-${end}/${stat.size}`, "Content-Length": end - start + 1 });
        return fs.createReadStream(file, { start, end }).pipe(res);
      }
      res.writeHead(200, { "Content-Type": type, "Accept-Ranges": "bytes", "Content-Length": stat.size });
      fs.createReadStream(file).pipe(res);
    } catch { res.writeHead(500); res.end(); }
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server)));
}

/** Reads the composition size from the root's data-width / data-height (default 1920x1080). */
function compositionSize(html) {
  const root = /<[^>]*data-composition-id[^>]*>/i.exec(html)?.[0] || /<[^>]*data-width[^>]*>/i.exec(html)?.[0] || "";
  const w = +(/data-width="(\d+)"/.exec(root)?.[1] || 1920), h = +(/data-height="(\d+)"/.exec(root)?.[1] || 1080);
  return { width: w, height: h };
}

// Ready when the runtime can seek and knows the length. The render seek is window.__player.renderSeek
// (the HyperFrames renderer's own path); window.__hf.seek is used when a page provides it.
const READY = `(() => {
  const d = window.__hf && typeof window.__hf.seek === "function" && window.__hf.duration > 0 ? window.__hf.duration
    : window.__playerReady && window.__player && typeof window.__player.renderSeek === "function" ? window.__player.getDuration() : 0;
  return d > 0 ? d : 0;
})()`;
const SEEK = (t) => `(window.__hf && typeof window.__hf.seek === "function") ? window.__hf.seek(${t}) : window.__player.renderSeek(${t});`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** One hidden window showing the composition, ready to seek. */
async function openOne(file, layer = {}, scale = 1) {
  scale = Math.min(1, Math.max(0.1, Number(scale) || 1));
  file = path.resolve(file);
  const html = await fs.promises.readFile(file, "utf8");
  const { width, height } = compositionSize(html);
  const root = path.dirname(file), entry = path.basename(file);
  const server = await serveFolder(root, entry, layer);
  const win = new BrowserWindow({
    width: Math.round(width * scale), height: Math.round(height * scale), show: false, frame: false, transparent: true, backgroundColor: "#00000000", useContentSize: true,
    enableLargerThanScreen: true,
    webPreferences: { offscreen: true, sandbox: true, contextIsolation: true, backgroundThrottling: false, autoplayPolicy: "no-user-gesture-required", zoomFactor: scale,
      partition: `html-clip-${scale}` /* zoom is remembered per host within a session: one session per scale */ },
  });
  win.setContentSize(Math.round(width * scale), Math.round(height * scale));
  const log = [];
  win.webContents.on("console-message", (e) => { if (log.length < 20) log.push(`[${e.level}] ${e.message}`); });
  win.webContents.setAudioMuted(true); // the clip's sound, if any, is not part of the picture layer
  win.webContents.setFrameRate(60);
  await win.loadURL(`http://127.0.0.1:${server.address().port}/`);
  // Always set (also 1): Chromium remembers zoom per host, and every clip is served from 127.0.0.1, so a
  // draft's 0.5 would otherwise carry over to the next full-size export.
  win.webContents.setZoomFactor(scale);
  // Ready when the runtime can seek and knows the length (same check as the HyperFrames renderer).
  let duration = 0;
  for (let i = 0; i < 300; i++) {
    duration = await win.webContents.executeJavaScript(READY).catch(() => 0);
    if (duration > 0) break;
    await sleep(100);
  }
  if (!(duration > 0)) {
    const state = await win.webContents.executeJavaScript(`JSON.stringify({ hf: !!window.__hf, seek: typeof window.__hf?.seek, duration: window.__hf?.duration, timelines: Object.keys(window.__timelines || {}), err: String(window.__hfStartupError || "") })`).catch((e) => String(e));
    win.destroy(); server.close();
    throw new Error("The HTML clip didn't start (no HyperFrames timeline found): " + file + " | " + state + " | " + log.join(" | "));
  }
  // A page can say it's still building (window.__hf.buildReady: clip frames, 3D models, shaders). Each window loads
  // on its own, so each one has to wait: otherwise the slower windows hand back black frames at the start.
  const built = await win.webContents.executeJavaScript(`Promise.race([
    Promise.all(Object.values(window.__hf?.buildReady || {})).then(() => "ok", (e) => "failed: " + e),
    new Promise((r) => setTimeout(() => r("timed out after 120 s"), 120000)),
  ])`).catch((e) => "failed: " + e);
  if (built !== "ok") {
    win.destroy(); server.close();
    throw new Error("The HTML clip didn't finish loading (" + built + "): " + file);
  }
  const one = { win, server, width, height, scale, duration, busy: Promise.resolve(), pending: 0 };
  // Warm up before the first real frame. A page that has only just loaded can still be fetching or decoding its
  // images, and its first capture can come back empty. And a tween with a relative value ("+=10") takes its
  // start the first time the playhead reaches it, so it depends on which times were seeked before: going to the
  // end once settles every such start the same way in every window, whatever order its frames come in.
  await win.webContents.executeJavaScript(`Promise.all([...document.images].map((i) => i.decode().catch(() => {})))`).catch(() => {});
  await win.webContents.executeJavaScript(SEEK(duration)).catch(() => {});
  await capture(one, 0).catch(() => {});
  return one;
}

/**
 * Opens a composition. copies > 1 opens that many identical windows: an export asks for several frames ahead
 * and each window seeks its own frame at the same time (a page seeks one frame at a time).
 */
async function open(file, layer = {}, scale = 1, copies = 1) {
  scale = Math.min(1, Math.max(0.1, Number(scale) || 1));
  copies = Math.min(4, Math.max(1, Math.round(Number(copies) || 1)));
  const first = await openOne(file, layer, scale);
  const more = await Promise.allSettled(Array.from({ length: copies - 1 }, () => openOne(file, layer, scale)));
  const wins = [first, ...more.filter((r) => r.status === "fulfilled").map((r) => r.value)];
  const id = crypto.randomUUID();
  clips.set(id, { wins, width: first.width, height: first.height, duration: first.duration });
  return { id, width: first.width, height: first.height, duration: first.duration, copies: wins.length };
}

/**
 * The picture at time t: { width, height, x, y, w, h, data }: the page size, and the part of it with anything
 * drawn (x, y, w, h; w = 0 when it's all clear) as straight-alpha RGBA.
 */
async function frame(id, t) {
  const clip = clips.get(id);
  if (!clip) throw new Error("HTML clip not open");
  // One frame at a time per window (seeks must not overlap); the least busy window takes it.
  const c = clip.wins.reduce((a, b) => (b.pending < a.pending ? b : a));
  c.pending++;
  const run = c.busy.then(() => capture(c, t));
  c.busy = run.catch(() => {}).finally(() => { c.pending--; });
  return run;
}

// Is a captured picture really the one for this seek? capturePage() can hand back the whole picture from before
// the seek, even after several 'paint' events (they don't say what was painted). So each seek also shows a small
// code of its own in the top left corner: MARK x MARK squares of CELL real pixels, black or white. Once a picture
// has it, the seek has reached the screen (a page's HTML and its canvases are always from the same moment in one
// picture). Then the code is taken away, and the first picture without it is newer still: that's the frame.
const MARK = 4, CELL = 4, MARK_PX = MARK * CELL;
const MARK_WAIT = 30000; // ms for each of the two steps; after that it's an error, never an old picture
let codes = 0;
/** 16 bits, different for each of the 65,534 seeks before it comes round again (never all black or all white). */
function nextCode() {
  let code;
  do code = (++codes * 40503) & 0xffff; while (code === 0 || code === 0xffff);
  return code;
}
const SHOW_MARK = (code, scale) => `{
  document.querySelector("cutline-frame-mark")?.remove();
  const m = document.createElement("cutline-frame-mark"), px = ${CELL / scale};
  m.style.cssText = "all:initial!important;position:fixed!important;left:0!important;top:0!important;width:" + px * ${MARK} + "px!important;height:" + px * ${MARK} + "px!important;z-index:2147483647!important;pointer-events:none!important";
  for (let i = 0; i < ${MARK * MARK}; i++) {
    const c = document.createElement("cutline-frame-cell");
    c.style.cssText = "all:initial!important;position:absolute!important;width:" + px + "px!important;height:" + px + "px!important;left:" + (i % ${MARK}) * px + "px!important;top:" + Math.floor(i / ${MARK}) * px + "px!important;background:" + ((${code} >> i) & 1 ? "#fff" : "#000") + "!important";
    m.appendChild(c);
  }
  document.documentElement.appendChild(m);
}`;
// When only an opacity or a transform changed, Chromium keeps the drawing it has and just updates the numbers. It can get
// that wrong: a word fading in inside an overflow:hidden box disappeared the moment its opacity reached 1, and stayed
// away. Switching the whole page between opacity 1 and 0.9999 (no visible difference) makes it draw every picture anew.
const DRAW_ANEW = `{
  const r = document.documentElement.style, was = window.__cutlineAnew;
  if (was) { r.opacity = ""; window.__cutlineAnew = false; }
  else if (getComputedStyle(document.documentElement).opacity === "1") { r.opacity = "0.9999"; window.__cutlineAnew = true; }
}`;
// A <video> reaches the screen on its own path, not together with the page: its picture can still be the one from
// before the seek when the rest of the page (and the code above) is already new. So the page shows a canvas in place of
// each video, filled with the video's frame in the same animation frame as the code: both arrive in one picture.
const DRAW_VIDEOS = `{
  const same = ["position", "zIndex", "transform", "transformOrigin", "translate", "rotate", "scale", "perspective", "backfaceVisibility", "objectFit", "objectPosition", "opacity", "visibility",
    "borderTop", "borderRight", "borderBottom", "borderLeft", "borderTopLeftRadius", "borderTopRightRadius", "borderBottomLeftRadius", "borderBottomRightRadius", "boxShadow", "filter", "clipPath",
    "maskImage", "maskSize", "maskPosition", "maskRepeat", "maskComposite", "maskMode", "maskOrigin", "maskClip", "mixBlendMode", "backgroundColor", "offsetPath", "offsetDistance", "offsetRotate", "offsetAnchor",
    "paddingTop", "paddingRight", "paddingBottom", "paddingLeft", "imageRendering"];
  const all = window.__cutlineVideos ||= new Map(), fast = window.__cutlineFast;
  for (const v of document.querySelectorAll("video")) {
    let c = all.get(v);
    v.removeAttribute("data-cutline-drawn");
    const cs = getComputedStyle(v), w = v.videoWidth, h = v.videoHeight;
    if (!v.offsetWidth || !v.offsetHeight || cs.visibility !== "visible" || v.readyState < 2 || !w || !h) { if (c) c.style.display = "none"; continue; }
    if (!c) { c = document.createElement("canvas"); c.setAttribute("data-cutline-video", ""); all.set(v, c); }
    const from = fast ? fast.source(v) : v;
    if (!from) { window.__cutlineRedo = true; continue; }
    if (c.previousSibling !== v) v.after(c);
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    const g = c.getContext("2d");
    g.clearRect(0, 0, w, h);
    try { window.__cutlineRaw.drawImage.call(g, from, 0, 0, w, h); } catch { c.style.display = "none"; continue; }
    const st = c.style;
    for (const k of same) st[k] = cs[k];
    st.display = "block"; st.margin = "0"; st.boxSizing = "border-box"; st.animation = "none"; st.transition = "none"; st.pointerEvents = "none"; st.maxWidth = st.maxHeight = "none"; st.minWidth = st.minHeight = "0";
    if (cs.position !== "fixed") st.position = "absolute";
    const sub = (x) => (cs.boxSizing === "border-box" && /px$/.test(cs[x]) ? cs[x] : v["offset" + x[0].toUpperCase() + x.slice(1)] + "px");
    const abs = cs.position === "absolute" || cs.position === "fixed";
    st.right = st.bottom = "auto";
    st.left = abs && /px$/.test(cs.left) ? parseFloat(cs.left) + parseFloat(cs.marginLeft) + "px" : v.offsetLeft + "px";
    st.top = abs && /px$/.test(cs.top) ? parseFloat(cs.top) + parseFloat(cs.marginTop) + "px" : v.offsetTop + "px";
    st.width = sub("width"); st.height = sub("height");
    v.setAttribute("data-cutline-drawn", "");
  }
}`;
// The HyperFrames runtime leaves a <video> where it is when it would move by 0.02 s or less, and one frame at 60 fps is
// 0.0167 s: the picture would hold. So a video that didn't move is put somewhere else and the page is seeked again.
const SEEK_VIDEOS = (t) => `{
  const at = new Map([...document.querySelectorAll("video")].map((v) => [v, v.currentTime]));
  ${SEEK(t)}
  if (window.__cutlineAt !== ${t}) {
    const stuck = [...document.querySelectorAll("video")].filter((v) => v.readyState >= 1 && at.get(v) === v.currentTime);
    if (stuck.length) {
      for (const v of stuck) v.currentTime = v.currentTime > 1 ? v.currentTime - 1 : v.currentTime + 1;
      ${SEEK(t)}
    }
  }
  window.__cutlineAt = ${t};
}`;
// "seeked" can come before the video really has its new frame. A frame says when it starts and how long it lasts:
// wait until the one the video holds covers the video's time.
const RIGHT_VIDEO_FRAMES = `{
  const right = (v) => {
    if (v.seeking) return false;
    try {
      const f = new window.__cutlineRaw.VideoFrame(v), from = f.timestamp, long = f.duration;
      f.close();
      const now = v.currentTime * 1e6;
      return !(long > 0) || now >= v.duration * 1e6 - long || (now > from - 1500 && now < from + long + 1500);
    } catch { return true; }
  };
  const end = performance.now() + 1000;
  for (const v of document.querySelectorAll("video")) {
    if (!v.offsetWidth || v.readyState < 2 || window.__cutlineFast?.ours(v)) continue;
    let waited = false;
    while (!right(v) && performance.now() < end) { waited = true; await new Promise((r) => setTimeout(r, 4)); }
    if (waited) window.__cutlineLateVideo = (window.__cutlineLateVideo || 0) + 1;
  }
}`;
const HIDE_MARK = `document.querySelector("cutline-frame-mark")?.remove(); 0`;

/** Whether a captured picture (premultiplied BGRA, `width` pixels wide) has this code in its top left corner. */
function hasMark(bgra, width, height, code) {
  if (width < MARK_PX || height < MARK_PX) return false;
  for (let i = 0; i < MARK * MARK; i++) {
    const x = (i % MARK) * CELL + CELL / 2, y = Math.floor(i / MARK) * CELL + CELL / 2, p = (y * width + x) * 4;
    if (bgra[p + 3] < 128 || (bgra[p + 1] > 127 ? 1 : 0) !== ((code >> i) & 1)) return false;
  }
  return true;
}

const stats = { frames: 0, late: 0, lateVideo: 0 }; // late: full pictures that were still from before (taken again)
process.on("exit", () => { if (process.env.CUTLINE_PROF) console.log("HTML FRAMES", stats.frames, "LATE PICTURES RETAKEN", stats.late, "LATE VIDEO FRAMES WAITED FOR", stats.lateVideo); });

/** Takes pictures (of `rect`, or the whole page) until one passes ok(bgra, width, height), and returns that one. */
async function captureUntil(c, rect, ok, what) {
  const wc = c.win.webContents, end = Date.now() + MARK_WAIT;
  for (let tries = 1; ; tries++) {
    let timer;
    const late = new Promise((r) => { timer = setTimeout(() => r(null), Math.max(0, end - Date.now())); });
    // A single capture can fail (or never answer) while the page is busy: only the time limit gives up.
    const img = await Promise.race([rect ? wc.capturePage(rect) : wc.capturePage(), late]).catch(() => undefined);
    clearTimeout(timer);
    if (img && !img.isEmpty()) {
      const { width, height } = img.getSize(), bgra = img.toBitmap();
      if (ok(bgra, width, height)) return { width, height, bgra, tries };
    }
    if (img === null || Date.now() >= end || c.win.isDestroyed()) throw new Error("The HTML clip didn't draw its frame in time (" + what + ")");
    wc.invalidate();
    await sleep(4);
  }
}

/** Seeks one window to t and takes its picture. */
async function capture(c, t) {
  const wc = c.win.webContents, code = nextCode(), at = "at " + (Number(t) || 0).toFixed(3) + " s";
  t = (Number(t) || 0) + 1e-6; // the runtime rounds down to whole frames: 1.9999999 of a frame must not become 1
  // The code goes in last, in the same animation frame as the page's own final drawing.
  const lateVideo = await wc.executeJavaScript(`(async () => {
    for (let again = 0; again < 4; again++) {
    window.__cutlineRedo = false;
    if (again) window.__cutlineAt = undefined;
    ${SEEK_VIDEOS(Number(t) || 0)}
    if (typeof window.__hfWaitForSeekCompletion === "function") await window.__hfWaitForSeekCompletion({ videoFrames: true, timeoutMs: 5000 });
    if (document.fonts) await document.fonts.ready;
    ${RIGHT_VIDEO_FRAMES}
    if (document.querySelector("video")) await (window.__cutlineFastReady ||= import("/__cutline/page-videos.js").catch((e) => { console.info("Cutline: videos in this page are seeked (" + e + ")"); }));
    await window.__cutlineFast?.prepare();
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => { ${DRAW_VIDEOS} ${DRAW_ANEW} ${SHOW_MARK(code, c.scale)} r(); })));
    if (!window.__cutlineRedo) break;
    if (again === 3) throw new Error("the videos in the page didn't come");
    }
    const n = window.__cutlineLateVideo || 0; window.__cutlineLateVideo = 0; return n;
  })()`);
  stats.lateVideo += Number(lateVideo) || 0;
  await captureUntil(c, { x: 0, y: 0, width: MARK_PX, height: MARK_PX }, (px, w, h) => hasMark(px, w, h, code), "seek, " + at);
  await wc.executeJavaScript(HIDE_MARK);
  const { width, height, bgra, tries } = await captureUntil(c, null, (px, w, h) => w >= MARK_PX && h >= MARK_PX && !hasMark(px, w, h, code), "picture, " + at);
  stats.frames++;
  stats.late += tries - 1;
  // Premultiplied BGRA in; out: the drawn part (x, y, w, h) as straight-alpha RGBA.
  const part = await convert(bgra, width, height);
  return { width, height, ...part };
}

/** Runs an expression in an open composition's page and returns its (JSON-able) value. */
function evaluate(id, expr) {
  const c = clips.get(id);
  if (!c) throw new Error("HTML clip not open");
  return c.wins[0].win.webContents.executeJavaScript(expr);
}

function close(id) {
  const c = clips.get(id);
  if (!c) return;
  clips.delete(id);
  for (const w of c.wins) {
    if (!w.win.isDestroyed()) w.win.destroy();
    w.server.close();
  }
}

function setupHtmlClips() {
  ipcMain.handle("cutline:html-open", (_e, file, layer, scale, copies) => open(String(file), layer && typeof layer === "object" ? layer : {}, scale, copies));
  ipcMain.handle("cutline:html-frame", (_e, id, t) => frame(id, t));
  ipcMain.handle("cutline:html-close", (_e, id) => close(id));
}

module.exports = { setupHtmlClips, openHtmlClip: open, htmlClipFrame: frame, closeHtmlClip: close, htmlClipEval: evaluate };
