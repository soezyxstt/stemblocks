import type { StemDoc } from "./core.ts";

export const EMPTY: StemDoc = { stem: 1, id: "my-block", title: "Untitled block", about: "Say in one or two sentences what this block shows.", nodes: {} };

/** Small complete models to start from: something moves, a law is checked, and little is said. */
export const TEMPLATES: { id: string; name: string; say: string; doc: StemDoc }[] = [
  {
    id: "pendulum", name: "Pendulum", say: "One state for the angle, a group that turns, and energy as the check.",
    doc: {
      stem: 1, id: "pendulum", title: "A wide swing takes longer",
      about: "A ball swings on a rod without friction. The wider it swings, the longer one swing takes.",
      params: {
        L: { value: 0.6, min: 0.3, max: 1, step: 0.05, label: "Length of the rod", unit: "m" },
        a0: { value: 40, min: 5, max: 150, step: 5, label: "Starting angle", unit: "deg" },
        g: { value: 9.81, hidden: true, unit: "m/s^2" },
      },
      states: { a: { init: "a0*pi/180", rate: "w", label: "Angle", unit: "rad" }, w: { init: 0, rate: "-g/L*sin(a)", label: "Turning speed", unit: "rad/s" } },
      vars: { E: { expr: "(L*w)^2/2 + g*L*(1 - cos(a))", label: "Energy for each kilogram", unit: "J/kg" } },
      time: { duration: 8 },
      view: { mode: "3d", modes: ["2d", "3d"] },
      nodes: {
        beam: { type: "box", size: [0.3, 0.04, 0.12], at: [0, 0.02, 0], round: 0.006, material: "graphite", about: "The support. It does not move." },
        swing: { type: "group", rot: [0, 0, "a"] },
        rod: { type: "cylinder", in: "swing", from: [0, 0, 0], to: [0, "-L", 0], r: 0.008, material: "steel", about: "A stiff, light rod." },
        ball: { type: "sphere", in: "swing", at: [0, "-L", 0], r: 0.06, material: "copper", about: "The ball. Its weight pulls it back to the lowest point." },
      },
      plots: { angle: { title: "Angle over time", y: ["a"] } },
      checks: [{ about: "Energy stays the same", expr: "E", constant: true, tol: 0.0001 }],
    },
  },
  {
    id: "spring-mass", name: "Mass on a spring", say: "Two states, a spring that stretches, and a plot.",
    doc: {
      stem: 1, id: "spring-mass", title: "A stiffer spring swings faster",
      about: "A block slides on a smooth floor and is held by a spring. The stiffness of the spring sets how fast it swings.",
      params: {
        k: { value: 40, min: 10, max: 160, step: 5, label: "Stiffness of the spring", tex: "k", unit: "N/m" },
        m: { value: 1, min: 0.5, max: 4, step: 0.1, label: "Mass of the block", tex: "m", unit: "kg" },
      },
      states: { x: { init: 0.12, rate: "v", label: "Position", tex: "x", unit: "m" }, v: { init: 0, rate: "-k*x/m", label: "Speed", tex: "v", unit: "m/s" } },
      vars: { E: { expr: "m*v^2/2 + k*x^2/2", label: "Energy", tex: "E", unit: "J" } },
      time: { duration: 6 },
      view: { mode: "3d", modes: ["2d", "3d"] },
      nodes: {
        floor: { type: "box", size: [1, 0.02, 0.3], at: [0, -0.01, 0], material: "graphite", about: "A smooth floor. There is no friction." },
        wall: { type: "box", size: [0.03, 0.2, 0.3], at: [-0.485, 0.1, 0], material: "aluminium", about: "The wall holds one end of the spring." },
        spring: { type: "spring", from: [-0.47, 0.08, 0], to: ["-0.08 + x", 0.08, 0], r: 0.035, wire: 0.005, turns: 9, material: "copper", label: "$k$", about: "The spring pulls the block back to the middle." },
        block: { type: "box", size: [0.16, 0.16, 0.16], at: ["x", 0.08, 0], round: 0.01, material: "steel", about: "The block. It slides without friction." },
      },
      plots: { motion: { title: "Position over time", y: ["x"] } },
      readouts: ["x", "v"],
      checks: [{ about: "Energy stays the same", expr: "E", constant: true, tol: 0.0001 }],
    },
  },
  {
    id: "circuit", name: "Lamp circuit", say: "Parts of a circuit. Solid in 3D, symbols in 2D.",
    doc: {
      stem: 1, id: "lamp-circuit", title: "More resistance, less light",
      about: "A battery drives a current through a resistor and a lamp. A larger resistor lets less current through, and the lamp gets darker.",
      params: {
        U: { value: 9, min: 1, max: 12, step: 0.5, label: "Voltage of the battery", unit: "V" },
        R: { value: 20, min: 5, max: 100, step: 5, label: "Resistor", unit: "ohm" },
        Rl: { value: 10, hidden: true, unit: "ohm" },
      },
      vars: { I: { expr: "U/(R + Rl)", label: "Current", unit: "A" } },
      view: { mode: "3d", modes: ["2d", "3d"] },
      nodes: {
        battery: { type: "source", from: [-0.4, -0.12, 0], to: [-0.4, 0.12, 0], label: "{U}", side: "left", about: "The battery. It pushes the charge around." },
        left: { type: "wire", points: [[-0.4, 0.12, 0], [-0.4, 0.25, 0], [-0.12, 0.25, 0]] },
        resistor: { type: "resistor", from: [-0.12, 0.25, 0], to: [0.12, 0.25, 0], value: "R", label: "{R}", about: "The resistor. It limits the current." },
        right: { type: "wire", points: [[0.12, 0.25, 0], [0.4, 0.25, 0], [0.4, 0.12, 0]] },
        lamp: { type: "lamp", from: [0.4, 0.12, 0], to: [0.4, -0.12, 0], light: "min(1, I/0.6)", about: "The lamp. More current makes it brighter." },
        back: { type: "wire", points: [[0.4, -0.12, 0], [0.4, -0.25, 0], [-0.4, -0.25, 0], [-0.4, -0.12, 0]] },
      },
      readouts: ["I"],
      checks: [{ about: "The voltages around the loop add up to nothing", expr: "U - I*R", equals: "I*Rl" }],
    },
  },
];
