// node test/animations.test.mjs : every In, Out and Constant animation settles, stays finite and survives a cut.
import assert from "node:assert/strict";
import { ANIMATIONS, LOOPS, animState, letterStates, splitAnim } from "../src/animations.js";
const near = (a, b, m) => assert.ok(Math.abs(a - b) < 1e-6, `${m}: ${a} is not ${b}`);
const rest = { alpha: 1, dx: 0, dy: 0, scale: 1, reveal: 1, rot: 0, sx: 1, sy: 1, blur: 0, tx: 0, ty: 0 };
const letters = [..."Hello big world"].flatMap((c, i, all) => (c === " " ? [] : [{ word: all.slice(0, i).filter((x) => x === " ").length, line: i > 9 ? 1 : 0, x: i * 0.6, y: i > 9 ? 1.2 : 0 }]));
const none = { type: "none", dur: 0.4 };
const finite = (s, m) => { for (const [k, v] of Object.entries(s)) if (typeof v === "number") assert.ok(Number.isFinite(v), `${m} ${k}`); assert.ok(s.alpha >= -1e-9 && s.alpha <= 1 + 1e-9, `${m} alpha ${s.alpha}`); if (s.wipe) assert.ok(s.wipe.every((x) => x >= -1e-9 && x <= 1 + 1e-9), m + " wipe"); };
for (const [type, a] of Object.entries(ANIMATIONS)) {
  assert.ok(type === "none" || (a.label && a.group), type);
  const seen = { in: 0, out: 0 };
  for (const side of ["in", "out"]) {
    const anim = { in: none, out: none, [side]: { type, dur: 0.8 } };
    for (let t = 0; t <= 4; t += 0.02) {
      const s = animState(anim, t, 4), ls = letterStates(anim, t, 4, letters);
      finite(s, type); ls?.forEach((x) => finite(x, type));
      const all = [s, ...(ls || [])];
      if (all.some((x) => Object.keys(rest).some((k) => Math.abs(x[k] - rest[k]) > 1e-6) || x.wipe || x.scramble)) seen[side]++;
    }
    for (const [k, v] of Object.entries(rest)) { near(animState(anim, 2, 4)[k], v, `${type} ${side} at rest: ${k}`); letterStates(anim, 2, 4, letters)?.forEach((x) => near(x[k], v, `${type} letters ${k}`)); }
  }
  if (type !== "none") assert.ok(seen.in > 5 && seen.out > 5, `${type} does something (${seen.in}, ${seen.out})`);
}
for (const [type, a] of Object.entries(LOOPS)) {
  if (type === "none") continue;
  assert.ok(a.label && a.group, type);
  const anim = { in: none, out: none, loop: { type, speed: 1.3, amount: 1.5 } }, [x, y] = splitAnim(anim, 1.7, 6);
  for (let t = 0; t < 6; t += 0.05) {
    const s = animState(anim, t, 6), ls = letterStates(anim, t, 6, letters);
    finite(s, type); ls?.forEach((q) => finite(q, type));
    const c = t < 1.7 ? animState(x, t, 1.7) : animState(y, t - 1.7, 4.3);
    for (const k of Object.keys(rest)) near(c[k], s[k], `${type} after a cut: ${k} at ${t.toFixed(2)}`);
  }
}
// Captions: each word comes in when it's said.
const cap = { in: { type: "wdPop", dur: 0.2 }, out: none }, at = (t) => letterStates(cap, t, 4, letters, [0, 1, 2]);
near(at(0.9)[5].scale, 0, "second word waits"); near(at(1.5)[5].scale, 1, "second word is in"); near(at(1.5)[9].scale, 0, "third word waits");
console.log(`animations: ok (${Object.keys(ANIMATIONS).length - 1} in/out, ${Object.keys(LOOPS).length - 1} constant)`);
// A word that is half its size has its letters half as far apart.
{
  const an = { in: { type: "wdPop", dur: 0.8 }, out: none };
  let seen = 0;
  for (let t = 0; t < 0.8; t += 0.02) {
    const ls = letterStates(an, t, 4, letters), k = ls[0].scale;
    if (k < 0.1 || k > 0.9) continue;
    near(letters[1].x + ls[1].dx - letters[0].x - ls[0].dx, 0.6 * k, "letters of a growing word stay together"); seen++;
  }
  assert.ok(seen, "wdPop grows");
}
