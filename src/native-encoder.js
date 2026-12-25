// Windows: finished pictures go to a small Rust part in its own process (native/encoder) that runs the graphics card's
// own encoder. The browser's encoder takes about 100 pictures a second at 1080p, this way takes more than twice as many.
// The picture itself is drawn exactly as before; only the writing is different. If anything here fails, the export
// starts again with the browser's encoder. This file is the page's side; native-worker.js copies the pictures.

const THREADS = 3;
const IN_FLIGHT = THREADS * 4; // pictures drawn but not yet handed over

export const nativeFits = (codec, width, height) => !!globalThis.window?.cutlineDesktop?.encoder && !!navigator.gpu
  && (codec === "avc" || codec === "hevc") && width % 4 === 0 && height % 2 === 0 && Math.min(width, height) >= 128 && Math.max(width, height) <= 8192;

let about = null;
/** Whether this computer has the fast writer for such a video (without starting it). */
export async function hasNative({ codec, width, height }) {
  if (!nativeFits(codec, width, height)) return false;
  about ||= window.cutlineDesktop.encoder("about").catch(() => null);
  const a = await about;
  return !!a && !/plain/.test(a.version);
}

/** Message ports to a new writer process, or null. */
async function writerPorts() {
  const id = crypto.randomUUID();
  let got;
  const ports = new Promise((r) => { got = (e) => { if (e.source === window && e.data?.cutlineEncoder === id) r(e.ports); }; window.addEventListener("message", got); });
  try { return (await window.cutlineDesktop.encoder(id, THREADS)) ? await Promise.race([ports, new Promise((r) => setTimeout(r, 5000, null))]) : null; } finally { window.removeEventListener("message", got); }
}

/**
 * Opens the fast writer, or null when this computer can't use it.
 * drawn (export-check.js) gets a tiny copy of the pictures it wants.
 * onPacket(data: Uint8Array, key: boolean, frame: number, meta?) gets every packet, in order.
 */
export async function openNative({ codec, width, height, fps, bitrate }, drawn, onPacket) {
  if (!nativeFits(codec, width, height)) return null;
  const ports = await writerPorts().catch(() => null);
  if (!ports) return null;
  const enc = new NativeEncoder({ codec, width, height, fps, bitrate }, drawn, onPacket);
  try { await enc.open(ports); return enc; } catch (e) { enc.close(); console.warn("The fast video writer isn't available:", e.message); return null; }
}

class NativeEncoder {
  constructor(cfg, drawn, onPacket) { this.cfg = cfg; this.drawn = drawn; this.looks = 0; this.onPacket = onPacket; this.error = null; this.ahead = 0; this.sent = 0; this.wake = null; this.finished = false; this.workers = []; this.at = []; }
  open(ports) {
    const { width, height, codec } = this.cfg;
    return new Promise((resolve, reject) => {
      let up = 0;
      const timer = setTimeout(() => fail("no answer"), 20000);
      const fail = (m) => { clearTimeout(timer); this.error ||= new Error("The fast video encoder stopped: " + m); reject(this.error); this.wake?.(); };
      const news = ({ data: m }) => {
        if (m.taken) this.ahead--;
        else if (m.thumb) { this.looks--; this.drawn.add(this.at[m.n], m.thumb); }
        else if (m.up || m.ready) {
          if (m.up) up++; else this.name = m.ready;
          if (up === ports.length && this.name) { clearTimeout(timer); resolve(); }
        } else if (m.done) this.finished = true;
        else if (m.error) return this.finished ? undefined : fail(m.error);
        else if (m.config) {
          this.meta = { decoderConfig: { codec, codedWidth: width, codedHeight: height, description: m.config,
            colorSpace: { primaries: "bt709", transfer: "iec61966-2-1", matrix: "bt709", fullRange: false } } };
        } else {
          try { this.onPacket(m.data, m.key, this.at[m.n], this.meta); this.meta = undefined; } catch (e) { this.error ||= e; }
        }
        this.wake?.();
      };
      for (const port of ports) {
        const w = new Worker(new URL("./native-worker.js", import.meta.url), { type: "module" });
        w.onerror = (e) => fail(e.message || "its thread didn't start");
        w.onmessage = news;
        w.postMessage({ open: { ...this.cfg, bitrate: Math.round(this.cfg.bitrate) }, port }, [port]);
        this.workers.push(w);
      }
    });
  }
  async news() {
    if (this.error) throw this.error;
    let timer;
    const ok = await Promise.race([new Promise((r) => { this.wake = () => r(true); }), new Promise((r) => { timer = setTimeout(r, 70000, false); })]);
    clearTimeout(timer);
    this.wake = null;
    if (this.error) throw this.error;
    if (!ok) throw new Error("The fast video encoder stopped answering");
  }
  /** at = the picture's place in the video (its number so far when left out). */
  async encode(canvas, key, at = this.sent) {
    while (this.ahead >= IN_FLIGHT) await this.news();
    if (this.error) throw this.error;
    const frame = new VideoFrame(canvas, { timestamp: 0, alpha: "discard" }), n = this.sent++, look = this.drawn.wants(at);
    this.at[n] = at;
    if (look) this.looks++;
    this.ahead++;
    this.workers[n % this.workers.length].postMessage({ frame, n, key, look }, [frame]);
  }
  async flush() {
    for (const w of this.workers) w.postMessage({ end: true });
    while (!this.finished || this.looks) await this.news();
    if (this.error) throw this.error;
  }
  close() { this.finished = true; for (const w of this.workers) w.terminate(); }
}
