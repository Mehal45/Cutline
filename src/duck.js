// Music that lowers itself while someone talks. item.audio.duck = how many dB lower (absent or 0 = off).
// Nothing is written on the timeline: the dips are worked out from where the voice clips are talking right now,
// so they stay right when clips are moved, cut or replaced. The preview and the export use the same numbers.
import { layoutMain } from "./store.js";
import { sourceAt } from "./speed.js";
import { decodeMedia } from "./media-audio.js";
import { STEP, talkingMap, stretches, duckAmount } from "./duck-math.js";

export const DUCK_DEFAULT = 12; // dB
const maps = new Map(); // media id -> Uint8Array | null (not measured yet)
const jobs = new Map(); // media id -> Promise
function measure(media) {
  if (!jobs.has(media.id)) {
    maps.set(media.id, null);
    jobs.set(media.id, decodeMedia(media).then((buf) => {
      maps.set(media.id, buf ? talkingMap(Array.from({ length: buf.numberOfChannels }, (_, i) => buf.getChannelData(i)), buf.sampleRate) : new Uint8Array(0));
    }, () => { maps.set(media.id, new Uint8Array(0)); }));
  }
  return jobs.get(media.id);
}

/** The clips the music listens to: the main track, video layers and long audio clips (short ones are sound effects). */
export function voiceItems(project) {
  const ts = project.trackState || {}, out = [];
  const add = (item, track, natural) => {
    const media = project.media[item.mediaId], role = item.audio?.role;
    if (!media || (media.kind !== "video" && media.kind !== "audio")) return;
    if (item.mute || ts[track]?.muted || item.audio?.duck || role === "other" || (!natural && role !== "voice")) return;
    if ((item.audio?.volume ?? 1) <= 0 && !item.keyframes?.volume?.length) return;
    out.push(item);
  };
  for (const s of layoutMain(project)) add(s, "main", true);
  for (const o of project.overlays || []) add(o, `overlay:${o.track ?? 0}`, true);
  for (const a of project.audio || []) add(a, `audio:${a.track ?? 0}`, a.dur >= 8);
  return out;
}

const hasDuck = (project) => [...project.main, ...(project.overlays || []), ...(project.audio || [])].some((x) => x.audio?.duck > 0);

/** Measures every voice clip (the export waits for this before mixing). */
export async function prepareDuck(project) {
  if (hasDuck(project)) await Promise.all(voiceItems(project).map((x) => measure(project.media[x.mediaId])));
}

const known = new WeakMap(); // project -> { list, complete } (every edit makes a new project object)
function talking(project) {
  const hit = known.get(project);
  if (hit?.complete) return hit.list;
  const marks = [];
  let complete = true;
  for (const item of voiceItems(project)) {
    const media = project.media[item.mediaId], map = maps.get(media.id);
    if (!map) { measure(media); complete = false; continue; }
    let from = null;
    const n = Math.ceil(item.dur / STEP);
    for (let i = 0; i <= n; i++) {
      const on = i < n && map[Math.floor(sourceAt(item, i * STEP) / STEP)] === 1;
      if (on && from === null) from = i;
      if (!on && from !== null) { marks.push([item.start + from * STEP, item.start + Math.min(item.dur, i * STEP)]); from = null; }
    }
  }
  const list = stretches(marks);
  if (complete) known.set(project, { list, complete });
  return list;
}

/** Volume multiplier for an item at timeline time t (1 for everything that doesn't duck). */
export function duckGain(project, item, t) {
  const db = item.audio?.duck;
  return db > 0 ? Math.pow(10, (-db * duckAmount(talking(project), t)) / 20) : 1;
}
