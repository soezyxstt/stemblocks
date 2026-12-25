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
/** The engine of the home page: the block of the same name, with names for its parts and room to come apart. */
export function heroDoc(doc: StemDoc): StemDoc {
  const { story: _, plots: __, equations: ___, ...rest } = doc;
  const { middleName: ____, ...nodes } = doc.nodes;
  // The page takes it apart by itself, so there is no tab to pull
  const liner = { ...nodes.liner, cut: { ...(nodes.liner.cut as object), drag: false } };
  return { ...rest, time: doc.time && { ...doc.time, autoplay: false }, nodes: { ...nodes, liner, ...NAMES } as Nodes } as StemDoc;
}
