// Animated stickers, drawn in code: sharp at any size, nothing to download, and they move on their own.
// A sticker is a shape layer whose type starts with "st:". Every drawing is a function of its own time, so
// the preview and the export always show the same frame.

const TAU = Math.PI * 2;
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const ease = (x) => 1 - (1 - clamp(x)) ** 3;
const back = (x) => { const u = clamp(x) - 1; return 1 + 2.7 * u ** 3 + 1.7 * u ** 2; };
const wave = (t, hz, amp = 1, ph = 0) => Math.sin((t * hz + ph) * TAU) * amp;
const rnd = (i, j = 0) => { const x = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return x - Math.floor(x); };
const INK = "#14151a", FONT = "Inter, 'Segoe UI', Roboto, Arial, sans-serif";

const path = (c, pts, close = true) => { c.beginPath(); pts.forEach(([x, y], i) => c[i ? "lineTo" : "moveTo"](x, y)); if (close) c.closePath(); };
const circle = (c, x, y, r) => { c.beginPath(); c.arc(x, y, Math.max(0, r), 0, TAU); };
const rr = (c, x, y, w, h, r) => { c.beginPath(); c.roundRect(x, y, w, h, r); };
const paint = (c, fill, stroke, lw = 6) => { if (fill) { c.fillStyle = fill; c.fill(); } if (stroke) { c.strokeStyle = stroke; c.lineWidth = lw; c.stroke(); } };
const at = (c, x, y, rot, s, f) => { c.save(); c.translate(x, y); c.rotate(rot); c.scale(s, s); f(); c.restore(); };
/** Centred bold words, squeezed to fit `max`. */
function words(c, s, x, y, size, color, { max, weight = 900, stroke, lw = 10 } = {}) {
  c.font = `${weight} ${size}px ${FONT}`; c.textAlign = "center"; c.textBaseline = "middle";
  if (stroke) { c.strokeStyle = stroke; c.lineWidth = lw; c.strokeText(s, x, y, max); }
  c.fillStyle = color; c.fillText(s, x, y, max);
}
const starPath = (c, n, r, inner) => path(c, Array.from({ length: n * 2 }, (_, i) => { const a = (i * Math.PI) / n - Math.PI / 2, q = i % 2 ? r * inner : r; return [Math.cos(a) * q, Math.sin(a) * q]; }));
function heartPath(c, s) {
  c.beginPath(); c.moveTo(0, s * 0.9);
  c.bezierCurveTo(-s * 0.35, s * 0.6, -s, s * 0.2, -s, -s * 0.3); c.bezierCurveTo(-s, -s * 0.9, -s * 0.35, -s, 0, -s * 0.5);
  c.bezierCurveTo(s * 0.35, -s, s, -s * 0.9, s, -s * 0.3); c.bezierCurveTo(s, s * 0.2, s * 0.35, s * 0.6, 0, s * 0.9); c.closePath();
}
/** A line that draws itself: pts at 0..1 of its length. */
function drawn(c, pts, p, color, lw) {
  if (p <= 0) return;
  const len = [0]; for (let i = 1; i < pts.length; i++) len.push(len[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const L = len.at(-1) * clamp(p); c.beginPath(); c.moveTo(...pts[0]);
  for (let i = 1; i < pts.length; i++) {
    if (len[i] <= L) c.lineTo(...pts[i]);
    else { const u = (L - len[i - 1]) / (len[i] - len[i - 1]); c.lineTo(pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * u, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * u); break; }
  }
  c.strokeStyle = color; c.lineWidth = lw; c.stroke();
}
const curve = (f, n = 60) => Array.from({ length: n + 1 }, (_, i) => f(i / n));

const cursor = (c, x, y, s = 1) => at(c, x, y, 0, s, () => { path(c, [[0, 0], [0, 44], [11, 34], [19, 52], [28, 48], [20, 31], [35, 31]]); paint(c, "#fff", INK, 5); });
/** Press at `t0`: 1 at rest, dips when clicked. */
const press = (t, t0) => 1 - 0.1 * Math.max(0, 1 - Math.abs(t - t0) / 0.12);
const bellBody = (c, fill) => { c.beginPath(); c.moveTo(-38, 26); c.bezierCurveTo(-28, 14, -30, -4, -28, -14); c.bezierCurveTo(-24, -44, 24, -44, 28, -14); c.bezierCurveTo(30, -4, 28, 14, 38, 26); c.closePath(); paint(c, fill); circle(c, 0, -41, 6); paint(c, fill); };
const thumb = (c, fill) => {
  rr(c, -46, -6, 22, 50, 6); paint(c, fill);
  c.beginPath(); c.moveTo(-18, -4); c.lineTo(2, -44); c.bezierCurveTo(14, -46, 18, -36, 14, -24); c.lineTo(10, -10); c.lineTo(38, -10); c.bezierCurveTo(50, -10, 50, 2, 46, 8);
  c.lineTo(36, 38); c.bezierCurveTo(34, 43, 30, 44, 26, 44); c.lineTo(-18, 44); c.closePath(); paint(c, fill);
};
const face = (c, a = "#ffe15c", b = "#ffb52e") => { const g = c.createRadialGradient(-22, -30, 8, 0, 0, 92); g.addColorStop(0, a); g.addColorStop(1, b); circle(c, 0, 0, 86); c.fillStyle = g; c.fill(); };
const eyes = (c, y = -14, r = 9, h = 13) => { for (const x of [-30, 30]) { c.beginPath(); c.ellipse(x, y, r, h, 0, 0, TAU); paint(c, "#5b3410"); } };
const badge = (text, bg, fg, n = 14, spin = 0.05) => (c, t, o) => {
  c.save(); c.rotate(t * spin * TAU); starPath(c, n, 96, 0.84); c.restore(); paint(c, o.color || bg);
  circle(c, 0, 0, 70); c.strokeStyle = fg; c.globalAlpha *= 0.5; c.lineWidth = 3; c.stroke(); c.globalAlpha *= 2;
  at(c, 0, 0, wave(t, 0.8, 0.06) - 0.12, 1 + wave(t, 1.2, 0.04), () => words(c, text, 0, 3, text.length > 3 ? 46 : 58, fg, { max: 124 }));
};
const pill = (text, bg, fg) => (c, t, o) => {
  at(c, 0, 0, 0, 1 + wave(t, 1.1, 0.03), () => {
    rr(c, -140, -44, 280, 88, 44); paint(c, o.color || bg); words(c, text, 0, 3, 46, fg, { max: 240 });
    c.save(); rr(c, -140, -44, 280, 88, 44); c.clip(); const x = -220 + ((t * 0.5) % 1) * 480; path(c, [[x, -50], [x + 36, -50], [x - 4, 50], [x - 40, 50]]); c.fillStyle = "#ffffff55"; c.fill(); c.restore();
  });
};

// key: [label, group, width, height, draw(c, t, { color, dur }), main colour that can be changed]
const S = {
  subscribe: ["Subscribe button", "social", 420, 150, (c, t, o) => {
    const on = t > 1.25, k = press(t, 1.2);
    at(c, -30, 0, 0, k, () => { rr(c, -160, -44, 320, 88, 44); paint(c, on ? "#3a3b42" : o.color); words(c, on ? "SUBSCRIBED" : "SUBSCRIBE", 0, 3, 42, "#fff", { max: 270 }); });
    at(c, 172, 0, on ? wave(t, 3.2, 0.28 * Math.exp(-(t - 1.25) * 1.2)) : 0, 0.8 * (on ? 1 + 0.2 * Math.exp(-(t - 1.25) * 5) : 1), () => { bellBody(c, on ? "#ffd21e" : "#fff"); circle(c, 0, 34, 9); paint(c, on ? "#ffd21e" : "#fff"); });
    const u = ease((t - 0.35) / 0.75); if (t < 1.9) { c.globalAlpha *= clamp((1.9 - t) * 4) * clamp((t - 0.2) * 5); cursor(c, 150 - u * 130, 96 - u * 84, press(t, 1.2) ** 2); }
  }, "#ff2b2b"],
  like: ["Like", "social", 200, 200, (c, t, o) => {
    const on = t > 0.6, u = t - 0.6; circle(c, 0, 0, 84); paint(c, on ? o.color : "#ffffff", null);
    at(c, 0, 4, on ? wave(u, 2.2, 0.3 * Math.exp(-u * 2.4)) : 0, press(t, 0.6) * 1.15, () => thumb(c, on ? "#fff" : INK));
    if (on && u < 0.6) for (let i = 0; i < 10; i++) { const a = (i / 10) * TAU, r = 84 + ease(u / 0.6) * 14; circle(c, Math.cos(a) * r, Math.sin(a) * r, 6 * (1 - u / 0.6)); paint(c, i % 2 ? "#ffd21e" : o.color); }
  }, "#2f7bff"],
  bell: ["Bell", "social", 200, 200, (c, t, o) => {
    const u = t % 1.8, r = wave(u, 3.4, 0.34 * Math.exp(-u * 1.7)); at(c, 0, -46, r, 1.6, () => { c.translate(0, 28); circle(c, -Math.sin(r) * 30, 32, 9); paint(c, o.color); bellBody(c, o.color); });
    circle(c, 52, -52, 23 * back(t / 0.4)); paint(c, "#ff2b2b"); if (t > 0.3) words(c, "1", 52, -50, 30, "#fff");
  }, "#ffc51e"],
  follow: ["Follow", "social", 320, 130, (c, t, o) => { const on = t > 1.05; at(c, 0, 0, 0, press(t, 1), () => { rr(c, -130, -40, 260, 80, 20); paint(c, on ? "#fff" : o.color); words(c, on ? "Following" : "Follow", 0, 3, 42, on ? INK : "#fff", { weight: 800, max: 220 }); }); const u = ease((t - 0.2) / 0.7); if (t < 1.7) { c.globalAlpha *= clamp((1.7 - t) * 4); cursor(c, 140 - u * 100, 60 - u * 50); } }, "#7a3cff"],
  comment: ["Comment", "social", 240, 200, (c, t, o) => {
    at(c, 0, wave(t, 0.7, 4), 0, 1, () => { rr(c, -104, -78, 208, 124, 38); paint(c, o.color); path(c, [[-50, 40], [-58, 84], [-8, 42]]); paint(c, o.color); for (let i = 0; i < 3; i++) { circle(c, -46 + i * 46, -16 - Math.max(0, wave(t, 1, 14, -i * 0.15)), 12); paint(c, "#fff"); } });
  }, "#24b35a"],
  share: ["Share", "social", 200, 200, (c, t, o) => { circle(c, 0, 0, 84); paint(c, o.color); const x = ((t * 0.9) % 1); const d = x < 0.3 ? 0 : wave((x - 0.3) / 0.7, 1, 8); at(c, d, 0, 0, 1, () => { c.beginPath(); c.moveTo(-44, 34); c.bezierCurveTo(-40, -10, -14, -22, 8, -22); c.lineTo(8, -46); c.lineTo(52, -6); c.lineTo(8, 32); c.lineTo(8, 8); c.bezierCurveTo(-14, 8, -32, 14, -44, 34); c.closePath(); paint(c, "#fff"); }); }, "#ff7a1a"],
  link: ["Link below", "social", 320, 200, (c, t, o) => { rr(c, -140, -78, 280, 76, 38); paint(c, o.color); words(c, "LINK BELOW", 0, -37, 38, "#fff", { max: 236 }); for (const i of [0, 1]) { const y = 34 + i * 26 + wave(t, 1.4, 7); c.globalAlpha = clamp(0.55 + wave(t, 1.4, 0.45, -i * 0.2)); path(c, [[-30, y - 14], [0, y + 12], [30, y - 14]], false); paint(c, null, o.color, 13); } }, "#ff2b2b"],
  swipe: ["Swipe up", "social", 200, 260, (c, t, o) => { for (const i of [0, 1, 2]) { c.globalAlpha = clamp(0.5 + wave(t, 1.2, 0.5, i * 0.2)); const y = -20 - i * 34; path(c, [[-36, y + 16], [0, y - 14], [36, y + 16]], false); paint(c, null, o.color, 14); } c.globalAlpha = 1; words(c, "SWIPE UP", 0, 66 + wave(t, 1.2, 4), 38, o.color, { max: 190, stroke: "#00000088", lw: 6 }); }, "#ffffff"],

  heart: ["Beating heart", "react", 200, 200, (c, t, o) => { const u = (t * 1.2) % 1; const k = 1 + 0.16 * Math.exp(-u * 9) + 0.1 * Math.exp(-Math.abs(u - 0.26) * 16); at(c, 0, 4, 0, k, () => { heartPath(c, 72); paint(c, o.color); at(c, -34, -34, -0.6, 1, () => { c.beginPath(); c.ellipse(0, 0, 17, 10, 0, 0, TAU); paint(c, "#ffffff88"); }); }); }, "#ff2f5b"],
  hearts: ["Floating hearts", "react", 240, 360, (c, t, o) => { for (let i = 0; i < 9; i++) { const u = (t * 0.42 + rnd(i) ) % 1, s = 14 + 18 * rnd(i, 2); at(c, (rnd(i, 1) - 0.5) * 150 + wave(t, 0.5, 14, rnd(i, 3)), 160 - u * 320, wave(t, 0.6, 0.25, i), clamp(u * 6), () => { c.globalAlpha = clamp((1 - u) * 2.2); heartPath(c, s); paint(c, i % 3 ? o.color : "#ff8fb0"); }); } }, "#ff2f5b"],
  fire: ["Fire", "react", 200, 240, (c, t, o) => {
    const flame = (w, h, f, col) => { const a = wave(t, 1.7, 9, f), b = wave(t, 2.3, 7, f + 0.4); c.beginPath(); c.moveTo(0, 104); c.bezierCurveTo(-w * 1.25, 104, -w * 1.15, 20, -w * 0.5 + b * 0.4, -h * 0.28); c.bezierCurveTo(-w * 0.42, -h * 0.05, -w * 0.12, -h * 0.05, -w * 0.02 + a, -h); c.bezierCurveTo(w * 0.32, -h * 0.55, w * 0.42 + b * 0.5, -h * 0.35, w * 0.62, -h * 0.42 + b); c.bezierCurveTo(w * 1.25, 10, w * 1.2, 104, 0, 104); c.closePath(); paint(c, col); };
    flame(66, 106, 0, o.color); flame(46, 58, 0.3, "#ff9d1c"); flame(27, 12, 0.6, "#ffe45c");
  }, "#ff4a1c"],
  hundred: ["100", "react", 260, 200, (c, t, o) => { at(c, 0, -12, -0.12, 1 + wave(t, 1.4, 0.05), () => words(c, "100", 0, 0, 122, o.color, { max: 240 })); for (const i of [0, 1]) { const p = ease((t - 0.2 - i * 0.15) / 0.3); drawn(c, [[-84 + i * 20, 66 + i * 20], [84, 44 + i * 20]], p, o.color, 11); } }, "#f3213c"],
  laugh: ["Laughing", "react", 200, 200, (c, t) => { at(c, 0, Math.abs(wave(t, 2, -8)), wave(t, 1, 0.1), 1, () => { face(c); for (const x of [-34, 34]) { path(c, [[x - 18, -14], [x, -30], [x + 18, -14]], false); paint(c, null, "#5b3410", 9); } c.beginPath(); c.arc(0, 12, 46, 0, Math.PI); c.closePath(); paint(c, "#5b3410"); c.beginPath(); c.ellipse(0, 46, 24, 11, 0, 0, TAU); paint(c, "#ff5a6e"); for (const s of [-1, 1]) { const u = (t * 1.6) % 1; at(c, s * (70 + u * 16), -2 + u * 30, s * 0.5, 1 - u * 0.4, () => { c.beginPath(); c.moveTo(0, -20); c.bezierCurveTo(16, 0, 13, 17, 0, 17); c.bezierCurveTo(-13, 17, -16, 0, 0, -20); paint(c, "#4db8ff"); }); } }); }],
  wow: ["Wow face", "react", 200, 200, (c, t) => { const o = 1 + wave(t, 1.3, 0.12); face(c); for (const x of [-30, 30]) { circle(c, x, -18, 15 * o); paint(c, "#fff"); circle(c, x, -18, 8); paint(c, "#5b3410"); path(c, [[x - 16, -48 - 4 * o], [x, -55 - 4 * o], [x + 16, -48 - 4 * o]], false); paint(c, null, "#5b3410", 7); } c.beginPath(); c.ellipse(0, 40, 17, 23 * o, 0, 0, TAU); paint(c, "#5b3410"); }],
  love: ["Heart eyes", "react", 200, 200, (c, t) => { at(c, 0, 0, wave(t, 0.8, 0.08), 1, () => { face(c); for (const x of [-34, 34]) at(c, x, -18, 0, 1 + wave(t, 1.8, 0.16), () => { heartPath(c, 24); paint(c, "#ff2f5b"); }); c.beginPath(); c.arc(0, 16, 40, 0.15, Math.PI - 0.15); c.closePath(); paint(c, "#5b3410"); }); }],
  cool: ["Cool", "react", 200, 200, (c, t) => { face(c); const y = -20 - (1 - ease(t / 0.6)) * 70; c.save(); circle(c, 0, 0, 100); c.clip(); rr(c, -72, y - 14, 62, 38, 12); paint(c, INK); rr(c, 10, y - 14, 62, 38, 12); paint(c, INK); rr(c, -76, y - 16, 152, 11, 5); paint(c, INK); const g = ((t * 0.5) % 1) * 220 - 110; c.save(); rr(c, -72, y - 14, 62, 38, 12); c.roundRect(10, y - 14, 62, 38, 12); c.clip(); path(c, [[g, y - 20], [g + 18, y - 20], [g, y + 30], [g - 18, y + 30]]); paint(c, "#ffffff66"); c.restore(); c.restore(); c.beginPath(); c.arc(4, 24, 32, 0.2, Math.PI - 0.7); paint(c, null, "#5b3410", 9); }],
  cry: ["Crying", "react", 200, 200, (c, t) => { face(c); eyes(c, -16); c.beginPath(); c.arc(0, 66, 30, Math.PI + 0.35, -0.35); paint(c, null, "#5b3410", 9); for (const x of [-32, 32]) { const g = c.createLinearGradient(0, 0, 0, 90); g.addColorStop(0, "#4db8ff"); g.addColorStop(1, "#9fdcff"); rr(c, x - 10, 2, 20, 84 + wave(t, 2, 5, x), 10); c.fillStyle = g; c.fill(); const u = (t * 1.5 + (x > 0 ? 0.5 : 0)) % 1; circle(c, x, 10 + u * 66, 5); paint(c, "#ffffff99"); } }],
  angry: ["Angry", "react", 200, 200, (c, t) => { at(c, wave(t, 9, 2.5), 0, 0, 1, () => { face(c, "#ff8a4d", "#ef2b2b"); eyes(c, -8); path(c, [[-54, -42], [-16, -24]], false); paint(c, null, "#5b1710", 10); path(c, [[54, -42], [16, -24]], false); paint(c, null, "#5b1710", 10); c.beginPath(); c.arc(0, 60, 30, Math.PI + 0.3, -0.3); paint(c, null, "#5b1710", 10); }); for (const s of [-1, 1]) { const u = (t * 1.3) % 1; c.globalAlpha = 1 - u; circle(c, s * (72 + u * 20), -62 - u * 26, 8 + u * 10); paint(c, "#ffffff"); } }],
  think: ["Thinking", "react", 220, 200, (c, t) => { at(c, -8, 6, wave(t, 0.5, 0.06), 0.92, () => { face(c); const lx = wave(t, 0.35, 5); for (const x of [-30, 30]) { circle(c, x, -16, 14); paint(c, "#fff"); circle(c, x + lx, -20, 8); paint(c, "#5b3410"); } path(c, [[-46, -44], [-16, -48]], false); paint(c, null, "#5b3410", 7); path(c, [[16, -56], [46, -44]], false); paint(c, null, "#5b3410", 7); path(c, [[-18, 38], [24, 30]], false); paint(c, null, "#5b3410", 9); }); at(c, 84, -62, wave(t, 0.9, 0.2), 1 + wave(t, 1.1, 0.08), () => words(c, "?", 0, 0, 76, "#fff", { stroke: INK, lw: 9 })); }],
  clap: ["Party popper", "react", 220, 220, (c, t) => { const u = t % 1.6, k = 1 - 0.12 * Math.exp(-u * 9); for (let i = 0; i < 22; i++) { const a = -0.8 + (rnd(i) - 0.5) * 1.3, v = 90 + 110 * rnd(i, 1), x = -36 + Math.cos(a) * v * ease(u / 0.8), y = 30 + Math.sin(a) * v * ease(u / 0.8) + 60 * u * u; if (Math.abs(x) > 108 || y > 108) continue; at(c, x, y, u * 7 + i, clamp((1.6 - u) * 2), () => { c.fillStyle = ["#ff2f5b", "#ffd21e", "#2f7bff", "#24b35a", "#b14dff"][i % 5]; c.fillRect(-7, -4, 14, 8); }); } at(c, -56, 58, 0, k, () => { path(c, [[-42, 42], [-8, -34], [34, 8]]); paint(c, "#ffc51e"); path(c, [[-31, 18], [-10, 36], [-24, 38], [-36, 30]]); paint(c, "#ff7a1a"); path(c, [[-18, -10], [12, 20], [0, 26], [-23, 2]]); paint(c, "#ff7a1a"); }); }],

  arrow: ["Bouncing arrow", "point", 240, 160, (c, t, o) => { at(c, wave(t, 1.5, 14), 0, 0, 1, () => { path(c, [[-92, -24], [8, -24], [8, -62], [88, 0], [8, 62], [8, 24], [-92, 24]]); c.lineJoin = "round"; paint(c, o.color, INK, 8); }); }, "#ffd21e"],
  curl: ["Hand-drawn arrow", "point", 280, 220, (c, t, o) => { const p = ease(t / 0.6), f = curve((u) => [-110 + 210 * u, -70 + 130 * u ** 2.2 + Math.sin(u * TAU) * 34]); drawn(c, f, p, o.color, 13); if (p > 0.97) { const q = ease((t - 0.55) / 0.2); drawn(c, [[100, 60], [100 - 58 * q, 60 - 6 * q]], 1, o.color, 13); drawn(c, [[100, 60], [100 - 2 * q, 60 - 56 * q]], 1, o.color, 13); } }, "#ff2b2b"],
  ring: ["Circle it", "point", 340, 220, (c, t, o) => { const j = Math.floor(t * 8) % 3; drawn(c, curve((u) => { const a = -2.3 + u * (TAU + 0.5); return [Math.cos(a) * (146 + u * 9 + j * 1.5), Math.sin(a) * (86 + u * 7 - j)]; }, 90), ease(t / 0.55), o.color, 11); }, "#ff2b2b"],
  underline: ["Underline", "point", 420, 80, (c, t, o) => { drawn(c, curve((u) => [-196 + 392 * u, 6 + Math.sin(u * 7) * 7 - u * 10]), ease(t / 0.35), o.color, 14); drawn(c, curve((u) => [150 - 270 * u, 24 + Math.sin(u * 5) * 3]), ease((t - 0.3) / 0.3), o.color, 9); }, "#ffd21e"],
  highlight: ["Highlighter", "point", 460, 110, (c, t, o) => { c.globalAlpha *= 0.55; c.lineCap = "butt"; drawn(c, curve((u) => [-222 + 444 * u, Math.sin(u * 6) * 3]), ease(t / 0.45), o.color, 88); }, "#ffe81e"],
  pointer: ["Mouse click", "point", 160, 160, (c, t, o) => { const u = t % 1.2; if (u > 0.35) { const q = (u - 0.35) / 0.6; if (q < 1) { c.globalAlpha = 1 - q; circle(c, -26, -30, 12 + ease(q) * 36); paint(c, null, o.color, 8); c.globalAlpha = 1; } } cursor(c, -26, -30, 1.7 * (1 - 0.14 * Math.max(0, 1 - Math.abs(u - 0.35) / 0.12))); }, "#2f7bff"],
  target: ["Focus frame", "point", 300, 220, (c, t, o) => { const k = 1 + (1 - ease(t / 0.4)) * 0.4 + wave(t, 1, 0.02); for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const x = sx * 128 * k * 0.98, y = sy * 90 * k * 0.98; path(c, [[x - sx * 46, y], [x, y], [x, y - sy * 46]], false); paint(c, null, o.color, 11); } }, "#ffffff"],
  tick: ["Tick", "point", 200, 200, (c, t, o) => { circle(c, 0, 0, 84 * back(t / 0.35)); paint(c, o.color); drawn(c, [[-40, 4], [-10, 34], [42, -30]], ease((t - 0.25) / 0.3), "#fff", 20); }, "#22b455"],
  wrong: ["Cross", "point", 200, 200, (c, t, o) => { const s = t < 0.8 && t > 0.45 ? wave(t, 11, 5) : 0; at(c, s, 0, 0, 1, () => { circle(c, 0, 0, 84 * back(t / 0.35)); paint(c, o.color); drawn(c, [[-32, -32], [32, 32]], ease((t - 0.25) / 0.16), "#fff", 20); drawn(c, [[32, -32], [-32, 32]], ease((t - 0.41) / 0.16), "#fff", 20); }); }, "#f0283c"],
  alert: ["Warning", "point", 220, 200, (c, t, o) => { at(c, 0, 0, wave(t, 2.5, 0.05), 1 + wave(t, 1.25, 0.04), () => { path(c, [[0, -76], [88, 72], [-88, 72]]); c.lineJoin = "round"; paint(c, o.color, o.color, 22); rr(c, -9, -32, 18, 58, 9); paint(c, INK); circle(c, 0, 50, 11); paint(c, INK); }); }, "#ffc51e"],

  new: ["New", "badge", 200, 200, badge("NEW", "#ff2b2b", "#fff"), "#ff2b2b"],
  sale: ["Sale", "badge", 200, 200, badge("SALE", "#ffd21e", INK, 18, -0.05), "#ffd21e"],
  free: ["Free", "badge", 200, 200, badge("FREE", "#22b455", "#fff", 12), "#22b455"],
  top: ["Best", "badge", 200, 200, badge("BEST", "#7a3cff", "#fff", 16, -0.04), "#7a3cff"],
  live: ["Live", "badge", 260, 110, (c, t, o) => { rr(c, -114, -42, 228, 84, 18); paint(c, o.color); c.globalAlpha = 0.35 + 0.65 * (0.5 + wave(t, 1, 0.5)); circle(c, -66, 0, 15); paint(c, "#fff"); c.globalAlpha = 1; words(c, "LIVE", 26, 3, 54, "#fff", { max: 140 }); }, "#f0283c"],
  rec: ["Recording", "badge", 260, 100, (c, t, o) => { if (t % 1 < 0.6) { circle(c, -84, 0, 20); paint(c, o.color); } words(c, "REC", 24, 3, 66, "#fff", { stroke: "#00000099", lw: 8 }); }, "#ff2b2b"],
  tip: ["Pro tip", "badge", 320, 120, pill("PRO TIP", "#2f7bff", "#fff"), "#2f7bff"],
  soon: ["Coming soon", "badge", 320, 120, pill("COMING SOON", "#7a3cff", "#fff"), "#7a3cff"],
  part2: ["Part 2", "badge", 320, 120, pill("PART 2", "#ff7a1a", "#fff"), "#ff7a1a"],
  wowtext: ["WOW!", "badge", 320, 240, (c, t, o) => { at(c, 0, 0, wave(t, 0.9, 0.05), back(t / 0.3) * (1 + wave(t, 2, 0.03)), () => { c.save(); c.scale(1.45, 1); starPath(c, 13, 104, 0.7); c.restore(); c.lineJoin = "round"; paint(c, o.color, INK, 8); at(c, 0, 0, -0.1, 1, () => words(c, "WOW!", 0, 4, 78, "#fff", { stroke: INK, lw: 14, max: 220 })); }); }, "#ff2b2b"],
  omg: ["OMG!", "badge", 320, 240, (c, t, o) => { at(c, 0, 0, wave(t, 1.1, 0.06, 0.3), back(t / 0.3), () => { c.save(); c.scale(1.45, 1); starPath(c, 16, 104, 0.78); c.restore(); c.lineJoin = "round"; paint(c, o.color, INK, 8); at(c, 0, 0, 0.08, 1 + wave(t, 2.4, 0.05), () => words(c, "OMG!", 0, 4, 76, "#ffe45c", { stroke: INK, lw: 14, max: 210 })); }); }, "#7a3cff"],

  countdown: ["3-2-1 countdown", "fun", 220, 220, (c, t, o) => { const n = Math.floor(t), u = t - n, s = n < 3 ? String(3 - n) : "GO!"; circle(c, 0, 0, 92); paint(c, "#000000aa"); c.beginPath(); c.arc(0, 0, 92, -Math.PI / 2, -Math.PI / 2 + TAU * (n < 3 ? 1 - u : 1)); paint(c, null, o.color, 13); at(c, 0, 4, 0, n < 4 ? 1 + 0.5 * Math.exp(-u * 9) : 1, () => words(c, s, 0, 0, s.length > 1 ? 72 : 116, "#fff", { max: 150 })); }, "#ffd21e"],
  confetti: ["Confetti", "fun", 640, 480, (c, t) => { for (let i = 0; i < 70; i++) { const u = (t * (0.28 + 0.2 * rnd(i, 2)) + rnd(i)) % 1; at(c, (rnd(i, 1) - 0.5) * 620 + wave(t, 0.5, 14, rnd(i, 4)), -236 + u * 472, t * (2 + 4 * rnd(i, 5)) + i, clamp(u * 9) * clamp((1 - u) * 7), () => { c.scale(1, Math.cos(t * 6 + i)); c.fillStyle = ["#ff2f5b", "#ffd21e", "#2f7bff", "#24d36a", "#b14dff", "#ff8a1c"][i % 6]; i % 4 ? c.fillRect(-9, -5, 18, 10) : (circle(c, 0, 0, 7), c.fill()); }); } }],
  sparkles: ["Sparkles", "fun", 240, 240, (c, t, o) => { for (let i = 0; i < 7; i++) { const life = t * 0.8 + rnd(i) * 3, n = Math.floor(life), u = life - n, s = Math.sin(u * Math.PI) * (16 + 26 * rnd(i, 7)); at(c, (rnd(i, n) - 0.5) * 170, (rnd(n, i + 9) - 0.5) * 170, 0, 1, () => { c.beginPath(); c.moveTo(0, -s); c.quadraticCurveTo(s * 0.12, -s * 0.12, s, 0); c.quadraticCurveTo(s * 0.12, s * 0.12, 0, s); c.quadraticCurveTo(-s * 0.12, s * 0.12, -s, 0); c.quadraticCurveTo(-s * 0.12, -s * 0.12, 0, -s); paint(c, o.color); }); } }, "#ffe45c"],
  star: ["Spinning star", "fun", 200, 200, (c, t, o) => { c.save(); c.scale(Math.cos(t * 2.4) || 0.01, 1); starPath(c, 5, 88, 0.46); c.lineJoin = "round"; paint(c, o.color, o.color, 14); c.restore(); }, "#ffc51e"],
  rays: ["Sun rays", "fun", 400, 400, (c, t, o) => { c.rotate(t * 0.35); const g = c.createRadialGradient(0, 0, 40, 0, 0, 195); g.addColorStop(0, o.color); g.addColorStop(1, o.color.slice(0, 7) + "00"); c.fillStyle = g; for (let i = 0; i < 12; i++) { const a = (i / 12) * TAU; path(c, [[0, 0], [Math.cos(a) * 195, Math.sin(a) * 195], [Math.cos(a + 0.26) * 195, Math.sin(a + 0.26) * 195]]); c.fill(); } }, "#ffd21e"],
  speed: ["Speed lines", "fun", 640, 360, (c, t, o) => { const n = Math.floor(t * 14); for (let i = 0; i < 44; i++) { const a = (i + rnd(i, n)) / 44 * TAU, r = 0.52 + 0.3 * rnd(i, n + 5), w = 0.008 + 0.018 * rnd(i, n + 9); const p = (q, k) => [Math.cos(q) * 330 * k, Math.sin(q) * 190 * k]; path(c, [p(a, r), p(a - w, 1.1), p(a + w, 1.1)]); paint(c, o.color); } }, "#ffffff"],
  boom: ["Explosion", "fun", 260, 260, (c, t, o) => { const u = t % 1.4, k = back(u / 0.25) * clamp((1.4 - u) * 4); at(c, 0, 0, u * 0.12, k, () => { starPath(c, 11, 122, 0.62); paint(c, o.color); starPath(c, 9, 88, 0.6); paint(c, "#ffd21e"); starPath(c, 8, 50, 0.6); paint(c, "#fff"); }); }, "#ff4a1c"],
  loading: ["Loading bar", "fun", 420, 120, (c, t, o) => { const u = clamp(t / 2.6), p = Math.min(1, u < 0.5 ? u * 1.3 : 0.65 + (u - 0.5) * 0.7); rr(c, -190, 4, 380, 38, 19); paint(c, "#00000088", "#fff", 5); if (p > 0.03) { rr(c, -182, 12, 364 * p, 22, 11); paint(c, o.color); } words(c, `${Math.round(p * 100)}%`, 0, -26, 40, "#fff", { stroke: "#00000088", lw: 7 }); }, "#24d36a"],
  money: ["Money", "fun", 260, 260, (c, t) => { for (let i = 0; i < 8; i++) { const u = (t * 0.45 + rnd(i)) % 1; at(c, (rnd(i, 1) - 0.5) * 190, -126 + u * 252, wave(t, 0.6, 0.5, rnd(i, 2)), clamp(u * 7) * clamp((1 - u) * 7), () => { rr(c, -34, -18, 68, 36, 5); paint(c, "#2fae5c", "#d8f7d2", 4); circle(c, 0, 0, 12); paint(c, "#d8f7d2"); words(c, "$", 0, 1, 19, "#1d7a3d"); }); } }],
  bars: ["Music bars", "fun", 260, 160, (c, t, o) => { for (let i = 0; i < 7; i++) { const h = 24 + 100 * Math.abs(wave(t, 0.7 + 0.35 * rnd(i), 0.6, rnd(i, 1)) + wave(t, 1.9, 0.4, rnd(i, 2))); rr(c, -112 + i * 33, 64 - h, 23, h, 11); paint(c, o.color); } }, "#24d3ee"],
  crown: ["Crown", "fun", 220, 180, (c, t, o) => { at(c, 0, wave(t, 0.8, 5), wave(t, 0.5, 0.06), 1, () => { path(c, [[-84, 54], [-94, -34], [-44, 6], [0, -62], [44, 6], [94, -34], [84, 54]]); c.lineJoin = "round"; paint(c, o.color, o.color, 10); for (const [x, y] of [[-94, -40], [0, -68], [94, -40]]) { circle(c, x, y, 11); paint(c, "#ff2f5b"); } rr(c, -84, 34, 168, 20, 6); paint(c, "#ff8a1c"); }); }, "#ffc51e"],
  rocket: ["Rocket", "fun", 200, 280, (c, t) => { const s = wave(t, 13, 1.6); at(c, s, wave(t, 0.7, 6), 0, 1, () => { const f = 40 + wave(t, 9, 10); c.beginPath(); c.moveTo(-22, 60); c.quadraticCurveTo(0, 60 + f * 2, 22, 60); paint(c, "#ff7a1a"); c.beginPath(); c.moveTo(-11, 60); c.quadraticCurveTo(0, 60 + f * 1.1, 11, 60); paint(c, "#ffe45c"); path(c, [[-30, 10], [-62, 62], [-26, 52]]); paint(c, "#f0283c"); path(c, [[30, 10], [62, 62], [26, 52]]); paint(c, "#f0283c"); c.beginPath(); c.moveTo(0, -122); c.bezierCurveTo(44, -78, 40, 10, 26, 62); c.lineTo(-26, 62); c.bezierCurveTo(-40, 10, -44, -78, 0, -122); paint(c, "#f4f6fb"); c.save(); c.clip(); c.fillStyle = "#f0283c"; c.fillRect(-50, -130, 100, 46); c.restore(); circle(c, 0, -38, 18); paint(c, "#4db8ff", "#2b3350", 7); }); }],
};

export const STICKER_GROUPS = [["social", "Social"], ["react", "Reactions"], ["point", "Pointers"], ["badge", "Badges"], ["fun", "Fun"]];
export const STICKERS = Object.entries(S).map(([key, [label, group, w, h, , color]]) => ({ type: "st:" + key, label, group, w, h, color }));
export const isSticker = (type) => typeof type === "string" && type.startsWith("st:");
export const stickerInfo = (type) => STICKERS.find((x) => x.type === type);

/** Draws a sticker centred on 0,0, w × h pixels, at `t` seconds of its own time. */
export function drawSticker(c, s, w, h, t, dur) {
  const d = S[s.type.slice(3)];
  if (!d) return;
  c.save();
  c.scale(w / d[2], h / d[3]);
  c.lineJoin = "round"; c.lineCap = "round";
  d[4](c, Math.max(0, t) * (s.speed ?? 1), { color: s.color || d[5], dur });
  c.restore();
}
