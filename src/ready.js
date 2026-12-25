// Pieces of the export made in advance. The video is written in pieces of 2 seconds that each start with a key frame,
// so a finished piece can be put into any export where that stretch looks the same. While nobody touches the editor
// (or an export runs), finished pieces are kept on disk under a name made from everything that decides how they look;
// an export then only makes the pieces that are missing. Changing something changes the names of the pieces it touches.
import { layoutMain, projectDuration } from "./store.js";

const desktop = typeof window !== "undefined" ? window.cutlineDesktop : null;
export const readyFits = () => !!desktop?.readyList;
export const pieceFrames = (fps) => fps * 2;
const FORMAT = 2;

/** A 106-bit fingerprint of a text (two rounds of cyrb53). */
export function fingerprint(text) {
  const round = (seed) => {
    let a = 0xdeadbeef ^ seed, b = 0x41c6ce57 ^ seed;
    for (let i = 0; i < text.length; i++) { const c = text.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
    a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
    b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
    return (4294967296 * (2097151 & b) + (a >>> 0)).toString(16).padStart(14, "0");
  };
  return round(1) + round(7919);
}

// Sound never changes the picture; File objects, addresses and pictures of the library don't either.
const skip = new Set(["audio", "mute", "url", "file", "thumb", "poster", "peaks", "waveform"]);
const plain = (x) => JSON.stringify(x, (k, v) => (skip.has(k) && k !== "" ? undefined : v instanceof Map || v instanceof Set || ArrayBuffer.isView(v) ? undefined : v));

/**
 * The name of every piece of the video, or null where a piece can't be kept (HTML clips can change by themselves).
 * cfg = { codec, width, height, fps, bitrate, way } (way = which encoder writes: their packets don't mix); stamps = { mediaId: "size|date" } of the files on disk.
 */
export function pieceNames(project, cfg, stamps = {}, version = "") {
  const { media, main, texts, overlays, audio, effects, backgrounds, name, ...rest } = project; // eslint-disable-line no-unused-vars
  const mediaText = new Map();
  const ofMedia = (id, level = 0) => {
    if (mediaText.has(id)) return mediaText.get(id);
    const m = media[id];
    let out = "gone";
    if (m?.kind === "html" || level > 8) out = null;
    else if (m) {
      const { sequence, ...own } = m;
      const inner = sequence ? used(plain(sequence), level + 1) : "";
      out = inner === null ? null : plain({ ...own, id }) + "|" + (stamps[id] ?? (m.file ? `${m.file.size}|${m.file.lastModified}` : "")) + (sequence ? plain(sequence) + inner : "");
    }
    mediaText.set(id, out);
    return out;
  };
  /** Everything about the files that a piece of project text mentions, or null when one of them can't be kept. */
  const used = (text, level = 0) => {
    let out = "";
    for (const [, id] of text.matchAll(/"mediaId":"([^"]+)"/g)) { const t = ofMedia(id, level); if (t === null) return null; out += t; }
    return out;
  };
  const lane = (list) => (list || []).map((x) => ({ from: x.start || 0, to: (x.start || 0) + (x.dur ?? 0), text: plain(x) }));
  const lanes = [lane(texts), lane(overlays), lane(effects), lane(backgrounds)];
  const clips = layoutMain(project).map((s) => ({ from: s.start, to: s.start + s.dur, text: plain(s) }));
  const head = plain({ FORMAT, version, cfg, rest });
  const span = pieceFrames(cfg.fps) / cfg.fps, frames = Math.max(1, Math.ceil(projectDuration(project) * cfg.fps - 0.01));
  const out = [];
  for (let k = 0; k * pieceFrames(cfg.fps) < frames; k++) {
    // A little wider than the piece: motion blur and transitions look a moment around each picture.
    const a = k * span - 0.5, b = (k + 1) * span + 0.5;
    let text = `${head}#${k}#${Math.min(frames, (k + 1) * pieceFrames(cfg.fps)) - k * pieceFrames(cfg.fps)}`;
    clips.forEach((c, i) => {
      const near = (x) => x && x.to > a && x.from < b;
      if (near(c) || near(clips[i - 1]) || near(clips[i + 1])) text += `#m${c.text}`;
    });
    lanes.forEach((l, n) => { for (const x of l) if (x.to > a && x.from < b) text += `#${n}${x.text}`; });
    const files = used(text);
    out.push(files === null ? null : fingerprint(text + files));
  }
  return out;
}

/** One finished piece as bytes: a small list in front, then the packets. thumbs = [[frame in the piece, Uint8Array]]. */
export function packPiece({ config, packets, thumbs, luma = true, info = null }) {
  const b64 = (u) => { let s = ""; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s); };
  const head = new TextEncoder().encode(JSON.stringify({ luma, info, config: b64(config), sizes: packets.map((p) => p.length), thumbs: thumbs.map(([i, t]) => [i, b64(t)]) }));
  const out = new Uint8Array(4 + head.length + packets.reduce((n, p) => n + p.length, 0));
  new DataView(out.buffer).setUint32(0, head.length, true);
  out.set(head, 4);
  let at = 4 + head.length;
  for (const p of packets) { out.set(p, at); at += p.length; }
  return out;
}

/** The opposite; null when the bytes aren't a whole piece of `frames` pictures. */
export function unpackPiece(bytes, frames) {
  try {
    const un = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0)), n = new DataView(bytes.buffer, bytes.byteOffset).getUint32(0, true);
    const head = JSON.parse(new TextDecoder().decode(bytes.subarray(4, 4 + n)));
    let at = 4 + n;
    if (head.sizes.length !== frames || at + head.sizes.reduce((a, b) => a + b, 0) !== bytes.length) return null;
    return { luma: head.luma, info: head.info, config: un(head.config), packets: head.sizes.map((s) => bytes.subarray(at, (at += s))), thumbs: head.thumbs.map(([i, t]) => [i, un(t)]) };
  } catch { return null; }
}

/** The kept pieces for one project and one kind of export: names, which exist, and reading and keeping them. */
export async function openReady(project, cfg) {
  if (!readyFits()) return null;
  const files = {};
  for (const m of Object.values(project.media)) if (m.path) files[m.id] = m.path;
  const { stamps, have, version } = await desktop.readyList(files);
  const names = pieceNames(project, cfg, stamps, version), here = new Set(have), G = pieceFrames(cfg.fps);
  const frames = Math.max(1, Math.ceil(projectDuration(project) * cfg.fps - 0.01));
  const size = (k) => Math.min(G, frames - k * G);
  return {
    names, G,
    has: (k) => !!names[k] && here.has(names[k]),
    missing: () => names.flatMap((n, k) => (n && !here.has(n) ? [k] : [])),
    part: () => names.filter((n) => n && here.has(n)).length / Math.max(1, names.length),
    async read(k) { const b = await desktop.readyRead(names[k]).catch(() => null); return b && unpackPiece(b, size(k)); },
    async keep(k, piece) {
      if (!names[k] || piece.packets.length !== size(k) || piece.packets.some((p) => !p)) return;
      if (await desktop.readyWrite(names[k], packPiece(piece)).catch(() => false)) here.add(names[k]);
    },
  };
}
