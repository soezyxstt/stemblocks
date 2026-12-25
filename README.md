<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/logo-dark.svg" />
    <img src="docs/logo-light.svg" alt="StemBlocks" height="56" />
  </picture>
</h1>

StemBlocks is a React library for interactive physics models. Each model is a single JSON document.

[![CI](https://github.com/soezyxstt/stemblocks/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/soezyxstt/stemblocks/actions/workflows/ci.yml)
[![MIT licence](https://img.shields.io/badge/licence-MIT-c4491b)](LICENSE)

![A shell and tube heat exchanger, cut open, with hot water in the tubes and cold water around them](docs/heat-exchanger.png)

## What it is

A **block** is a model that runs in the browser. In the engine block, equations give the position and speed of the piston as the crank turns. A story can ask students to predict the motion before they see it.
Use `stemblocks data "g, R, k_B"` for constants, `stemblocks data 100 psi in kPa` to convert, `stemblocks data copper` to find properties, and `--curve T` to use one as a function of temperature. See the [data guide](apps/site/content/docs/guides/data.mdx) for units, conditions and sources.


- **For students.** Change the length of the connecting rod and watch the piston move.
- **For teachers and authors.** Define the equations and parts in JSON. StemBlocks draws the model and builds controls from its parameters.
- **For developers.** Add a block to a React page with the `StemBlock` component.
- **For AI assistants.** Use the model's equations to answer questions about the motion, then pause the model at the relevant time.

The checker reports unknown names, inconsistent units and overlapping labels. It also tests rules from the document, such as whether the connecting rod keeps its length.

| | |
| --- | --- |
| ![A circuit on a wooden board: a battery, a switch, a resistor and a capacitor that charges](docs/rc-circuit.png) | ![A piston engine, cut open, with arrows for speed and acceleration](docs/slider-crank.png) |
| ![The cage rotor of an induction motor, with the current and the push on each bar](docs/induction-motor.png) | ![A spinning wheel that moves around a post](docs/gyroscope.png) |

## Quick start

> [!NOTE]
> StemBlocks is at version 0.1 and **not on npm yet**. Today you use it from this repository. The document format can still change.

You need Git, Node 22.18 or later and [pnpm](https://pnpm.io/installation). The browser needs WebGL2.

```sh
git clone https://github.com/soezyxstt/stemblocks
cd stemblocks
pnpm install
pnpm dev
```

This opens the site with all blocks.

### In your own React project

Until the packages are on npm, build them and install the files:

```sh
# in the stemblocks folder
pnpm build
pnpm pack:all ~/stemblocks-packs

# in your project
npm install ~/stemblocks-packs/stemblocks-{core,react,blocks}-*.tgz @ui-sdk/core@0.1.0-beta.26 @ui-sdk/react@0.1.0-beta.26
```

```tsx
import { StemBlock } from "@stemblocks/react";
import "@stemblocks/react/styles.css";
import doc from "@stemblocks/blocks/slider-crank.json";

export default function Page() {
  return <StemBlock doc={doc} />;
}
```

It needs React 19. The controls are built on [UI SDK](https://ui-sdk.dev), and the colours come from your shadcn/ui variables where you have them. A server sends the first picture as SVG, so there is something to see before any script runs.

You can also place the parts yourself:

```tsx
import { StemLink, StemPlayer, StemRoot, StemStage, StemValue } from "@stemblocks/react";

<StemRoot doc={doc}>
  <div data-slot="stem">
    <StemStage />
    <StemPlayer />
    <p>
      The piston is fastest <StemLink href="stem:slider-crank?t=0.207">here</StemLink>, at <StemValue name="v" />.
    </p>
  </div>
</StemRoot>;
```

## A block is one JSON document

It holds data and formulas, and no code. This one is complete:

```json
{
  "stem": 1,
  "id": "pendulum",
  "title": "A long swing takes a little longer",
  "about": "A pendulum swings from a pin. The wider it swings, the longer one swing takes.",
  "params": {
    "L": { "value": 1, "min": 0.4, "max": 1.6, "label": "Length", "tex": "L", "unit": "m" },
    "a0": { "value": 40, "min": 5, "max": 150, "label": "Start angle", "unit": "deg" },
    "g": { "value": 9.81, "hidden": true, "unit": "m/s^2" }
  },
  "states": {
    "th": { "init": "a0*pi/180", "rate": "om", "label": "Angle", "tex": "\\theta", "unit": "rad" },
    "om": { "init": 0, "rate": "-g/L*sin(th)", "label": "Speed of turning", "tex": "\\omega", "unit": "rad/s" }
  },
  "vars": { "E": { "expr": "(L*om)^2/2 + g*L*(1 - cos(th))", "label": "Energy per mass", "unit": "J/kg" } },
  "time": { "duration": 8 },
  "nodes": {
    "arm": { "type": "group", "rot": [0, 0, "th"] },
    "rod": { "type": "cylinder", "in": "arm", "from": [0, 0, 0], "to": [0, "-L", 0], "r": 0.015, "material": "steel" },
    "bob": { "type": "sphere", "in": "arm", "at": [0, "-L", 0], "r": 0.1, "material": "copper", "about": "The bob." }
  },
  "plots": { "angle": { "y": ["th"] } },
  "checks": [{ "about": "Nothing takes energy away", "expr": "E", "constant": true }]
}
```

`checks` holds a law that must be true. The checker tests it over many settings, so a wrong sign in an equation does not reach a student.

## With an AI agent

### Write blocks from a terminal

A coding agent can write a block and look at it without a browser. [The skill](skills/stemblocks/SKILL.md) teaches it how.

```sh
pnpm stem format                                    # the format, one piece at a time
pnpm stem check my-block.json                       # names, units, physics, layout
pnpm stem render my-block.json --beats -o out.png   # a picture of every step of the story
pnpm stem compute my-block.json "m*v^2/2" --t 1.2   # values of the model
pnpm stem patch my-block.json edit.json --write     # an edit, if the result passes
```

### MCP server

`@stemblocks/mcp` gives the same abilities to every assistant that speaks the [Model Context Protocol](https://modelcontextprotocol.io). It is new and still changing, and it is not on npm yet. Run it from this repository, after `pnpm install`. Most assistants take a configuration like this one:

```json
{
  "mcpServers": {
    "stemblocks": {
      "command": "node",
      "args": ["/path/to/stemblocks/packages/mcp/src/cli.ts", "--root", "/path/to/your/blocks"]
    }
  }
}
```

The server reads documents inside `--root`. It changes files only if you add `--write`.

### Beside a block on your page

```ts
import { stemTools } from "@stemblocks/core/agent";

const tools = stemTools(); // each has name, description, inputSchema and execute
```

| Tool | What it does |
| --- | --- |
| `stem_read` | Tells what the student sees now, or the whole model in words, or the document |
| `stem_compute` | Works out formulas of the model for any setting, without changing the picture |
| `stem_control` | Moves a parameter, goes to a moment, plays, changes the view, takes the model apart |
| `stem_patch` | Edits the document. The scene turns into the new one, or nothing changes and the errors say why |

The tools run in the browser. `registerStemTools()` offers them to a browser that supports WebMCP. In an answer, an assistant can link to a moment, a setting or a part, as in `[two seconds later](stem:coupled-carts?t=2.24)`. Show such links with `StemLink`.

`onAsk` on `StemBlock` adds the button "Ask about this moment". It gives you the moment in words and numbers, to send with the question.

## The blocks

There are one hundred and ten. They use ready-made parts for structures, circuits, electronics and logic, plants, process units, laboratory apparatus, graphs, queues, living cells, body and reactors, earth and sea, molecules, optics, statistics, and maps of fields.

| Block | Topic |
| --- | --- |
| [How far can hot water warm cold water?](blocks/json/heat-exchanger.json) | heat transfer, heat exchangers |
| [Can a plastic jacket cool a hot cable?](blocks/json/critical-insulation-radius.json) | heat transfer, cylindrical insulation |
| [Why the middle cooks after dinner is out of the pot](blocks/json/meatball-biot-number.json) | heat transfer, transient conduction |
| [How much of a bulb's energy is light?](blocks/json/blackbody-radiation-wien-stefan.json) | heat transfer, thermal physics |
| [Spin changes what the weight does to a wheel](blocks/json/gyroscope.json) | dynamics, gyroscope |
| [Two forward burns lift a craft to a higher orbit](blocks/json/hohmann-orbit-transfer.json) | orbital mechanics, dynamics |
| [Does summer come when the Earth is nearest to the Sun?](blocks/json/earth-tilt-seasons-insolation.json) | geography, astronomy |
| [Why does a pile break the plank?](blocks/json/beam-deflection.json) | mechanics of materials, bending |
| [Where does a truck bend a bridge hardest at one spot?](blocks/json/influence-line-moving-load.json) | structural analysis, influence lines |
| [Which steel column buckles first?](blocks/json/euler-column-buckling.json) | mechanics of materials, stability |
| [Every motion of two joined carts is a mix of two](blocks/json/coupled-carts.json) | mechanical vibration, two degrees of freedom |
| [How do you weigh an astronaut who floats?](blocks/json/simple-harmonic-phase.json) | oscillations, simple harmonic motion, mass and weight |
| [Stop the plate of a microwave oven. Where does the chocolate melt?](blocks/json/standing-wave-harmonics.json) | waves, standing waves |
| [Touch a sounding string. What do you hear?](blocks/json/guitar-string-touch.json) | Fourier series, waves |
| [Why does a skyscraper carry a 660-tonne ball in its top?](blocks/json/forced-resonance-phase.json) | vibrations, resonance |
| [Why can this motor never catch up with its field?](blocks/json/induction-motor.json) | electric machines, induction motor |
| [One cut takes a corner off the cheese. How much is it?](blocks/json/double-integral.json) | multivariable calculus, double integrals |
| [An engine rolls out and comes back. Where does it end?](blocks/json/riemann-sum-signed-area.json) | calculus, Riemann sum |
| [Zoom in far enough and a hill is a straight line](blocks/json/derivative-secant-to-tangent.json) | calculus, derivatives |
| [How much clay does a hollow bowl need?](blocks/json/solid-of-revolution-washer.json) | calculus, solid of revolution |
| [One short push decides where both pucks go](blocks/json/collision.json) | dynamics, impact |
| [Does a thrown ball stop at the top of its arc?](blocks/json/projectile-independence.json) | kinematics, projectile motion |
| [Can you clear a bar that is higher than your centre of mass ever gets?](blocks/json/center-of-mass-throw.json) | mechanics, dynamics |
| [Does the same drop mean the same finish time?](blocks/json/rolling-vs-sliding-ramp.json) | rotation, energy |
| [The bottom of a rolling wheel stands still](blocks/json/rolling-without-slipping.json) | rotation, velocity |
| [The current is largest at the first moment](blocks/json/rc-circuit.json) | electric circuits, capacitor |
| [What does a charged shell do to a bead inside it?](blocks/json/gauss-shell-field.json) | electrostatics, electric field |
| [Can a source of 10 V light a lamp that needs 90 V?](blocks/json/rlc-resonance-voltage-gain.json) | electric circuits, AC circuits |
| [A coil draws as much current as a heater. What will its meter show?](blocks/json/ac-reactive-power-slosh.json) | electric circuits, AC power |
| [Two lamps on one battery: in which circuit is it empty first?](blocks/json/kirchhoff-series-parallel.json) | electric circuits, Kirchhoff's laws |
| [Which wire heats the water best?](blocks/json/thevenin-maximum-power.json) | electric circuits, Thevenin equivalent |
| [Hot soup makes a simple scale lie](blocks/json/kitchen-scale-bridge.json) | electrical measurement, strain gauge |
| [A magnet does not stick to copper. How does it fall through a copper pipe?](blocks/json/faraday-lenz-induction.json) | electromagnetism, induction |
| [Where does pure lithium land?](blocks/json/mass-spectrometer-isotopes.json) | electromagnetism, magnetic force |
| [Twist a stick of chalk. How does it break?](blocks/json/mohr-circle.json) | mechanics of materials, stress transformation |
| [Which turns further, a solid bar or a tube?](blocks/json/shaft-torsion-shear.json) | mechanics of materials, torsion |
| [Three still coils make a field that turns](blocks/json/rotating-field.json) | electric machines, three-phase |
| [Three houses share one return wire. What flows in it?](blocks/json/three-phase-neutral-cancellation.json) | electric power, three-phase |
| [Keep the lighthouse at your side. Where does your ship go?](blocks/json/complex-exponential.json) | complex numbers, Euler's formula |
| [Two planes fly to Alaska. Which one lands first?](blocks/json/spherical-coordinates.json) | spherical coordinates, vector analysis |
| [A sine wave is a turning wheel unrolled over time](blocks/json/unit-circle-trig-waves.json) | trigonometry, unit circle |
| [A leaky bucket remembers, and forgets the oldest first](blocks/json/lti-convolution-overlap.json) | signals and systems, convolution |
| [What does a fan do in a film?](blocks/json/nyquist-sampling-aliasing.json) | signals and systems, sampling |
| [Cover half a lens. What is left of the picture?](blocks/json/thin-lens-image.json) | optics, lenses, ray optics |
| [How tightly can you bend a glass fibre?](blocks/json/total-internal-reflection-fibre.json) | optics, total internal reflection, optical fibre |
| [Electrons arrive one by one, and still make stripes](blocks/json/double-slit.json) | modern physics, wave-particle duality |
| [What an electron does at a wall that is too high](blocks/json/tunnelling.json) | quantum mechanics, tunnelling |
| [Where is the piston after a quarter turn?](blocks/json/slider-crank.json) | kinematics, machine dynamics |
| [The gear you hold decides how the others turn](blocks/json/planetary-gear-ratios.json) | kinematics, machine elements, gears |
| [People keep moving between two towns. Where does it end?](blocks/json/eigenvectors.json) | linear algebra, eigenvectors |
| [How few numbers can hold a photo?](blocks/json/svd-photo-few-numbers.json) | linear algebra, singular value decomposition |
| [Pull a sheet askew. Which arrows keep their direction?](blocks/json/matrix-2d-transformation-det.json) | linear algebra, matrices |
| [Only the part of a pull along the track moves the cart](blocks/json/vector-dot-projection-3d.json) | linear algebra, vectors |
| [Three springs find the best line](blocks/json/least-squares-orthogonal-projection.json) | linear algebra, least squares |
| [Two flows speed up. In which one does a patch grow?](blocks/json/divergence.json) | vector calculus, divergence |
| [Water carries a wheel round in a circle. Does the wheel turn?](blocks/json/curl.json) | vector calculus, curl |
| [Two engines, the same fuel. Which one gets stuck?](blocks/json/otto-cycle.json) | heat engines, thermodynamics |
| [Two gases carry the same load. Which one sinks lower?](blocks/json/isothermal-vs-adiabatic.json) | thermodynamics, ideal gas |
| [Can you save the heat that a steam engine throws away?](blocks/json/rankine-cycle.json) | heat engines, thermodynamics |
| [Sugar lies at the bottom of the tea. When is the top sweet, if nobody stirs?](blocks/json/diffusion.json) | chemistry, diffusion |
| [Does deeper water push a sunken block up harder?](blocks/json/archimedes-buoyancy-depth.json) | fluid statics, Archimedes' principle |
| [A good test rings. Is the part really bad?](blocks/json/bayes-base-rate-updating.json) | probability and statistics, Bayes theorem |
| [Why does a little heat speed up a reaction so much?](blocks/json/maxwell-arrhenius-tail.json) | chemistry, chemical kinetics |
| [You squeeze a brown gas. Does it stay darker?](blocks/json/equilibrium-q-vs-k.json) | chemistry, chemical equilibrium |
| [Stirring lets dirt slip through](blocks/json/cstr-vs-pfr-decay.json) | chemical engineering, reactors |
| [Less reflux saves heat, but below a limit no number of trays is enough](blocks/json/mccabe-thiele-distillation-stages.json) | chemical engineering, distillation |
| [How much of a cooling solder is already solid?](blocks/json/binary-eutectic-lever-rule.json) | materials science, phase diagram |
| [Electrons go round through the wire, and ions through the salt bridge](blocks/json/galvanic-cell.json) | chemistry, electrochemistry |
| [How does a buffer hold its pH?](blocks/json/acid-base-buffer-curve.json) | chemistry, acid-base titration |
| [Loaded clay sinks only as fast as its water gets out](blocks/json/terzaghi-consolidation-lag.json) | soil mechanics, consolidation |
| [What happens to a house when the water below it is pumped away?](blocks/json/groundwater-sinking-house.json) | soil mechanics, effective stress |
| [Does a slope that stood for years also stand after rain?](blocks/json/slope-stability-slices.json) | geotechnics, slope stability, grains |
| [Is a higher heap of sand steeper?](blocks/json/angle-of-repose.json) | granular matter, friction |
| [Can your neighbour's pump dry up your well?](blocks/json/confined-artesian-theis.json) | groundwater, wells |
| [Average lopsided waits. What shape do the averages make?](blocks/json/central-limit-theorem-skewed.json) | probability and statistics, central limit theorem |
| [Where should the alarm limit stand?](blocks/json/hypothesis-test-power-errors.json) | probability and statistics, hypothesis test |
| [What does a narrow throat do to the pressure of water?](blocks/json/bernoulli-venturi-throat.json) | fluid mechanics, Bernoulli's law |
| [What happens along a pipe when you open the tap?](blocks/json/pipe-flow-probe.json) | fluid mechanics, pipe friction |
| [Why does a slightly narrower pipe pass so much less?](blocks/json/laminar-pipe-velocity-shear-profile.json) | fluid mechanics, laminar flow |
| [Two atoms alone cannot bond](blocks/json/bond-energy.json) | chemistry, chemical bonds |
| [The smaller mass is not always used up first](blocks/json/limiting-reagent-stoichiometry.json) | chemistry, stoichiometry |
| [What happens when you heat boiling water a little harder?](blocks/json/film-boiling.json) | heat transfer, boiling |
| [Which crate slides first off a tipping truck?](blocks/json/static-friction.json) | statics, friction |
| [Can one cable replace the brace of a bridge?](blocks/json/truss.json) | civil engineering, trusses |
| [Two raindrops land side by side. Where do they end?](blocks/json/contours.json) | geomatics, contour maps |
| [Does the shortest first road lead to the shortest route?](blocks/json/dijkstra.json) | informatics, graphs, shortest paths |
| [One short stick at the wrong end, and one method crawls](blocks/json/sorting-work.json) | informatics, sorting, algorithms |
| [How long is the line at a busy desk?](blocks/json/mm1-queue-utilization-explosion.json) | industrial engineering, queueing theory |
| [Which plan earns a workshop the most?](blocks/json/linear-programming-feasible-corner.json) | operations research, industrial engineering |
| [Where does the wind press least on a chimney?](blocks/json/cylinder-flow.json) | fluid mechanics, aerodynamics |
| [Can an open fridge cool the kitchen?](blocks/json/refrigerator.json) | thermodynamics, refrigeration |
| [What opens and shuts the valves of the heart?](blocks/json/cardiac-cycle-pressure-valves.json) | biology, heart |
| [A controller that adds up the gap can flood the tank](blocks/json/pid-terms-windup-tradeoff.json) | control, PID |
| [The same pill every eight hours. How far does the level climb?](blocks/json/pharmacokinetics-two-compartment-dosing.json) | pharmacology, pharmacokinetics |
| [Does a stronger push make a taller nerve spike?](blocks/json/hodgkin-huxley-action-potential.json) | biomedical engineering, neuroscience |
| [More substrate can beat one inhibitor, but not the other](blocks/json/michaelis-menten-enzyme-inhibition.json) | biochemistry, bioprocess engineering |
| [When does the diode of a power supply carry current?](blocks/json/rectifier.json) | electronics, rectifier |
| [What does a pinched channel do to the current?](blocks/json/mosfet-pinch-off-saturation.json) | electronics, semiconductors |
| [How does the water move under a wave?](blocks/json/wave-orbits.json) | ocean engineering, waves |
| [A bent molecule follows the field, a straight one does not](blocks/json/water-polarity.json) | chemistry, molecular polarity |
| [Water is bent by electrons that hold no atom](blocks/json/vsepr-lone-pair-squeeze.json) | chemistry, VSEPR |
| [Which point turns the line the most?](blocks/json/regression-leverage.json) | statistics, regression |
| [Better in both wards. Better in total?](blocks/json/simpsons-paradox.json) | statistics, Simpson's paradox |
| [Which of these two is real rain?](blocks/json/rain-random-clumps.json) | probability, statistics, Poisson distribution |
| [Why divide by n - 1?](blocks/json/variance-bessel-correction.json) | statistics, variance |
| [Where would you armour the plane?](blocks/json/survivorship-bias.json) | statistics, survivorship bias |
| [The fish never moves; only the net does](blocks/json/confidence-intervals.json) | statistics, confidence intervals |
| [Shuffle the pot labels. How rare is the real gap?](blocks/json/p-value-shuffling.json) | statistics, p-value |
| [Did shouting really fix the worst landings?](blocks/json/regression-to-the-mean.json) | statistics, regression to the mean |
| [When is a machine really broken?](blocks/json/tampering-control-limits.json) | statistics, statistical process control |

Something missing? [Suggest a block](https://github.com/soezyxstt/stemblocks/issues/new?template=3-block.yml). You do not have to write it yourself.

## Documentation

| | |
| --- | --- |
| [Write a block](skills/stemblocks/SKILL.md) | The model, the scene, the story, and how to check them |
| [Design](DESIGN.md) | How blocks look and speak, and why |
| [Contributing](CONTRIBUTING.md) | Set up, a map of the repository, new blocks and node types |
| [Roadmap](ROADMAP.md) | What exists, and what comes next |
| [Changelog](CHANGELOG.md) | What changed |
| [Security](SECURITY.md) | What you can expect when a document comes from a stranger |
| [Support](SUPPORT.md) | Where to ask |

## How it is built

- `packages/core`: the formula language, units, solver, scene, renderer, checker, agent tools and the command line. It has one small dependency, for cutting outlines into triangles.
- `packages/react`: the React components.
- `packages/mcp`: the MCP server.
- `blocks`: the documents.
- `apps/site`: the site.

Each field of study is one file in the core, behind [one interface](AGENTS.md#how-to-add-a-vocabulary).

The renderer is written for this library and draws with WebGL2. Formulas become closures over typed arrays. A scene that does not move is not drawn again, and a block that is off the screen does not run.

## Contributing

New blocks, corrections to the physics and clearer words are all welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md). If you see wrong physics in a block, please [tell us](https://github.com/soezyxstt/stemblocks/issues/new?template=2-physics.yml).

## Sponsor

StemBlocks is free and made by one person. If it helps you or your students, you can [sponsor the work](https://github.com/sponsors/soezyxstt).

## Licence

[MIT](LICENSE). Outlines of characters in the command line come from two fonts with [licences of their own](packages/core/THIRD-PARTY.md).
