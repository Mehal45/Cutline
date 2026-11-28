// Title fonts: Cutline's own list (system fonts work offline; the rest are Google Fonts, SIL Open Font License,
// loaded on demand) plus every font installed on this computer (Local Font Access API).
import { setState } from "../store.js";

export const FONTS = [
  { name: "Inter", css: "Inter, Arial, sans-serif", web: "Inter:wght@300..900" },
  { name: "Arial / system", css: "Arial, Helvetica, sans-serif" },
  { name: "Georgia", css: "Georgia, serif" },
  { name: "Impact", css: "Impact, sans-serif" },
  { name: "Comic Sans", css: "'Comic Sans MS', cursive" },
  { name: "Courier New", css: "'Courier New', monospace" },
  { name: "Montserrat", css: "'Montserrat', sans-serif", web: "Montserrat:ital,wght@0,300..900;1,300..900" },
  { name: "Poppins", css: "'Poppins', sans-serif", web: "Poppins:ital,wght@0,300;0,400;0,600;0,700;0,900;1,700" },
  { name: "Oswald", css: "'Oswald', sans-serif", web: "Oswald:wght@300..700" },
  { name: "Bebas Neue", css: "'Bebas Neue', sans-serif", web: "Bebas+Neue" },
  { name: "Anton", css: "'Anton', sans-serif", web: "Anton" },
  { name: "Archivo Black", css: "'Archivo Black', sans-serif", web: "Archivo+Black" },
  { name: "Space Grotesk", css: "'Space Grotesk', sans-serif", web: "Space+Grotesk:wght@300..700" },
  { name: "Rubik", css: "'Rubik', sans-serif", web: "Rubik:ital,wght@0,300..900;1,300..900" },
  { name: "Playfair Display", css: "'Playfair Display', serif", web: "Playfair+Display:ital,wght@0,400..900;1,400..900" },
  { name: "DM Serif Display", css: "'DM Serif Display', serif", web: "DM+Serif+Display:ital@0;1" },
  { name: "Abril Fatface", css: "'Abril Fatface', serif", web: "Abril+Fatface" },
  { name: "Roboto Slab", css: "'Roboto Slab', serif", web: "Roboto+Slab:wght@300..900" },
  { name: "Staatliches", css: "'Staatliches', sans-serif", web: "Staatliches" },
  { name: "Righteous", css: "'Righteous', sans-serif", web: "Righteous" },
  { name: "Bangers", css: "'Bangers', cursive", web: "Bangers" },
  { name: "Black Ops One", css: "'Black Ops One', cursive", web: "Black+Ops+One" },
  { name: "Permanent Marker", css: "'Permanent Marker', cursive", web: "Permanent+Marker" },
  { name: "Pacifico", css: "'Pacifico', cursive", web: "Pacifico" },
  { name: "Lobster", css: "'Lobster', cursive", web: "Lobster" },
  { name: "Dancing Script", css: "'Dancing Script', cursive", web: "Dancing+Script:wght@400..700" },
  { name: "Caveat Brush", css: "'Caveat Brush', cursive", web: "Caveat+Brush" },
  { name: "Shadows Into Light", css: "'Shadows Into Light Two', cursive", web: "Shadows+Into+Light+Two" },
  { name: "Pixelify Sans", css: "'Pixelify Sans', sans-serif", web: "Pixelify+Sans:wght@400..700" },
  { name: "Press Start 2P", css: "'Press Start 2P', monospace", web: "Press+Start+2P" },
  { name: "Noto Sans (Hindi & more)", css: "'Noto Sans', 'Noto Sans Devanagari', sans-serif", web: "Noto+Sans:ital,wght@0,300..900;1,300..900&family=Noto+Sans+Devanagari:wght@300..900" },
  { name: "Tiro Devanagari Hindi", css: "'Tiro Devanagari Hindi', serif", web: "Tiro+Devanagari+Hindi" },
];

let linked = null;
/** Adds the Google Fonts stylesheet (once) and resolves when it has loaded. Fonts then download only when used. */
export function linkWebFonts() {
  if (linked) return linked;
  const families = FONTS.filter((f) => f.web).map((f) => "family=" + f.web).join("&");
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = `https://fonts.googleapis.com/css2?${families}&display=swap`;
  linked = new Promise((done) => {
    link.onload = () => done(true);
    link.onerror = () => done(false); // offline: system and installed fonts still work
    setTimeout(() => done(false), 15000);
  });
  document.head.appendChild(link);
  return linked;
}

/**
 * Makes sure a font face is downloaded before canvas text uses it. Waits for the web-font stylesheet first:
 * asking document.fonts before the @font-face rules exist resolves with nothing, and a headless export (which
 * never redraws) then drew every frame in the fallback font.
 */
export async function loadFont(css, weight = 400, italic = false) {
  await linkWebFonts();
  const first = css.split(",")[0].trim();
  const spec = `${italic ? "italic " : ""}${weight} 48px ${first}`;
  try {
    await document.fonts.load(spec, "Aa");
    if (!document.fonts.check(spec, "Aa")) console.warn("Font not available, using a fallback: " + first);
  } catch { /* fallback font */ }
}

/**
 * Font files that travel with a project (desktop app): project.fonts = [{ family, path, weight?, style? }].
 * They're registered under their family name, so texts can use any font file, installed or not, online or off.
 */
const projectFaces = new Map(); // "family|path|weight|style" -> Promise
export function loadFontFiles(project) {
  const desktop = typeof window !== "undefined" ? window.cutlineDesktop : null;
  if (!desktop || !Array.isArray(project.fonts)) return Promise.resolve();
  return Promise.all(project.fonts.map((f) => {
    if (!f?.family || !f?.path) return null;
    const key = [f.family, f.path, f.weight, f.style].join("|");
    if (!projectFaces.has(key)) {
      const face = new FontFace(f.family, `url("${desktop.fileUrl(f.path)}")`, { weight: String(f.weight || "100 900"), style: f.style || "normal" });
      projectFaces.set(key, face.load().then((x) => { document.fonts.add(x); }, (e) => console.warn("Font file couldn't load:", f.path, e?.message || e)));
    }
    return projectFaces.get(key);
  }));
}

/** Loads every font a project's texts use (call before export): its own font files first, then the rest. */
export async function loadProjectFonts(project) {
  await loadFontFiles(project);
  return Promise.all(project.texts.map((t) => loadFont(t.style.font, t.style.weight, t.style.italic)));
}

/** CSS font-family value for an installed font family. */
export const familyCss = (family) => `'${family.replace(/'/g, "\\'")}', sans-serif`;

export const canListSystemFonts = () => typeof window !== "undefined" && "queryLocalFonts" in window;

let systemLoading = null;
/**
 * Lists the font families installed on this computer into state.systemFonts. The desktop app does this at
 * start; in a browser it needs a click (and the browser asks for permission once).
 */
export function loadSystemFonts() {
  if (!canListSystemFonts()) return Promise.resolve([]);
  systemLoading ??= (async () => {
    try {
      const faces = await window.queryLocalFonts();
      const families = [...new Set(faces.map((f) => f.family).filter(Boolean))].sort((a, b) => a.localeCompare(b));
      setState({ systemFonts: families });
      return families;
    } catch (err) {
      console.warn("Couldn't list installed fonts:", err);
      systemLoading = null;
      setState({ systemFonts: null });
      return [];
    }
  })();
  return systemLoading;
}

// ---------------- recently used fonts ----------------

const RECENT_KEY = "cutline.recentFonts";
/** The last 4 fonts picked (CSS values), most recent first; remembered on this computer. */
export function loadRecentFonts() {
  let list = [];
  try { list = JSON.parse(localStorage.getItem(RECENT_KEY) || "[]"); } catch { /* none yet */ }
  setState({ recentFonts: Array.isArray(list) ? list.slice(0, 4) : [] });
}
export function rememberFont(css) {
  let list = [];
  try { list = JSON.parse(localStorage.getItem(RECENT_KEY) || "[]"); } catch { /* none yet */ }
  list = [css, ...list.filter((x) => x !== css)].slice(0, 4);
  try { localStorage.setItem(RECENT_KEY, JSON.stringify(list)); } catch { /* not saved */ }
  setState({ recentFonts: list });
}
/** Display name for a font CSS value. */
export const fontName = (css) => FONTS.find((f) => f.css === css)?.name || css.split(",")[0].replace(/['"]/g, "").trim();
