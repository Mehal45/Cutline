// node test/captions.test.mjs : the auto-caption arithmetic: no missed, doubled or runaway words, times in order.
import assert from "node:assert/strict";
import { speechParts, planChunks, joinChunk, toTimeline, cleanWords, loops } from "../src/speech-chunks.js";

const RATE = 16000, WIN = 512 / RATE;
const W = (text, step = 0.3) => text.split(" ").map((t, i) => ({ text: " " + t, timestamp: [i * step, (i + 1) * step] }));
const said = (words) => words.map((w) => w.text.trim()).join(" ");
const inOrder = (words, m) => words.forEach((w, i) => {
  assert.ok(w.timestamp.every(Number.isFinite) && w.timestamp[1] >= w.timestamp[0], `${m}: word ${i} ends before it starts`);
  if (i) assert.ok(w.timestamp[0] >= words[i - 1].timestamp[1] - 1e-6, `${m}: "${w.text}" starts before "${words[i - 1].text}" ends`);
});
const rng = (s) => () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;

// Nothing said, nothing to do.
assert.deepEqual(speechParts(new Float32Array(500), 16), []);
assert.deepEqual(speechParts(new Float32Array(0), 0), []);
assert.deepEqual(speechParts(null, 0), []);
assert.deepEqual(speechParts(null, 12), [[0, 12]]);
assert.deepEqual(planChunks([]), []);
assert.deepEqual(cleanWords([], 5), []);

// Runaway repeats go, natural ones stay.
const clean = (t) => said(cleanWords(W(t), 999));
assert.equal(clean("so we go to the shop to the shop to the shop to the shop now"), "so we go to the shop now");
assert.equal(clean("thanks for watching this thanks for watching this thanks for watching this bye"), "thanks for watching this bye");
assert.equal(clean("no no no I said very very good"), "no no no I said very very good");
assert.equal(clean("make this video for me make this video for me"), "make this video for me make this video for me");
assert.equal(clean("you you you you you you you you"), "you");
assert.ok(loops(W("a b c d a b c d a b c d")) && !loops(W("a b c d a b c d")));

// Sound notes go, the words after them don't.
assert.equal(clean("[Music] hello there"), "hello there");
assert.equal(clean("[upbeat music playing] hello (laughs) there"), "hello there");
assert.equal(clean("(laughs) well (oops I went on talking"), "well I went on talking");
assert.equal(said(cleanWords([{ text: "", timestamp: [0, 1] }, { text: " hi", timestamp: [1, null] }, { text: " x", timestamp: [null, null] }], 5)), "hi");

// Numbers and endings that come back in two parts are one word.
{
  const t = cleanWords([" Sonnet", " 5", ".6", " that", "'s", " 50", "%", " -", " ok"].map((text, i) => ({ text, timestamp: [i, i + 1] })), 20);
  assert.deepEqual(t.map((w) => w.text), [" Sonnet", " 5.6", " that's", " 50%", " -", " ok"]); assert.deepEqual(t[1].timestamp, [1, 3]); inOrder(t, "joined");
}

// Times that come back jumbled, too long or outside the stretch.
{
  const t = cleanWords([{ text: "a", timestamp: [2, 1] }, { text: "b", timestamp: [1, 9] }, { text: "c", timestamp: [2.5, 2.6] }, { text: "d", timestamp: [30, 31] }], 6);
  assert.equal(said(t), "a b c d"); inOrder(t, "jumbled"); assert.ok(t.every((w) => w.timestamp[1] <= 6));
}

// Whole recordings: made-up speech, cut into stretches, "read" perfectly, put back. Every word once, at its own time.
for (let seed = 1; seed <= 300; seed++) {
  const r = rng(seed), words = [];
  let t = r() * 5;
  const total = 20 + r() * 160, chatty = r();
  while (t < total) {
    const d = 0.15 + r() * 0.5;
    words.push([t, t + d]);
    t += d + (r() < chatty * 0.2 ? 1 + r() * 8 : r() * 0.15); // some recordings hardly ever pause
  }
  const dur = t + r() * 3, odds = new Float32Array(Math.floor(dur / WIN));
  for (const [a, b] of words) for (let i = Math.floor(a / WIN); i <= b / WIN && i < odds.length; i++) odds[i] = 0.6 + r() * 0.4;
  const parts = speechParts(odds, dur), plan = planChunks(parts, odds), m = `recording ${seed}`;
  const pieces = plan.flat();
  pieces.forEach((p, i) => { assert.ok(p.to > p.from); if (i) assert.ok(p.from >= pieces[i - 1].to - 1e-9, `${m}: sound used twice`); });
  for (const [a, b] of words) {
    const covered = pieces.reduce((s, p) => s + Math.max(0, Math.min(b, p.to) - Math.max(a, p.from)), 0);
    assert.ok(covered >= b - a - 1e-6, `${m}: word at ${a.toFixed(2)} s left out`);
  }
  const back = [];
  for (const chunk of plan) {
    const last = chunk.at(-1), len = last.at + last.to - last.from;
    assert.ok(len <= 28 + 1e-6, `${m}: stretch of ${len} s`);
    if (dur > 30) assert.ok(len >= 0.4, `${m}: a crumb of ${len} s`);
    const heard = [];
    for (const p of chunk) words.forEach(([a, b], i) => { const mid = (a + b) / 2; if (mid >= p.from && mid < p.to) heard.push({ text: ` w${i}`, timestamp: [Math.max(0, a - p.from + p.at), Math.min(len, b - p.from + p.at)] }); });
    back.push(...toTimeline(cleanWords(heard, len), chunk));
  }
  assert.equal(said(back), words.map((_, i) => `w${i}`).join(" "), `${m}: words missed or doubled`);
  inOrder(back, m);
  back.forEach((w, i) => assert.ok(Math.abs(w.timestamp[0] - words[i][0]) < 0.26, `${m}: w${i} at ${w.timestamp[0]}, said at ${words[i][0]}`));
}

// The joined sound is the recording's own, each piece in its place.
{
  const audio = Float32Array.from({ length: RATE * 10 }, (_, i) => i + 1), chunk = planChunks([[1, 2], [5, 6.5], [9.5, 10]])[0], out = joinChunk(audio, chunk, RATE);
  for (const p of chunk) for (const s of [0, 100, Math.round((p.to - p.from) * RATE) - 2]) assert.equal(out[Math.round(p.at * RATE) + s], audio[Math.round(p.from * RATE) + s]);
  assert.equal(out[Math.round(1.4 * RATE)], 0);
}
console.log("captions: ok");
