// The phone's own controls: play row, the row of tools at the bottom, and the panel for one tool.
import { useEffect } from "react";
import { useStore, getState, setState, undo, redo, select, findItem } from "../store.js";
import {
  togglePlay, splitAtPlayhead, deleteSelection, duplicateSelection, toggleAllKeyframes, allKeyedHere, mirrorSelection, freezeFrame, detachAudio,
  copySettings, pasteSettings, addMediaToTimeline, importFiles, toast, addAdjustmentLayer, trimToPlayhead,
} from "../actions.js";
import { pickFiles } from "../phone.js";
import { addDefaultText } from "../presets.js";
import { saveElement } from "../elements.js";
import { createCompound, openCompound, breakApart } from "../compound.js";
import { startReplace } from "./replace.js";
import { startCrop } from "./mask.js";
import { mainToLayer } from "./timeline.js";
import { PhonePanel } from "./inspector.js";
import { html, fmt, Icon } from "./kit.js";

const lib = (libTab, sub) => () => setState({ sheet: "lib", libTab, phoneGroup: null, ...(sub ? { libSubs: { ...getState().libSubs, [libTab]: sub } } : {}) });
const tool = (phoneTool) => () => setState({ sheet: "edit", phoneTool });
const group = (phoneGroup) => () => setState({ phoneGroup, sheet: null });

const addLayers = () => pickFiles("video/*,image/*", async (files) => {
  for (const id of await importFiles(files)) {
    const m = getState().project.media[id];
    if (m) addMediaToTimeline(m, "overlay", { time: getState().time, range: { in: 0, dur: m.duration } });
  }
});
const addSounds = () => pickFiles("audio/*,video/*", async (files) => {
  let at = getState().time;
  for (const id of await importFiles(files)) {
    const m = getState().project.media[id];
    if (m) { addMediaToTimeline(m, "audio", { time: at, range: { in: 0, dur: m.duration } }); at += m.duration; }
  }
});
const newText = () => { addDefaultText(); setState({ phoneGroup: null }); tool("words")(); };

const MAIN = [
  ["Edit", "scissors", () => { // the clip under the playhead
    const { project: p, time } = getState();
    let t = 0;
    const hit = p.main.find((s) => (t += s.dur) > time + 1e-3) || p.main.at(-1);
    if (hit) select([{ kind: "main", id: hit.id }]); else toast("Add a video first");
  }],
  ["Audio", "music", group("audio")],
  ["Text", "type", group("text")],
  ["Overlay", "layers", group("overlay")],
  ["Effects", "sparkles", lib("effects")],
  ["Captions", "captions", lib("captions")],
  ["Transitions", "arrow-left-right", lib("transitions")],
  ["Filters", "aperture", lib("filters")],
  ["Adjust", "sliders-horizontal", () => { addAdjustmentLayer(); tool("adjust")(); }],
  ["Canvas", "ratio", () => setState({ sheet: "project" })],
  ["Library", "film", lib("media")],
];
const GROUPS = {
  audio: [["Your sounds", "folder-open", addSounds], ["Music", "music", lib("audio", "music")], ["Sound effects", "volume-2", lib("audio", "sounds")], ["Text to speech", "mic", lib("audio", "tts")], ["My presets", "bookmark", lib("audio", "mine")]],
  text: [["Add text", "type", newText], ["3D text", "box", lib("text", "three")], ["Styles", "palette", lib("text", "presets")],
    ["Captions", "captions", lib("captions")], ["My presets", "bookmark", lib("text", "mine")]],
  overlay: [["Add overlay", "image-plus", addLayers], ["Stickers", "smile", lib("stickers")], ["Shapes", "triangle", lib("shapes", "basic")], ["Arrows", "move-up-right", lib("shapes", "arrows")], ["My elements", "shapes", lib("elements")]],
};

function toolsFor(sel, project) {
  const del = ["Delete", "trash-2", deleteSelection], dup = ["Duplicate", "copy-plus", duplicateSelection], split = ["Split", "scissors", splitAtPlayhead];
  const compound = ["Join as one", "group", createCompound];
  if (sel.length > 1) return [split, del, dup, ["Copy settings", "clipboard-copy", copySettings], ["Paste settings", "clipboard-paste", pasteSettings], compound];
  const { kind, id } = sel[0], x = findItem(project, kind, id), media = x && project.media[x.mediaId];
  if (kind === "transition") return [["Transition", "arrow-left-right", tool("transition")], ["All styles", "layout-grid", lib("transitions")], del];
  if (!x) return [del];
  const keys = x.kf && Object.values(x.kf).some((k) => k?.length) ? [["Keyframes", "spline", tool("keys")]] : [];
  if (kind === "audio") return [split, ["Volume", "volume-2", tool("volume")], ["Speed", "gauge", tool("speed")], del, dup, ...keys];
  if (kind === "effect") return [["Effects", "sparkles", tool("looks")], ["Adjust", "sliders-horizontal", tool("adjust")], ["Strength", "blend", tool("mix")], split, del, dup, ...keys];
  if (kind === "text" && x.shape) return [["Shape", "triangle", tool("shape")], ["Animation", "zap", tool("inout")], ["Size", "scaling", tool("size")], split, del, dup, ["Blend", "blend", tool("blend")], ["Motion", "wind", tool("motion")], ...keys];
  if (kind === "text") return [["Edit words", "pencil", tool("words")], ["Font", "type", tool("font")], ["Style", "palette", tool("look")], ["3D", "box", tool("three")],
    ["Animation", "zap", tool("inout")], split, del, dup, ["Size", "scaling", tool("size")], ["Motion", "wind", tool("motion")], ["Sound", "music", tool("sound")], ...keys, ["Presets", "bookmark", tool("preset")]];
  const video = media?.kind === "video" || media?.kind === "compound", fx = x.fx?.length;
  return [split, ["Speed", "gauge", tool("speed")], ...(video ? [["Volume", "volume-2", tool("volume")]] : []), ["Animation", "zap", tool("inout")], del,
    ["Effects", "sparkles", lib("effects")], ...(fx || x.filter ? [["Edit effects", "wand-sparkles", tool("looks")]] : []),
    ["Filters", "aperture", lib("filters")], ["Adjust", "sliders-horizontal", tool("adjust")],
    ["Crop", "crop", () => { setState({ sheet: null }); startCrop(); }], ["Remove BG", "user-round", tool("cutout")], ["Mask", "circle-dashed", tool("mask")],
    ["Size", "scaling", tool("size")], ["Blend", "blend", tool("blend")], ["3D & shadow", "box", tool("depth")], ["Motion", "wind", tool("motion")], ...keys,
    ["Trim left", "arrow-left-to-line", () => trimToPlayhead("start")], ["Trim right", "arrow-right-to-line", () => trimToPlayhead("end")],
    ["Mirror", "flip-horizontal-2", mirrorSelection], ...(media?.kind === "video" ? [["Freeze", "snowflake", freezeFrame], ["Take out audio", "audio-lines", detachAudio]] : []),
    dup, ["Replace", "replace", () => pickFiles("video/*,image/*", async (files) => { const [m] = await importFiles(files.slice(0, 1)); if (m) startReplace(kind, id, m); })],
    ...(kind === "main" ? [["To overlay", "layers", () => mainToLayer(id)]] : []),
    ["Copy settings", "clipboard-copy", copySettings], ["Paste settings", "clipboard-paste", pasteSettings],
    ...(media?.kind === "compound" ? [["Open", "square-arrow-out-up-right", () => openCompound(x.mediaId)], ["Break apart", "ungroup", () => breakApart(kind, id)]]
      : [["Save it", "bookmark-plus", () => saveElement(kind, id)], compound])];
}

export function PhoneTools() {
  const sel = useStore((s) => s.selection), project = useStore((s) => s.project), g = useStore((s) => s.phoneGroup), panel = useStore((s) => s.sheet);
  const kind = sel[0]?.kind;
  // Tapping the mark between two clips opens the transition straight away.
  useEffect(() => { if (kind === "transition" && sel.length === 1) tool("transition")(); }, [kind, sel[0]?.id]);
  if (panel) return null;
  const list = sel.length ? toolsFor(sel, project) : GROUPS[g] || MAIN;
  const back = sel.length || GROUPS[g];
  return html`<nav class="tools">
    ${!!back && html`<button class="tools-back" title="Back" onClick=${() => (sel.length ? select([]) : setState({ phoneGroup: null }))}><${Icon} n="chevron-left" size=${22} /></button>`}
    <div class="tools-row" key=${sel.length ? kind + sel.length : g || "main"}>
      ${list.map(([label, icon, run]) => html`<button key=${label} onClick=${run}><${Icon} n=${icon} size=${21} /><span>${label}</span></button>`)}
    </div>
  </nav>`;
}

const LIB_TITLES = { media: "Library", elements: "My elements", stickers: "Stickers", shapes: "Shapes", audio: "Audio", text: "Text", effects: "Effects", transitions: "Transitions", captions: "Captions", filters: "Filters", adjust: "Adjust" };
export function PhoneSheet({ Library }) {
  const panel = useStore((s) => s.sheet), t = useStore((s) => s.phoneTool), tab = useStore((s) => s.libTab) || "media";
  const sel = useStore((s) => s.selection), project = useStore((s) => s.project);
  if (!panel) return null;
  const mine = sel.length === 1 ? toolsFor(sel, project) : [];
  const names = { words: "Edit words", looks: "Effects", mix: "Strength", cutout: "Remove background", depth: "3D & shadow", inout: "Animation", keys: "Keyframes", three: "3D text", look: "Style", size: "Size & position", motion: "Motion blur & wiggle", preset: "Presets", transition: "Transition" };
  const title = panel === "lib" ? LIB_TITLES[tab] : panel === "project" ? "Canvas" : names[t] || t?.[0].toUpperCase() + t?.slice(1);
  return html`<section class=${"sheet sheet-" + panel} key=${panel}>
    <div class="sheet-head"><b>${title}</b>
      <button class="ibtn" title="Done" onClick=${() => setState({ sheet: null })}><${Icon} n="check" size=${22} /></button></div>
    ${panel === "lib" ? html`<${Library} />` : html`<div class="panel right"><${PhonePanel} tool=${panel === "project" ? null : t} /></div>`}
  </section>`;
}

export function PhoneTransport({ stage, duration, time }) {
  const playing = useStore((s) => s.playing), canUndo = useStore((s) => s.canUndo), canRedo = useStore((s) => s.canRedo);
  const sel = useStore((s) => s.selection), project = useStore((s) => s.project), now = useStore((s) => (s.playing ? 0 : s.time));
  const one = sel.length === 1 && ["main", "overlay", "text"].includes(sel[0].kind) && findItem(project, sel[0].kind, sel[0].id);
  const keyed = one && !playing && allKeyedHere(project, sel[0].kind, one, now);
  return html`<div class="transport">
    <span class="tc"><b>${time}</b> <span>/ ${fmt(duration)}</span></span>
    <button class="ibtn play" onClick=${togglePlay} title=${playing ? "Pause" : "Play"}><${Icon} n=${playing ? "pause" : "play"} size=${24} /></button>
    <span class="tright">
      ${one && html`<button class=${"ibtn" + (keyed ? " on" : "")} title="Keyframe" onClick=${() => toggleAllKeyframes(sel[0].kind, sel[0].id)}><${Icon} n="diamond" size=${19} /></button>`}
      <button class="ibtn" title="Undo" disabled=${!canUndo} onClick=${undo}><${Icon} n="undo-2" size=${20} /></button>
      <button class="ibtn" title="Redo" disabled=${!canRedo} onClick=${redo}><${Icon} n="redo-2" size=${20} /></button>
      <button class="ibtn" title="Full screen" onClick=${() => (document.fullscreenElement ? document.exitFullscreen() : stage.current.requestFullscreen?.())}><${Icon} n="maximize" size=${19} /></button>
    </span>
  </div>`;
}
