// The arithmetic behind auto-captions (no browser parts, tested in test/captions.test.mjs): where people speak, how the
// speech is cut into stretches for Whisper, and tidying up the words that come back.

const WIN = 512 / 16000; // the voice detector's step in seconds
const MAX = 28; // Whisper reads up to 30 s at once
const KEEP_GAP = 0.8; // pauses up to this long stay as they are; longer ones are shortened to this

/** Stretches of speech [[from, to], ...] in seconds. Without odds (no detector), the whole recording. */
export function speechParts(odds, duration) {
  if (!odds) return duration > 0 ? [[0, duration]] : [];
  const out = [];
  let from = null, quiet = 0;
  // Starts at 0.5, and only ends after 0.4 s below 0.35: soft word endings stay in.
  for (let i = 0; i < odds.length; i++) {
    if (odds[i] >= 0.5) { from ??= i; quiet = 0; }
    else if (from !== null && odds[i] < 0.35 && ++quiet * WIN > 0.4) { out.push([from * WIN, (i - quiet + 1) * WIN]); from = null; quiet = 0; }
  }
  if (from !== null) out.push([from * WIN, odds.length * WIN]);
  const padded = [];
  for (const [a, b] of out) {
    if (b - a < 0.12) continue; // a click, not a word
    const s = Math.max(0, a - 0.25), e = Math.min(duration, b + 0.3), last = padded[padded.length - 1];
    if (last && s <= last[1]) last[1] = e; else padded.push([s, e]);
  }
  return padded;
}

/** The quietest moment in [a, b] (seconds), for cutting speech that goes on without a pause. */
function quietest(odds, a, b) {
  if (!odds) return b;
  let best = b, low = Infinity;
  for (let i = Math.ceil(a / WIN); i <= Math.floor(b / WIN) && i < odds.length; i++) {
    const v = (odds[i - 1] ?? 1) + odds[i] + (odds[i + 1] ?? 1);
    if (v < low) { low = v; best = (i + 0.5) * WIN; }
  }
  return best;
}

/**
 * Groups speech into stretches for Whisper: [[{ from, to, at }, ...], ...]. `at` is where the piece sits inside its stretch
 * (long silences are shortened, so it differs from its place on the timeline).
 */
export function planChunks(parts, odds = null) {
  const pieces = [];
  for (const [a, b] of parts) {
    let s = a;
    while (b - s > MAX) { const end = Math.min(s + MAX, b - 3), cut = quietest(odds, end - 10, end); // never a crumb at the end
      pieces.push([s, cut]); s = cut; }
    if (b > s) pieces.push([s, b]);
  }
  const out = [];
  let cur = null, len = 0;
  for (const [from, to] of pieces) {
    const last = cur?.[cur.length - 1];
    const gap = last ? Math.min(KEEP_GAP, from - last.to) : 0;
    if (!cur || len + gap + (to - from) > MAX) { cur = []; out.push(cur); len = 0; } else len += gap;
    cur.push({ from, to, at: len });
    len += to - from;
  }
  return out;
}

/** The sound of one stretch: its pieces one after another, with silence in the (shortened) gaps. */
export function joinChunk(audio, chunk, rate) {
  const last = chunk[chunk.length - 1];
  const out = new Float32Array(Math.ceil((last.at + last.to - last.from) * rate));
  for (const p of chunk) out.set(audio.subarray(Math.round(p.from * rate), Math.min(audio.length, Math.round(p.from * rate) + out.length - Math.round(p.at * rate), Math.round(p.to * rate))), Math.round(p.at * rate));
  return out;
}

/** Moves words from their time inside a stretch to their time on the timeline. */
export function toTimeline(words, chunk) {
  const pieceAt = (t) => { let p = chunk[0]; for (const x of chunk) if (x.at <= t) p = x; return p; };
  const out = words.map((w) => {
    const [s, e] = w.timestamp, p = pieceAt((s + e) / 2);
    const put = (t) => Math.min(p.to, Math.max(p.from, p.from + t - p.at));
    return { ...w, timestamp: [put(s), Math.max(put(s) + 0.05, put(e))] };
  });
  // Pushed into its piece, a word may touch the next one: it ends where that starts.
  out.forEach((w, i) => { const n = out[i + 1]; if (n) w.timestamp[1] = Math.max(w.timestamp[0], Math.min(w.timestamp[1], n.timestamp[0])); });
  return out;
}

const plain = (w) => w.text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

/** Where a phrase of 1–12 words comes back to back too often: { at, size, times }, or null. */
function loopAt(words, start = 0) {
  const w = words.map(plain);
  for (let i = start; i < w.length; i++) {
    for (let size = 1; size <= 12 && i + size * 2 <= w.length; size++) {
      let times = 1;
      while (i + size * (times + 1) <= w.length && w.slice(i, i + size).every((x, k) => x === w[i + size * times + k])) times++;
      // "no no no" is speech; the same four words three times in a row is Whisper being stuck.
      if (times >= (size === 1 ? 6 : size < 4 ? 4 : 3)) return { at: i, size, times };
    }
  }
  return null;
}
export const loops = (words) => !!loopAt(words);

/** Whisper hands over "5" and ".6" (or "that" and "'s") as two words: these belong together. */
function joinSplit(words) {
  const out = [];
  for (const w of words) {
    const last = out[out.length - 1];
    if (last && /^[.,:'’%\-–!?…]/.test(w.text)) out[out.length - 1] = { ...last, text: last.text + w.text, timestamp: [last.timestamp[0], w.timestamp[1] ?? last.timestamp[1]] };
    else out.push(w);
  }
  return out;
}

/** Tidies one stretch's words: no sound notes ("[Music]"), no runaway repeats, sensible times. */
export function cleanWords(words, length) {
  let out = [];
  let note = "";
  for (const [i, w] of words.entries()) {
    const t = (w.text || "").trim();
    if (!t || !w.timestamp || w.timestamp[0] == null) continue;
    if (note) { if (t.includes(note)) note = ""; continue; }
    if (/^[[(*♪]/.test(t)) { const end = { "[": "]", "(": ")", "*": "*", "♪": "♪" }[t[0]]; if (!t.slice(1).includes(end) && words.slice(i + 1, i + 9).some((x) => x.text?.includes(end))) note = end; continue; }
    out.push(w);
  }
  out = joinSplit(out);
  for (let l; (l = loopAt(out));) out.splice(l.at + l.size, l.size * (l.times - 1));
  // Every word starts after the one before it and ends before the next.
  let at = 0;
  const timed = out.map((w) => {
    const s = Math.min(length, Math.max(at, w.timestamp[0]));
    const e = Math.min(length, Math.max(s + 0.05, w.timestamp[1] ?? s + 0.3));
    at = s;
    return { text: w.text, timestamp: [s, e] };
  });
  timed.forEach((w, i) => { const n = timed[i + 1]; if (n && w.timestamp[1] > n.timestamp[0]) w.timestamp[1] = Math.max(w.timestamp[0], n.timestamp[0]); });
  return timed;
}
