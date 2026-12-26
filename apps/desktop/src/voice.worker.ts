/** Whisper, a free model of OpenAI for speech in many languages. Only its files come from the network. The voice stays here. */
import { env, pipeline, type AutomaticSpeechRecognitionPipeline } from "@huggingface/transformers";
import wasm from "onnxruntime-web/ort-wasm-simd-threaded.wasm?url";

const MODEL = "onnx-community/whisper-base";
const REVISION = "27a07b4b52b3a4c5886134bb4320e93e1a4bbc7c";
const DONE = "https://stemblocks.local/voice-ready";
env.allowLocalModels = false;
// The program that runs it is part of the app, never loaded from elsewhere
env.backends.onnx.wasm!.wasmPaths = { wasm: new URL(wasm, self.location.href).href };

let whisper: Promise<AutomaticSpeechRecognitionPipeline> | undefined;
function load(part?: (p: number) => void) {
  const files = new Map<string, [number, number]>();
  whisper ??= pipeline("automatic-speech-recognition", MODEL, {
    revision: REVISION, device: "wasm", dtype: "q8",
    progress_callback: (e) => {
      if (e.status !== "progress") return;
      files.set(e.file, [e.loaded, e.total]);
      const all = [...files.values()];
      const total = Math.max(77e6, all.reduce((a, x) => a + x[1], 0));
      part?.(Math.min(1, all.reduce((a, x) => a + x[0], 0) / total));
    },
  }).then(async (w) => {
    await (await caches.open("stemblocks-voice")).put(DONE + REVISION, new Response("")).catch(() => {});
    return w;
  });
  whisper.catch(() => (whisper = undefined));
  return whisper;
}
type Job = { id: number; do: "ready" | "load" | "text"; sound: Float32Array; language: string };
self.onmessage = async ({ data }: MessageEvent<Job>) => {
  const { id } = data;
  try {
    if (data.do === "ready") return self.postMessage({ id, ready: !!whisper || !!(await caches.match(DONE + REVISION).catch(() => undefined)) });
    const w = await load((part) => self.postMessage({ id, part }));
    if (data.do === "load") return self.postMessage({ id });
    const r = await w(data.sound, { language: data.language, task: "transcribe", chunk_length_s: 30, stride_length_s: 5 });
    self.postMessage({ id, text: Array.isArray(r) ? r.map((x) => x.text).join(" ") : r.text });
  } catch (e) {
    self.postMessage({ id, error: String(e) });
  }
};
