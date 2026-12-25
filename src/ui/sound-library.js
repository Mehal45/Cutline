// Music and sound effects that come with Cutline: press the picture to listen, the plus to put it at the playhead.
import React, { useEffect, useState } from "react";
import { getState, edit, uid, freeTrack } from "../store.js";
import { importFiles, toast } from "../actions.js";
import { MUSIC, SOUNDS } from "../library/list.js";
import { html, Icon } from "./kit.js";

const player = new Audio();
const clock = (s) => (s < 10 ? `${s.toFixed(1)} s` : `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`);
const urlOf = (kind, file) => `/src/library/${kind}/${file}.mp3`;

async function add(kind, file, label) {
  const name = `${label}.mp3`;
  // Already in this project: use it again instead of bringing in a second copy.
  const have = Object.values(getState().project.media).find((m) => m.kind === "audio" && m.name === name);
  if (have) {
    edit((p) => { const start = getState().time; p.audio.push({ id: uid(), mediaId: have.id, track: freeTrack(p.audio, start, have.duration), start, in: 0, dur: have.duration }); });
  } else {
    const r = await fetch(urlOf(kind, file));
    if (!r.ok) return toast(`Couldn't open ${label}`);
    await importFiles([new File([await r.arrayBuffer()], name, { type: "audio/mpeg" })], { addToTimeline: true });
  }
  toast(`${label} added at the playhead`);
}

export function SoundLibrary({ kind }) {
  const [on, setOn] = useState(null);
  const [find, setFind] = useState("");
  useEffect(() => {
    const end = () => setOn(null);
    player.addEventListener("ended", end);
    return () => { player.removeEventListener("ended", end); player.pause(); };
  }, []);
  const listen = (file) => {
    if (on === file) { player.pause(); return setOn(null); }
    player.src = urlOf(kind, file);
    player.play().catch(() => setOn(null));
    setOn(file);
  };
  const want = find.trim().toLowerCase();
  const groups = Object.entries(kind === "music" ? MUSIC : SOUNDS)
    .map(([g, list]) => [g, list.filter(([, label]) => !want || `${g} ${label}`.toLowerCase().includes(want))]).filter(([, list]) => list.length);
  return html`<div>
    <input type="search" placeholder=${kind === "music" ? "Search music" : "Search sound effects"} value=${find} onChange=${(e) => setFind(e.target.value)} style=${{ width: "100%" }} />
    ${groups.map(([g, list]) => html`<div key=${g}>
      <div class="mo-head">${g}</div>
      ${list.map(([file, label, secs]) => html`<div key=${file} class=${`snd-row ${on === file ? "on" : ""}`}>
        <button class="snd-play" title=${on === file ? "Stop" : "Listen"} onClick=${() => listen(file)}><${Icon} n=${on === file ? "pause" : "play"} /></button>
        <span class="snd-name" title=${label} onClick=${() => listen(file)}>${label}<small class="muted">${clock(secs)}</small></span>
        <button class="snd-add" title="Add at the playhead" onClick=${() => add(kind, file, label)}><${Icon} n="plus" /></button>
      </div>`)}
    </div>`)}
    ${!groups.length && html`<p class="muted">Nothing called "${find}".</p>`}
    <p class="muted">Made for Cutline: free to use in any video, also on YouTube.</p>
  </div>`;
}
