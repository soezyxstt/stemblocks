/** What a step of the story brings into the window, and how. Only numbers and names, so that it can be tested without a browser. */

/** The parts of the story that the page can go to. `story` is all of it, with the steps. */
export type Goal = "story" | "ask" | "plots" | "reply" | "say";

/** What a reader needs to see first now, and what to take where that is not there. */
export function goalsOf(now: { asks: boolean; waits: boolean; sketch: boolean }): Goal[] {
  if (now.waits) return ["ask"];
  if (!now.asks) return ["story"];
  // After a drawing the real curve runs over it, so the chart comes first
  return now.sketch ? ["plots"] : ["reply", "say"];
}

export type Room = {
  /** Height of the part, and of the window */
  height: number; window: number;
  /** Bar of the page above the scene */
  bar: number;
  /** Height of the scene where it sticks above the words, or 0 */
  scene: number;
  /** What the page keeps free at the top by itself. The browser adds it to the margin */
  pad: number;
  /** The scene may give up its place */
  alone: boolean;
  /** Goes right below the scene, so that no half of a button stays between them */
  close?: boolean;
};
/** Air above and below, in pixels. The lower one is in the style sheet as well */
export const AIR = 8;

/**
 * `clear`: from the top of the window to the first place that is free. `margin`: what the browser has to be told for that.
 * `free`: the scene gives up its place. `block`: a part that does not fit is shown from its top.
 */
export function roomOf(r: Room): { clear: number; margin: number; free: boolean; block: "start" | "nearest" } {
  const above = (r.scene ? r.bar + r.scene : r.bar) + AIR;
  const free = r.alone && r.scene > 0 && r.height > r.window - above - AIR;
  const clear = Math.max(free ? r.bar + AIR : above, r.pad);
  return { clear, margin: clear - r.pad, free, block: r.height > r.window - clear - AIR || (r.close && !free) ? "start" : "nearest" };
}
/** A scene that is lower than this tells nothing any more, in pixels */
export const LEAST = 130;
/**
 * How high the scene can be above a part that needs the window, or 0 where too little is left. `needs` are heights in
 * the order of what a reader would like: the first that leaves enough counts. `rest` are the rows below the scene.
 */
export function lowOf(r: { needs: readonly number[]; window: number; bar: number; rest: number }): number {
  for (const need of r.needs) {
    const high = Math.floor(r.window - r.bar - r.rest - need - 2 * AIR);
    if (high >= LEAST) return high;
  }
  return 0;
}
/** How far the page goes down for a part whose top is at `top`: what the browser does with the answer above. */
export function shiftOf(top: number, height: number, window: number, room: { clear: number; block: "start" | "nearest" }): number {
  if (room.block === "start" || top < room.clear) return top - room.clear;
  return Math.max(0, top + height + AIR - window);
}
