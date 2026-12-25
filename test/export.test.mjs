// node test/export.test.mjs : the sums behind "Update an earlier export" and the check after an export.
import assert from "node:assert/strict";
import fs from "node:fs";
const load = (f) => {
  const src = fs.readFileSync(new URL("../src/" + f, import.meta.url), "utf8").replace(/^import .*$/gm, "").replace(/^export \{ THUMB.*$/m, "export const THUMB_W = 64, THUMB_H = 36;");
  return import("data:text/javascript;base64," + Buffer.from(src).toString("base64"));
};
const { freshFrames } = await load("export-update.js");
const { blackStretches, difference, THUMB_W, THUMB_H } = await load("export-check.js");
const keys = Array.from({ length: 600 }, (_, i) => i % 120 === 0); // 10 s at 60 fps, a key frame every 2 s
const runs = (f) => { const out = []; let a = null; for (let i = 0; i <= f.length; i++) { if (f[i] && a === null) a = i; if (!f[i] && a !== null) { out.push([a, i]); a = null; } } return out; };
assert.deepEqual(runs(freshFrames([[3, 3.5]], keys, 600, 60)), [[120, 240]], "widened to the whole group");
assert.deepEqual(runs(freshFrames([[2, 4]], keys, 600, 60)), [[120, 240]], "exact groups stay exact");
assert.deepEqual(runs(freshFrames([], keys, 600, 60)), [], "only the sound: nothing drawn");
assert.deepEqual(runs(freshFrames([[9.9, 10]], keys, 600, 60)), [[480, 600]]);
assert.deepEqual(runs(freshFrames([[0, 1], [8, 99]], keys, 600, 60)), [[0, 120], [480, 600]]);
assert.deepEqual(runs(freshFrames([], keys, 660, 60)), [[480, 660]], "a longer video: the new end is drawn");
assert.deepEqual(runs(freshFrames([], keys, 300, 60)), [], "a shorter video needs nothing new");
// frame count
const ex = fs.readFileSync(new URL("../src/export.js", import.meta.url), "utf8");
const frameCount = eval(/export const frameCount = (.*);/.exec(ex)[1]);
assert.equal(frameCount(39.716667, 60), 2383);
assert.equal(frameCount(10, 60), 600);
assert.equal(frameCount(1.01, 30), 31, "a part-frame at the end still counts");
for (let n = 1; n < 4000; n++) assert.equal(frameCount(+(n / 60).toFixed(4), 60), n, "rounded length of " + n + " frames");
// check
const pic = (v) => new Uint8Array(THUMB_W * THUMB_H).fill(v);
const thumbs = new Map(Array.from({ length: 40 }, (_, k) => [k * 15, pic(k >= 8 && k < 14 ? 0 : 90)]));
assert.deepEqual(blackStretches(thumbs, 15, 60), [[2, 3.5]]);
assert.equal(difference(pic(50), pic(50)), 0);
const b = pic(50); for (let y = 0; y < 6; y++) for (let x = 0; x < 8; x++) b[y * THUMB_W + x] = 200;
assert.ok(difference(pic(50), b) > 100, "a small wrong corner is seen");
console.log("export: ok");
