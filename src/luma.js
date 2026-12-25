// Tiny brightness pictures for the check after an export, straight from a frame's brightness bytes (used by the page
// and by the fast writer's threads, so it imports nothing).
export const THUMB_W = 64, THUMB_H = 36;

/** y = W * H brightness bytes in video range (16-235). Every block's average, 0-255. */
export function lumaThumb(y, W, H) {
  const out = new Uint8Array(THUMB_W * THUMB_H), sx = Math.max(1, Math.floor(W / THUMB_W / 6)), sy = Math.max(1, Math.floor(H / THUMB_H / 6));
  for (let r = 0; r < THUMB_H; r++) for (let c = 0; c < THUMB_W; c++) {
    let sum = 0, n = 0;
    const x1 = Math.floor(((c + 1) * W) / THUMB_W), y1 = Math.floor(((r + 1) * H) / THUMB_H);
    for (let j = Math.floor((r * H) / THUMB_H); j < y1; j += sy) for (let i = Math.floor((c * W) / THUMB_W); i < x1; i += sx) { sum += y[j * W + i]; n++; }
    out[r * THUMB_W + c] = Math.max(0, Math.min(255, ((sum / n - 16) * 255) / 219));
  }
  return out;
}
