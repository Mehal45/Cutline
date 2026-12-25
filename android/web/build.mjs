// Copies the editor into the Android app (app/src/main/assets/web) and puts its libraries next to it, so nothing has
// to be downloaded to edit. Run with "npm run build" in this folder.
import { build } from "esbuild";
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, "../..");
const out = path.join(here, "../app/src/main/assets/web");
await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
await cp(path.join(root, "src"), path.join(out, "src"), { recursive: true });
const { version } = JSON.parse(await readFile(path.join(root, "package.json"), "utf8"));
await writeFile(path.join(out, "bridge.js"), (await readFile(path.join(here, "bridge.js"), "utf8")).replace("CUTLINE_VERSION", version));

// One small file per library that re-exports it; React's parts end up in one shared piece (there must be only one React).
const libs = { react: "react", "react-dom-client": "react-dom/client", htm: "htm", "mp4-muxer": "mp4-muxer", mp4box: "mp4box" };
const names = {};
for (const [file, lib] of Object.entries(libs)) {
  const m = await import(lib);
  names[file] = Object.keys(m).filter((k) => k !== "default" && k !== "module.exports" && /^[A-Za-z_$][\w$]*$/.test(k));
}
await build({
  entryPoints: Object.fromEntries(Object.keys(libs).map((f) => [f, `entry:${f}`])),
  outdir: path.join(out, "vendor"), bundle: true, splitting: true, format: "esm", minify: true, target: "chrome110",
  define: { "process.env.NODE_ENV": '"production"' }, legalComments: "eof",
  plugins: [{ name: "entries", setup(b) {
    b.onResolve({ filter: /^entry:/ }, (a) => ({ path: a.path.slice(6), namespace: "entry" }));
    b.onLoad({ filter: /.*/, namespace: "entry" }, (a) => ({
      contents: `import * as all from "${libs[a.path]}";\nexport default all.default ?? all;\n` + names[a.path].map((n) => `export const ${n} = all.${n};`).join("\n"),
      resolveDir: here,
    }));
  } }],
});

let page = await readFile(path.join(root, "index.html"), "utf8");
const swap = (from, to) => { if (!from.test(page)) throw new Error("index.html changed: " + from); page = page.replace(from, to); };
swap(/<script type="importmap">[\s\S]*?<\/script>/, `<script type="importmap">${JSON.stringify({ imports: {
  react: "/vendor/react.js", "react-dom/client": "/vendor/react-dom-client.js", htm: "/vendor/htm.js", "mp4-muxer": "/vendor/mp4-muxer.js", mp4box: "/vendor/mp4box.js",
} })}</script>`);
swap(/<!-- platform -->/, '<script src="/bridge.js"></script>');
await writeFile(path.join(out, "index.html"), page);
console.log("web files ready");
