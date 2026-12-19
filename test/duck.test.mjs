// node test/duck.test.mjs : "Lower under voice" goes down before speech, stays down in short pauses, comes back slowly.
import assert from "node:assert/strict";
import fs from "node:fs";
const src = fs.readFileSync(new URL("../src/duck-math.js", import.meta.url), "utf8");
const { STEP, talkingMap, stretches, duckAmount } = await import("data:text/javascript;base64," + Buffer.from(src).toString("base64"));

// 10 s at 48 kHz: quiet hiss, talking 2-4 s and 4.5-6 s, a 20 ms click at 8 s.
const sr = 48000, pcm = new Float32Array(sr * 10);
for (let i = 0; i < pcm.length; i++) {
  const t = i / sr, talk = (t >= 2 && t < 4) || (t >= 4.5 && t < 6) || (t >= 8 && t < 8.02);
  pcm[i] = Math.sin(i * 12.9898) * 0.0008 + (talk ? Math.sin(2 * Math.PI * 180 * t) * 0.25 : 0);
}
const map = talkingMap([pcm], sr), marks = [];
let from = null;
for (let i = 0; i <= map.length; i++) {
  if (map[i] && from === null) from = i;
  if (!map[i] && from !== null) { marks.push([from * STEP, i * STEP]); from = null; }
}
const list = stretches(marks);
assert.equal(list.length, 1, "the half-second pause is bridged and the click ignored: " + JSON.stringify(list));
assert.ok(Math.abs(list[0][0] - 2) < 0.03 && Math.abs(list[0][1] - 6) < 0.03, JSON.stringify(list));
assert.equal(duckAmount(list, 1.5), 0);
assert.ok(duckAmount(list, 1.9) > 0.4, "already going down before the first word");
assert.ok(duckAmount(list, 2.02) > 0.95);
assert.equal(duckAmount(list, 4.2), 1, "no pumping in a short pause");
assert.ok(duckAmount(list, 6.35) > 0.3 && duckAmount(list, 6.35) < 0.7, "comes back slowly");
assert.equal(duckAmount(list, 8), 0);
assert.equal(duckAmount([], 3), 0);
assert.equal(talkingMap([new Float32Array(sr)], sr).some((x) => x), false, "silence is not talking");
console.log("duck: ok");
