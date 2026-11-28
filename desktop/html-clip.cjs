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

const RUNTIME = path.join(__dirname, "vendor", "hyperframe.runtime.iife.js");
const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json",
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif", ".svg": "image/svg+xml",
  ".mp4": "video/mp4", ".webm": "video/webm", ".mov": "video/quicktime", ".mp3": "audio/mpeg", ".wav": "audio/wav", ".m4a": "audio/mp4",
  ".woff": "font/woff", ".woff2": "font/woff2", ".ttf": "font/ttf", ".otf": "font/otf", ".lottie": "application/zip",
};

const clips = new Map(); // id -> { win, server, root, entry, width, height, duration }

/**
 * Makes the page transparent and loads the runtime first, before the composition's own scripts.
 * layer = { hide: [css selectors], drop: [element ids] } turns a full composition into one layer of it: hidden
 * elements stay in the page (their animations still run) but don't paint; dropped elements (usually <video>s
 * that Cutline plays itself) are removed so the page never decodes them.
 */
function prepareHtml(html, layer = {}) {
  for (const id of layer.drop || []) {
    const safe = String(id).replace(/[^\w-]/g, "");
    html = html.replace(new RegExp(`<(video|audio|img)\\b[^>]*\\bid="${safe}"[^>]*>(\\s*</\\1>)?`, "gi"), "");
  }
  const hide = (layer.hide || []).filter((x) => typeof x === "string" && !/[{}<]/.test(x));
  const head = `<script src="/__cutline_hf_runtime.js"></script><style>html,body,#root,[data-composition-id]{background:transparent!important}`
    + (hide.length ? `${hide.join(",")}{opacity:0!important}` : "") + `</style>`;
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

async function open(file, layer = {}, scale = 1) {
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
  const id = crypto.randomUUID();
  clips.set(id, { win, server, width, height, duration, busy: Promise.resolve() });
  return { id, width, height, duration };
}

/** The picture at time t: { width, height, data } with data as straight-alpha RGBA. */
async function frame(id, t) {
  const c = clips.get(id);
  if (!c) throw new Error("HTML clip not open");
  // One frame at a time per clip: seeks must not overlap.
  const run = c.busy.then(async () => {
    await c.win.webContents.executeJavaScript(`(async () => {
      ${SEEK(Number(t) || 0)}
      if (typeof window.__hfWaitForSeekCompletion === "function") await window.__hfWaitForSeekCompletion({ videoFrames: true, timeoutMs: 5000 });
      if (document.fonts) await document.fonts.ready;
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    })()`);
    // Offscreen pages paint on their own schedule: wait for the paint that follows the seek (or a short timeout
    // when nothing changed), then take the whole composited picture.
    await new Promise((resolve) => {
      const wc = c.win.webContents;
      const timer = setTimeout(done, 250);
      function done() { clearTimeout(timer); wc.removeListener("paint", done); resolve(); }
      wc.on("paint", done);
      wc.invalidate();
    });
    const img = await c.win.webContents.capturePage();
    const { width, height } = img.getSize();
    const bgra = img.toBitmap(); // premultiplied BGRA
    // To straight-alpha RGBA, a whole pixel at a time: clear and solid pixels only swap R and B.
    const out = Buffer.allocUnsafe(bgra.length);
    const src = new Uint32Array(bgra.buffer, bgra.byteOffset, bgra.length >> 2), dst = new Uint32Array(out.buffer, out.byteOffset, out.length >> 2);
    for (let i = 0; i < src.length; i++) {
      const v = src[i], a = v >>> 24;
      if (a === 0) { dst[i] = 0; continue; }
      if (a === 255) { dst[i] = (v & 0xff00ff00) | ((v >>> 16) & 0xff) | ((v & 0xff) << 16); continue; }
      const k = 255 / a;
      const r = Math.min(255, ((v >>> 16) & 0xff) * k), g = Math.min(255, ((v >>> 8) & 0xff) * k), bl = Math.min(255, (v & 0xff) * k);
      dst[i] = ((a << 24) | (bl << 16) | (g << 8) | r) >>> 0;
    }
    return { width, height, data: out };
  });
  c.busy = run.catch(() => {});
  return run;
}

/** Runs an expression in an open composition's page and returns its (JSON-able) value. */
function evaluate(id, expr) {
  const c = clips.get(id);
  if (!c) throw new Error("HTML clip not open");
  return c.win.webContents.executeJavaScript(expr);
}

function close(id) {
  const c = clips.get(id);
  if (!c) return;
  clips.delete(id);
  if (!c.win.isDestroyed()) c.win.destroy();
  c.server.close();
}

function setupHtmlClips() {
  ipcMain.handle("cutline:html-open", (_e, file, layer, scale) => open(String(file), layer && typeof layer === "object" ? layer : {}, scale));
  ipcMain.handle("cutline:html-frame", (_e, id, t) => frame(id, t));
  ipcMain.handle("cutline:html-close", (_e, id) => close(id));
}

module.exports = { setupHtmlClips, openHtmlClip: open, htmlClipFrame: frame, closeHtmlClip: close, htmlClipEval: evaluate };
