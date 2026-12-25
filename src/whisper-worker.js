// Runs Whisper in a worker so the UI stays responsive.
// In: { audio: Float32Array (16 kHz mono), model, language }  Out: progress / result / error messages.
//
// How a long recording is read: a small voice detector (Silero) finds where somebody speaks, the silences and
// music in between are left out, and the speech is cut into stretches of up to 28 s at its pauses. Whisper reads each
// stretch once. (It used to read overlapping 30 s windows, which doubled words where two windows met, and it made
// words up during silence and music.)
import { pipeline, env, AutoModel, Tensor } from "https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2";
import { speechParts, planChunks, joinChunk, toTimeline, cleanWords, loops } from "./speech-chunks.js";

env.allowLocalModels = false;
const RATE = 16000;
const pipes = new Map();
let vad = null;

const say = (stage, more) => self.postMessage({ type: "progress", stage, ...more });
const gpu = async () => { try { return !!(await navigator.gpu?.requestAdapter()); } catch { return false; } };

/** Whisper on the graphics card when there is one, else on the processor. */
async function load(model) {
  if (pipes.has(model)) return pipes.get(model);
  const files = new Map();
  const progress_callback = (p) => {
    if (p.status !== "progress" || !p.total) return;
    files.set(p.file, [p.loaded, p.total]);
    let a = 0, b = 0;
    for (const [x, y] of files.values()) { a += x; b += y; }
    say("download", { progress: (a / b) * 100 });
  };
  const make = (device) => pipeline("automatic-speech-recognition", model, {
    device, progress_callback,
    dtype: device === "webgpu" ? { encoder_model: /large/.test(model) ? "q4" : "fp32", decoder_model_merged: "q4" } : "q8",
  });
  let asr = null;
  if (await gpu()) {
    try {
      asr = await make("webgpu");
      await asr(new Float32Array(RATE), { max_new_tokens: 4 }); // a card that can't run it says so here
    } catch (e) { console.warn("Captions: the graphics card can't run this model, using the processor", e); asr = null; }
  }
  asr ??= await make("wasm");
  pipes.set(model, asr);
  return asr;
}

/** How likely each 32 ms of the sound is speech (0..1), or null when the detector can't load. */
async function speechOdds(audio) {
  try {
    vad ??= await AutoModel.from_pretrained("onnx-community/silero-vad", { config: { model_type: "custom" }, dtype: "fp32", device: "wasm" });
    const N = 512, n = Math.floor(audio.length / N), out = new Float32Array(n);
    const sr = new Tensor("int64", [BigInt(RATE)], []);
    let state = new Tensor("float32", new Float32Array(256), [2, 1, 128]);
    for (let i = 0; i < n; i++) {
      const r = await vad({ input: new Tensor("float32", audio.slice(i * N, (i + 1) * N), [1, N]), sr, state });
      state = r.stateN;
      out[i] = r.output.data[0];
      if (i % 500 === 0) say("listen", { progress: (i / n) * 100 });
    }
    return out;
  } catch (e) { console.warn("Captions: voice detector unavailable", e); return null; }
}

/** The words of one stretch, times in seconds from its start. */
async function read(asr, audio, opts) {
  try {
    return (await asr(audio, { ...opts, return_timestamps: "word" })).chunks || [];
  } catch (e) {
    // Some model builds lack what word timing needs: sentence times, with the words spread evenly inside.
    console.warn("Captions: no word times", e);
    const out = await asr(audio, { ...opts, return_timestamps: true });
    return (out.chunks || []).flatMap(({ text, timestamp: [s, e] }) => {
      const words = text.trim().split(/\s+/).filter(Boolean);
      const end = e ?? s + words.length * 0.35;
      const step = (end - s) / Math.max(1, words.length);
      return words.map((w, i) => ({ text: " " + w, timestamp: [s + i * step, s + (i + 1) * step] }));
    });
  }
}

self.onmessage = async ({ data }) => {
  const { audio, model, language } = data;
  try {
    const asr = await load(model);
    const odds = await speechOdds(audio);
    const parts = speechParts(odds, audio.length / RATE);
    const plan = planChunks(parts, odds);
    const opts = language && !/\.en(_|$)/.test(model) ? { language, task: "transcribe" } : {};
    const words = [];
    for (let i = 0; i < plan.length; i++) {
      say("transcribe", { progress: (i / plan.length) * 100 });
      const piece = joinChunk(audio, plan[i], RATE);
      let got = await read(asr, piece, opts);
      // Stuck saying the same thing over and over: read it again, not allowed to repeat itself.
      if (loops(got)) got = await read(asr, piece, { ...opts, no_repeat_ngram_size: 3 });
      words.push(...toTimeline(cleanWords(got, piece.length / RATE), plan[i]));
    }
    self.postMessage({ type: "result", chunks: words });
  } catch (err) {
    self.postMessage({ type: "error", message: String(err?.message || err) });
  }
};
