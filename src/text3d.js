// 3D text: real extruded letters with materials, bevels, lights and per-letter animators, drawn on the GPU.
//
// It works with every font the editor can show. Each letter is drawn once to a canvas and turned into a distance
// field (how far every point is from the letter's edge). The front and back faces are drawn from that field, so
// edges stay sharp and the bevel is shaded per pixel; the sides are a wall built along the letter's outline.
//
// text.three = { on, depth, bevel, material, side, rx, ry, rz, persp, light, glow, glowColor,
//                in: { type, dur, stagger, by, order }, out: {…}, loop: { type, amount, speed } }
// rx / ry / rz / depth / light / glow can have keyframes ("three.ry" and so on).
import { valueAt } from "./keyframes.js";

export const MATERIALS = {
  plastic: { label: "Glossy plastic", metal: 0, rough: 0.28 },
  matte: { label: "Matte", metal: 0, rough: 0.85 },
  metal: { label: "Brushed metal", metal: 1, rough: 0.42 },
  chrome: { label: "Chrome", metal: 1, rough: 0.08, tint: "#f2f5fa" },
  gold: { label: "Gold", metal: 1, rough: 0.2, tint: "#ffc34d", side: "#c47a12" },
  neon: { label: "Neon", metal: 0, rough: 0.6, emit: 1 },
  flat: { label: "Flat colour", metal: 0, rough: 1, flat: 1 },
};

/** Per-letter in / out animators. Each gives a letter's offset at k (1 = not there yet, 0 = in place). */
export const ANIMATORS = {
  none: { label: "None" },
  flip: { label: "Flip up", f: (k) => ({ rx: -100 * k, y: 0.25 * k, a: Math.min(1, (1 - k) * 4) }) },
  spinIn: { label: "Spin in", f: (k) => ({ ry: 200 * k, s: 1 - 0.6 * k, a: Math.min(1, (1 - k) * 4) }) },
  fly: { label: "Fly from the camera", f: (k) => ({ z: 7 * k, a: Math.min(1, (1 - k) * 5), ry: -35 * k }) },
  depth: { label: "Rise from the distance", f: (k) => ({ z: -14 * k, a: 1 - k }) },
  drop: { label: "Drop and bounce", ease: "bounce", f: (k) => ({ y: -3.2 * k, a: k > 0.98 ? 0 : 1 }) },
  tumble: { label: "Tumble", f: (k, r) => ({ rx: 220 * k * r[0], ry: 260 * k * r[1], rz: 160 * k * r[2], y: 1.6 * k * r[2], z: 3 * k, a: Math.min(1, (1 - k) * 4) }) },
  assemble: { label: "Assemble from pieces", f: (k, r) => ({ x: 6 * k * r[0], y: 4 * k * r[1], z: 6 * k * r[2], rx: 300 * k * r[1], ry: 300 * k * r[2], a: Math.min(1, (1 - k) * 2) }) },
  door: { label: "Swing open", f: (k) => ({ ry: 95 * k, x: -0.35 * k, a: Math.min(1, (1 - k) * 3) }) },
  pop: { label: "Pop", ease: "back", f: (k) => ({ s: Math.max(0, 1 - k), a: 1 }) },
};

/** Motion that repeats for as long as the text is on screen. */
export const LOOPS = {
  none: { label: "None" },
  sway: { label: "Sway", whole: true, f: (t) => ({ ry: 24 * Math.sin(t * 1.6), rx: 6 * Math.sin(t * 1.1) }) },
  spin: { label: "Spin", whole: true, f: (t) => ({ ry: (t * 90) % 360 }) },
  float: { label: "Float", whole: true, f: (t) => ({ y: 0.09 * Math.sin(t * 2), rx: 5 * Math.sin(t * 1.3), ry: 8 * Math.sin(t * 0.9) }) },
  wave: { label: "Wave", f: (t, i) => ({ y: 0.16 * Math.sin(t * 4 - i * 0.6), rx: 14 * Math.cos(t * 4 - i * 0.6) }) },
  twist: { label: "Twist", f: (t, i) => ({ rx: 32 * Math.sin(t * 2.2 - i * 0.45) }) },
  jitter: { label: "Wiggle", f: (t, i) => ({ x: 0.05 * noise(t * 3, i), y: 0.07 * noise(t * 3, i + 40), rz: 7 * noise(t * 3, i + 80) }) },
};

export const THREE_DEFAULT = {
  on: true, depth: 0.28, bevel: 0.035, material: "plastic", side: "", rx: -8, ry: -24, rz: 0, persp: 1, light: -35, glow: 0, glowColor: "",
  in: { type: "none", dur: 0.7, stagger: 0.05, by: "letter", order: "forward" },
  out: { type: "none", dur: 0.5, stagger: 0.03, by: "letter", order: "forward" },
  loop: { type: "none", amount: 1, speed: 1 },
};

const clamp01 = (x) => Math.max(0, Math.min(1, x));
const hash = (n) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
/** Smooth random movement between -1 and 1 (the same every time, so preview and export match). */
export function noise(t, seed = 0) {
  const i = Math.floor(t), f = t - i, u = f * f * (3 - 2 * f);
  return (hash(i + seed * 57.3) * (1 - u) + hash(i + 1 + seed * 57.3) * u) * 2 - 1;
}
const EASE = {
  out: (p) => 1 - Math.pow(1 - p, 3),
  back: (p) => 1 + 2.70158 * Math.pow(p - 1, 3) + 1.70158 * Math.pow(p - 1, 2),
  bounce: (p) => {
    const n = 7.5625, d = 2.75;
    if (p < 1 / d) return n * p * p;
    if (p < 2 / d) return n * (p -= 1.5 / d) * p + 0.75;
    if (p < 2.5 / d) return n * (p -= 2.25 / d) * p + 0.9375;
    return n * (p -= 2.625 / d) * p + 0.984375;
  },
};

// ---------------- letters: distance field + outline wall ----------------

const EM = 200; // px per em in the distance field
const PAD = 14; // empty edge around a letter
const MAX_GLYPHS = 240;
const glyphs = new Map(); // font + letter -> { w, h, ox, oy, tex, wall, count }

/** Squared distance transform of one line (Felzenszwalb and Huttenlocher). */
function edt1d(f, d, v, z, n) {
  let k = 0;
  v[0] = 0; z[0] = -1e20; z[1] = 1e20;
  for (let q = 1; q < n; q++) {
    let s;
    do { const r = v[k]; s = (f[q] - f[r] + q * q - r * r) / (q - r) / 2; } while (s <= z[k] && --k > -1);
    k++;
    v[k] = q; z[k] = s; z[k + 1] = 1e20;
  }
  for (let q = 0, i = 0; q < n; q++) {
    while (z[i + 1] < q) i++;
    d[q] = f[v[i]] + (q - v[i]) ** 2;
  }
}
function edt(grid, w, h) {
  const n = Math.max(w, h), f = new Float64Array(n), d = new Float64Array(n), v = new Int32Array(n), z = new Float64Array(n + 1);
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) f[y] = grid[y * w + x];
    edt1d(f, d, v, z, h);
    for (let y = 0; y < h; y++) grid[y * w + x] = d[y];
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) f[x] = grid[y * w + x];
    edt1d(f, d, v, z, w);
    for (let x = 0; x < w; x++) grid[y * w + x] = d[x];
  }
}

/** Signed distance to the letter's edge in px (positive inside), from its anti-aliased picture. */
function distanceField(alpha, w, h) {
  const out = new Float64Array(w * h), inn = new Float64Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const a = alpha[i * 4 + 3] / 255;
    out[i] = a >= 1 ? 0 : a <= 0 ? 1e20 : Math.max(0, 0.5 - a) ** 2;
    inn[i] = a >= 1 ? 1e20 : a <= 0 ? 0 : Math.max(0, a - 0.5) ** 2;
  }
  edt(out, w, h); edt(inn, w, h);
  const sdf = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) sdf[i] = Math.sqrt(inn[i]) - Math.sqrt(out[i]);
  return sdf;
}

/** The outline as short segments (marching squares at distance 0): x, y, normal x, normal y, front or back. */
function outlineWall(sdf, w, h) {
  const at = (x, y) => sdf[Math.max(0, Math.min(h - 1, y)) * w + Math.max(0, Math.min(w - 1, x))];
  const smooth = (x, y) => { // bilinear
    const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j;
    return (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v;
  };
  const normal = (x, y) => { // away from the letter
    let nx = 0, ny = 0; // several distances mixed: smooth on curves, still crisp at corners
    for (const e of [2, 3.5, 5]) { nx += (smooth(x - e, y) - smooth(x + e, y)) / e; ny += (smooth(x, y - e) - smooth(x, y + e)) / e; }
    const l = Math.hypot(nx, ny) || 1;
    return [nx / l, ny / l];
  };
  const verts = [];
  const seg = (a, b) => {
    const na = normal(a[0], a[1]), nb = normal(b[0], b[1]);
    const v = (p, n, z) => verts.push(p[0], p[1], n[0], n[1], z);
    v(a, na, 0); v(b, nb, 0); v(a, na, 1); v(a, na, 1); v(b, nb, 0); v(b, nb, 1);
  };
  for (let y = 0; y < h - 1; y++) for (let x = 0; x < w - 1; x++) {
    const a = at(x, y), b = at(x + 1, y), c = at(x + 1, y + 1), d = at(x, y + 1);
    const code = (a > 0 ? 1 : 0) | (b > 0 ? 2 : 0) | (c > 0 ? 4 : 0) | (d > 0 ? 8 : 0);
    if (!code || code === 15) continue;
    const T = () => [x + a / (a - b), y], R = () => [x + 1, y + b / (b - c)], B = () => [x + d / (d - c), y + 1], L = () => [x, y + a / (a - d)];
    switch (code) {
      case 1: case 14: seg(L(), T()); break;
      case 2: case 13: seg(T(), R()); break;
      case 3: case 12: seg(L(), R()); break;
      case 4: case 11: seg(R(), B()); break;
      case 6: case 9: seg(T(), B()); break;
      case 7: case 8: seg(L(), B()); break;
      case 5: seg(L(), T()); seg(R(), B()); break;
      case 10: seg(T(), R()); seg(L(), B()); break;
    }
  }
  return new Float32Array(verts);
}

let gl = null, prog = null, loc = null, quad = null, serial = 0;

function glyphFor(ch, font) {
  const key = font + "\n" + ch;
  let g = glyphs.get(key);
  if (g) { g.used = ++serial; return g; }
  const m = new OffscreenCanvas(1, 1).getContext("2d");
  m.font = font; m.textBaseline = "middle"; m.textAlign = "left";
  const b = m.measureText(ch);
  const left = Math.ceil(b.actualBoundingBoxLeft) + PAD, up = Math.ceil(b.actualBoundingBoxAscent) + PAD;
  const w = Math.max(4, left + Math.ceil(b.actualBoundingBoxRight) + PAD), h = Math.max(4, up + Math.ceil(b.actualBoundingBoxDescent) + PAD);
  const c = new OffscreenCanvas(w, h).getContext("2d", { willReadFrequently: true });
  c.font = font; c.textBaseline = "middle"; c.textAlign = "left"; c.fillStyle = "#fff";
  c.fillText(ch, left, up);
  const sdf = distanceField(c.getImageData(0, 0, w, h).data, w, h);
  const wall = outlineWall(sdf, w, h);
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, w, h, 0, gl.RED, gl.FLOAT, sdf);
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, wall, gl.STATIC_DRAW);
  g = { w, h, ox: left, oy: up, tex, buf, count: wall.length / 5, used: ++serial };
  glyphs.set(key, g);
  if (glyphs.size > MAX_GLYPHS) { // forget the letters used longest ago
    const old = [...glyphs].sort((x, y) => x[1].used - y[1].used).slice(0, 60);
    for (const [k, x] of old) { gl.deleteTexture(x.tex); gl.deleteBuffer(x.buf); glyphs.delete(k); }
  }
  return g;
}

/** A web font that finishes loading later must not leave the stand-in font's letters behind. */
export function forgetGlyphs() {
  if (gl) for (const g of glyphs.values()) { gl.deleteTexture(g.tex); gl.deleteBuffer(g.buf); }
  glyphs.clear();
}
if (typeof document !== "undefined") document.fonts?.addEventListener?.("loadingdone", forgetGlyphs);

// ---------------- GPU ----------------

const VS = `#version 300 es
in vec4 p; in float z;            // p = x, y in the letter's field; normal x, y (walls)
uniform mat4 M, P; uniform vec2 size, origin; uniform float em, depth, face; uniform vec2 screen;
out vec2 uv; out vec3 pos, nrm;
void main() {
  vec2 q = face > -1.5 ? p.xy * size : p.xy + 0.5;
  uv = q / size;
  float zz = face > -1.5 ? face * depth * 0.5 : (0.5 - z) * depth;
  vec4 v = M * vec4((q - origin - (face > -1.5 ? 0.0 : 0.0)) / em * vec2(1.0, -1.0), zz, 1.0);
  pos = v.xyz;
  nrm = mat3(M) * (face > -1.5 ? vec3(0.0, 0.0, face) : vec3(p.z, -p.w, 0.0));
  gl_Position = P * v;
  gl_Position.xy += screen * gl_Position.w;
}`;
const FS = `#version 300 es
precision highp float;
in vec2 uv; in vec3 pos, nrm; out vec4 o;
uniform sampler2D sdf; uniform mat4 M; uniform vec2 size;
uniform vec3 color, light; uniform float em, face, bevel, metal, rough, emit, flat_, alpha;
float field(vec2 u) { return texture(sdf, u).r; }
// A photo studio: dark room, a big soft light above, a strip light at the side and a warm floor.
vec3 studio(vec3 d, float r) {
  float up = d.y * 0.5 + 0.5;
  vec3 c = mix(vec3(0.07, 0.065, 0.07), vec3(0.24, 0.28, 0.36), smoothstep(0.0, 1.0, up));
  float s = 0.06 + r * 0.55;
  float box = smoothstep(0.62 - s, 0.62 + s, d.y) * smoothstep(1.0, 0.2, abs(d.x + light.x * 0.3));
  // The horizon: a dark line with a bright sky just above it, which is what makes metal look like metal.
  float hz = d.y + 0.06 * sin(d.x * 5.0);
  c *= mix(1.0, smoothstep(0.0, 0.10 + s, abs(hz + 0.04)) * 0.75 + 0.25, 1.0 - r);
  c += vec3(0.95, 0.97, 1.0) * smoothstep(0.02, 0.10 + s, hz) * smoothstep(0.75, 0.12, hz) * 0.7 * (1.0 - r * 0.5);
  float strip = smoothstep(0.24 + s, 0.24 - s * 0.5, abs(d.x - light.x * 0.8)) * smoothstep(-0.5 - s, 0.1 + s, d.y) * step(-0.4, d.z);
  float rim = smoothstep(0.75 - s, 0.95, abs(d.x)) * 0.5;
  return c + vec3(1.0, 0.98, 0.95) * (box * 1.7 + strip * 1.35) * mix(1.0, 0.55, r) + vec3(0.55, 0.7, 1.0) * rim * (1.0 - r * 0.6);
}
vec3 film(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
void main() {
  float a = alpha;
  vec3 n = normalize(nrm);
  if (face > -1.5) {
    float d = field(uv), aa = max(fwidth(d), 1e-4) * 0.75;
    a *= smoothstep(-aa, aa, d);
    if (a <= 0.002) discard;
    if (bevel > 0.0) { // the face leans outwards near its edge
      float k = clamp(d / (bevel * em), 0.0, 1.0);
      vec2 e = 2.4 / size;
      vec2 g = vec2(field(uv - vec2(e.x, 0.0)) - field(uv + vec2(e.x, 0.0)), field(uv - vec2(0.0, e.y)) - field(uv + vec2(0.0, e.y)));
      float l = length(g);
      if (l > 1e-4) n = normalize(mat3(M) * normalize(vec3(g.x / l * (1.0 - k) * min(1.0, l), -g.y / l * (1.0 - k) * min(1.0, l), face * mix(0.75, 1.0, k))));
    }
  }
  vec3 base = pow(color, vec3(2.2));
  if (flat_ > 0.5) { o = vec4(color * (face > -1.5 ? 1.0 : 0.72 + 0.28 * abs(n.y)), 1.0) * a; return; }
  vec3 v = normalize(-pos), h = normalize(light + v);
  if (dot(n, v) < 0.0) n = normalize(n - v * dot(n, v) * 1.02);
  float nl = max(dot(n, light), 0.0), nv = max(dot(n, v), 0.02), nh = max(dot(n, h), 0.0);
  float r2 = max(0.02, rough * rough), q = nh * nh * (r2 * r2 - 1.0) + 1.0;
  float D = r2 * r2 / (3.14159 * q * q);
  vec3 F0 = mix(vec3(0.04), base, metal);
  vec3 F = F0 + (1.0 - F0) * pow(1.0 - nv, 5.0) * (1.0 - rough * 0.7);
  vec3 diffuse = base * (1.0 - metal) * (0.40 + 0.18 * n.y + 1.05 * nl);
  // A flat face would mirror one single spot: the room is close, so what it mirrors changes along the letter.
  vec3 rd = normalize(reflect(-v, n) + vec3(pos.xy * vec2(0.10, 0.75), 0.0) * step(-1.5, face) * mix(0.25, 1.0, metal));
  vec3 shine = F * studio(rd, rough) * mix(0.75, 1.3, metal) + F * min(D, 12.0) * nl * 0.5;
  vec3 c = diffuse + shine + base * emit * (face > -1.5 ? 1.9 : 0.75);
  o = vec4(pow(film(c * 0.92), vec3(1.0 / 2.2)), 1.0) * a;
}`;

function init(W, H) {
  const canvas = new OffscreenCanvas(W, H);
  gl = canvas.getContext("webgl2", { premultipliedAlpha: true, alpha: true, antialias: true, depth: true, preserveDrawingBuffer: true });
  if (!gl) return false;
  gl.getExtension("OES_texture_float_linear");
  const sh = (type, src) => {
    const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.error("3D text shader:", gl.getShaderInfoLog(s));
    return s;
  };
  prog = gl.createProgram();
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { console.error("3D text:", gl.getProgramInfoLog(prog)); gl = null; return false; }
  loc = {};
  for (let i = 0; i < gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS); i++) { const n = gl.getActiveUniform(prog, i).name; loc[n] = gl.getUniformLocation(prog, n); }
  loc.p = gl.getAttribLocation(prog, "p"); loc.z = gl.getAttribLocation(prog, "z");
  quad = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quad);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 1, 1, 0, 0, 0]), gl.STATIC_DRAW);
  return true;
}

// 4x4 matrices, column by column.
const mul = (a, b) => { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s; } return o; };
const move = (x, y, z) => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]);
const scaled = (s) => new Float32Array([s, 0, 0, 0, 0, s, 0, 0, 0, 0, s, 0, 0, 0, 0, 1]);
function turn(rx, ry, rz) { // degrees
  const d = Math.PI / 180, cx = Math.cos(rx * d), sx = Math.sin(rx * d), cy = Math.cos(ry * d), sy = Math.sin(ry * d), cz = Math.cos(-rz * d), sz = Math.sin(-rz * d);
  const X = new Float32Array([1, 0, 0, 0, 0, cx, sx, 0, 0, -sx, cx, 0, 0, 0, 0, 1]);
  const Y = new Float32Array([cy, 0, -sy, 0, 0, 1, 0, 0, sy, 0, cy, 0, 0, 0, 0, 1]);
  const Z = new Float32Array([cz, sz, 0, 0, -sz, cz, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  return mul(Z, mul(Y, X));
}
const rgb = (hex) => { const h = String(hex || "#fff").replace("#", ""), n = parseInt(h.length < 6 ? h.slice(0, 3).split("").map((c) => c + c).join("") : h.slice(0, 6), 16) || 0; return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]; };

// ---------------- animators ----------------

const ZERO = { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0, s: 1, a: 1 };
const add = (o, d, k = 1) => { for (const p of ["x", "y", "z", "rx", "ry", "rz"]) if (d[p]) o[p] += d[p] * k; if (d.s != null) o.s *= d.s; if (d.a != null) o.a *= d.a; return o; };

/** A letter's place in the queue: by letter, word or line; forwards, backwards, from the centre or random. */
function queue(letters, cfg) {
  const key = cfg.by === "word" ? "word" : cfg.by === "line" ? "line" : "i";
  const n = Math.max(...letters.map((l) => l[key])) + 1;
  const place = (v) => (cfg.order === "backward" ? n - 1 - v : cfg.order === "center" ? Math.abs(v - (n - 1) / 2) : cfg.order === "random" ? hash(v + 3) * (n - 1) : v);
  return letters.map((l) => place(l[key]));
}

/** Where every letter is at local time lt. */
export function letterStates(letters, three, lt, dur) {
  const out = letters.map(() => ({ ...ZERO }));
  const run = (cfg, entering) => {
    const an = ANIMATORS[cfg?.type];
    if (!an?.f) return;
    const q = queue(letters, cfg), last = Math.max(...q), d = Math.max(0.05, cfg.dur ?? 0.7);
    // A long text still finishes within the clip.
    const gap = Math.min(cfg.stagger ?? 0.05, last > 0 ? Math.max(0, dur - d) / last : 1);
    letters.forEach((l, i) => {
      const p = entering ? clamp01((lt - q[i] * gap) / d) : clamp01((dur - lt - (last - q[i]) * gap) / d);
      if (p >= 1) return;
      const e = (EASE[an.ease] || EASE.out)(p);
      const rnd = [hash(i + 1) * 2 - 1, hash(i + 21) * 2 - 1, hash(i + 41) * 2 - 1];
      const key = cfg.by === "word" ? l.word : cfg.by === "line" ? l.line : -1;
      add(out[i], an.f(1 - e, key < 0 ? rnd : [hash(key + 1) * 2 - 1, hash(key + 21) * 2 - 1, hash(key + 41) * 2 - 1]));
    });
  };
  run(three.in, true);
  run(three.out, false);
  const lp = LOOPS[three.loop?.type];
  if (lp?.f && !lp.whole) letters.forEach((l, i) => add(out[i], lp.f(lt * (three.loop.speed ?? 1), l.i), three.loop.amount ?? 1));
  return out;
}

/** True when the text moves by itself at lt (its motion blur is worth drawing). */
export const threeMoves = (three) => !!(ANIMATORS[three?.in?.type]?.f || ANIMATORS[three?.out?.type]?.f || LOOPS[three?.loop?.type]?.f);

// ---------------- drawing ----------------

/**
 * Draws 3D text on a W x H see-through canvas (reused by the next call: draw it right away). Null without WebGL2.
 * `o`: { letters: [{ ch, x, y, i, word, line, color }] (x, y = the letter's start and middle line, in px from the
 * text's centre), font (at EM px), size (px), cx, cy, rotation, scale, lt, dur }
 */
export function drawText3D(item, o, W, H) {
  if (!gl || gl.isContextLost()) { glyphs.clear(); gl = null; if (!init(W, H)) return null; }
  if (gl.canvas.width !== W || gl.canvas.height !== H) { gl.canvas.width = W; gl.canvas.height = H; }
  const three = item.three, lt = o.lt;
  const key = (k, d) => valueAt(item, "three." + k, lt, three[k] ?? d);
  const mat = MATERIALS[three.material] || MATERIALS.plastic;
  const depth = Math.max(0.002, key("depth", 0.28)), bevel = three.bevel ?? 0.035;
  const px = o.size * o.scale; // one em on screen
  gl.viewport(0, 0, W, H);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  if (px < 0.5 || !o.letters.length) return gl.canvas;
  gl.useProgram(prog);
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.disable(gl.CULL_FACE);

  // The camera looks straight at the text; units are ems. At the text's own plane 1 em is exactly `px` pixels.
  const dist = (H / px) * 1.9 / Math.max(0.15, three.persp ?? 1);
  const near = dist * 0.02, far = dist * 8 + 60;
  const P = new Float32Array(16);
  P[0] = (2 * dist * px) / W; P[5] = (2 * dist * px) / H; P[10] = -(far + near) / (far - near); P[11] = -1; P[14] = (-2 * far * near) / (far - near);
  const whole = { ...ZERO };
  const lp = LOOPS[three.loop?.type];
  if (lp?.whole) add(whole, lp.f(lt * (three.loop.speed ?? 1)), three.loop.type === "spin" ? 1 : three.loop.amount ?? 1);
  const base = mul(move(whole.x, -whole.y, -dist), turn(-(key("rx", 0) + whole.rx), key("ry", 0) + whole.ry, o.rotation + key("rz", 0) + whole.rz));

  const la = (key("light", -35) * Math.PI) / 180, L = [Math.sin(la) * 0.75, 0.62, Math.max(0.15, Math.cos(la)) * 0.75], ll = Math.hypot(...L);
  gl.uniformMatrix4fv(loc.P, false, P);
  gl.uniform2f(loc.screen, (o.cx / W) * 2 - 1, 1 - (o.cy / H) * 2);
  gl.uniform3f(loc.light, L[0] / ll, L[1] / ll, L[2] / ll);
  gl.uniform1f(loc.em, EM); gl.uniform1f(loc.depth, depth); gl.uniform1f(loc.bevel, Math.max(0, bevel));
  gl.uniform1f(loc.metal, mat.metal); gl.uniform1f(loc.rough, mat.rough); gl.uniform1f(loc.emit, mat.emit || 0); gl.uniform1f(loc.flat_, mat.flat || 0);
  gl.uniform1i(loc.sdf, 0); gl.activeTexture(gl.TEXTURE0);
  gl.enableVertexAttribArray(loc.p); gl.enableVertexAttribArray(loc.z);

  const states = letterStates(o.letters, three, lt, o.dur);
  const drawn = [];
  o.letters.forEach((l, i) => {
    let s = states[i];
    const m = l.move; // the text's own letter animation (animations.js)
    if (m) s = { ...s, x: s.x + m.dx, y: s.y + m.dy, rz: s.rz - m.rot, s: s.s * m.scale * Math.sqrt(Math.abs(m.sx * m.sy)), a: s.a * m.alpha };
    if (!l.ch.trim() || s.a <= 0.003 || s.s <= 0.001) return;
    const g = glyphFor(l.ch, o.font);
    // A letter turns around the middle of its own width.
    const mx = (l.x + l.w / 2) / o.size, my = -l.y / o.size;
    const M = mul(base, mul(move(mx + s.x, my - s.y, s.z), mul(turn(-s.rx, s.ry, s.rz), mul(scaled(s.s), move(-l.w / 2 / o.size, 0, 0)))));
    // The middle of the letter in front of the camera: farther letters are drawn first.
    const c = l.w / 2 / o.size, z = M[2] * c + M[14];
    if (z > -near) return; // behind the camera
    // Which side faces us: the direction from the letter to the camera against its front.
    const fx = M[0] * c + M[12], fy = M[1] * c + M[13];
    drawn.push({ g, M, z, a: s.a, color: l.color, front: -(fx * M[8] + fy * M[9] + z * M[10]) > 0 });
  });
  drawn.sort((a, b) => a.z - b.z);
  const face = (d, side, color) => {
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.vertexAttribPointer(loc.p, 4, gl.FLOAT, false, 20, 0); gl.vertexAttribPointer(loc.z, 1, gl.FLOAT, false, 20, 16);
    gl.uniform1f(loc.face, side); gl.uniform3fv(loc.color, color);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  };
  for (const d of drawn) {
    const front = rgb(mat.tint && !three.ownColor ? mat.tint : d.color);
    const side = three.side ? rgb(three.side) : mat.side && !three.ownColor ? rgb(mat.side) : front.map((x) => x * (mat.metal ? 0.72 : 0.62));
    gl.clear(gl.DEPTH_BUFFER_BIT); // letters are stacked back to front
    gl.bindTexture(gl.TEXTURE_2D, d.g.tex);
    gl.uniformMatrix4fv(loc.M, false, d.M);
    gl.uniform2f(loc.size, d.g.w, d.g.h); gl.uniform2f(loc.origin, d.g.ox, d.g.oy); gl.uniform1f(loc.alpha, d.a);
    gl.bindBuffer(gl.ARRAY_BUFFER, d.g.buf);
    gl.vertexAttribPointer(loc.p, 4, gl.FLOAT, false, 20, 0); gl.vertexAttribPointer(loc.z, 1, gl.FLOAT, false, 20, 16);
    gl.uniform1f(loc.face, -2); gl.uniform3fv(loc.color, side);
    gl.drawArrays(gl.TRIANGLES, 0, d.g.count);
    gl.depthMask(false); gl.disable(gl.DEPTH_TEST);
    face(d, d.front ? 1 : -1, front); // the side facing us covers the walls behind it
    gl.enable(gl.DEPTH_TEST); gl.depthMask(true);
  }
  return gl.canvas;
}

/** The font a letter's field is drawn with (same family, weight and slant as the text). */
export const fieldFont = (st) => `${st.italic ? "italic " : ""}${st.weight} ${EM}px ${st.font}`;

// ---------------- ready-made looks ----------------

const T = (o) => ({ ...structuredClone(THREE_DEFAULT), ...o });
const IN = (type, o = {}) => ({ type, dur: 0.8, stagger: 0.06, by: "letter", order: "forward", ...o });
export const THREE_PRESETS = [
  { label: "GOLD", hint: "Gold, letters flip up, slow sway", style: { color: "#ffc34d", weight: 900, size: 170, uppercase: true }, three: T({ material: "gold", depth: 0.34, in: IN("flip"), loop: { type: "sway", amount: 0.6, speed: 0.8 } }) },
  { label: "CHROME", hint: "Chrome, flies in from the camera", style: { color: "#e9eef7", weight: 900, size: 170, uppercase: true }, three: T({ material: "chrome", depth: 0.3, bevel: 0.05, in: IN("fly", { dur: 0.9 }), loop: { type: "float", amount: 1, speed: 1 } }) },
  { label: "BLOCK", hint: "Bold plastic, drops and bounces", style: { color: "#ff4d5e", weight: 900, size: 180, uppercase: true }, three: T({ depth: 0.55, side: "#8f1230", rx: -14, ry: -28, in: IN("drop", { dur: 1, stagger: 0.08 }) }) },
  { label: "NEON", hint: "Glowing letters that swing open", style: { color: "#35f2ff", weight: 800, size: 160 }, three: T({ material: "neon", depth: 0.12, glow: 0.8, ry: -14, in: IN("door", { order: "center" }), loop: { type: "float", amount: 0.8, speed: 0.8 } }) },
  { label: "Assemble", hint: "Pieces fly together", style: { color: "#ffffff", weight: 900, size: 160 }, three: T({ depth: 0.25, side: "#3b6bff", ry: -18, in: IN("assemble", { dur: 1.2, stagger: 0.03, order: "random" }), out: IN("assemble", { dur: 0.7, stagger: 0.02, order: "random" }) }) },
  { label: "Wave", hint: "Letters roll like a wave", style: { color: "#ffd23f", weight: 900, size: 160 }, three: T({ depth: 0.3, side: "#e0592a", ry: 0, rx: -10, in: IN("pop", { dur: 0.5 }), loop: { type: "wave", amount: 1, speed: 1 } }) },
  { label: "Spin", hint: "The whole title turns round", style: { color: "#ffffff", weight: 900, size: 170, uppercase: true }, three: T({ material: "metal", depth: 0.3, rx: -6, ry: 0, loop: { type: "spin", amount: 1, speed: 1 } }) },
  { label: "Tumble", hint: "Letters tumble into place", style: { color: "#9dff6b", weight: 900, size: 160 }, three: T({ depth: 0.4, side: "#1f7a3a", in: IN("tumble", { dur: 1 }) }) },
];
