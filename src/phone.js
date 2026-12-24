// Phone layout: the player on top, the timeline under it, and the library and settings panels as sheets that
// slide over the timeline. Chosen once when the app opens (small touch screens, or a narrow browser window).
import { getState, setState, subscribe } from "./store.js";

export const PHONE = typeof window !== "undefined" && Math.min(window.innerWidth, window.innerHeight || 1e9) <= 600 && window.innerWidth <= 760;
if (PHONE) document.documentElement.classList.add("phone");

// Press and hold = right-click.
if (PHONE) {
  let timer = 0, x = 0, y = 0;
  const stop = () => clearTimeout(timer);
  const field = (t) => t.closest?.("input, textarea, select, [contenteditable='true'], video");
  window.addEventListener("pointerdown", (e) => {
    stop();
    if (e.pointerType !== "touch" || !e.isPrimary || field(e.target)) return;
    x = e.clientX; y = e.clientY;
    timer = setTimeout(() => {
      const ev = new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 2, view: window });
      const used = !e.target.dispatchEvent(ev);
      if (!used) return;
      navigator.vibrate?.(12);
      window.dispatchEvent(new PointerEvent("pointercancel", { pointerType: "touch", clientX: x, clientY: y })); // it isn't a drag or a tap any more
    }, 480);
  }, true);
  window.addEventListener("pointermove", (e) => { if (Math.hypot(e.clientX - x, e.clientY - y) > 8) stop(); }, true);
  for (const n of ["pointerup", "pointercancel"]) window.addEventListener(n, stop, true);
  // Android's own long-press event would open the same menu twice.
  window.addEventListener("contextmenu", (e) => { if (e.isTrusted && !field(e.target)) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);
}

/** Opens a sheet ("lib", "edit") or closes it (null). */
export const sheet = (name) => setState({ sheet: name });

const count = (p) => p.main.length + p.texts.length + (p.overlays?.length || 0) + (p.audio?.length || 0) + (p.effects?.length || 0);
/** The library closes by itself once something was added, so you see it on the timeline. */
export function watchSheets() {
  let last = count(getState().project), project = getState().project;
  return subscribe(() => {
    const s = getState();
    if (s.project !== project) {
      const n = count(s.project);
      project = s.project;
      if (n > last && s.sheet === "lib") queueMicrotask(() => setState({ sheet: null }));
      last = n;
    }
    if (s.sheet === "edit" && !s.selection.length) queueMicrotask(() => { if (!getState().selection.length && getState().sheet === "edit") setState({ sheet: null }); });
  });
}

/**
 * Two fingers on `el`: onMove(scale, turn in degrees, middle x) since they touched. `onStart` runs first and can
 * return false to leave the gesture alone.
 */
export function pinch(el, { onStart, onMove }) {
  let from = null;
  const read = (e) => {
    const [a, b] = e.touches, dx = b.clientX - a.clientX, dy = b.clientY - a.clientY;
    return { d: Math.hypot(dx, dy) || 1, r: (Math.atan2(dy, dx) * 180) / Math.PI, x: (a.clientX + b.clientX) / 2 };
  };
  const start = (e) => { from = null; if (e.touches.length === 2 && onStart?.(read(e)) !== false) { from = read(e); e.preventDefault(); } };
  const move = (e) => {
    if (!from || e.touches.length !== 2) return;
    e.preventDefault();
    const n = read(e);
    onMove(n.d / from.d, ((n.r - from.r + 540) % 360) - 180, n.x);
  };
  const end = (e) => { if (e.touches.length < 2) from = null; };
  el.addEventListener("touchstart", start, { passive: false });
  el.addEventListener("touchmove", move, { passive: false });
  el.addEventListener("touchend", end); el.addEventListener("touchcancel", end);
  return () => { el.removeEventListener("touchstart", start); el.removeEventListener("touchmove", move); el.removeEventListener("touchend", end); el.removeEventListener("touchcancel", end); };
}
