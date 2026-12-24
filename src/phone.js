// Phone and tablet layout: the player on top, a timeline that slides under a fixed playhead, one row of tools at the
// bottom that changes with what is selected, and panels that come up from the bottom (beside the player on wide screens).
// Always on in the Android app; in a browser, on small screens. Chosen once when the app opens.
import { getState, setState, subscribe } from "./store.js";

const has = typeof window !== "undefined";
export const PHONE = has && (!!window.cutlineDesktop?.android
  || (Math.min(window.innerWidth, window.innerHeight || 1e9) <= 600 && window.innerWidth <= 960 && matchMedia("(pointer: coarse)").matches) || window.innerWidth <= 600);

/** Wide = a tablet or a phone on its side: panels sit beside the player. `low` = little height. */
export const screenShape = () => {
  const w = window.innerWidth, h = window.innerHeight;
  return { wide: w >= 640 && w > h * 0.95, low: h < 500 };
};
if (PHONE) {
  const root = document.documentElement;
  root.classList.add("phone");
  let tall = 0, lastW = 0;
  const shape = () => {
    if (window.innerWidth !== lastW) { tall = 0; lastW = window.innerWidth; }
    tall = Math.max(tall, window.innerHeight);
    const kbd = window.innerHeight < tall * 0.78; // the on-screen keyboard took the rest
    const s = kbd ? { wide: false, low: false } : screenShape();
    root.classList.toggle("wide", s.wide); root.classList.toggle("low", s.low); root.classList.toggle("kbd", kbd);
    if (getState().phoneShape !== `${s.wide}${s.low}${kbd}`) setState({ phoneShape: `${s.wide}${s.low}${kbd}` });
  };
  shape();
  window.addEventListener("resize", shape);
}

const buzz = () => navigator.vibrate?.(12);
const field = (t) => t.closest?.("input, textarea, select, [contenteditable='true'], video");
const rightClick = (el, x, y) => !el.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 2, view: window }));

// Press and hold = right-click (clips on the timeline have their own: hold, then drag).
if (PHONE) {
  let timer = 0, x = 0, y = 0;
  const stop = () => clearTimeout(timer);
  window.addEventListener("pointerdown", (e) => {
    stop();
    if (e.pointerType !== "touch" || !e.isPrimary || field(e.target) || e.target.closest?.(".tl-scroll .seg")) return;
    x = e.clientX; y = e.clientY;
    timer = setTimeout(() => {
      if (!rightClick(e.target, x, y)) return;
      buzz();
      window.dispatchEvent(new PointerEvent("pointercancel", { pointerType: "touch", clientX: x, clientY: y })); // it isn't a drag or a tap any more
    }, 480);
  }, true);
  window.addEventListener("pointermove", (e) => { if (Math.hypot(e.clientX - x, e.clientY - y) > 8) stop(); }, true);
  for (const n of ["pointerup", "pointercancel"]) window.addEventListener(n, stop, true);
  // Android's own long-press event would open the same menu twice.
  window.addEventListener("contextmenu", (e) => { if (e.isTrusted && !field(e.target)) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);
}

let holding = false;
/** While a clip is held, the timeline must not scroll under it. Set up once on the scroll box. */
export function keepStill(el) {
  const f = (e) => { if (holding && e.cancelable) e.preventDefault(); };
  el.addEventListener("touchmove", f, { passive: false });
  return () => el.removeEventListener("touchmove", f);
}
/** A finger on a clip: swipe = scroll, tap = `tap`, hold and move = `drag` (gets the first event), hold and let go = its menu. */
export function holdDrag(e, { tap, drag }) {
  if (!e.isPrimary) return;
  const el = e.currentTarget, x = e.clientX, y = e.clientY;
  let held = false, moved = false;
  const first = { button: 0, pointerType: "touch", isPrimary: true, clientX: x, clientY: y, currentTarget: el, target: e.target, stopPropagation() {}, preventDefault() {} };
  const timer = setTimeout(() => { held = holding = true; buzz(); el.classList.add("held"); drag(first); }, 330);
  const move = (ev) => { if (Math.hypot(ev.clientX - x, ev.clientY - y) > 8) { moved = true; if (!held) end(); } };
  const second = () => { if (!held) end(); };
  const end = () => {
    clearTimeout(timer); holding = false; el.classList.remove("held");
    window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up);
    window.removeEventListener("pointercancel", end); window.removeEventListener("pointerdown", second, true);
  };
  const up = () => { const h = held; end(); if (h && !moved) rightClick(el, x, y); else if (!h && !moved) tap(); };
  window.addEventListener("pointermove", move); window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", end); window.addEventListener("pointerdown", second, true);
}

/** Opens a panel ("lib", "edit", "project") or closes it (null). */
export const sheet = (name) => setState({ sheet: name });

/** Lets the user pick files, then calls `done(files)`. */
export function pickFiles(accept, done) {
  const input = Object.assign(document.createElement("input"), { type: "file", multiple: true, accept });
  input.style.display = "none";
  document.body.append(input);
  input.addEventListener("change", () => { const f = [...input.files]; input.remove(); if (f.length) done(f); });
  input.addEventListener("cancel", () => input.remove());
  input.click();
}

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
