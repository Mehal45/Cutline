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

/** Opens (once) the composition behind a media item: { id, width, height, duration }. */
export function openHtml(media, scale = 1) {
  if (!desktop?.html) return Promise.reject(new Error("HTML clips need the Cutline desktop app"));
  const hk = layerKey(media, scale);
  let h = handles.get(hk);
  if (!h) {
    h = desktop.html.open(media.path, media.layer || {}, scale);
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
export async function htmlFrameAt(media, t, scale = 1) {
  const key = `${layerKey(media, scale)}|${Math.round(t * STEP)}`;
  const hit = cache.get(key);
  if (hit) { cache.delete(key); cache.set(key, hit); return hit; }
  if (inflight.has(key)) return inflight.get(key); // already being fetched (e.g. prefetched by export)
  const job = fetchFrame(media, t, key, scale).finally(() => inflight.delete(key));
  inflight.set(key, job);
  return job;
}

async function fetchFrame(media, t, key, scale) {
  const h = await openHtml(media, scale);
  const f = await desktop.html.frame(h.id, Math.round(t * STEP) / STEP);
  const data = new Uint8ClampedArray(f.data.buffer, f.data.byteOffset, f.data.byteLength);
  const bmp = await createImageBitmap(new ImageData(data, f.width, f.height), { premultiplyAlpha: "premultiply" });
  remember(key, bmp);
  return bmp;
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
