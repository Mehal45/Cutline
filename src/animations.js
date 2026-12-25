// Every In, Out and Constant animation, as pure functions of time (so the preview and the export always match).
//
//   item.anim = { in: { type, dur }, out: { type, dur }, loop?: { type, speed, amount, from?, total? } }
//
// f(k, d): k runs from 1 (far away) to 0 (settled); d = 1 coming in, -1 going out, so a clip that slides in to the
// left also leaves to the left. Whole animations move the item; `by` animations move its letters, words or lines.
// Units: dx/dy = parts of the canvas (whole) or of the letter size (letters); rot, tx, ty = degrees; blur = pixels at 1080p.

const clamp01 = (x) => Math.max(0, Math.min(1, x));
const TAU = Math.PI * 2;
const hash = (n) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
const smooth = (t, seed) => { const i = Math.floor(t), f = t - i, u = f * f * (3 - 2 * f); return (hash(i + seed * 57.3) * (1 - u) + hash(i + 1 + seed * 57.3) * u) * 2 - 1; };

const EASE = {
  out: (x) => 1 - Math.pow(1 - x, 3),
  strong: (x) => 1 - Math.pow(1 - x, 5),
  linear: (x) => x,
  back: (x) => 1 + 2.70158 * Math.pow(x - 1, 3) + 1.70158 * Math.pow(x - 1, 2),
  elastic: (x) => (x <= 0 ? 0 : x >= 1 ? 1 : Math.pow(2, -9 * x) * Math.sin((x * 9 - 0.75) * (TAU / 3)) + 1),
  bounce: (x) => {
    const n = 7.5625, d = 2.75;
    if (x < 1 / d) return n * x * x;
    if (x < 2 / d) return n * (x -= 1.5 / d) * x + 0.75;
    if (x < 2.5 / d) return n * (x -= 2.25 / d) * x + 0.9375;
    return n * (x -= 2.625 / d) * x + 0.984375;
  },
};
/** Fades in over the first part of the way. */
const soon = (k, speed = 4) => clamp01((1 - k) * speed);
const flick = (k, n) => (k <= 0 ? 1 : hash(Math.floor(k * n) + 3) > k * 0.85 ? 1 : 0.1);

const L = "Letters", W = "Words", N = "Lines";
export const ANIMATIONS = {
  none: { label: "None" },
  // The first ones keep their exact old movement (see animState), so older projects look the same.
  fade: { label: "Fade", group: "Basic" },
  slideUp: { label: "Slide up", group: "Basic" },
  slideDown: { label: "Slide down", group: "Basic" },
  zoom: { label: "Zoom", group: "Basic" },
  rise: { label: "Rise (from bottom)", group: "Basic" },
  softZoom: { label: "Soft zoom", group: "Basic" },
  pop: { label: "Pop", group: "Basic" },
  slideLeft: { label: "Slide left", group: "Basic", f: (k, d) => ({ dx: 0.08 * k * d, alpha: 1 - k }) },
  slideRight: { label: "Slide right", group: "Basic", f: (k, d) => ({ dx: -0.08 * k * d, alpha: 1 - k }) },

  flyUp: { label: "Fly up", group: "Move", ease: "strong", f: (k, d) => ({ dy: 1.1 * k * d }) },
  flyDown: { label: "Fly down", group: "Move", ease: "strong", f: (k, d) => ({ dy: -1.1 * k * d }) },
  flyLeft: { label: "Fly left", group: "Move", ease: "strong", f: (k, d) => ({ dx: 1.1 * k * d }) },
  flyRight: { label: "Fly right", group: "Move", ease: "strong", f: (k, d) => ({ dx: -1.1 * k * d }) },
  whipLeft: { label: "Whip left", group: "Move", ease: "strong", f: (k, d) => ({ dx: 1.1 * k * d, blur: 46 * k }) },
  whipRight: { label: "Whip right", group: "Move", ease: "strong", f: (k, d) => ({ dx: -1.1 * k * d, blur: 46 * k }) },
  whipUp: { label: "Whip up", group: "Move", ease: "strong", f: (k, d) => ({ dy: 1.1 * k * d, blur: 46 * k }) },
  swoop: { label: "Swoop", group: "Move", f: (k, d) => ({ dx: -0.7 * k * d, dy: -0.45 * Math.sin(k * Math.PI * 0.5) * k, rot: -28 * k * d, scale: 1 - 0.4 * k, alpha: soon(k) }) },
  driftIn: { label: "Drift", group: "Move", ease: "linear", f: (k, d) => ({ dx: 0.05 * k * k * d, dy: 0.03 * k * k * d, alpha: 1 - k }) },

  zoomIn: { label: "Zoom in from nothing", group: "Zoom", ease: "strong", f: (k) => ({ scale: 1 - k, alpha: soon(k, 6) }) },
  zoomOut: { label: "Zoom out into place", group: "Zoom", f: (k) => ({ scale: 1 + 0.8 * k, alpha: 1 - k }) },
  zoomBlur: { label: "Blurry zoom", group: "Zoom", f: (k) => ({ scale: 1 + 1.4 * k, blur: 40 * k, alpha: soon(k, 2) }) },
  punch: { label: "Punch in", group: "Zoom", ease: "back", f: (k) => ({ scale: 1 + 0.55 * k, alpha: soon(k, 5) }) },
  stretchX: { label: "Stretch wide", group: "Zoom", ease: "back", f: (k) => ({ sx: 1 - k }) },
  stretchY: { label: "Stretch tall", group: "Zoom", ease: "back", f: (k) => ({ sy: 1 - k }) },
  squeeze: { label: "Squeeze", group: "Zoom", ease: "elastic", f: (k) => ({ sx: 1 + 0.8 * k, sy: Math.max(0.05, 1 - 0.8 * k), alpha: soon(k, 6) }) },

  spinIn: { label: "Spin", group: "Spin & flip", f: (k, d) => ({ rot: -360 * k * d, scale: 1 - k, alpha: soon(k) }) },
  twirl: { label: "Twirl", group: "Spin & flip", f: (k, d) => ({ rot: 120 * k * d, scale: 1 + 0.9 * k, alpha: 1 - k }) },
  roll: { label: "Roll in", group: "Spin & flip", f: (k, d) => ({ dx: -0.8 * k * d, rot: -240 * k * d, alpha: soon(k) }) },
  swingIn: { label: "Swing", group: "Spin & flip", ease: "elastic", f: (k, d) => ({ rot: 35 * k * d, alpha: soon(k, 6) }) },
  flipX: { label: "Flip sideways", group: "Spin & flip", f: (k, d) => ({ ty: 90 * k * d, alpha: soon(k, 6) }) },
  flipY: { label: "Flip over", group: "Spin & flip", f: (k, d) => ({ tx: -90 * k * d, alpha: soon(k, 6) }) },
  tiltIn: { label: "3D tilt", group: "Spin & flip", f: (k, d) => ({ tx: 38 * k, ty: -42 * k * d, scale: 1 - 0.35 * k, dy: 0.12 * k, alpha: soon(k, 2) }) },
  doorIn: { label: "3D door", group: "Spin & flip", ease: "back", f: (k, d) => ({ ty: -75 * k * d, dx: -0.18 * k * d, alpha: soon(k, 3) }) },

  bounceDown: { label: "Drop and bounce", group: "Bounce", ease: "bounce", f: (k) => ({ dy: -0.9 * k }) },
  bounceUp: { label: "Bounce up", group: "Bounce", ease: "bounce", f: (k) => ({ dy: 0.9 * k }) },
  bounceLeft: { label: "Bounce from the right", group: "Bounce", ease: "bounce", f: (k) => ({ dx: 0.9 * k }) },
  bounceRight: { label: "Bounce from the left", group: "Bounce", ease: "bounce", f: (k) => ({ dx: -0.9 * k }) },
  elasticPop: { label: "Elastic pop", group: "Bounce", ease: "elastic", f: (k) => ({ scale: Math.max(0, 1 - k) }) },
  jelly: { label: "Jelly", group: "Bounce", ease: "elastic", f: (k) => ({ sx: Math.max(0.02, 1 - 0.7 * k), sy: Math.max(0.02, 1 + 0.5 * k), alpha: soon(k, 6) }) },
  overshoot: { label: "Overshoot", group: "Bounce", ease: "back", f: (k, d) => ({ dx: 0.6 * k * d, alpha: soon(k, 5) }) },

  blur: { label: "Blur", group: "Blur & light", f: (k) => ({ blur: 50 * k, alpha: soon(k, 1.6) }) },
  blurRise: { label: "Blur and rise", group: "Blur & light", f: (k, d) => ({ blur: 26 * k, dy: 0.1 * k * d, alpha: 1 - k }) },
  flicker: { label: "Flicker", group: "Blur & light", ease: "linear", f: (k) => ({ alpha: flick(k, 14) }) },
  blink: { label: "Blink", group: "Blur & light", ease: "linear", f: (k) => ({ alpha: k <= 0 || Math.floor((1 - k) * 6) % 2 ? 1 : 0 }) },
  glitchIn: { label: "Glitch", group: "Blur & light", ease: "linear", f: (k) => { const s = Math.floor(k * 12); return k <= 0 ? {} : { dx: (hash(s) - 0.5) * 0.12 * k, dy: (hash(s + 9) - 0.5) * 0.04 * k, sx: 1 + (hash(s + 5) - 0.5) * 0.5 * k, alpha: hash(s + 2) > 0.25 * k ? 1 : 0.2 }; } },

  wipeRight: { label: "Wipe right", group: "Wipe", f: (k, d) => ({ wipe: d > 0 ? [0, k, 0, 0] : [k, 0, 0, 0] }) },
  wipeLeft: { label: "Wipe left", group: "Wipe", f: (k, d) => ({ wipe: d > 0 ? [k, 0, 0, 0] : [0, k, 0, 0] }) },
  wipeDown: { label: "Wipe down", group: "Wipe", f: (k, d) => ({ wipe: d > 0 ? [0, 0, 0, k] : [0, 0, k, 0] }) },
  wipeUp: { label: "Wipe up", group: "Wipe", f: (k, d) => ({ wipe: d > 0 ? [0, 0, k, 0] : [0, 0, 0, k] }) },
  openWide: { label: "Open sideways", group: "Wipe", f: (k) => ({ wipe: [k / 2, k / 2, 0, 0] }) },
  openTall: { label: "Open up and down", group: "Wipe", f: (k) => ({ wipe: [0, 0, k / 2, k / 2] }) },
  openBox: { label: "Open from the middle", group: "Wipe", f: (k) => ({ wipe: [k / 2, k / 2, k / 2, k / 2] }) },

  typewriter: { label: "Typewriter", textOnly: true, group: L },
  typeCursor: { label: "Typewriter with cursor", textOnly: true, group: L, by: "letter", step: true, cursor: true, f: (k) => ({ alpha: k > 0 ? 0 : 1 }) },
  ltFade: { label: "Letters fade", textOnly: true, group: L, by: "letter", f: (k) => ({ alpha: 1 - k }) },
  ltRandom: { label: "Letters appear at random", textOnly: true, group: L, by: "letter", order: "random", f: (k) => ({ alpha: 1 - k }) },
  ltRise: { label: "Letters rise", textOnly: true, group: L, by: "letter", f: (k, d) => ({ dy: 0.9 * k * d, alpha: 1 - k }) },
  ltDrop: { label: "Letters drop", textOnly: true, group: L, by: "letter", ease: "bounce", f: (k) => ({ dy: -2.2 * k, alpha: soon(k, 6) }) },
  ltPop: { label: "Letters pop", textOnly: true, group: L, by: "letter", ease: "back", f: (k) => ({ scale: Math.max(0, 1 - k) }) },
  ltSpring: { label: "Letters spring", textOnly: true, group: L, by: "letter", ease: "elastic", f: (k) => ({ dy: 0.8 * k, scale: Math.max(0, 1 - 0.6 * k), alpha: soon(k, 5) }) },
  ltFlip: { label: "Letters flip", textOnly: true, group: L, by: "letter", f: (k) => ({ sx: Math.cos((k * Math.PI) / 2), alpha: soon(k, 6) }) },
  ltFold: { label: "Letters unfold", textOnly: true, group: L, by: "letter", ease: "back", f: (k) => ({ sy: 1 - k, dy: 0.4 * k }) },
  ltSpin: { label: "Letters spin", textOnly: true, group: L, by: "letter", f: (k, d) => ({ rot: -270 * k * d, scale: 1 - k, alpha: soon(k) }) },
  ltBlur: { label: "Letters come into focus", textOnly: true, group: L, by: "letter", f: (k) => ({ blur: 24 * k, alpha: 1 - k }) },
  ltZoom: { label: "Letters land", textOnly: true, group: L, by: "letter", f: (k) => ({ scale: 1 + 2.2 * k, alpha: 1 - k }) },
  ltScatter: { label: "Letters fly together", textOnly: true, group: L, by: "letter", order: "random", f: (k, d, r) => ({ dx: 7 * k * r[0], dy: 4.5 * k * r[1], rot: 260 * k * r[2], alpha: soon(k, 3) }) },
  ltSlide: { label: "Letters slide in", textOnly: true, group: L, by: "letter", ease: "strong", f: (k, d) => ({ dx: 2.4 * k * d, alpha: 1 - k }) },
  ltWave: { label: "Letters ride a wave", textOnly: true, group: L, by: "letter", ease: "linear", f: (k) => ({ dy: -0.7 * Math.sin((1 - k) * Math.PI * 2) * k, alpha: soon(k) }) },
  ltNeon: { label: "Neon switches on", textOnly: true, group: L, by: "letter", order: "random", ease: "linear", f: (k, d, r) => ({ alpha: k <= 0 ? 1 : k > 0.9 ? 0 : hash(Math.floor(k * 9) + r[0] * 50) > 0.45 ? 1 : 0.12 }) },
  ltDecode: { label: "Decode", textOnly: true, group: L, by: "letter", ease: "linear", f: (k) => ({ scramble: k > 0 && k < 1 ? Math.floor(k * 14) + 1 : 0, alpha: k >= 1 ? 0 : 1 }) },
  ltCenter: { label: "Letters spread from the middle", textOnly: true, group: L, by: "letter", order: "center", f: (k) => ({ scale: 1 - k, alpha: 1 - k }) },

  wdFade: { label: "Words fade", textOnly: true, group: W, by: "word", f: (k) => ({ alpha: 1 - k }) },
  wdRise: { label: "Words rise", textOnly: true, group: W, by: "word", f: (k, d) => ({ dy: 0.8 * k * d, alpha: 1 - k }) },
  wdDrop: { label: "Words drop", textOnly: true, group: W, by: "word", ease: "bounce", f: (k) => ({ dy: -1.8 * k, alpha: soon(k, 6) }) },
  wdPop: { label: "Words pop", textOnly: true, group: W, by: "word", ease: "back", f: (k) => ({ scale: Math.max(0, 1 - k) }) },
  wdPunch: { label: "Words punch in", textOnly: true, group: W, by: "word", ease: "strong", f: (k) => ({ scale: 1 + 1.6 * k, alpha: soon(k, 3), blur: 10 * k }) },
  wdSlide: { label: "Words slide in", textOnly: true, group: W, by: "word", ease: "strong", f: (k, d) => ({ dx: 2.5 * k * d, alpha: 1 - k }) },
  wdBlur: { label: "Words come into focus", textOnly: true, group: W, by: "word", f: (k) => ({ blur: 26 * k, alpha: 1 - k }) },
  wdSwing: { label: "Words swing", textOnly: true, group: W, by: "word", ease: "elastic", f: (k, d) => ({ rot: 40 * k * d, alpha: soon(k, 6) }) },
  wdFlip: { label: "Words flip", textOnly: true, group: W, by: "word", f: (k) => ({ sy: Math.cos((k * Math.PI) / 2), alpha: soon(k, 6) }) },
  wdStep: { label: "One word at a time", textOnly: true, group: W, by: "word", step: true, f: (k) => ({ alpha: k > 0 ? 0 : 1 }) },

  lnFade: { label: "Lines fade", textOnly: true, group: N, by: "line", f: (k) => ({ alpha: 1 - k }) },
  lnRise: { label: "Lines rise", textOnly: true, group: N, by: "line", ease: "strong", f: (k, d) => ({ dy: 1.1 * k * d, alpha: 1 - k }) },
  lnSides: { label: "Lines from both sides", textOnly: true, group: N, by: "line", ease: "strong", f: (k, d, r, i) => ({ dx: (i % 2 ? 9 : -9) * k * d, alpha: soon(k, 2) }) },
  lnZoom: { label: "Lines land", textOnly: true, group: N, by: "line", f: (k) => ({ scale: 1 + 0.9 * k, alpha: 1 - k }) },
};

/**
 * Constant animations: they run for as long as the item is on screen. f(t, a, i, p): t = seconds * speed, a = strength,
 * i = letter/word number, p = how far through the clip (0-1).
 */
export const LOOPS = {
  none: { label: "None" },
  zoomInSlow: { label: "Slow zoom in", group: "Whole clip", f: (t, a, i, p) => ({ scale: 1 + 0.2 * a * p }) },
  zoomOutSlow: { label: "Slow zoom out", group: "Whole clip", f: (t, a, i, p) => ({ scale: 1 + 0.2 * a * (1 - p) }) },
  zoomInOut: { label: "Zoom in and back", group: "Whole clip", f: (t, a, i, p) => ({ scale: 1 + 0.22 * a * Math.sin(p * Math.PI) }) },
  panLeft: { label: "Pan left", group: "Whole clip", f: (t, a, i, p) => ({ scale: 1 + 0.14 * a, dx: 0.07 * a * (1 - 2 * p) }) },
  panRight: { label: "Pan right", group: "Whole clip", f: (t, a, i, p) => ({ scale: 1 + 0.14 * a, dx: -0.07 * a * (1 - 2 * p) }) },
  panUp: { label: "Pan up", group: "Whole clip", f: (t, a, i, p) => ({ scale: 1 + 0.14 * a, dy: 0.07 * a * (1 - 2 * p) }) },
  turnSlow: { label: "Slow turn", group: "Whole clip", f: (t, a, i, p) => ({ rot: 8 * a * (p - 0.5), scale: 1 + 0.16 * a }) },

  pulse: { label: "Pulse", group: "Beat", f: (t, a) => ({ scale: 1 + 0.07 * a * Math.sin(t * TAU) }) },
  heartbeat: { label: "Heartbeat", group: "Beat", f: (t, a) => { const x = t % 1, b = (c) => Math.exp(-Math.pow((x - c) / 0.06, 2)); return { scale: 1 + 0.16 * a * (b(0.15) + 0.6 * b(0.36)) }; } },
  bounce: { label: "Bounce", group: "Beat", f: (t, a) => { const h = Math.abs(Math.sin(t * Math.PI)); return { dy: -0.05 * a * h, sy: 1 - 0.1 * a * Math.max(0, 0.25 - h), sx: 1 + 0.1 * a * Math.max(0, 0.25 - h) }; } },
  jellyLoop: { label: "Jelly", group: "Beat", f: (t, a) => ({ sx: 1 + 0.07 * a * Math.sin(t * TAU), sy: 1 - 0.07 * a * Math.sin(t * TAU) }) },
  tada: { label: "Ta-da", group: "Beat", f: (t, a) => { const x = t % 2; return x > 0.8 ? {} : { scale: 1 + 0.1 * a * Math.sin((x / 0.8) * Math.PI), rot: 5 * a * Math.sin(x * TAU * 5) }; } },

  float: { label: "Float", group: "Move", f: (t, a) => ({ dy: 0.018 * a * Math.sin(t * 2.2), dx: 0.008 * a * Math.sin(t * 1.3) }) },
  sway: { label: "Sway", group: "Move", f: (t, a) => ({ dx: 0.025 * a * Math.sin(t * 2.4), rot: 2.5 * a * Math.sin(t * 2.4) }) },
  pendulum: { label: "Pendulum", group: "Move", f: (t, a) => ({ rot: 12 * a * Math.sin(t * 3) }) },
  wobble: { label: "Wobble", group: "Move", f: (t, a) => ({ rot: 4 * a * Math.sin(t * 9), scale: 1 + 0.02 * a * Math.sin(t * 13) }) },
  shake: { label: "Shake", group: "Move", f: (t, a) => ({ dx: 0.012 * a * smooth(t * 16, 1), dy: 0.014 * a * smooth(t * 16, 2), rot: 1.2 * a * smooth(t * 14, 3), scale: 1 + 0.03 * a }) },
  handheld: { label: "Handheld camera", group: "Move", f: (t, a) => ({ dx: 0.008 * a * smooth(t * 1.6, 4), dy: 0.01 * a * smooth(t * 1.6, 5), rot: 0.7 * a * smooth(t * 1.2, 6), scale: 1 + 0.03 * a }) },
  circle: { label: "Circle", group: "Move", f: (t, a) => ({ dx: 0.02 * a * Math.cos(t * 3), dy: 0.035 * a * Math.sin(t * 3) }) },

  spin: { label: "Spin", group: "Turn", f: (t) => ({ rot: (t * 120) % 360 }) },
  coin: { label: "Coin flip", group: "Turn", f: (t) => ({ sx: Math.cos(t * 3) }) },
  tilt3d: { label: "3D sway", group: "Turn", f: (t, a) => ({ ty: 16 * a * Math.sin(t * 1.7), tx: 7 * a * Math.sin(t * 1.2) }) },

  blinkLoop: { label: "Blink", group: "Light", f: (t) => ({ alpha: t % 1 < 0.6 ? 1 : 0 }) },
  breathe: { label: "Fade in and out", group: "Light", f: (t, a) => ({ alpha: 1 - Math.min(1, 0.6 * a) * (0.5 - 0.5 * Math.cos(t * 2.6)) }) },
  flickerLoop: { label: "Flicker", group: "Light", f: (t, a) => ({ alpha: hash(Math.floor(t * 11)) > 0.75 ? 1 - Math.min(0.9, 0.6 * a) : 1 }) },
  glitchLoop: { label: "Glitch", group: "Light", f: (t, a) => { const s = Math.floor(t * 12); return hash(Math.floor(t * 1.6) + 4) < 0.55 ? {} : { dx: (hash(s) - 0.5) * 0.05 * a, sx: 1 + (hash(s + 5) - 0.5) * 0.2 * a }; } },

  lpWave: { label: "Wave", textOnly: true, group: L, by: "letter", f: (t, a, i) => ({ dy: 0.22 * a * Math.sin(t * 5 - i * 0.6) }) },
  lpJump: { label: "Letters jump", textOnly: true, group: L, by: "letter", f: (t, a, i, p, n) => { const x = (t * 9 - i) % (n + 6); return { dy: x > 0 && x < 3 ? -0.5 * a * Math.sin((x / 3) * Math.PI) : 0 }; } },
  lpWiggle: { label: "Wiggle", textOnly: true, group: L, by: "letter", f: (t, a, i) => ({ dx: 0.05 * a * smooth(t * 5, i), dy: 0.08 * a * smooth(t * 5, i + 40), rot: 8 * a * smooth(t * 5, i + 80) }) },
  lpSwing: { label: "Letters swing", textOnly: true, group: L, by: "letter", f: (t, a, i) => ({ rot: 14 * a * Math.sin(t * 4 - i * 0.5) }) },
  lpPulse: { label: "Pulse wave", textOnly: true, group: L, by: "letter", f: (t, a, i) => ({ scale: 1 + 0.16 * a * Math.sin(t * 5 - i * 0.7) }) },
  lpFlip: { label: "Letters turn", textOnly: true, group: L, by: "letter", f: (t, a, i, p, n) => { const x = (t * 8 - i) % (n + 8); return x > 0 && x < 5 ? { sx: Math.cos((x / 5) * TAU) } : {}; } },
  lpRainbow: { label: "Rainbow", textOnly: true, group: L, by: "letter", f: (t, a, i) => ({ color: `hsl(${(((t * 90 - i * 24) % 360) + 360) % 360} 95% 62%)` }) },
  lpShine: { label: "Shine", textOnly: true, group: L, by: "letter", f: (t, a, i, p, n) => { const x = ((t * 12) % (n + 14)) - i; return { shine: Math.min(1, a) * Math.exp(-(x * x) / 5) }; } },
  lpNeon: { label: "Neon flicker", textOnly: true, group: L, by: "letter", f: (t, a, i) => ({ alpha: hash(i + 7) > 0.7 && hash(Math.floor(t * 10) + i * 3) > 0.7 ? 1 - Math.min(0.85, 0.75 * a) : 1 }) },
  lwBounce: { label: "Words bounce", textOnly: true, group: W, by: "word", f: (t, a, i) => ({ dy: -0.22 * a * Math.max(0, Math.sin(t * 5 - i * 0.9)) }) },
  lwPulse: { label: "Words pulse in turn", textOnly: true, group: W, by: "word", f: (t, a, i, p, n) => { const x = (t * 2.5) % (n + 1) - i; return { scale: x > 0 && x < 1 ? 1 + 0.2 * a * Math.sin(x * Math.PI) : 1 }; } },
  lwTilt: { label: "Words rock", textOnly: true, group: W, by: "word", f: (t, a, i) => ({ rot: 6 * a * Math.sin(t * 4 + i * 1.7) }) },
};

const still = () => ({ alpha: 1, dx: 0, dy: 0, scale: 1, reveal: 1, rot: 0, sx: 1, sy: 1, blur: 0, tx: 0, ty: 0, wipe: null });
function mix(s, v) {
  for (const k of ["dx", "dy", "rot", "blur", "tx", "ty"]) if (v[k]) s[k] += v[k];
  for (const k of ["alpha", "scale", "sx", "sy"]) if (v[k] !== undefined) s[k] *= v[k];
  if (v.wipe) s.wipe = v.wipe.map((x, i) => Math.max(x, s.wipe?.[i] || 0));
  for (const k of ["color", "shine", "scramble"]) if (v[k]) s[k] = v[k];
  return s;
}
const loopAt = (loop, lt, dur) => [((loop.from || 0) + lt) * (loop.speed ?? 1), loop.amount ?? 1, clamp01(((loop.from || 0) + lt) / Math.max(0.05, loop.total || dur))];
const running = (a, lt, dur, entering) => a && a.type !== "none" && a.dur > 0 && (entering ? lt < a.dur : lt > dur - a.dur);

/** How an item as a whole is moved, sized, turned… at local time lt of its length dur (all neutral when nothing runs). */
export function animState(anim, lt, dur) {
  const s = still();
  const apply = (a, p, entering) => {
    const e = EASE.out(p), k = 1 - e;
    switch (a.type) {
      case "fade": s.alpha *= e; return;
      case "slideUp": s.dy += (entering ? 0.08 : -0.08) * k; s.alpha *= e; return;
      case "slideDown": s.dy += (entering ? -0.08 : 0.08) * k; s.alpha *= e; return;
      case "zoom": s.scale *= 0.6 + 0.4 * e; s.alpha *= e; return;
      // Rises from the bottom of the screen with a strong ease-out (titles); a.dist overrides the distance.
      case "rise": s.dy += (entering ? 1 : -1) * (a.dist ?? 0.5) * k; s.alpha *= Math.min(1, p * 2.5); return;
      // Grows slightly into place while fading in (captions).
      case "softZoom": s.scale *= 0.88 + 0.12 * e; s.alpha *= e; return;
      case "pop": s.scale *= entering ? EASE.back(p) : e; return;
      case "typewriter": if (entering) s.reveal = p; else s.alpha *= e; return;
    }
    const an = ANIMATIONS[a.type];
    if (an?.f && !an.by) mix(s, an.f(1 - EASE[an.ease || "out"](p), entering ? 1 : -1));
  };
  if (running(anim?.in, lt, dur, true)) apply(anim.in, clamp01(lt / anim.in.dur), true);
  if (running(anim?.out, lt, dur, false)) apply(anim.out, clamp01((dur - lt) / anim.out.dur), false);
  const lp = LOOPS[anim?.loop?.type];
  if (lp?.f && !lp.by) { const [t, a, p] = loopAt(anim.loop, lt, dur); mix(s, lp.f(t, a, 0, p, 1)); }
  return s;
}

/** Whether letters, words or lines move on their own at lt. */
export const lettersMove = (anim, lt, dur) => !!((running(anim?.in, lt, dur, true) && ANIMATIONS[anim.in.type]?.by)
  || (running(anim?.out, lt, dur, false) && ANIMATIONS[anim.out.type]?.by) || LOOPS[anim?.loop?.type]?.by || (anim?.in && ANIMATIONS[anim.in.type]?.by === "word" && lt < dur));

/** The place of unit i in the queue, for an order: first to last, from the middle outwards, or random. */
function queue(n, order) {
  const list = Array.from({ length: n }, (_, i) => i);
  if (order === "random") list.sort((a, b) => hash(a + 11) - hash(b + 11));
  if (order === "center") list.sort((a, b) => Math.abs(a - (n - 1) / 2) - Math.abs(b - (n - 1) / 2));
  const at = [];
  list.forEach((u, q) => (at[u] = q));
  return at;
}

/**
 * Each letter's own movement at lt, or null when no letter moves by itself.
 * letters: [{ word, line, x, y }] in reading order (spaces left out; x, y = middle of the letter in letter heights). spoken: for captions, each word's start in local
 * seconds: word animations then bring every word in as it's said.
 */
export function letterStates(anim, lt, dur, letters, spoken = null) {
  if (!letters.length || !lettersMove(anim, lt, dur)) return null;
  const out = letters.map(still);
  const unitsOf = (by) => {
    const ids = new Map();
    const of = letters.map((l, i) => { const key = by === "word" ? l.word : by === "line" ? l.line : i; if (!ids.has(key)) ids.set(key, ids.size); return ids.get(key); });
    return [of, ids.size, [...ids.keys()]];
  };
  // A word or line turns and grows around its own middle, so its letters keep their places in it.
  const move = (of, states) => {
    const box = [];
    letters.forEach((l, i) => { const b = (box[of[i]] ||= [Infinity, -Infinity, Infinity, -Infinity]); b[0] = Math.min(b[0], l.x); b[1] = Math.max(b[1], l.x); b[2] = Math.min(b[2], l.y); b[3] = Math.max(b[3], l.y); });
    of.forEach((u, i) => {
      const s = states[u], b = box[u], x = letters[i].x - (b[0] + b[1]) / 2, y = letters[i].y - (b[2] + b[3]) / 2;
      mix(out[i], s);
      if (!x && !y || !Number.isFinite(x + y)) return;
      const r = ((s.rot || 0) * Math.PI) / 180, k = s.scale ?? 1, X = x * k * (s.sx ?? 1), Y = y * k * (s.sy ?? 1);
      out[i].dx += X * Math.cos(r) - Y * Math.sin(r) - x;
      out[i].dy += X * Math.sin(r) + Y * Math.cos(r) - y;
    });
  };
  const run = (a, entering) => {
    const an = ANIMATIONS[a?.type];
    if (!an?.by) return;
    const timed = entering && an.by === "word" && spoken;
    if (!timed && !running(a, lt, dur, entering)) return;
    const [of, n, keys] = unitsOf(an.by), q = queue(n, an.order), D = a.dur;
    // One after another, each long enough to be seen, and all done within the animation's length.
    const d = an.step ? D / n : Math.min(D, Math.max(D * 0.35, (D / n) * 1.6)), gap = n > 1 ? (D - d) / (n - 1) : 0;
    const states = keys.map((key, i) => {
      let p = entering ? (lt - q[i] * gap) / d : (dur - lt - (n - 1 - q[i]) * gap) / d;
      if (timed) p = (lt - (spoken[key] ?? 0)) / (an.step ? 0.001 : Math.max(0.05, Math.min(0.3, D)));
      p = clamp01(p);
      return an.f(p >= 1 ? 0 : 1 - EASE[an.ease || "out"](p), entering ? 1 : -1, [hash(i + 1) * 2 - 1, hash(i + 21) * 2 - 1, hash(i + 41) * 2 - 1], i);
    });
    move(of, states);
    if (an.cursor) { const last = states.findLastIndex((s) => s.alpha > 0); if (Math.floor(lt * 3) % 2 === 0 || lt < D) out.cursor = Math.max(-1, last); }
  };
  run(anim?.in, true);
  run(anim?.out, false);
  const lp = LOOPS[anim?.loop?.type];
  if (lp?.by) {
    const [t, a, p] = loopAt(anim.loop, lt, dur), [of, n] = unitsOf(lp.by);
    const states = Array.from({ length: n }, (_, i) => lp.f(t, a, i, p, n));
    move(of, states);
  }
  return out;
}

/** The letter shown instead of ch while a text decodes itself. */
export const scrambled = (ch, step, i) => (ch.trim() ? "ABCDEFGHJKLMNPQRSTUVWXYZ0123456789#$%&@"[Math.floor(hash(step * 31 + i * 7) * 39)] : ch);

/** Cuts an animation in two at `local` seconds of an item `dur` long: the constant one goes on without a jump. */
export function splitAnim(anim, local, dur) {
  const loop = anim.loop && anim.loop.type !== "none" ? anim.loop : null;
  const total = loop && (loop.total || dur);
  return [
    { in: anim.in, out: { ...anim.out, type: "none" }, ...(loop ? { loop: { ...loop, total } } : {}) },
    { in: { ...anim.in, type: "none" }, out: anim.out, ...(loop ? { loop: { ...loop, total, from: (loop.from || 0) + local } } : {}) },
  ];
}
