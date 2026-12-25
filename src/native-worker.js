import { lumaThumb } from "./luma.js";
// The fast writer's own threads (see native-encoder.js): each copies pictures out of the graphics card and hands them
// to the writer's process, so drawing the next picture never has to wait for that. Two of them take turns.
//   in:  { open: { width, height, fps, bitrate, codec }, port } · { frame, n, key, look } · { end: true }
//   out: { up } · { ready: name } · { taken: true } per picture · { config } · { data, key, n } · { thumb, n } · { done } · { error }

// RGB -> NV12 bytes (BT.709, video range): H rows of brightness, then H/2 rows of colour (the average of 2x2 pixels).
const CODE = (W, H) => `
@group(0) @binding(0) var T: texture_2d<f32>;
@group(0) @binding(1) var<storage, read_write> o: array<u32>;
fn px(x: u32, y: u32) -> vec3f { return textureLoad(T, vec2u(x, y), 0).rgb; }
fn Y(x: u32, y: u32) -> f32 { return dot(px(x, y), vec3f(.182586, .614231, .062007)) + .0627451; }
fn C(x: u32, y: u32) -> vec2f {
  let c = (px(x, y) + px(x + 1, y) + px(x, y + 1) + px(x + 1, y + 1)) * .25;
  return vec2f(dot(c, vec3f(-.100644, -.338572, .439216)), dot(c, vec3f(.439216, -.398942, -.040274))) + .5019608;
}
@compute @workgroup_size(16, 8) fn main(@builtin(global_invocation_id) g: vec3u) {
  let x = g.x * 4;
  if (x >= ${W}u || g.y >= ${H * 1.5}u) { return; }
  let i = g.y * ${W / 4}u + g.x;
  if (g.y < ${H}u) { o[i] = pack4x8unorm(vec4f(Y(x, g.y), Y(x + 1, g.y), Y(x + 2, g.y), Y(x + 3, g.y))); }
  else { let y = (g.y - ${H}u) * 2; o[i] = pack4x8unorm(vec4f(C(x, y), C(x + 2, y))); }
}`;

/** Copies pictures out of the graphics card as NV12, a few at a time so the card never has to be waited for. */
class Copier {
  async open(W, H, depth = 3) {
    const adapter = await navigator.gpu?.requestAdapter({ powerPreference: "high-performance" });
    if (!adapter || adapter.info?.isFallbackAdapter || adapter.isFallbackAdapter) throw new Error("no graphics card for the fast writer");
    const size = W * H * 1.5;
    const dev = this.dev = await adapter.requestDevice({ requiredLimits: { maxTextureDimension2D: Math.max(8192, W, H) } });
    dev.lost.then((l) => fail("the graphics card was lost: " + l.message));
    dev.onuncapturederror = (e) => fail(e.error.message);
    this.size = size; this.W = W; this.H = H;
    this.pipe = dev.createComputePipeline({ layout: "auto", compute: { module: dev.createShaderModule({ code: CODE(W, H) }), entryPoint: "main" } });
    this.tex = dev.createTexture({ size: [W, H], format: "rgba8unorm", usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT });
    this.out = dev.createBuffer({ size, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
    this.bind = dev.createBindGroup({ layout: this.pipe.getBindGroupLayout(0), entries: [{ binding: 0, resource: this.tex.createView() }, { binding: 1, resource: { buffer: this.out } }] });
    this.free = Array.from({ length: depth }, () => dev.createBuffer({ size, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST }));
    this.busy = [];
    this.bytes = new Uint8Array(size);
  }
  put(picture, tag) {
    const { dev, W, H, size } = this, b = this.free.pop();
    dev.queue.copyExternalImageToTexture({ source: picture }, { texture: this.tex }, [W, H]);
    const e = dev.createCommandEncoder(), p = e.beginComputePass();
    p.setPipeline(this.pipe); p.setBindGroup(0, this.bind);
    p.dispatchWorkgroups(Math.ceil(W / 64), Math.ceil((H * 1.5) / 8));
    p.end();
    e.copyBufferToBuffer(this.out, 0, b, 0, size);
    dev.queue.submit([e.finish()]);
    const mapped = b.mapAsync(GPUMapMode.READ);
    mapped.catch(() => {}); // reported by take()
    this.busy.push([b, mapped, tag]);
  }
  /** The oldest copy, once it's finished: [bytes, tag]. The same memory is used every time. */
  async take() {
    const [b, mapped, tag] = this.busy.shift();
    await mapped;
    this.bytes.set(new Uint8Array(b.getMappedRange()));
    b.unmap();
    this.free.push(b);
    return [this.bytes, tag];
  }
}

let copier, port, waiting = 0, wake = null, error = null, turn = Promise.resolve(), passing = Promise.resolve(), freed = null;
const fail = (m) => { if (error) return; error = new Error(m); postMessage({ error: m }); wake?.(); freed?.(); };

/** At most `ms` for p: a graphics card that has stopped is an error, not a wait for ever. */
async function within(p, ms = 60000) {
  let timer;
  try { return await Promise.race([p, new Promise((_, no) => { timer = setTimeout(() => no(new Error("the graphics card didn't answer")), ms); })]); } finally { clearTimeout(timer); }
}

async function open(cfg, p) {
  copier = new Copier();
  await within(copier.open(cfg.width, cfg.height), 15000);
  port = p;
  port.onclose = () => fail("its process closed");
  port.onmessage = ({ data: m }) => {
    if (m.ack) { waiting--; wake?.(); }
    else if (m.error) fail(m.error);
    else postMessage(m, m.data ? [m.data.buffer] : []);
  };
  port.postMessage({ start: cfg });
  postMessage({ up: true });
}

/** The oldest copied picture goes to the writer. */
async function pass() {
  while (waiting > 3) { await within(new Promise((r) => { wake = r; })); if (error) throw error; }
  const [picture, { n, key, look }] = await within(copier.take());
  freed?.();
  if (error) throw error;
  waiting++;
  port.postMessage({ picture, n, key }); // copies the bytes
  postMessage({ taken: true });
  if (look) postMessage({ thumb: lumaThumb(picture, copier.W, copier.H), n });
}

async function step(m) {
  if (m.open) return open(m.open, m.port);
  if (error) { m.frame?.close(); return; }
  if (m.frame) {
    try {
      while (!copier.free.length) { await within(new Promise((r) => { freed = r; })); freed = null; if (error) throw error; }
      copier.put(m.frame, { n: m.n, key: m.key, look: m.look });
    } finally { m.frame.close(); }
    passing = passing.then(pass).catch((e) => fail(String(e?.message || e))); // as soon as the copy is ready
  } else if (m.end) {
    await passing;
    if (error) throw error;
    port.postMessage({ end: true });
  }
}
onmessage = ({ data }) => { turn = turn.then(() => step(data)).catch((e) => fail(String(e?.message || e))); };
