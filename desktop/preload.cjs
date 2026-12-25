// Bridge between the editor page and the desktop app (file dialogs, local files, autosave).
const { contextBridge, ipcRenderer, webUtils } = require("electron");

const token = ipcRenderer.sendSync("cutline:token");

ipcRenderer.on("cutline:encoder-port", (e, id) => window.postMessage({ cutlineEncoder: id }, location.origin, e.ports));

contextBridge.exposeInMainWorld("cutlineDesktop", {
  /** Absolute path of a File the user picked or dropped ("" for generated files). */
  pathFor: (file) => { try { return webUtils.getPathForFile(file) || null; } catch { return null; } },
  /** A URL the page can load a local media file from (supports seeking). */
  fileUrl: (path) => `cutline-file://media/?t=${token}&p=${encodeURIComponent(path)}`,
  exists: (path) => ipcRenderer.invoke("cutline:exists", path),
  saveProject: (json, path, name) => ipcRenderer.invoke("cutline:save", json, path, name),
  openProject: () => ipcRenderer.invoke("cutline:open"),
  autosave: (json) => ipcRenderer.invoke("cutline:autosave", json),
  recover: () => ipcRenderer.invoke("cutline:recover"),
  clearAutosave: () => ipcRenderer.invoke("cutline:clear-autosave"),
  loadPrefs: () => ipcRenderer.invoke("cutline:prefs-load"),
  savePrefs: (prefs) => ipcRenderer.invoke("cutline:prefs-save", prefs),
  setTitle: (name) => ipcRenderer.send("cutline:title", name),
  /** The project Cutline was started with (Open with / double-click), once. */
  pendingOpen: () => ipcRenderer.invoke("cutline:pending-open"),
  /** Projects opened from Explorer while Cutline is already running. */
  onOpenFile: (cb) => ipcRenderer.on("cutline:open-file", (_e, f) => cb(f)),
  /** Runs `cb` (may be async: it saves the project) before the window closes. */
  onBeforeClose: (cb) => ipcRenderer.on("cutline:before-close", async () => {
    try { await cb(); } catch { /* close anyway */ }
    ipcRenderer.send("cutline:close-ready");
  }),
  untitledPath: () => ipcRenderer.invoke("cutline:untitled-path"),
  pickFolder: (start) => ipcRenderer.invoke("cutline:pick-folder", start),
  exportBegin: (name) => ipcRenderer.invoke("cutline:export-begin", name),
  exportWrite: (id, data, position) => ipcRenderer.invoke("cutline:export-write", id, data, position),
  exportRestart: (id) => ipcRenderer.invoke("cutline:export-restart", id),
  /** The fast video writer (Windows): its `count` message ports arrive as a window message { cutlineEncoder: id }. False = there is none. */
  encoder: (id, count) => ipcRenderer.invoke("cutline:encoder", id, count),
  pickVideo: () => ipcRenderer.invoke("cutline:pick-video"),
  exportEnd: (id, abort) => ipcRenderer.invoke("cutline:export-end", id, abort),
  onSavedFile: (cb) => ipcRenderer.on("cutline:saved-file", (_e, p) => cb(p)),
  /** Recent projects (newest first), with `exists` for each file. */
  recentList: () => ipcRenderer.invoke("cutline:recent-list"),
  recentAdd: (entry) => ipcRenderer.invoke("cutline:recent-add", entry),
  recentRemove: (path) => ipcRenderer.invoke("cutline:recent-remove", path),
  openPath: (path) => ipcRenderer.invoke("cutline:open-path", path),
  showInFolder: (path) => ipcRenderer.invoke("cutline:show-in-folder", path),
  /** Frame index + sound of a big MKV recording (scanned once, then cached): { index, audioPath }. */
  scan: (src) => ipcRenderer.invoke("cutline:scan", src),
  onScanProgress: (cb) => ipcRenderer.on("cutline:scan-progress", (_e, m) => cb(m)),
  proxyOpen: (src) => ipcRenderer.invoke("cutline:proxy-open", src),
  proxyWrite: (part, position, data) => ipcRenderer.invoke("cutline:proxy-write", part, position, data),
  proxyDone: (part, final, audio) => ipcRenderer.invoke("cutline:proxy-done", part, final, audio),
  proxyAbort: (part) => ipcRenderer.invoke("cutline:proxy-abort", part),
  proxyClear: () => ipcRenderer.invoke("cutline:proxy-clear"),
  /** Pieces of the export made in advance (src/ready.js). */
  readyList: (files) => ipcRenderer.invoke("cutline:ready-list", files),
  readyRead: (name) => ipcRenderer.invoke("cutline:ready-read", name),
  readyWrite: (name, data) => ipcRenderer.invoke("cutline:ready-write", name, data),
  readyClear: () => ipcRenderer.invoke("cutline:ready-clear"),
  /** Headless export (Cutline --export …): the job, progress, and the result back to the main process. */
  headless: {
    job: () => ipcRenderer.invoke("cutline:headless-job"),
    progress: (p) => ipcRenderer.send("cutline:headless-progress", p),
    log: (m) => ipcRenderer.send("cutline:headless-log", m),
    say: (m) => ipcRenderer.send("cutline:headless-say", m),
    done: (err) => ipcRenderer.send("cutline:headless-done", err || null),
  },
  /** In-app updates from GitHub Releases (see desktop/updater.cjs). */
  /** HTML clips (HyperFrames compositions): open one, get its picture at a time, close it. */
  html: {
    open: (path, layer, scale, copies) => ipcRenderer.invoke("cutline:html-open", path, layer, scale, copies),
    frame: (id, t) => ipcRenderer.invoke("cutline:html-frame", id, t),
    close: (id) => ipcRenderer.invoke("cutline:html-close", id),
  },
  updates: {
    check: () => ipcRenderer.invoke("updates:check"),
    download: () => ipcRenderer.invoke("updates:download"),
    install: () => ipcRenderer.invoke("updates:install"),
    openPage: () => ipcRenderer.invoke("updates:open-page"),
    onProgress: (cb) => ipcRenderer.on("updates:progress", (_e, p) => cb(p)),
  },
});
