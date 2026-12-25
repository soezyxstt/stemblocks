import type { StemDoc } from "@stemblocks/core";

type Nodes = StemDoc["nodes"];
const name = (text: string, at: (string | number)[], more: object = {}) => ({ type: "label", text, at, side: "left", tone: "ink", ...more });
/** Names of the parts. The page hides them while the engine is whole (home.css). */
const NAMES = {
  nHead: name("Head", [-0.078, "crown + 0.028", 0], { explode: [0, 0.27, 0] }),
  nLiner: name("Cylinder", [-0.066, "l + 0.05", 0], { explode: [0, 0.21, 0] }),
  nPiston: name("Piston", [-0.055, 0, 0], { in: "piston" }),
  nRod: name("Connecting rod", [-0.045, "(cy + x)/2", 0], { explode: [0, 0.05, 0] }),
  nShaft: name("Crankshaft", [-0.075, -0.03, 0]),
};
/** Speed and acceleration of the piston. The block itself shows a loose coin instead. */
const ARROWS = {
  vel: { type: "arrow", at: [0, "x + 0.034", 0.012], vec: [0, "v"], len: "0.055/(w*r)", r: 0.0032, tone: "velocity", label: "$v$", about: "Velocity of the piston." },
  force: { type: "arrow", at: [-0.068, "x + 0.01", 0], vec: [0, "acc"], len: "0.055/(w^2*r)", r: 0.0032, tone: "acceleration", label: "$a$", about: "Acceleration of the piston. It points away from the end where the piston turns around." },
};
/** The engine of the home page: the block of the same name, with names for its parts and room to come apart. */
export function heroDoc(doc: StemDoc): StemDoc {
  // Without the coin there is no motion to solve: every place follows from the angle of the crank
  const { story: _, plots: __, equations: ___, states: _s, events: _e, checks: _c, readouts: _r, ...rest } = doc;
  const { middleName: ____, coin: _n, ...nodes } = doc.nodes;
  const { gap: _g, ...vars } = doc.vars!;
  const params = { ...doc.params, rpm: { ...doc.params!.rpm, value: 3000, max: 6000 }, coin: { ...doc.params!.coin, value: 0 }, lid: { ...doc.params!.lid, value: 1 } };
  // The page takes it apart by itself, so there is no tab to pull
  const liner = { ...nodes.liner, cut: { ...(nodes.liner.cut as object), drag: false } };
  return { ...rest, params, vars, time: doc.time && { ...doc.time, autoplay: false }, nodes: { ...nodes, liner, ...ARROWS, ...NAMES } as Nodes } as StemDoc;
}
