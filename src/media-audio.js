// Decoded audio for media files (cached), shared by the export mix, captions and loudness levelling.
import { loudnessGain } from "./audiofx.js";
import { byteSource, decodeBigAudio } from "./bigfile.js";

const decoded = new Map(); // mediaId -> Promise<AudioBuffer | null>
const done = new Set(); // mediaIds whose whole sound is ready
const levels = new Map(); // mediaId -> gain (computed once per file)

export function decodeMedia(media) {
  if (!decoded.has(media.id)) {
    decoded.set(media.id, (async () => {
      if (media.kind !== "video" && media.kind !== "audio") return null;
      // Big recordings: decoded a piece at a time (loading a multi-GB file whole would fail).
      // MKV on the desktop: the saved scan has the sound (no need to read the recording again).
      const scannedMkv = /\.(mkv|webm)$/i.test(media.name) && media.path && window.cutlineDesktop?.scan;
      const big = scannedMkv || (/\.(mkv|webm|mp4|m4v|mov)$/i.test(media.name) && (await byteSource(media).then((s) => s.size).catch(() => 0)) > (globalThis.CUTLINE_LAZY_BYTES ?? 512e6));
      if (big) return decodeBigAudio(media).catch((e) => { console.warn("audio", media.name, e); return null; });
      try {
        const ctx = new OfflineAudioContext(1, 1, 48000);
        return await ctx.decodeAudioData(await media.file.arrayBuffer());
      } catch {
        // Some containers the browser's decoder can't open whole; try reading the sound track directly.
        return decodeBigAudio(media).catch(() => null); // null = silent video
      }
    })());
  }
  const job = decoded.get(media.id);
  job.then(() => done.add(media.id));
  return job;
}

/** Recordings whose sound is read a piece at a time (so only the used part needs decoding). */
async function inPieces(media) {
  if (/\.(mkv|webm)$/i.test(media.name) && media.path && window.cutlineDesktop?.scan) return true;
  return /\.(mkv|webm|mp4|m4v|mov)$/i.test(media.name) && (await byteSource(media).then((s) => s.size).catch(() => 0)) > (globalThis.CUTLINE_LAZY_BYTES ?? 512e6);
}

/**
 * The sound of just the parts of a file that are used: ranges = [[from, to], ...] seconds. Returns a function
 * (from) => AudioBuffer | null; a buffer's `from` is where it starts in the file. An hour-long recording with two
 * minutes used takes a moment instead of many seconds.
 */
export async function decodeParts(media, ranges) {
  const whole = async () => { const buf = await decodeMedia(media); return () => buf; };
  if (done.has(media.id) || !(await inPieces(media))) return whole();
  const merged = [];
  for (const [a, b] of [...ranges].sort((x, y) => x[0] - y[0])) {
    const last = merged.at(-1);
    if (last && a - last[1] < 3) last[1] = Math.max(last[1], b); else merged.push([Math.max(0, a), b]);
  }
  try {
    const bufs = [];
    for (const r of merged) bufs.push(await decodeBigAudio(media, r));
    return (from) => bufs[merged.findIndex(([a, b]) => from >= a - 1e-3 && from <= b)] ?? null;
  } catch (e) { console.warn("audio part", media.name, e); return whole(); }
}

/** Loudness-levelling gain for a whole file; null until it has been measured (measuring starts on first ask). */
export function levelFor(media) {
  if (levels.has(media.id)) return levels.get(media.id);
  levels.set(media.id, null);
  decodeMedia(media).then((buf) => levels.set(media.id, buf ? loudnessGain(buf) : 1));
  return null;
}
