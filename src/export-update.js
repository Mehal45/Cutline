// "Update an earlier export": only the stretches that changed are drawn and encoded again; every other picture is
// copied from the earlier MP4 as it is (no quality loss, and minutes become seconds). The sound is always made new,
// so with no changed stretches at all this puts new sound under the same picture.
import { demux, ensureData, releaseData } from "./decode.js";

const base = (p) => String(p).split(/[\\/]/).pop();
let opened = 0;

/** A media-like object for a video file on disk (desktop app). */
export function fileMedia(path) {
  const url = window.cutlineDesktop.fileUrl(path) + "&v=" + Date.now();
  return { id: `file:${++opened}:${path}`, name: base(path), kind: "video", path, url, file: { arrayBuffer: () => fetch(url).then((r) => { if (!r.ok) throw new Error("can't read " + base(path)); return r.arrayBuffer(); }) } };
}

const sameBytes = (a, b) => {
  if (!a || !b) return !a && !b;
  const x = new Uint8Array(a.buffer ?? a, a.byteOffset ?? 0, a.byteLength), y = new Uint8Array(b.buffer ?? b, b.byteOffset ?? 0, b.byteLength);
  return x.length === y.length && x.every((v, i) => v === y[i]);
};

/**
 * Which frames must be drawn again: ranges (seconds) widened to whole groups of pictures, because a copied group must
 * start with a key frame. keys[i] = frame i of the earlier video is a key frame; frames past its end are always new.
 */
export function freshFrames(ranges, keys, frames, fps) {
  const fresh = new Uint8Array(frames);
  const mark = (a, b) => {
    while (a > 0 && !(a < keys.length && keys[a])) a--;
    while (b < frames && !(b < keys.length && keys[b])) b++;
    fresh.fill(1, a, Math.min(b, frames));
  };
  for (const [from, to] of ranges) {
    const a = Math.max(0, Math.floor(from * fps + 1e-3)), b = Math.min(frames, Math.ceil(to * fps - 1e-3));
    if (b > a) mark(Math.min(a, frames), b);
  }
  if (keys.length < frames) mark(Math.max(0, keys.length - 1), frames);
  return fresh;
}

/** Opens the earlier video and checks that its pictures can be used in this export. */
export async function openEarlier(path, ranges, { frames, fps, width, height }) {
  const d = await demux(fileMedia(path));
  const other = (why) => new Error(`${base(path)} can't be updated: ${why}. Export the whole video once, then it can.`);
  if (!d) throw other("it can't be read as an MP4");
  if (d.config.codedWidth !== width || d.config.codedHeight !== height) throw other(`it is ${d.config.codedWidth}×${d.config.codedHeight}, this export is ${width}×${height}`);
  if (d.samples.some((s, i) => Math.abs(s.ts - (i * 1e6) / fps) > 2000)) throw other(`its frames don't sit on this frame rate (${fps} fps)`);
  const fresh = freshFrames(ranges, d.samples.map((s) => s.key), frames, fps);
  return {
    fresh, config: d.config, colorSpace: d.colorSpace,
    /** New pictures only fit between the old ones when the encoder was set up the same way. */
    check(decoderConfig) {
      if (decoderConfig && !sameBytes(decoderConfig.description, d.config.description)) throw other("it was made with other picture settings");
    },
    async sample(i) {
      await ensureData(d, i, i + 1);
      const s = d.samples[i], data = s.data;
      releaseData(d, i, i + 1);
      return { data: data instanceof Uint8Array ? data : new Uint8Array(data), key: s.key };
    },
  };
}
