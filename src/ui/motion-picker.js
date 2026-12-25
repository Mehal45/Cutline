// Pickers whose tiles show the movement itself: In / Out / Constant animations and transitions.
// A tile moves while the pointer is on it (on phones: the chosen one moves); the others show one still moment.
import { PHONE } from "../phone.js";
import React, { useState, useRef, useEffect } from "react";
import { html, Slider, secs } from "./kit.js";
import { ANIMATIONS, LOOPS, TRANSITIONS, TRANSITION_GROUPS, drawText, renderTransition } from "../engine.js";
import { lastDur, rememberDur } from "../settings.js";
import { getState } from "../store.js";

const TW = 132, TH = 74;
const NONE = { type: "none", dur: 0.4 };

/** The little scene in an animation tile: a word for texts, a picture card for clips. */
function sample(kind, type, isText) {
  const long = isText && (kind === "loop" ? LOOPS : ANIMATIONS)[type]?.by === "line";
  const style = { font: "'Inter', 'Segoe UI', sans-serif", weight: 800, size: long ? 380 : isText ? 480 : 620, color: "#ffffff", highlight: "#ffd84a", stroke: "#000", strokeWidth: 0, lineHeight: 1.1,
    ...(isText ? {} : { bg: "#4f7cff", bgPad: 1.3, bgRadius: 0.14 }) };
  const dur = kind === "loop" ? 4 : 1.9;
  const anim = { in: NONE, out: NONE };
  if (kind === "loop") anim.loop = { type, speed: 1, amount: 1.4 };
  else anim[kind] = { type, dur: 0.95 };
  return { start: 0, dur, text: isText ? (long ? "Big\nnews" : "Hi you") : "Aa", style, x: 0.5, y: 0.5, scale: 1, oneLine: true, anim };
}
/** The moment a resting tile shows: somewhere in the middle of the movement. */
const restAt = (kind) => (kind === "in" ? 0.3 : kind === "out" ? 1.6 : 0.9);

function useMotion(ref, draw, live, rest) {
  useEffect(() => {
    const c = ref.current.getContext("2d");
    if (!live) { draw(c, rest); return; }
    const t0 = performance.now();
    let raf;
    const tick = () => { draw(c, (performance.now() - t0) / 1000); raf = requestAnimationFrame(tick); };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [live, draw]);
}

function AnimTile({ kind, type, label, isText, on, onPick }) {
  const ref = useRef(), [over, setOver] = useState(false);
  const draw = React.useCallback((c, t) => {
    const item = sample(kind, type, isText);
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, TW, TH);
    if (type === "none") { c.strokeStyle = "#8a8f9c"; c.lineWidth = 3; c.beginPath(); c.arc(TW / 2, TH / 2, 14, 0, 7); c.moveTo(TW / 2 - 10, TH / 2 + 10); c.lineTo(TW / 2 + 10, TH / 2 - 10); c.stroke(); return; }
    drawText(c, item, Math.min(item.dur - 1e-3, t % (item.dur + 0.25)), TW, TH);
  }, [kind, type, isText]);
  useMotion(ref, draw, over || (PHONE && on), restAt(kind));
  return html`<button class=${on ? "mo-tile on" : "mo-tile"} title=${label} onClick=${onPick}
    onPointerEnter=${() => !PHONE && setOver(true)} onPointerLeave=${() => setOver(false)}>
    <canvas ref=${ref} width=${TW} height=${TH}></canvas><span class="ell">${label}</span></button>`;
}

const groupsOf = (list) => {
  const out = new Map();
  for (const [k, v] of list) { const g = v.group || "Basic"; if (!out.has(g)) out.set(g, []); out.get(g).push([k, v]); }
  return [...out];
};

/**
 * anim = { in, out, loop? }; onChange(part, changes) sets one of them. textOnly: also the ones that move letters.
 */
export function AnimPicker({ anim, onChange, textOnly }) {
  const [part, setPart] = useState("in");
  const table = part === "loop" ? LOOPS : ANIMATIONS;
  const now = anim[part] || { type: "none" };
  // New animations start with the length you used last (texts and clips remembered separately).
  const memo = `${textOnly ? "textAnim" : "clipAnim"}.${part}`;
  const list = Object.entries(table).filter(([k, v]) => k !== "none" && (textOnly || !v.textOnly));
  if (textOnly) list.sort((a, b) => (b[1].textOnly ? 1 : 0) - (a[1].textOnly ? 1 : 0)); // for texts, the letter ones first
  const pick = (type) => onChange(part, part === "loop"
    ? { type, ...(now.type === "none" ? { speed: now.speed ?? 1, amount: now.amount ?? 1 } : {}) }
    : { type, ...(now.type === "none" ? { dur: lastDur(memo, table[type]?.by ? 0.9 : now.dur ?? 0.4) } : {}) });
  const set = (k) => anim[k]?.type && anim[k].type !== "none";
  return html`<div class="mo">
    <div class="seg-ctl">${[["in", "In"], ["out", "Out"], ["loop", "Constant"]].map(([k, l]) => html`<button key=${k} class=${part === k ? "on" : ""} onClick=${() => setPart(k)}>${l}${set(k) ? " •" : ""}</button>`)}</div>
    ${now.type !== "none" && (part === "loop"
      ? html`<div class="anim-row">
          <${Slider} label="Speed" value=${now.speed ?? 1} min=${0.2} max=${4} step=${0.05} format=${(v) => v.toFixed(2) + "×"} onChange=${(v) => onChange("loop", { speed: v })} />
          <${Slider} label="Strength" value=${now.amount ?? 1} min=${0.1} max=${3} step=${0.05} format=${(v) => Math.round(v * 100) + "%"} onChange=${(v) => onChange("loop", { amount: v })} />
        </div>`
      : html`<${Slider} label="Duration" value=${now.dur} min=${0.05} max=${textOnly ? 6 : 3} step=${0.05} format=${secs}
          onChange=${(v) => { onChange(part, { dur: v }); rememberDur(memo, v); }} />`)}
    <div class="mo-grid"><${AnimTile} key=${part + "none"} kind=${part} type="none" label="None" on=${now.type === "none"} onPick=${() => onChange(part, { type: "none" })} /></div>
    ${groupsOf(list).map(([g, items]) => html`<div key=${part + g}><div class="mo-head">${g}</div><div class="mo-grid">
      ${items.map(([k, v]) => html`<${AnimTile} key=${part + k} kind=${part} type=${k} label=${v.label} isText=${!!textOnly} on=${now.type === k} onPick=${() => pick(k)} />`)}
    </div></div>`)}
  </div>`;
}

// ---------------- transitions ----------------

let shots = null;
/** Two small pictures to change between. */
function pictures() {
  if (shots) return shots;
  const one = (from, to, letter) => {
    const c = new OffscreenCanvas(TW, TH).getContext("2d"), g = c.createLinearGradient(0, 0, TW, TH);
    g.addColorStop(0, from); g.addColorStop(1, to);
    c.fillStyle = g; c.fillRect(0, 0, TW, TH);
    c.fillStyle = "#ffffff"; c.font = "800 44px 'Segoe UI', sans-serif"; c.textAlign = "center"; c.textBaseline = "middle"; c.fillText(letter, TW / 2, TH / 2 + 2);
    return c.canvas;
  };
  return (shots = [one("#3f5bff", "#7b3fe4", "A"), one("#0fb58a", "#0c6fb0", "B")]);
}
const TR_LEN = 1.1, HOLD = 0.35;
const drawTr = (c, type, t) => {
  const [a, b] = pictures(), p = Math.max(0, Math.min(1, ((t % (TR_LEN + 2 * HOLD)) - HOLD) / TR_LEN));
  c.drawImage(renderTransition(type, a, b, p, TW, TH), 0, 0);
};
// Each transition's program is built the first time it's drawn, so the still tiles are made one by one while nothing plays.
const stills = new Map(), todo = [];
let busy = false;
function work() {
  if (!todo.length) { busy = false; return; }
  busy = true;
  if (!getState().playing) {
    const { type, done } = todo.shift();
    if (!stills.has(type)) { const c = new OffscreenCanvas(TW, TH); drawTr(c.getContext("2d"), type, HOLD + TR_LEN * 0.4); stills.set(type, c); }
    done();
  }
  setTimeout(work, getState().playing ? 400 : 12);
}

function TransitionTile({ type, on, onPick }) {
  const ref = useRef(), [over, setOver] = useState(false), live = over || (PHONE && on);
  useEffect(() => {
    const c = ref.current.getContext("2d");
    if (live) {
      const t0 = performance.now();
      let raf;
      const tick = () => { drawTr(c, type, (performance.now() - t0) / 1000); raf = requestAnimationFrame(tick); };
      tick();
      return () => cancelAnimationFrame(raf);
    }
    const show = () => c.drawImage(stills.get(type), 0, 0);
    if (stills.has(type)) { show(); return; }
    const job = { type, done: show };
    todo.push(job);
    if (!busy) work();
    return () => { const i = todo.indexOf(job); if (i >= 0) todo.splice(i, 1); };
  }, [type, live]);
  return html`<button class=${on ? "mo-tile on" : "mo-tile"} title=${TRANSITIONS[type]} onClick=${onPick}
    onPointerEnter=${() => !PHONE && setOver(true)} onPointerLeave=${() => setOver(false)}>
    <canvas ref=${ref} width=${TW} height=${TH}></canvas><span class="ell">${TRANSITIONS[type]}</span></button>`;
}

export function TransitionPicker({ value, onPick }) {
  return html`<div class="mo">${Object.entries(TRANSITION_GROUPS).map(([g, items]) => html`<div key=${g}><div class="mo-head">${g}</div><div class="mo-grid">
    ${items.map((k) => html`<${TransitionTile} key=${k} type=${k} on=${value === k} onPick=${() => onPick(k)} />`)}
  </div></div>`)}</div>`;
}
