/** Speech to text and back. The app turns speech into text on the computer itself; a browser uses its own recognition. */
import type { Speech } from "../host/host.ts";

const LANGUAGE = "stemblocks-studio:voice";
const CODES = ["id", "en", "ms", "ar", "zh", "nl", "fr", "de", "hi", "ja", "ko", "pt", "es", "tr", "vi"];
export const LANGUAGES = CODES.map((value) => {
  const label = new Intl.DisplayNames([value], { type: "language" }).of(value) ?? value;
  return { value, label: label[0].toLocaleUpperCase(value) + label.slice(1) };
});
export function savedLanguage(): string {
  try {
    const s = localStorage.getItem(LANGUAGE);
    if (s && CODES.includes(s)) return s;
  } catch {
    // Then the language of the computer
  }
  const own = navigator.language.slice(0, 2).toLowerCase();
  return CODES.includes(own) ? own : "en";
}
export function saveLanguage(s: string): void {
  try {
    localStorage.setItem(LANGUAGE, s);
  } catch {
    // It lasts as long as the page
  }
}

/** Finds the end of a sentence in the loudness of a voice. Pure, so it can be tested */
export class Pause {
  private floor = 0.02;
  private last = 0;
  heard = false;
  /** True when somebody has spoken and is quiet since `quiet` milliseconds */
  add(level: number, now: number, quiet = 1600): boolean {
    // The noise of the room: falls at once, rises slowly
    this.floor = level < this.floor ? level : this.floor + (level - this.floor) * 0.002;
    if (level > Math.max(0.015, this.floor * 2.5)) {
      this.heard = true;
      this.last = now;
    }
    return this.heard && now - this.last > quiet;
  }
}

type Recognition = EventTarget & {
  lang: string; continuous: boolean; interimResults: boolean; start(): void; stop(): void; abort(): void;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null; onerror: ((e: { error: string }) => void) | null; onend: (() => void) | null;
};
const own = () => {
  const w = globalThis as unknown as Record<string, (new () => Recognition) | undefined>;
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
};
export const canHear = (speech: Speech | undefined): boolean => (speech ? !!globalThis.navigator?.mediaDevices?.getUserMedia : !!own());

/** One time of listening. `stop` keeps what was said, `cancel` throws it away */
export type Hearing = { stop: () => void; cancel: () => void; text: Promise<string> };
type How = { language: () => string; /** Ends by itself after a pause */ hands: boolean; onLevel: (level: number) => void; /** The microphone is off, and the text is made */ onWriting: () => void };
const words = (e: unknown): Error => {
  const name = (e as Error)?.name ?? String(e);
  return new Error(/NotAllowed|Security|not-allowed|service-not/.test(name) ? "The microphone is not allowed. Allow it in the settings of your computer or browser" : /NotFound|Overconstrained|audio-capture/.test(name) ? "There is no microphone" : /network/.test(name) ? "Speech recognition needs a connection" : "The microphone did not work. Try again");
};
const LONGEST = 120_000;

async function here(speech: Speech, how: How): Promise<Hearing> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }).catch((e) => Promise.reject(words(e)));
  let context: AudioContext | undefined;
  let timer: ReturnType<typeof setInterval> | undefined;
  const off = () => {
    clearInterval(timer);
    stream.getTracks().forEach((t) => t.stop());
    if (context && context.state !== "closed") void context.close();
    context = undefined;
  };
  try {
    context = new AudioContext();
    const analyser = context.createAnalyser();
    analyser.fftSize = 1024;
    context.createMediaStreamSource(stream).connect(analyser);
    const recorder = new MediaRecorder(stream);
    const parts: Blob[] = [];
    recorder.ondataavailable = (e) => void parts.push(e.data);
    const pause = new Pause();
    const samples = new Float32Array(analyser.fftSize);
    const began = performance.now();
    let dropped = false;
    const stop = () => void (recorder.state !== "inactive" && recorder.stop());
    timer = setInterval(() => {
      analyser.getFloatTimeDomainData(samples);
      const level = Math.sqrt(samples.reduce((a, x) => a + x * x, 0) / samples.length);
      how.onLevel(level);
      const now = performance.now();
      if ((pause.add(level, now) && how.hands) || now - began > LONGEST) stop();
    }, 60);
    const text = new Promise<string>((done, no) => {
      recorder.onerror = () => (off(), no(words("")));
      recorder.onstop = async () => {
        off();
        // Silence makes the recognition invent words
        if (dropped || !pause.heard) return done("");
        try {
          how.onWriting();
          const sound = await new OfflineAudioContext(1, 1, 16_000).decodeAudioData(await new Blob(parts, { type: recorder.mimeType }).arrayBuffer());
          done(dropped ? "" : (await speech.text(sound.getChannelData(0).slice(), how.language())).trim());
        } catch (e) {
          console.warn(e);
          no(new Error("The speech could not be turned into text. Try again"));
        }
      };
    });
    recorder.start();
    return { stop, cancel: () => ((dropped = true), stop()), text };
  } catch (e) {
    off();
    throw words(e);
  }
}
function browser(how: How): Hearing {
  const r = new (own()!)();
  r.lang = how.language();
  r.continuous = !how.hands;
  r.interimResults = false;
  let said = "";
  let dropped = false;
  const text = new Promise<string>((done, no) => {
    r.onresult = (e) => void (said = Array.from(e.results, (x) => x[0].transcript.trim()).join(" "));
    r.onerror = (e) => !/no-speech|aborted/.test(e.error) && no(words(e.error));
    r.onend = () => done(dropped ? "" : said.trim());
  });
  r.start();
  return { stop: () => (how.onWriting(), r.stop()), cancel: () => ((dropped = true), r.abort()), text };
}
export const listen = async (speech: Speech | undefined, how: How): Promise<Hearing> => (speech ? here(speech, how) : browser(how));

/** What is read aloud: words, without marks, code and links */
export const spoken = (s: string): string[] =>
  s.replace(/\[([^\]\n]+)\]\([^)\s]+\)/g, "$1").replace(/[`*#]/g, "").split(/(?<=[.!?。])\s+|\n+/).map((x) => x.replace(/^\s*[-•]\s*/, "").trim()).filter(Boolean);
export function speak(s: string, language: string, speed = 1): { done: Promise<void>; stop: () => void } {
  const synth = globalThis.speechSynthesis;
  const all = spoken(s);
  if (!synth || !all.length) return { done: Promise.resolve(), stop: () => {} };
  synth.cancel();
  let finish!: () => void;
  // Whatever ends it, nothing is read on into the open microphone
  const done = new Promise<void>((r) => (finish = () => (r(), synth.cancel())));
  const voice = synth.getVoices().find((v) => v.lang.toLowerCase().startsWith(language));
  // One sentence after the other: some engines stop in the middle of a long text
  all.forEach((x, i) => {
    const u = new SpeechSynthesisUtterance(x);
    u.lang = voice?.lang ?? language;
    u.rate = speed;
    if (voice) u.voice = voice;
    if (i === all.length - 1) u.onend = finish;
    u.onerror = finish;
    synth.speak(u);
  });
  // A computer without any voice says nothing, and never says that it has ended
  const quiet = setTimeout(() => !synth.speaking && !synth.pending && finish(), 3000);
  const longest = setTimeout(finish, 15_000 + (s.length * 120) / speed);
  void done.then(() => (clearTimeout(quiet), clearTimeout(longest)));
  return { done, stop: finish };
}
