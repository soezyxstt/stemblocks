/** What a beat asks before it runs, and what of the block it shows beside the scene. */
import { nearest } from "./expr.ts";
import type { CReadout, Words } from "./block.ts";
import { guessLine, replyTo, wayOf, type CGuess } from "./guess.ts";
import type { Stem } from "./stem.ts";
import { pick, sourceOf, type Part } from "./text.ts";
import type { Beat, Issue, StemDoc, Text } from "./types.ts";

export type CAsk = { question: Words; options: { text: Words; reply: Words; right: boolean }[]; /** The reader draws or points, and there are no options */ guess?: CGuess };
/** Names of what stands beside the scene during a beat. */
export type Shown = { params: string[]; plots: string[]; equations: string[]; readouts: string[] };
type Say = (x: Text | undefined, path: string) => Words;

/** The words of a text as they can be compared. A live value counts as its formula. */
const bare = (ps: readonly Part[]) => ` ${ps.map(sourceOf).join("").toLowerCase().replace(/[.,;:!?"“”'’]/g, "").replace(/\s+/g, " ").trim()} `;

export function compileAsk(beat: Beat, path: string, timed: boolean, words: Say, out: Issue[], guess?: CGuess): CAsk | undefined {
  const { ask } = beat;
  if (!ask) return undefined;
  const err = (at: string, message: string, hint?: string) => out.push({ level: "error", path: `${path}.${at}`, message, hint });
  const c: CAsk = {
    question: words(ask.question, `${path}.question`),
    options: (ask.options ?? []).map((o, i) => ({ text: words(o.text, `${path}.options.${i}.text`), reply: words(o.reply, `${path}.options.${i}.reply`), right: !!o.right })),
    guess,
  };
  if (!ask.options) {
    if (Object.values(c.question).some((ps) => !bare(ps).trim())) err("question", "Is empty");
    return c;
  }
  const right = c.options.filter((o) => o.right);
  if (right.length !== 1) err("options", `${right.length || "None"} of the options ${right.length > 1 ? "are" : "is"} right`, 'Give exactly one of them "right": true');
  c.options.forEach((o, i) => {
    for (const k of ["text", "reply"] as const) if (Object.values(o[k]).some((ps) => !bare(ps).trim())) err(`options.${i}.${k}`, "Is empty", k === "reply" ? "Say which idea this choice comes from, and what the scene shows" : "Say what would happen");
  });
  for (const l of Object.keys(c.question)) {
    const q = bare(c.question[l]);
    if (!q.trim()) err("question", "Is empty");
    const of = (o: CAsk["options"][number]) => bare(o.text[l] ?? o.text[""] ?? []);
    const all = c.options.map(of);
    if (new Set(all).size < all.length) err("options", "Two of the options say the same");
    // A question may name all its options. It may not name only the right one
    const told = (o: CAsk["options"][number]) => !!of(o).trim() && q.includes(of(o));
    if (right.length === 1 && told(right[0]) && !c.options.some((o) => !o.right && told(o))) err("question", "Contains the right option and none of the others, so it gives the answer away", "Name all of the options in the question, or none");
  }
  if (!ask.set && beat.explode === undefined && (!timed || beat.play === false)) out.push({ level: "warning", path, message: "Nothing changes after the choice, so the scene shows the answer before it", hint: "Put the parameters as they are before the choice in ask.set. Those in the `set` of the beat come after it" });
  return c;
}

/** What `show` names. Without it: the controls of the parameters that this beat changes. */
export function compileShow(doc: StemDoc, readouts: readonly CReadout[], at: number, path: string, out: Issue[]): Shown {
  const story = doc.story!;
  const { show, set, ask } = story[at];
  const params = Object.entries(doc.params ?? {});
  const free = params.flatMap(([n, p]) => (p.hidden ? [] : [n]));
  if (!show) {
    const was: Record<string, number> = Object.assign(Object.fromEntries(params.map(([n, p]) => [n, p.value])), ...story.slice(0, at).map((b) => b.set), ask?.set);
    return { params: free.filter((n) => set?.[n] !== undefined && set[n] !== was[n]), plots: [], equations: [], readouts: [] };
  }
  // A hidden parameter with a range has a control only in the beats that name it
  const own = { params: params.flatMap(([n, p]) => (p.hidden && !p.options && (p.min === undefined || p.max === undefined) ? [] : [n])), plots: Object.keys(doc.plots ?? {}), equations: Object.keys(doc.equations ?? {}), readouts: readouts.map((r) => r.id) };
  const all = Object.values(own).flat();
  show.forEach((n, i) => {
    if (all.includes(n)) return;
    const near = nearest(n, all);
    out.push({ level: "error", path: `${path}.${i}`, message: doc.params?.[n] ? `The parameter "${n}" is hidden and has no min and max, so there is no control to show` : `There is no plot, equation, readout or parameter "${n}"`, hint: near ? `Did you mean "${near}"?` : `There is ${all.join(", ") || "nothing to show"}` });
  });
  const named = (l: string[]) => l.filter((n) => show.includes(n));
  return { params: named(own.params), plots: named(own.plots), equations: named(own.equations), readouts: named(own.readouts) };
}

/** What the reader is told about their answer, whatever the kind of the question. Nothing before it, or when they skipped. */
export function replyOf(s: Stem): { right: boolean; words: Words } | undefined {
  const i = s.block.say.findIndex((x) => x.beat.id === s.snap.beat);
  const ask = s.block.say[i]?.ask;
  const chosen = ask && s.snap.answers[s.snap.beat!];
  if (chosen === undefined || chosen === "skipped") return undefined;
  if (typeof chosen === "object") return ask!.guess && replyTo(s.block, i, chosen);
  const o = ask!.options[chosen];
  return o && { right: o.right, words: o.reply };
}

/** The question of this beat for an assistant, in one line: what is asked, and what the reader chose. */
export function askLine(s: Stem): string {
  const i = s.block.say.findIndex((x) => x.beat.id === s.snap.beat);
  const ask = s.block.say[i]?.beat.ask;
  if (!ask) return "";
  const text = (t: Text) => pick(t, s.locale);
  const chosen = s.snap.answers[s.snap.beat!];
  if (!ask.options) {
    const state = chosen === undefined ? "The reader has not answered yet. Do not give the answer away" : typeof chosen === "object" ? guessLine(s.block, i, chosen, s.locale) : "The reader skipped it";
    return `Question before this beat: ${text(ask.question)} ${wayOf(s.block, i, s.locale)} ${state}${/[.!?]$/.test(state) ? "" : "."}`;
  }
  const list = ask.options.map((o) => `"${text(o.text)}"${o.right ? " (right)" : ""}`).join(", ");
  const state = chosen === undefined ? "The reader has not chosen yet. Do not give the answer away" : chosen === "skipped" ? "The reader skipped it" : `The reader chose "${text(ask.options[chosen as number].text)}"`;
  return `Question before this beat: ${text(ask.question)} Options: ${list}. ${state}.`;
}
