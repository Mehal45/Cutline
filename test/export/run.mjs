// Real exports of a small project: length, the check, "update an earlier export" and "Lower under voice".
//   npm run test:export        (needs ffmpeg; about a minute, and the graphics card to itself)
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const app = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const electron = createRequire(import.meta.url)("electron");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cutline-export-"));
const at = (n) => path.join(dir, n);
const run = (cmd, args, opt = {}) => {
  const r = spawnSync(cmd, args, { maxBuffer: 2 ** 29, timeout: 5 * 60 * 1000, ...opt });
  if (r.error || r.status !== 0) throw new Error(`${path.basename(cmd)}: ${r.error?.message || r.stdout + "\n" + r.stderr}`);
  return r;
};
const ff = (...a) => run("ffmpeg", ["-v", "error", "-y", ...a]);
const W = 640, H = 360, FPS = 60;
const doExport = (project, name, opts = {}) => {
  const file = at(name + ".cutline");
  fs.writeFileSync(file, JSON.stringify({ app: "Cutline", version: 1, project }));
  const t = Date.now();
  const r = run(electron, [app, "--export", file, "--out", at(name + ".mp4"), "--opts", JSON.stringify({ fps: FPS, width: W, height: H, quality: "high", ...opts })], { encoding: "utf8" });
  const lines = r.stdout.split(/\r?\n/).filter((l) => l && !l.startsWith("PROGRESS"));
  console.log(`${name}: ${((Date.now() - t) / 1000).toFixed(1)} s\n  ${lines.join("\n  ")}`);
  return lines;
};
const frames = (name) => { // small grey pictures
  const size = 64 * 36, b = run("ffmpeg", ["-v", "error", "-i", at(name + ".mp4"), "-vf", "scale=64:36,format=gray", "-fps_mode", "passthrough", "-f", "rawvideo", "-"]).stdout;
  return Array.from({ length: b.length / size }, (_, i) => b.subarray(i * size, (i + 1) * size));
};
const diff = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]); return s / a.length; };
const level = (name, from, to, hz) => {
  const r = run("ffmpeg", ["-hide_banner", "-ss", String(from), "-t", String(to - from), "-i", at(name + ".mp4"), "-af", `bandpass=f=${hz}:w=60,bandpass=f=${hz}:w=60,volumedetect`, "-f", "null", "-"], { encoding: "utf8" });
  return +/mean_volume: (-?[\d.]+)/.exec(r.stderr)[1];
};

try {
  // Voice: 300 Hz "talking" from 2 to 4 s. Music: 2000 Hz all the way.
  ff("-f", "lavfi", "-i", `testsrc2=s=${W}x${H}:r=${FPS}:d=8`, "-f", "lavfi", "-i", "aevalsrc='0.3*sin(2*PI*300*t)*between(t,2,4)':s=48000:d=8", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", at("clip.mp4"));
  ff("-f", "lavfi", "-i", "aevalsrc='0.1*sin(2*PI*2000*t)':s=48000:d=8", at("music.wav"));
  const media = {
    v: { id: "v", name: "clip.mp4", kind: "video", duration: 8, w: W, h: H, path: at("clip.mp4"), size: fs.statSync(at("clip.mp4")).size },
    m: { id: "m", name: "music.wav", kind: "audio", duration: 8, w: 0, h: 0, path: at("music.wav"), size: fs.statSync(at("music.wav")).size },
  };
  const anim = { in: { type: "none", dur: 0.4 }, out: { type: "none", dur: 0.4 } };
  const project = {
    width: W, height: H, fps: FPS, media, texts: [], overlays: [], effects: [], backgrounds: [], markers: [{ id: "k1", t: 1, label: "Start" }],
    main: [{ id: "c1", mediaId: "v", in: 0, dur: 8, anim, transform: { x: 0.5, y: 0.5, scale: 1, rotation: 0 }, transition: null }],
    audio: [{ id: "a1", mediaId: "m", in: 0, start: 0, dur: 8, track: 0, audio: { duck: 12 } }],
  };
  const one = doExport(project, "one");
  assert.ok(one.some((l) => /^CHECKED \d\d pictures, 0 problems/.test(l)), "the check passes");
  const a = frames("one");
  assert.equal(a.length, 480);

  const quiet = level("one", 2.4, 3.8, 2000), loud = level("one", 5.5, 7.5, 2000);
  console.log(`music: ${loud} dB alone, ${quiet} dB under the voice`);
  assert.ok(Math.abs(loud - quiet - 12) < 1, "12 dB lower under the voice");

  // A text appears at 3.2-3.6 s: only the two seconds around it are drawn again.
  const text = { id: "t1", text: "CHANGED", start: 3.2, dur: 0.4, x: 0.5, y: 0.5, scale: 1, rotation: 0, track: 0, anim, style: { font: "Arial", size: 120, weight: 800, color: "#ffffff", align: "center" } };
  const changed = { ...project, texts: [text] };
  const two = doExport(changed, "two", { base: at("one.mp4"), ranges: [[3.2, 3.6]] });
  assert.ok(two.some((l) => l === "UPDATED 120 of 480 frames drawn again, 360 copied"));
  assert.ok(two.some((l) => /, 0 problems$/.test(l)));
  doExport(changed, "full");
  const b = frames("two"), c = frames("full");
  assert.equal(b.length, 480);
  for (let i = 0; i < 480; i++) {
    if (i < 120 || i >= 240) assert.equal(diff(a[i], b[i]), 0, `frame ${i} is an exact copy`);
    assert.ok(diff(b[i], c[i]) < 2.5, `frame ${i} looks like a full export (${diff(b[i], c[i]).toFixed(2)})`);
  }
  if (process.env.KEEP) fs.copyFileSync(at("two.mp4"), process.env.KEEP);
  assert.ok(diff(a[204], b[204]) > 1.5, `the text is really there (${diff(a[204], b[204]).toFixed(2)})`);

  // Only the sound changed: no picture is drawn.
  const three = doExport({ ...project, audio: [] }, "sound", { base: at("one.mp4"), ranges: [] });
  assert.ok(three.some((l) => l === "UPDATED 0 of 480 frames drawn again, 480 copied"));
  assert.equal(frames("sound").length, 480);
  assert.ok(level("sound", 5.5, 7.5, 2000) < loud - 30, "the music is gone");

  // Pieces made in advance (src/ready.js), with the fast writer and with the browser's (Macs, phones).
  let quick = true;
  for (const [kind, how] of [["quick", {}], ["browser", { native: false }]]) {
    const joined = (lines) => +/^JOINED (\d+) of 480/m.exec(lines.join("\n"))?.[1];
    if (kind === "browser" && !quick) break; // no fast writer here: the first round was the browser's already
    const first = doExport(project, `${kind}-1`, { ready: true, ...how });
    assert.equal(joined(first), 0);
    if (kind === "quick") quick = !first.some((l) => l === "WRITER browser");
    const again = doExport(project, `${kind}-2`, { ready: true, ...how });
    assert.equal(joined(again), 480, "nothing is drawn the second time");
    assert.ok(again.some((l) => /, 0 problems$/.test(l)));
    const edited = doExport(changed, `${kind}-3`, { ready: true, ...how });
    assert.equal(joined(edited), 240, "only the pieces near the text are drawn");
    assert.ok(edited.some((l) => /, 0 problems$/.test(l)));
    const p = frames(`${kind}-1`), q = frames(`${kind}-2`), r = frames(`${kind}-3`);
    assert.deepEqual([p.length, q.length, r.length], [480, 480, 480]);
    for (let i = 0; i < 480; i++) {
      assert.equal(diff(p[i], q[i]), 0, `${kind}: frame ${i} is the same`);
      if (i < 120 || i >= 360) assert.equal(diff(p[i], r[i]), 0, `${kind}: frame ${i} is an exact copy`);
      assert.ok(diff(r[i], c[i]) < 2.5, `${kind}: frame ${i} looks like a full export (${diff(r[i], c[i]).toFixed(2)})`);
    }
  }

  // A length rounded up a hair must not add a frame; a wrong base is refused with a clear message.
  doExport({ ...project, main: [{ ...project.main[0], dur: 1.016667 }], audio: [] }, "short");
  assert.equal(frames("short").length, 61);
  assert.throws(() => doExport(project, "bad", { width: 320, height: 180, base: at("one.mp4"), ranges: [] }), /can't be updated/);
  console.log("export: all ok");
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
