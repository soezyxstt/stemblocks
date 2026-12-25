/** The order of the elements on the site. A type that is missing here still gets a page, under "More". */
export const GROUPS: { name: string; about: string; types: string[] }[] = [
  { name: "Solid parts", about: "Most machines are made of these. They have a material, and a plane can cut them open.", types: ["box", "cylinder", "sphere", "lathe", "extrude", "sweep", "tube"] },
  { name: "Machine parts", about: "Parts that connect two points and follow them when they move.", types: ["spring", "damper"] },
  { name: "Circuits", about: "Real parts in 3D, and the usual symbols in the flat view.", types: ["wire", "resistor", "capacitor", "inductor", "source", "switch", "lamp", "ground", "flow"] },
  { name: "Plants", about: "Machines with ports, and the pipes between them. A loop places them for you.", types: ["pump", "compressor", "turbine", "boiler", "evaporator", "condenser", "valve", "tank", "pipe", "tracer"] },
  { name: "Arrows and measures", about: "They show a quantity where it acts.", types: ["arrow", "angle", "dimension", "label"] },
  { name: "Lines, surfaces and fields", about: "For graphs in space, paths and field lines.", types: ["line", "trail", "stream", "surface"] },
  { name: "Maps of fields", about: "A quantity over a region: colours, contour lines, arrows, streamlines, and a probe that reads one place. Flat in 2D, and it can rise in 3D.", types: ["fieldmap", "vectors", "streamlines", "probe"] },
  { name: "Structure", about: "Holds other elements together.", types: ["group"] },
];
