/**
 * The skill in two halves. The first goes along with every request, so it holds only what every block needs.
 * The rest are guides for one field each, which the assistant gets when it asks for a part of that field.
 */
import { NODES, VOCABS } from "../model/core.ts";

export type Guide = { /** What the assistant asks for */ topic: string; title: string; text: string; /** Node types that this guide is about */ types: string[] };
export type Skill = { core: string; guides: Guide[] };

export const topicOf = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
/** Chapters of the skill that are guides as a whole, and the ones for tools that the Studio does not have */
const APART = new Set(["The story"]);
const ELSEWHERE = new Set(["Properties, constants and units"]);
/** Every scene has places, so this section stays with the first half */
const ALWAYS = new Set(["Places you do not type"]);
/** Types that two guides speak about: these belong to the field where they are used most */
const HOME: Record<string, readonly string[]> = {
  "electronics-logic-and-control": ["resistor", "capacitor", "inductor", "source", "switch", "lamp", "ground"],
  "plants-and-cycles": ["pump", "compressor", "turbine", "boiler", "evaporator", "condenser", "valve", "tank", "pipe", "tracer"],
  "earth-sea-and-reservoirs": ["water"],
};
/** Sections of a document whose guide has another name */
const SECTIONS: Record<string, string> = { plots: "charts", parts: "parts-and-styles-of-your-own", styles: "parts-and-styles-of-your-own", ensemble: "many-runs-at-once", story: "the-story", ask: "ask-before-you-show", sketch: "let-the-reader-draw-or-point", place: "let-the-reader-draw-or-point" };

export function readSkill(skill: string): Skill {
  const core: string[] = [];
  const guides: Guide[] = [];
  let chapter = "";
  for (const part of skill.replace(/\r\n/g, "\n").replace(/^---\n[\s\S]*?\n---\n+/, "").trim().split(/\n(?=###? )/)) {
    const [, level, title] = /^(#+) (.+)/.exec(part) ?? ["", "#", ""];
    if (level !== "###") chapter = title;
    if (ELSEWHERE.has(chapter)) continue;
    if ((level === "###" && !ALWAYS.has(title)) || APART.has(title)) guides.push({ topic: topicOf(title), title, text: part.trim(), types: [] });
    else core.push(part.trim());
  }
  const score = ({ text }: Guide, type: string) => text.split(`\`${type}\``).length - 1 + (text.split(`"type": "${type}"`).length - 1) + (new RegExp(`^(- |\\| )\`${type}\``, "m").test(text) ? 10 : 0);
  const best = (of: (g: Guide) => number) => guides.reduce<[Guide | null, number]>((b, g) => (of(g) > b[1] ? [g, of(g)] : b), [null, 0]);
  for (const { types } of VOCABS) {
    const all = Object.keys(types);
    // Where a line starts with the name of a type, that guide explains it. The others go with the rest of their field
    const [home] = best((g) => all.reduce((n, t) => n + score(g, t), 0));
    for (const t of all) {
      const fixed = guides.find((g) => HOME[g.topic]?.includes(t));
      const [own, n] = fixed ? [fixed, 10] : best((g) => score(g, t));
      (n >= 10 ? own : home)?.types.push(t);
    }
  }
  return { core: core.join("\n\n"), guides };
}
/** The guide that a topic asks for by name, or the one that belongs to a node type or a section. */
export const guideFor = (guides: readonly Guide[], topic: string): Guide | undefined => {
  const t = topicOf(topic);
  return guides.find((g) => g.topic === t) ?? guides.find((g) => g.types.includes(topic)) ?? guides.find((g) => g.topic === SECTIONS[topic]);
};
/** All that can be looked up, in a few lines: it saves the assistant a first question. */
export function contents(guides: readonly Guide[]): string {
  const known = new Set(guides.flatMap((g) => g.types));
  return [
    `Node types for every scene: ${Object.keys(NODES).filter((t) => !known.has(t)).join(", ")}`,
    ...guides.map((g) => `${g.topic}${g.types.length ? `: ${g.types.join(", ")}` : ""}`),
  ].map((l) => `- ${l}`).join("\n");
}
