// The second set of transitions (the first 28 are in engine.js). Each is a piece of GLSL that sets `o` for the point
// f (0-1, from the top left), where A is the picture going out, B the one coming in and p runs from 0 to 1.
// p = 0 must show exactly A and p = 1 exactly B. engine.js builds one small program for each.

export const HELPERS = `
#define PI 3.14159265
vec4 TA(vec2 c){ return vec4(texture(A, c).rgb, 1.0); }
vec4 TB(vec2 c){ return vec4(texture(B, c).rgb, 1.0); }
bool inside(vec2 c){ return all(greaterThanEqual(c, vec2(0.0))) && all(lessThanEqual(c, vec2(1.0))); }
const vec4 BLACK = vec4(0.0, 0.0, 0.0, 1.0);
float h21(vec2 c){ return fract(sin(dot(c, vec2(12.9898, 78.233))) * 43758.5453); }
float vnoise(vec2 c){ vec2 i = floor(c), u = fract(c); u = u * u * (3.0 - 2.0 * u);
  return mix(mix(h21(i), h21(i + vec2(1,0)), u.x), mix(h21(i + vec2(0,1)), h21(i + vec2(1,1)), u.x), u.y); }
float fbm(vec2 c){ float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += a * vnoise(c); c = c * 2.03 + 7.1; a *= 0.5; } return s / 0.97; }
float ease(float x){ return x * x * (3.0 - 2.0 * x); }
float hump(float x){ return sin(x * PI); }
float luma(vec3 c){ return dot(c, vec3(0.299, 0.587, 0.114)); }
vec2 mirror(vec2 c){ return 1.0 - abs(1.0 - mod(c, 2.0)); }
// Where the line of sight through q (screen, height 1) meets a flat card: xy = place on the card (0-1), z = distance.
vec3 card(vec2 q, vec3 mid, vec3 ux, vec3 uy){ float D = 1.6; vec3 dir = vec3(q, D), cam = vec3(0.0, 0.0, -D), n = cross(ux, uy);
  float den = dot(n, dir); if (abs(den) < 1e-5) return vec3(-1.0);
  float s = dot(n, mid - cam) / den; vec3 l = cam + s * dir - mid; return vec3(dot(l, ux) / aspect + 0.5, dot(l, uy) + 0.5, s); }
// How much of B shows for a growing shape: d = 0 in the middle to 1 at the farthest corner.
vec4 grow(vec2 f, float d, float soft){ float e = smoothstep(p * (1.0 + soft) - soft, p * (1.0 + soft), d); return mix(TB(f), TA(f), e); }
`;

const cube = (vertical) => `float a = ease(p) * PI * 0.5, h = ${vertical ? "0.5" : "aspect * 0.5"}; vec2 q = (f - 0.5) * vec2(aspect, 1.0);
  vec3 c = vec3(0.0, 0.0, h + 0.35 * hump(p)); float s = sin(a), k = cos(a);
  ${vertical
    ? "vec3 a1 = card(q, c + h * vec3(0.0, -s, -k), vec3(1,0,0), vec3(0.0, k, -s)); vec3 b1 = card(q, c + h * vec3(0.0, k, -s), vec3(1,0,0), vec3(0.0, s, k));"
    : "vec3 a1 = card(q, c + h * vec3(-s, 0.0, -k), vec3(k, 0.0, -s), vec3(0,1,0)); vec3 b1 = card(q, c + h * vec3(k, 0.0, -s), vec3(s, 0.0, k), vec3(0,1,0));"}
  bool ia = inside(a1.xy) && a1.z > 0.0, ib = inside(b1.xy) && b1.z > 0.0; o = BLACK;
  if (ia && (!ib || a1.z <= b1.z)) o = vec4(TA(a1.xy).rgb * mix(1.0, 0.45, p), 1.0); else if (ib) o = vec4(TB(b1.xy).rgb * mix(0.45, 1.0, p), 1.0);`;
const flip = (vertical) => `float e = ease(p), a = (e < 0.5 ? e : e - 1.0) * PI; vec2 q = (f - 0.5) * vec2(aspect, 1.0); vec3 m = vec3(0.0, 0.0, 0.7 * hump(p));
  vec3 r = ${vertical ? "card(q, m, vec3(1,0,0), vec3(0.0, cos(a), sin(a)))" : "card(q, m, vec3(cos(a), 0.0, sin(a)), vec3(0,1,0))"};
  o = !inside(r.xy) || r.z < 0.0 ? BLACK : vec4((e < 0.5 ? TA(r.xy) : TB(r.xy)).rgb * mix(1.0, 0.55, hump(p)), 1.0);`;
const whip = (dir) => `float e = ease(p), bl = hump(p) * 0.3; vec3 acc = vec3(0.0); vec2 d = ${dir};
  for (int i = 0; i < 16; i++) { vec2 c = f + d * (e + bl * (float(i) / 15.0 - 0.5)); float s = dot(c - 0.5, d) + 0.5; acc += s < 1.0 ? TA(clamp(c, 0.0, 1.0)).rgb : TB(clamp(c - d, 0.0, 1.0)).rgb; }
  o = vec4(acc / 16.0, 1.0);`;
const blinds = (axis) => `float n = 12.0, c = fract(f.${axis} * n); o = p >= 1.0 || c < p ? TB(f) : vec4(TA(f).rgb * mix(1.0, 0.6, p * (1.0 - smoothstep(0.0, 0.25, c - p))), 1.0);`;

export const MORE_TRANSITIONS = {
  cube: { label: "Cube", group: "3D", body: cube(false) },
  cubeUp: { label: "Cube up", group: "3D", body: cube(true) },
  flipCard: { label: "Flip", group: "3D", body: flip(false) },
  flipOver: { label: "Flip over", group: "3D", body: flip(true) },
  doorway: { label: "Doorway", group: "3D", body: `float a = ease(min(1.0, p * 1.25)) * PI * 0.5, w = aspect * 0.5; vec2 q = (f - 0.5) * vec2(aspect, 1.0);
    vec3 l = card(q, vec3(-w, 0.0, 0.0), vec3(cos(a), 0.0, sin(a)), vec3(0,1,0)), r = card(q, vec3(w, 0.0, 0.0), vec3(cos(a), 0.0, -sin(a)), vec3(0,1,0));
    float lu = l.x - 0.5, ru = r.x + 0.5; vec2 g = (f - 0.5) / mix(0.6, 1.0, ease(p)) + 0.5;
    o = inside(g) ? vec4(TB(g).rgb * mix(0.3, 1.0, p), 1.0) : BLACK;
    if (p < 0.8) { if (f.x <= 0.5 && lu >= 0.0 && lu <= 0.5 && l.y >= 0.0 && l.y <= 1.0) o = vec4(TA(vec2(lu, l.y)).rgb * (1.0 - 0.5 * p), 1.0);
      else if (f.x > 0.5 && ru >= 0.5 && ru <= 1.0 && r.y >= 0.0 && r.y <= 1.0) o = vec4(TA(vec2(ru, r.y)).rgb * (1.0 - 0.5 * p), 1.0); }` },
  pageTurn: { label: "Page turn", group: "3D", body: `float R = 0.1, X = mix(1.0, -R * 1.05, ease(p)), x = f.x; o = TB(f);
    if (x < X) { float b = 2.0 * X - x + R * PI; o = TA(f); if (b <= 1.0) o = vec4(mix(TA(vec2(b, f.y)).rgb, vec3(0.92), 0.75), 1.0); else if (p > 0.0) o.rgb *= mix(1.0, 0.72, smoothstep(0.08, 0.0, b - 1.0) * min(1.0, p * 8.0)); }
    else if (x < X + R) { float t = asin(clamp((x - X) / R, 0.0, 1.0)), back = X + R * (PI - t), front = X + R * t;
      if (back <= 1.0) o = vec4(mix(TA(vec2(back, f.y)).rgb, vec3(0.92), 0.75) * mix(1.0, 0.55, t / (PI * 0.5)), 1.0); else if (front <= 1.0) o = TA(vec2(front, f.y)); }
    else o.rgb *= mix(0.6, 1.0, max(smoothstep(0.0, 0.12, x - X - R), smoothstep(0.9, 1.0, p)));` },
  whipLeft: { label: "Whip left", group: "Camera", body: whip("vec2(1.0, 0.0)") },
  whipRight: { label: "Whip right", group: "Camera", body: whip("vec2(-1.0, 0.0)") },
  whipDown: { label: "Whip down", group: "Camera", body: whip("vec2(0.0, -1.0)") },
  spinBlur: { label: "Spin blur", group: "Camera", body: `float e = ease(p), k = hump(p); vec2 d = (f - 0.5) * vec2(aspect, 1.0) / (1.0 + 0.5 * k); vec3 acc = vec3(0.0);
    for (int i = 0; i < 16; i++) { float a = (e < 0.5 ? e : e - 1.0) * PI + k * 0.5 * (float(i) / 15.0 - 0.5); vec2 c = mat2(cos(a), -sin(a), sin(a), cos(a)) * d / vec2(aspect, 1.0) + 0.5;
      c = mirror(c + 2.0); acc += e < 0.5 ? TA(c).rgb : TB(c).rgb; } o = vec4(acc / 16.0, 1.0);` },
  zoomSpin: { label: "Zoom and spin", group: "Camera", body: `float s = p < 0.5 ? p * 2.0 : (1.0 - p) * 2.0; s *= s; float a = (p < 0.5 ? s : -s) * 0.9; vec2 d = (f - 0.5) * vec2(aspect, 1.0); vec3 acc = vec3(0.0);
    d = mat2(cos(a), -sin(a), sin(a), cos(a)) * d; for (int i = 0; i < 14; i++) { vec2 c = mirror(d / (1.0 + s * (1.8 + 0.7 * float(i) / 13.0)) / vec2(aspect, 1.0) + 2.5); acc += p < 0.5 ? TA(c).rgb : TB(c).rgb; } o = vec4(acc / 14.0, 1.0);` },
  shake: { label: "Shake", group: "Camera", body: `float k = hump(p), t = floor(p * 14.0); vec2 j = (vec2(h21(vec2(t, 1.0)), h21(vec2(t, 5.0))) - 0.5) * 0.16 * k; vec2 c = (f - 0.5) / (1.0 + 0.2 * k) + 0.5; vec3 acc = vec3(0.0);
    for (int i = 0; i < 8; i++) { vec2 g = mirror(c + j * (0.6 + 0.8 * float(i) / 7.0) + 2.0); acc += p < 0.5 ? TA(g).rgb : TB(g).rgb; } o = vec4(acc / 8.0, 1.0);` },
  bouncePush: { label: "Bouncy push", group: "Camera", body: `float x = p, e; if (x < 0.3636) e = 7.5625 * x * x; else if (x < 0.7273) { x -= 0.5455; e = 7.5625 * x * x + 0.75; } else if (x < 0.9091) { x -= 0.8182; e = 7.5625 * x * x + 0.9375; } else { x -= 0.9545; e = 7.5625 * x * x + 0.984375; }
    if (p >= 1.0) e = 1.0; o = f.x < 1.0 - e ? TA(vec2(f.x + e, f.y)) : TB(vec2(f.x - (1.0 - e), f.y));` },
  filmRoll: { label: "Film roll", group: "Camera", body: `float e = ease(p) * 3.0, bl = hump(p) * 0.16; vec3 acc = vec3(0.0); for (int i = 0; i < 12; i++) { float y = clamp(f.y + e + bl * (float(i) / 11.0 - 0.5), 0.0, 3.9999); float n = floor(y); vec2 c = vec2(f.x, y - n);
      acc += (p > 0.0 && p < 1.0 && (c.y < 0.012 || c.y > 0.988)) ? vec3(0.0) : (n == 0.0 || n == 2.0 ? TA(c).rgb : TB(c).rgb); } o = vec4(acc / 12.0, 1.0);` },
  cover: { label: "Cover", group: "Slide", body: `float x = 1.0 - ease(p); if (f.x >= x) o = TB(vec2(f.x - x, f.y)); else o = vec4(TA(f).rgb * (p > 0.0 ? mix(0.45, 1.0, smoothstep(0.0, 0.12, x - f.x)) : 1.0), 1.0);` },
  uncover: { label: "Uncover", group: "Slide", body: `float x = ease(p); if (f.x < 1.0 - x) o = TA(vec2(f.x + x, f.y)); else o = vec4(TB(f).rgb * mix(mix(0.45, 1.0, smoothstep(0.0, 0.12, f.x - 1.0 + x)), 1.0, p), 1.0);` },
  splitOpen: { label: "Split sideways", group: "Slide", body: `float e = ease(p) * 0.5; o = f.x < 0.5 - e ? TA(vec2(f.x + e, f.y)) : f.x > 0.5 + e ? TA(vec2(f.x - e, f.y)) : vec4(TB(f).rgb * mix(0.6, 1.0, p), 1.0);` },
  splitTall: { label: "Split up and down", group: "Slide", body: `float e = ease(p) * 0.5; o = f.y < 0.5 - e ? TA(vec2(f.x, f.y + e)) : f.y > 0.5 + e ? TA(vec2(f.x, f.y - e)) : vec4(TB(f).rgb * mix(0.6, 1.0, p), 1.0);` },
  strips: { label: "Strips", group: "Slide", body: `float c = floor(f.x * 8.0), d = mod(c, 2.0) < 1.0 ? 1.0 : -1.0, e = ease(clamp(p * 1.35 - c / 7.0 * 0.35, 0.0, 1.0)), y = f.y + d * e; o = y >= 0.0 && y <= 1.0 && e < 1.0 ? TA(vec2(f.x, y)) : TB(vec2(f.x, y - d));` },
  squeeze: { label: "Squeeze", group: "Slide", body: `float e = ease(p), k = max(1e-3, abs(1.0 - 2.0 * e)); vec2 c = vec2((f.x - 0.5) / k + 0.5, f.y); o = !inside(c) ? BLACK : e < 0.5 ? TA(c) : TB(c);` },
  blinds: { label: "Blinds", group: "Shapes", body: blinds("x") },
  blindsFlat: { label: "Blinds, flat", group: "Shapes", body: blinds("y") },
  tiles: { label: "Tiles", group: "Shapes", body: `vec2 n = vec2(floor(8.0 * aspect), 8.0), g = f * n, c = fract(g) - 0.5; float t = clamp((p - h21(floor(g)) * 0.6) / 0.4, 0.0, 1.0); o = max(abs(c.x), abs(c.y)) <= ease(t) * 0.5 && t > 0.0 ? TB(f) : TA(f);` },
  checker: { label: "Checkerboard", group: "Shapes", body: `vec2 n = vec2(floor(6.0 * aspect), 6.0), g = f * n; float odd = mod(floor(g.x) + floor(g.y), 2.0), t = clamp(p * 2.0 - odd, 0.0, 1.0); o = t >= 1.0 || fract(g.x) < t ? TB(f) : TA(f);` },
  honeycomb: { label: "Honeycomb", group: "Shapes", body: `vec2 q = f * vec2(aspect, 1.0) * 7.0, r = vec2(1.0, 1.7320508), a = mod(q, r) - r * 0.5, b = mod(q - r * 0.5, r) - r * 0.5, g = dot(a, a) < dot(b, b) ? a : b, id = (q - g) / vec2(aspect, 1.0) / 7.0;
    float t = clamp((p - (id.x + id.y) * 0.3) / 0.35, 0.0, 1.0); g = abs(g); float d = max(dot(g, vec2(0.5, 0.8660254)), g.x); o = p >= 1.0 || (t > 0.0 && d <= t * 0.5) ? TB(f) : TA(f);` },
  dots: { label: "Dots", group: "Shapes", body: `vec2 q = f * vec2(aspect, 1.0) * 14.0; float d = length(fract(q) - 0.5), t = clamp(p * 1.7 - f.x * 0.7, 0.0, 1.0); o = p >= 1.0 || (t > 0.0 && d < t * 0.72) ? TB(f) : TA(f);` },
  star: { label: "Star", group: "Shapes", body: `vec2 d = (f - 0.5) * vec2(aspect, 1.0); float a = atan(d.x, -d.y), s = 2.0 * PI / 5.0, w = abs(mod(a + s * 0.5, s) - s * 0.5) / (s * 0.5), r = length(d) * mix(0.42, 1.0, w) ; o = p >= 1.0 || r < p * p * 1.1 * max(1.0, aspect) ? TB(f) : TA(f);` },
  diamond: { label: "Diamond", group: "Shapes", body: `vec2 d = abs(f - 0.5) * vec2(aspect, 1.0); o = grow(f, (d.x + d.y) / (0.5 * (aspect + 1.0)), 0.02); if (p <= 0.0) o = TA(f);` },
  pinwheel: { label: "Pinwheel", group: "Shapes", body: `vec2 d = (f - 0.5) * vec2(aspect, 1.0); float a = fract((atan(d.y, d.x) / (2.0 * PI) + 0.5) * 8.0); o = p >= 1.0 || a < p ? TB(f) : TA(f);` },
  rgbSplit: { label: "Colour split", group: "Light", body: `float k = hump(p) * 0.09; vec2 d = vec2(k, 0.0); vec3 a = vec3(TA(f + d).r, TA(f).g, TA(f - d).b), b = vec3(TB(f - d).r, TB(f).g, TB(f + d).b); o = vec4(mix(a, b, smoothstep(0.35, 0.65, p)), 1.0);` },
  lightLeak: { label: "Light leak", group: "Light", body: `float k = hump(p), n = fbm(f * vec2(aspect, 1.0) * 1.6 + vec2(p * 2.5, 0.0)), g = smoothstep(0.55, 0.0, abs(f.x + (n - 0.5) * 0.7 - (p * 1.8 - 0.4))); vec3 c = mix(TA(f).rgb, TB(f).rgb, smoothstep(0.35, 0.65, p));
    vec3 l = mix(vec3(1.0, 0.35, 0.18), vec3(1.0, 0.86, 0.55), g) * (g * 1.25 + 0.3 * n) * k; o = vec4(1.0 - (1.0 - c) * (1.0 - min(l, 1.0)), 1.0);` },
  burn: { label: "Burn", group: "Light", body: `float n = fbm(f * vec2(aspect, 1.0) * 4.0) * 0.8 + length(f - 0.5) * 0.25, t = mix(-0.08, 1.1, p), e = n - t; vec3 c = e < 0.0 ? TB(f).rgb : TA(f).rgb; if (p > 0.0 && p < 1.0) { c *= e > 0.0 ? smoothstep(0.0, 0.09, e) : 1.0; c += vec3(1.0, 0.42, 0.08) * smoothstep(0.035, 0.0, abs(e - 0.012)) * 1.3; } o = vec4(min(c, 1.0), 1.0);` },
  lumaFade: { label: "Bright parts first", group: "Light", body: `float l = 1.0 - luma(TA(f).rgb), e = smoothstep(l * 0.7, l * 0.7 + 0.3, p); o = mix(TA(f), TB(f), e);` },
  tvOff: { label: "TV off", group: "Light", body: `float k = p < 0.5 ? 1.0 - p * 2.0 : p * 2.0 - 1.0; k = k * k; float h = max(0.004, k), w = k < 0.02 ? max(0.02, k * 50.0) : 1.0; vec2 c = (f - 0.5) / vec2(w, h) + 0.5; o = inside(c) ? vec4(mix(p < 0.5 ? TA(c).rgb : TB(c).rgb, vec3(1.0), (1.0 - k) * (1.0 - k) * 0.9), 1.0) : BLACK;` },
  ink: { label: "Ink", group: "Liquid", body: `float n = fbm(f * vec2(aspect, 1.0) * 3.0 + 3.0), d = length((f - 0.5) * vec2(aspect, 1.0)) / length(vec2(aspect, 1.0) * 0.5), e = smoothstep(p * 1.75 - 0.2, p * 1.75, d * 0.75 + n * 0.75 + 0.02); o = mix(TB(f), TA(f), p >= 1.0 ? 0.0 : p <= 0.0 ? 1.0 : e);` },
  waterDrop: { label: "Water drop", group: "Liquid", body: `vec2 d = (f - 0.5) * vec2(aspect, 1.0); float r = length(d), R = p * (length(vec2(aspect, 1.0)) * 0.5 + 0.25), w = smoothstep(0.22, 0.0, abs(r - R)) * hump(p); vec2 g = f + normalize(d + 1e-5) * sin((r - R) * 45.0) * 0.035 * w / vec2(aspect, 1.0);
    o = vec4(mix(TB(g).rgb, TA(g).rgb, p >= 1.0 ? 0.0 : p <= 0.0 ? 1.0 : smoothstep(R - 0.12, R, r)) + 0.12 * w * sin((r - R) * 45.0), 1.0);` },
  melt: { label: "Melt", group: "Liquid", body: `float c = floor(f.x * 90.0), n = vnoise(vec2(c * 0.13, 1.0)) * 0.7 + h21(vec2(c, 2.0)) * 0.3, t = max(0.0, p * 1.6 - n * 0.6), y = f.y - t * t * 1.0 - t * 0.05; o = p <= 0.0 || (p < 1.0 && y >= 0.0) ? TA(vec2(f.x, max(y, 0.0))) : TB(f);` },
  morph: { label: "Morph", group: "Liquid", body: `vec2 a = TA(f).rg + TA(f).b * 0.5 - 0.7, b = TB(f).rg + TB(f).b * 0.5 - 0.7, m = mix(a, b, 0.5) * 0.22; o = mix(TA(f + m * p), TB(f - m * (1.0 - p)), ease(p));` },
  glass: { label: "Ribbed glass", group: "Liquid", body: `float k = hump(p), x = fract(f.x * 22.0) - 0.5; vec2 g = mirror(vec2(f.x + x * 0.16 * k, f.y) + 2.0); o = vec4(mix(TA(g).rgb, TB(g).rgb, smoothstep(0.3, 0.7, p + (f.x - 0.5) * 0.3 * k)) * (1.0 + 0.12 * k * x), 1.0);` },
  kaleido: { label: "Kaleidoscope", group: "Liquid", body: `float k = smoothstep(0.0, 0.3, p) * smoothstep(1.0, 0.7, p); vec2 d = (f - 0.5) * vec2(aspect, 1.0); float r = length(d), a = atan(d.y, d.x) + p * 2.0, s = PI / 4.0; a = abs(mod(a, s) - s * 0.5); vec2 g = mirror(vec2(cos(a), sin(a)) * r / vec2(aspect, 1.0) + 2.5); g = mix(f, g, step(0.001, k));
    o = vec4(mix(mix(TA(f), TA(g), k), mix(TB(f), TB(g), k), smoothstep(0.35, 0.65, p)).rgb, 1.0);` },
};
