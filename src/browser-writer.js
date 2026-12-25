// The browser's own video encoder behind the same few calls as the fast writer (native-encoder.js): Macs, phones and
// PCs without it. Pictures can be from anywhere in the video: the encoder just sees one after the other.

export class BrowserWriter {
  constructor(vcfg, fps, drawn, onPacket) {
    Object.assign(this, { fps, drawn, name: "browser", at: [], error: null });
    this.enc = new VideoEncoder({
      output: (chunk, meta) => {
        try {
          const data = new Uint8Array(chunk.byteLength);
          chunk.copyTo(data);
          onPacket(data, chunk.type === "key", this.at[Math.round((chunk.timestamp * fps) / 1e6)], meta?.decoderConfig ? meta : undefined);
        } catch (e) { this.error ||= e; }
      },
      error: (e) => { this.error ||= e; },
    });
    this.enc.configure(vcfg);
  }
  async encode(canvas, key, at) {
    const n = this.at.push(at) - 1, { enc, fps } = this;
    this.check();
    const frame = new VideoFrame(canvas, { timestamp: Math.round((n * 1e6) / fps), duration: Math.round(1e6 / fps) });
    enc.encode(frame, { keyFrame: key });
    frame.close();
    this.drawn.look(at, canvas);
    const end = Date.now() + 60000;
    while (enc.encodeQueueSize > 8) {
      await new Promise((r) => { const t = setTimeout(r, 1000), done = () => { clearTimeout(t); r(); }; enc.addEventListener("dequeue", done, { once: true }); });
      this.check();
      if (Date.now() > end) throw new Error("The video encoder stopped (the graphics card didn't answer)");
    }
  }
  check() { if (this.error) throw this.error; if (this.enc.state === "closed") throw new Error("The video encoder stopped"); }
  async flush() { this.check(); await this.enc.flush(); this.check(); }
  close() { if (this.enc.state !== "closed") this.enc.close(); }
}
