/** The order of the elements on the site. A type that is missing here still gets a page, under "More". */
export const GROUPS: { name: string; about: string; types: string[] }[] = [
  { name: "Solid parts", about: "Most machines are made of these. They have a material, and a plane can cut them open.", types: ["box", "cylinder", "sphere", "lathe", "extrude", "sweep", "tube"] },
  { name: "Machine parts", about: "Parts that connect two points and follow them when they move.", types: ["spring", "damper"] },
  { name: "Circuits", about: "Real parts in 3D, and the usual symbols in the flat view.", types: ["wire", "resistor", "capacitor", "inductor", "source", "switch", "lamp", "ground", "flow"] },
  { name: "Statics", about: "Joints, supports, loads and forces on a slope.", types: ["joint", "support", "member", "load", "cable", "pulley", "slopeBlock", "diagram"] },
  { name: "Plants", about: "Machines with ports, and the pipes between them. A loop places them for you.", types: ["pump", "compressor", "turbine", "boiler", "evaporator", "condenser", "valve", "tank", "pipe", "tracer"] },
  { name: "Electronics", about: "Diodes, meters, transistors, amplifiers and transformers. A wire between two ports finds its own way.", types: ["diode", "led", "ammeter", "voltmeter", "transistor", "opamp", "transformer"] },
  { name: "Logic and control", about: "Gates and blocks with named ports. A flow layout places them from left to right, with the feedback below.", types: ["gate", "transfer", "sum", "takeoff", "terminal", "signal"] },
  { name: "Arrows and measures", about: "They show a quantity where it acts.", types: ["arrow", "angle", "dimension", "label"] },
  { name: "Lines, surfaces and fields", about: "For graphs in space, paths and field lines.", types: ["line", "trail", "stream", "surface"] },
  { name: "Graphs and memory", about: "Follow a path or move values between cells.", types: ["vertex", "edge", "token", "array", "grid"] },
  { name: "Maps of fields", about: "A quantity over a region: colours, contour lines, arrows, streamlines, and a probe that reads one place. Flat in 2D, and it can rise in 3D.", types: ["fieldmap", "vectors", "streamlines", "probe"] },
  { name: "Structure", about: "Holds other elements together.", types: ["group"] },
  { name: "Compartments and body", about: "Well-mixed pools, rate arrows, cell membranes, pulsing vessels, a heart and a stirred reactor.", types: ["compartment", "exchange", "membrane", "vessel", "heart", "reactor"] },
  { name: "Earth and sea", about: "Geological strata, wells, waves, hulls, wave orbits and seepage flow.", types: ["stratum", "water", "well", "hull", "orbit", "seepage"] },
  { name: "Matter", about: "Atoms, bonds, molecules, electron shells and crystal lattices.", types: ["atom", "bond", "molecule", "shells", "crystal"] },
  { name: "Marks of motion and forces", about: "Stroboscopic ghosts, diagram marks, vector projections and free-body diagram mode.", types: ["ghosts", "mark", "projection", "fbd"] },
];
