/** What a document can put on a model, shown on two blocks that the page has already. Each one is a real patch. */
export type Extra = { id: string; name: string; what: string; patch: Record<string, unknown>; /** On from the start */ on?: true };
export type Kit = { block: string; name: string; base: Record<string, unknown>; extras: Extra[] };

export const KITS: Kit[] = [
  {
    block: "heat-exchanger",
    name: "Heat exchanger",
    // The machine from the outside, with the few settings that matter here
    base: {
      title: "Heat exchanger", story: null, equations: null, readouts: ["Tho", "Tco", "Q"], plots: { size: null },
      params: { real: { value: 1 }, open: { value: 0, hidden: true }, flow: { value: 1, hidden: true }, z0: { value: 0.4 }, UA: { value: 2400, hidden: true }, seen: { value: 1 },
        mh: { value: 0.3, label: "Hot water" }, mc: { value: 0.34, label: "Cold water" }, Thi: { value: 90 }, Tci: { value: 15 } },
      view: { mode: "3d", modes: null, aspect: 1.45, center: [0.5, 0.75, 0], width: 14 },
      ui: { title: "none", story: "none", views: "none", keys: "none", controls: "none", legend: "none", readouts: "none", plots: "none" },
    },
    extras: [
      { id: "cut", name: "Cutaway", what: "Shows the tubes inside the shell.", on: true, patch: { params: { open: { value: 1 } } } },
      { id: "legend", name: "Legend", what: "Shows both water temperatures at the outlets.", on: true, patch: { ui: { legend: { at: "bottom-left" } }, nodes: { hot: { legend: { value: "Tho", label: "Hot water out", tone: "hot" } }, cold: { legend: { value: "Tco", label: "Cold water out", tone: "cold" } } } } },
      { id: "controls", name: "Control panel", what: "Adjust the flow of hot and cold water.", on: true, patch: { ui: { controls: { at: "top-right", width: 230 } } } },
      { id: "probe", name: "Thermometer", what: "Drag the thermometer along the shell to measure the hot water temperature.", patch: { nodes: { meter: { type: "probe", look: "thermometer", label: "Hot water", value: "Th(px/len + 0.5)", unit: "degC", at: ["X(z0)", 1.2, 0], slide: "z0", range: [0, 100], tone: "hot" } } } },
      { id: "chart", name: "Chart", what: "Plots both water temperatures along the pipe.", patch: { ui: { plots: { place: "below", height: 170 } } } },
      { id: "values", name: "Values", what: "Shows both outlet temperatures and the rate of heat transfer.", patch: { ui: { readouts: { at: "bottom-right", width: 240 } } } },
      { id: "style", name: "Copper shell", what: "Changes the shell and end caps to copper.", patch: { nodes: { shell: { material: "copper" }, caps: { material: "copper" } } } },
    ],
  },
  {
    block: "coupled-carts",
    name: "Two carts",
    base: {
      title: "Two carts", story: null, equations: null, plots: { parts: null },
      params: { start: { hidden: true }, c: { hidden: true }, A: { hidden: true } },
      nodes: { paper: null, seconds: null, arm1: null, arm2: null, pen1: null, pen2: null, trace1: null, trace2: null, springC: { label: null } },
      view: { aspect: 1.45, modes: null, center: [0.03, 0.12, 0], width: 1.3 },
      ui: { title: "none", story: "none", views: "none", keys: "none", controls: "none", legend: "none", readouts: "none", plots: "none" },
    },
    extras: [
      { id: "forces", name: "Force arrows", what: "A longer arrow means a larger force on the cart.", on: true, patch: { nodes: { pull1: { type: "arrow", at: ["-0.15 + x1", 0.13, 0], vec: ["m*a1", 0], len: 0.009, tone: "force", label: "Force on 1" }, pull2: { type: "arrow", at: ["0.15 + x2", 0.13, 0], vec: ["m*a2", 0], len: 0.009, tone: "force", label: "Force on 2" } } } },
      { id: "ghosts", name: "Ghosts", what: "Shows earlier positions of the left cart at equal time intervals.", on: true, patch: { nodes: { strobe: { type: "ghosts", of: "left", step: 0.08, from: "max(0, t - 0.33)" } } } },
      { id: "com", name: "Centre of mass", what: "Marks the midpoint between the two equal masses.", patch: { nodes: { com: { type: "mark", kind: "com", of: [{ at: "left", mass: "m" }, { at: "right", mass: "m" }], tone: "accent" } } } },
      { id: "axis", name: "Coordinate axes", what: "Adds horizontal and vertical axes beside the carts.", patch: { nodes: { ruler: { type: "axes", system: "cartesian", x: [-0.45, 0.45], y: [0, 0.2], grid: false, at: [0, 0, 0.12] } } } },
      { id: "energy", name: "Energy chart", what: "Plots the energy of each cart and the middle spring over time.", patch: { ui: { plots: { place: "below", height: 170 } } } },
      { id: "controls", name: "Control panel", what: "Adjust the mass of each cart and the stiffness of the springs.", patch: { ui: { controls: { at: "top-right", width: 230 } } } },
      { id: "legend", name: "Legend", what: "Shows the force on each cart when the force arrows are on.", patch: { ui: { legend: { at: "bottom-left" } } } },
    ],
  },
];
