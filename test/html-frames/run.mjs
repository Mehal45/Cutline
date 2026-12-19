// Checks that an export of an HTML clip never saves an old picture.
//   npm run test:html-frames            (needs ffmpeg; about a minute, and the graphics card to itself)
//   npm run test:html-frames -- <folder of another copy of Cutline> [how many exports]
// page/index.html draws its own frame number three times: with WebGL after a lot of work, in a 2D canvas, and as
// HTML. This runs the real export (src/html-clip.js: EXPORT_COPIES windows at once) and reads the numbers back
// from the finished MP4: every frame must show its own, in all three. Late pictures depend on timing, so it
// exports more than once.
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
const app = path.resolve(process.argv[2] || path.join(here, "..", ".."));
const RUNS = Number(process.argv[3]) || 2;
const FRAMES = 600, BITS = 12, CELL = 80, TIMEOUT = 10 * 60 * 1000;
const electron = createRequire(import.meta.url)("electron");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cutline-html-frames-"));
let failed = false;
// rows: what draws each number, and which number frame i must show.
const TESTS = [
  { page: "page", rows: [["WebGL", (i) => i], ["2D canvas", (i) => i], ["HTML", (i) => i]] },
  { page: "page-video", rows: [["60 fps video", (i) => i], ["25 fps video", (i) => Math.floor((i * 25) / 60 + 1e-6)]], videos: { "a.mp4": 60, "b.mp4": 25 } },
  { page: "page-native", rows: [["full-frame video", (i) => i]], videos: { "full.mp4": 60 } },
  { page: "page-box", rows: [["video in a box", (i) => i], ["page background", () => 4095]], videos: { "full.mp4": 60 } },
].filter((t) => !process.argv[4] || t.page === process.argv[4]);

/** A video that shows each frame's number in its top left corner. */
function numbered(file, fps) {
  const r = spawnSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", `testsrc2=s=${path.basename(file) === "full.mp4" ? "1920x1080" : "1600x900"}:r=${fps}:d=10`, "-f", "lavfi", "-i",
    `nullsrc=s=${BITS * CELL}x${CELL}:r=${fps}:d=10,format=yuv420p,geq=lum='16+219*mod(floor(N/pow(2,floor(X/${CELL}))),2)':cb=128:cr=128`,
    "-filter_complex", "[0][1]overlay=0:0,format=yuv420p", "-c:v", "libx264", "-preset", "veryfast", "-crf", "16", "-g", String(fps), file], { encoding: "utf8", timeout: TIMEOUT });
  if (r.error || r.status !== 0) throw new Error("ffmpeg: " + (r.error?.message || r.stderr));
}

/** The numbers in each frame of a video (NaN where a square is neither black nor white). */
function decode(file, ROWS) {
  // One value per square: its middle, averaged.
  const vf = `crop=${BITS * CELL}:${ROWS.length * CELL}:0:0,format=gray,scale=${BITS * 4}:${ROWS.length * 4}:flags=area`;
  const r = spawnSync("ffmpeg", ["-v", "error", "-i", file, "-vf", vf, "-fps_mode", "passthrough", "-f", "rawvideo", "-"], { maxBuffer: 2 ** 28, timeout: TIMEOUT });
  if (r.error) throw new Error("ffmpeg: " + r.error.message);
  if (r.status !== 0) throw new Error("ffmpeg: " + r.stderr);
  const w = BITS * 4, size = w * ROWS.length * 4, frames = [];
  for (let f = 0; f + size <= r.stdout.length; f += size) {
    frames.push(ROWS.map((_, row) => {
      let n = 0;
      for (let b = 0; b < BITS; b++) {
        const at = (dy, dx) => r.stdout[f + (row * 4 + dy) * w + b * 4 + dx];
        const v = (at(1, 1) + at(1, 2) + at(2, 1) + at(2, 2)) / 4;
        if (v > 80 && v < 175) return NaN;
        if (v >= 175) n |= 1 << b;
      }
      return n;
    }));
  }
  return frames;
}

try {
  for (const { page, rows, videos } of TESTS) {
  const src = path.join(dir, page);
  fs.cpSync(path.join(here, page), src, { recursive: true });
  for (const [name, fps] of Object.entries(videos || {})) numbered(path.join(src, name), fps);
  for (let run = 1; run <= RUNS; run++) {
    const out = path.join(dir, `${run}.mp4`), start = Date.now();
    const r = spawnSync(electron, [app, "--from-hyperframes", path.join(src, "index.html"), "--save", path.join(dir, `${run}.cutline`), "--out", out],
      { encoding: "utf8", timeout: TIMEOUT, env: { ...process.env, CUTLINE_PROF: "1" }, maxBuffer: 2 ** 26 });
    const seconds = (Date.now() - start) / 1000;
    if (r.error || r.status !== 0 || !fs.existsSync(out)) {
      throw new Error(`export ${run} failed (${r.error?.message || "exit " + r.status}):\n${(r.stdout || "").split("\n").filter((l) => !l.startsWith("PROGRESS")).join("\n")}\n${r.stderr || ""}`);
    }
    const frames = decode(out, rows);
    const wrong = frames.flatMap((shown, i) => (shown.every((n, k) => n === rows[k][1](i)) ? [] : [`${i} shows ${shown.join("/")}`]));
    const prof = /HTML FRAMES.*/.exec(r.stdout || "")?.[0];
    console.log(`${page}, export ${run}: ${frames.length} frames in ${seconds.toFixed(1)} s, ${wrong.length} wrong${prof ? ` (${prof})` : ""}`);
    if (wrong.length) console.log(`  ${rows.map((x) => x[0]).join("/")}: ` + wrong.slice(0, 20).join(", "));
    if (frames.length !== FRAMES) console.log(`  expected ${FRAMES} frames`);
    if (wrong.length || frames.length !== FRAMES) failed = true;
  }
  }
} catch (e) {
  console.error(e.message || e);
  failed = true;
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
console.log(failed ? "FAILED" : "PASSED");
process.exit(failed ? 1 : 0);
