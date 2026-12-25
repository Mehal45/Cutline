// Android: gives the editor the same bridge the desktop app has (files, projects, exports), on top of the app's local
// file server and the few native calls in MainActivity.java. Loaded before the editor.
(() => {
  const N = window.CutlineNative;
  if (!N) return;
  const token = N.token();
  const at = (what, q) => `/~/${what}?t=${token}&${new URLSearchParams(q)}`;
  const post = async (what, q, body = "") => {
    const r = await fetch(at(what, q), { method: "POST", body });
    if (!r.ok) throw new Error((await r.text()) || "The phone couldn't write that file");
  };
  const text = async (path) => { const r = await fetch(at("file", { p: path })); return r.ok ? r.text() : null; };
  const json = async (path, none) => { try { return JSON.parse(await text(path)) ?? none; } catch { return none; } };
  const checked = (s) => { if (s.startsWith("!")) throw new Error(s.slice(1)); return s; };
  const calls = new Map();
  window.__cutlineAnswer = (id, value) => { calls.get(id)?.(value); calls.delete(id); };
  const base = (p) => p.split("/").pop();
  const names = async (folder) => (await fetch(at("list", { p: folder }))).json();
  const cleanName = (s) => s.replace(/[\\/:*?"<>|\x00-\x1f]/g, "_").trim() || "Untitled";
  const mimeOf = (name) => (/\.png$/i.test(name) ? "image/png" : /\.wav$/i.test(name) ? "audio/x-wav" : "video/mp4");
  let queue = Promise.resolve(); // changes to the recent list happen one after another
  const recents = (change) => (queue = queue.catch(() => {}).then(async () => { await post("put", { p: "/data/recent.json" }, JSON.stringify(change(await json("/data/recent.json", [])))); }));

  const update = async (what) => {
    const id = Math.random().toString(36).slice(2);
    const a = await new Promise((r) => { calls.set(id, r); N.update(id, what); });
    if (a.error) throw new Error(a.error);
    return a.ok;
  };
  let readySpace = Promise.resolve(true), readyWrites = 0;
  let leave = null;
  window.__cutlineLeave = () => leave?.();

  window.cutlineDesktop = {
    android: true,
    pathFor: (file) => (file instanceof File && N.pathFor(file.name, file.size)) || null,
    fileUrl: (path) => at("file", { p: path }),
    exists: async (path) => N.exists(path),
    openPath: async (path) => { const t = await text(path); return t == null ? null : { path, text: t }; },
    async openProject() {
      const id = Math.random().toString(36).slice(2);
      const picked = await new Promise((r) => { calls.set(id, r); N.pickProject(id); });
      if (!picked) return null;
      const t = await text(picked);
      // Projects live in the app's own folder: a picked one is copied there and saved there from then on.
      const have = await names("/projects"), stem = base(picked).replace(/(\.cutline)?(\.json|\.txt)?$/i, "");
      let name = stem + ".cutline";
      for (let n = 2; have.includes(name); n++) name = `${stem} (${n}).cutline`;
      JSON.parse(t); // not a project: say so before anything is copied
      await post("put", { p: "/projects/" + name }, t);
      return { path: "/projects/" + name, text: t };
    },
    async saveProject(data, path, name) {
      if (!path) {
        const typed = prompt("Name of the project", name === "Untitled" ? "" : name);
        if (typed == null) return null;
        path = `/projects/${cleanName(typed)}.cutline`;
        if ((await names("/projects")).includes(base(path)) && !confirm(`Replace the project "${cleanName(typed)}"?`)) return null;
      }
      await post("put", { p: path }, data);
      return path;
    },
    async untitledPath() {
      const have = await names("/projects");
      for (let n = 1; ; n++) if (!have.includes(`Untitled project ${n}.cutline`)) return `/projects/Untitled project ${n}.cutline`;
    },
    autosave: (data) => post("put", { p: "/data/autosave.cutline" }, data),
    recover: () => text("/data/autosave.cutline"),
    clearAutosave: () => post("delete", { p: "/data/autosave.cutline" }),
    loadPrefs: () => json("/data/prefs.json", {}),
    savePrefs: (prefs) => post("put", { p: "/data/prefs.json" }, JSON.stringify(prefs ?? {})),
    setTitle: () => {},
    onBeforeClose: (cb) => { leave = cb; }, // Android may stop the app any time once it's out of sight: save then
    recentList: async () => {
      await queue.catch(() => {});
      const have = new Set((await names("/projects")).filter((n) => /\.cutline$/i.test(n)).map((n) => "/projects/" + n));
      return (await json("/data/recent.json", [])).map((r) => ({ ...r, exists: have.has(r.path) }));
    },
    recentAdd: (entry) => recents((list) => {
      const old = list.find((r) => r.path === entry.path), next = { ...old, ...entry };
      if (!entry.keepOrder) next.openedAt = Date.now();
      delete next.keepOrder;
      return entry.keepOrder && old ? list.map((r) => (r === old ? next : r)) : [next, ...list.filter((r) => r !== old)];
    }),
    recentRemove: async (path) => {
      if (!confirm(`Delete the project "${base(path).replace(/\.cutline$/i, "")}" from this phone? Your videos and exports stay.`)) return;
      await recents((list) => list.filter((r) => r.path !== path));
      await post("delete", { p: path });
    },
    showInFolder: (path) => N.share(path),
    updates: {
      check: () => update("check"),
      download: () => update("download"),
      install: async () => { await leave?.(); return update("install"); }, // saves the project first
      openPage: () => N.openReleases(),
      onProgress: (cb) => { window.__cutlineUpdate = cb; },
      onFailed: (cb) => { window.__cutlineUpdateFailed = cb; },
    },
    async exportBegin(name) {
      const id = checked(N.begin(name, mimeOf(name)));
      N.keepScreenOn(true);
      return { id, path: null };
    },
    exportWrite: (id, data, position) => post("write", { id, at: position }, data),
    async exportEnd(id, abort) { N.keepScreenOn(false); return checked(N.end(id, !!abort)); },
    /** Saves a made picture or sound in the gallery. */
    async saveFile(blob, name) {
      const id = checked(N.begin(name, mimeOf(name)));
      try { await post("write", { id, at: 0 }, blob); } catch (e) { N.end(id, true); throw e; }
      checked(N.end(id, false));
    },
    async proxyOpen(src) {
      const path = `/proxies/${src.split("/")[2]}.mp4`;
      if (N.exists(path)) return { exists: true, path, audio: true };
      const silent = path.replace(".mp4", "-silent.mp4");
      if (N.exists(silent)) return { exists: true, path: silent, audio: false };
      const part = path + ".part";
      return { path, part: { id: checked(N.beginOwn(part)), part } };
    },
    proxyWrite: (slot, position, data) => post("write", { id: slot.id, at: position }, data),
    async proxyDone(slot, final, audio) {
      checked(N.end(slot.id, false));
      const to = audio ? final : final.replace(".mp4", "-silent.mp4");
      await post("move", { p: slot.part, to });
      return to;
    },
    async proxyAbort(slot) { N.end(slot.id, true); await post("delete", { p: slot.part }); },
    // Pieces of exports made in advance (src/ready.js): at most 1.5 GB, and none when the phone is nearly full.
    async readyList() {
      readySpace = post("trim", { most: 1.4 * 2 ** 30 | 0 }).then(() => true, () => false);
      return { stamps: {}, have: await names("/ready"), version: "CUTLINE_VERSION" };
    },
    readyRead: async (name) => { const r = await fetch(at("file", { p: "/ready/" + name })); return r.ok ? new Uint8Array(await r.arrayBuffer()) : null; },
    async readyWrite(name, data) {
      if (!(await readySpace)) return false;
      await post("put", { p: "/ready/" + name }, data);
      if (++readyWrites % 20 === 0) readySpace = post("trim", { most: 1.4 * 2 ** 30 | 0 }).then(() => true, () => false);
      return true;
    },
    async readyClear() { for (const n of await names("/ready")) await post("delete", { p: "/ready/" + n }); },
    async proxyClear() { for (const n of await names("/proxies")) await post("delete", { p: "/proxies/" + n }); },
  };
})();
