// Small pictures along a clip on the phone's timeline (a film strip), like other phone editors.
import { useEffect, useState } from "react";
import { getState } from "../store.js";
import { renderLock, clipSpeed } from "../engine.js";
import { cacheGet, cacheSet, mediaKey } from "../cache.js";
import { html } from "./kit.js";

const strips = new Map(); // media key -> { step, pics: [], done }
const watchers = new Set();
const tell = () => watchers.forEach((f) => f());
let queue = Promise.resolve();
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const quiet = async () => { while (getState().playing || renderLock.exporting) await wait(400); };

async function make(m, strip, key) {
  const saved = await cacheGet(key).catch(() => null);
  if (saved?.length === strip.pics.length) { strip.pics = saved; strip.done = true; return tell(); }
  const v = document.createElement("video");
  Object.assign(v, { crossOrigin: "anonymous", muted: true, preload: "auto", playsInline: true, src: m.url });
  const until = (name, ms) => new Promise((r) => { const t = setTimeout(() => r(false), ms); v.addEventListener(name, () => { clearTimeout(t); r(true); }, { once: true }); });
  try {
    if (!(await until("loadeddata", 15000))) return;
    const c = document.createElement("canvas");
    c.height = 96; c.width = Math.max(24, Math.round((96 * v.videoWidth) / Math.max(1, v.videoHeight)));
    const g = c.getContext("2d", { willReadFrequently: true });
    // Far apart first, so a long clip has pictures everywhere quickly.
    const order = [...new Set([8, 4, 2, 1].flatMap((s) => strip.pics.map((_, i) => i).filter((i) => i % s === 0)))];
    for (const i of order) {
      await quiet();
      const seeked = until("seeked", 4000);
      v.currentTime = Math.min(Math.max(0, m.duration - 0.05), (i + 0.5) * strip.step);
      if (!(await seeked)) continue;
      // A phone can report the jump a moment before the picture can be copied: black then, so look again.
      for (let tries = 0; tries < 4; tries++) {
        g.drawImage(v, 0, 0, c.width, c.height);
        if (g.getImageData(0, 0, c.width, c.height).data.some((x, k) => k % 4 !== 3 && x > 14)) break;
        await wait(90);
      }
      strip.pics[i] = c.toDataURL("image/jpeg", 0.6);
      tell();
    }
    strip.done = true;
    if (strip.pics.every(Boolean)) cacheSet(key, strip.pics);
  } catch { /* the clip just stays plain */ } finally { v.removeAttribute("src"); v.load(); }
}

function stripOf(m) {
  const key = "film|" + mediaKey(m);
  if (!strips.has(key)) {
    const n = Math.max(1, Math.min(48, Math.ceil(m.duration)));
    const strip = { step: m.duration / n, pics: Array(n).fill(null) };
    strips.set(key, strip);
    queue = queue.then(() => make(m, strip, key)).catch(() => {});
  }
  return strips.get(key);
}

const TALL = 56;
export function Film({ media, item, zoom }) {
  const [, redraw] = useState(0);
  const video = media?.kind === "video" && !media.missing && media.url && !media.noPicture;
  useEffect(() => {
    if (!video) return;
    const f = () => redraw((n) => n + 1);
    watchers.add(f);
    return () => watchers.delete(f);
  }, [video]);
  if (media?.kind === "image" && media.url) return html`<div class="film" style=${{ backgroundImage: `url("${media.url}")` }} />`;
  if (!video) return null;
  const strip = stripOf(media), width = item.dur * zoom, sp = clipSpeed(item);
  const w = Math.max(30, Math.min(110, TALL * ((media.w || 16) / (media.h || 9))), width / 150);
  const near = (t) => {
    const i = Math.max(0, Math.min(strip.pics.length - 1, Math.floor(t / strip.step)));
    for (let d = 0; d < strip.pics.length; d++) { const p = strip.pics[i - d] || strip.pics[i + d]; if (p) return p; }
  };
  const tiles = [];
  for (let x = 0; x < width; x += w) {
    const pic = near((item.in || 0) + ((x + w / 2) / zoom) * sp);
    tiles.push(html`<i key=${x} style=${{ left: x, width: w + 0.5, backgroundImage: pic ? `url(${pic})` : undefined }} />`);
  }
  return html`<div class="film">${tiles}</div>`;
}
