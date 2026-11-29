// HTML clips (desktop app): a HyperFrames composition used as a layer. The desktop app opens the page in a
// hidden transparent window and returns its picture at a time (see desktop/html-clip.cjs); here those
// pictures become ImageBitmaps for drawFrame. Export waits for the exact frame; the preview shows the
// latest picture and asks for the next one in the background.
const desktop = typeof window !== "undefined" ? window.cutlineDesktop : null;
export const canUseHtmlClips = () => !!desktop?.html;

const handles = new Map(); // file path -> Promise<{ id, width, height, duration }>
const cache = new Map();   // `${path}|${frame}` -> ImageBitmap (most recent last)
const CACHE_MAX = 90;
const inflight = new Map(); // key -> Promise<ImageBitmap>
const STEP = 120;          // frames are keyed to 1/120 s

/** media.layer = { hide, drop } (see desktop/html-clip.cjs): one page can feed several differently-filtered clips. */
const layerKey = (media, scale = 1) => media.path + (media.layer ? "|" + JSON.stringify(media.layer) : "") + (scale !== 1 ? "@" + scale.toFixed(3) : "");

// Export opens each composition in this many windows and asks for this many frames ahead, so several seeks run
// at once. The preview uses its own single window.
export const EXPORT_COPIES = 3;

/** Opens (once) the composition behind a media item: { id, width, height, duration }. */
export function openHtml(media, scale = 1, copies = 1) {
  if (!desktop?.html) return Promise.reject(new Error("HTML clips need the Cutline desktop app"));
  const hk = layerKey(media, scale) + (copies > 1 ? "#" + copies : "");
  let h = handles.get(hk);
  if (!h) {
    h = desktop.html.open(media.path, media.layer || {}, scale, copies);
    h.catch(() => handles.delete(hk));
    handles.set(hk, h);
  }
  return h;
}

function remember(key, bmp) {
  cache.set(key, bmp);
  while (cache.size > CACHE_MAX) {
    cache.delete(cache.keys().next().value); // not closed: the preview may still be showing it
  }
}

/** The picture of an HTML clip at its own time t (seconds), as an ImageBitmap. */
export async function htmlFrameAt(media, t, scale = 1, copies = 1) {
  const key = `${layerKey(media, scale)}|${Math.round(t * STEP)}`;
  const hit = cache.get(key);
  if (hit) { cache.delete(key); cache.set(key, hit); return hit; }
  if (inflight.has(key)) return inflight.get(key); // already being fetched (e.g. prefetched by export)
  const job = fetchFrame(media, t, key, scale, copies).finally(() => inflight.delete(key));
  inflight.set(key, job);
  return job;
}

async function fetchFrame(media, t, key, scale, copies) {
  const h = await openHtml(media, scale, copies);
  const f = await desktop.html.frame(h.id, Math.round(t * STEP) / STEP);
  const bmp = await toBitmap(f);
  remember(key, bmp);
  return bmp;
}

/** A full-size ImageBitmap from the drawn part the desktop app sends (see frame() in desktop/html-clip.cjs). */
async function toBitmap(f) {
  const part = f.w > 0 ? new ImageData(new Uint8ClampedArray(f.data.buffer, f.data.byteOffset, f.data.byteLength), f.w, f.h) : null;
  if (part && f.w === f.width && f.h === f.height) return createImageBitmap(part, { premultiplyAlpha: "premultiply" });
  const c = new OffscreenCanvas(f.width, f.height);
  const ctx = c.getContext("2d");
  if (part) ctx.putImageData(part, f.x, f.y);
  return c.transferToImageBitmap();
}

// ---------------- preview ----------------
const shown = new Map();   // item id -> ImageBitmap last shown
const pending = new Map(); // item id -> time being fetched

/** For the live preview: the newest picture available (null until the first one arrives). */
export function htmlPreviewFrame(item, media, t) {
  const key = `${layerKey(media)}|${Math.round(t * STEP)}`;
  const hit = cache.get(key);
  if (hit) { shown.set(item.id, hit); return { frame: hit, loading: false }; }
  if (!pending.has(item.id)) {
    pending.set(item.id, t);
    htmlFrameAt(media, t).then((b) => shown.set(item.id, b), (e) => console.warn("HTML clip:", e?.message || e))
      .finally(() => pending.delete(item.id));
  }
  return { frame: shown.get(item.id) || null, loading: true };
}

/** Closes every open composition (e.g. when another project opens). */
export function closeHtmlClips() {
  for (const [, h] of handles) h.then((x) => desktop.html.close(x.id), () => {});
  handles.clear();
  cache.clear();
  shown.clear();
}
