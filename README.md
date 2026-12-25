<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/logo-dark.svg" />
    <img src="docs/logo-light.svg" alt="StemBlocks" height="56" />
  </picture>
</h1>

Physics models that students can play, turn, take apart and change. Each one is a single JSON document.

[![CI](https://github.com/soezyxstt/stemblocks/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/soezyxstt/stemblocks/actions/workflows/ci.yml)
[![MIT licence](https://img.shields.io/badge/licence-MIT-c4491b)](LICENSE)

![A shell and tube heat exchanger, cut open, with hot water in the tubes and cold water around them](docs/heat-exchanger.png)

## What it is

A block is a working model with a scene, plots and a story. Its numbers come from equations that run in the page, so you can stop at any moment and ask about it. Many stories ask the student to predict what will happen, and then show it.
Use `stemblocks data "g, R, k_B"` for constants, `stemblocks data 100 psi in kPa` to convert, `stemblocks data copper` to find properties, and `--curve T` to use one as a function of temperature. See the [data guide](apps/site/content/docs/guides/data.mdx) for units, conditions and sources.


- **For students:** play it, turn it around, open it, change a value and see what follows.
- **For teachers and authors:** write one JSON document. The library solves it, draws it in 2D and 3D and makes the controls.
- **For developers:** put a block in a React page with one component.
- **For AI assistants:** read the model, calculate with it, point at a part, or edit it while the student watches.

Before a block runs, it is checked: names, units, labels that overlap, and the laws of physics that the author wrote down.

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

There are ninety-seven. They use ready-made parts for structures, circuits, electronics and logic, plants, process units, laboratory apparatus, graphs, queues, living cells, body and reactors, earth and sea, molecules, optics, and maps of fields.

| Block | Topic |
| --- | --- |
| [How far can hot water warm cold water?](blocks/json/heat-exchanger.json) | heat transfer, heat exchangers |
| [Which wire loses more heat?](blocks/json/critical-insulation-radius.json) | heat transfer, cylindrical insulation |
| [How fast does radiated heat grow as a surface gets hotter?](blocks/json/blackbody-radiation-wien-stefan.json) | heat transfer, thermal physics |
| [Spin changes what the weight does to a wheel](blocks/json/gyroscope.json) | dynamics, gyroscope |
| [Two forward burns lift a craft to a higher orbit](blocks/json/hohmann-orbit-transfer.json) | orbital mechanics, dynamics |
| [Seasons come from the lean of the Earth, not from its distance to the Sun](blocks/json/earth-tilt-seasons-insolation.json) | geography, astronomy |
| [Where a beam sags, and where its stress peaks](blocks/json/beam-deflection.json) | mechanics of materials, bending |
| [What changes as a truck crosses a marked section?](blocks/json/influence-line-moving-load.json) | structural analysis, influence lines |
| [Which steel column buckles first?](blocks/json/euler-column-buckling.json) | mechanics of materials, stability |
| [Every motion of two joined carts is a mix of two](blocks/json/coupled-carts.json) | mechanical vibration, two degrees of freedom |
| [Is acceleration zero when a mass stops to turn around?](blocks/json/simple-harmonic-phase.json) | oscillations, simple harmonic motion |
| [Two opposite waves meet on a fixed string](blocks/json/standing-wave-harmonics.json) | waves, standing waves |
| [How far behind the push does the mass move?](blocks/json/forced-resonance-phase.json) | vibrations, resonance |
| [This motor only pulls because it runs a little slow](blocks/json/induction-motor.json) | electric machines, induction motor |
| [A double integral adds columns, one row at a time](blocks/json/double-integral.json) | multivariable calculus, double integrals |
| [What happens to a definite integral below the axis?](blocks/json/riemann-sum-signed-area.json) | calculus, Riemann sum |
| [Does a flat tangent always mean a peak or a valley?](blocks/json/derivative-secant-to-tangent.json) | calculus, derivatives |
| [Spinning a region with a gap makes hollow washers, not a smaller disc](blocks/json/solid-of-revolution-washer.json) | calculus, solid of revolution |
| [One short push decides where both pucks go](blocks/json/collision.json) | dynamics, impact |
| [Does a thrown ball stop at the top of its arc?](blocks/json/projectile-independence.json) | kinematics, projectile motion |
| [A spinning hammer still follows a parabola](blocks/json/center-of-mass-throw.json) | mechanics, dynamics |
| [Does the same drop mean the same finish time?](blocks/json/rolling-vs-sliding-ramp.json) | rotation, energy |
| [How fast does a mark on a wheel move?](blocks/json/rolling-without-slipping.json) | rotation, velocity |
| [The current is largest at the first moment](blocks/json/rc-circuit.json) | electric circuits, capacitor |
| [What does a charge feel near the inside wall?](blocks/json/gauss-shell-field.json) | electrostatics, electric field |
| [At resonance the coil and capacitor voltages can exceed the source](blocks/json/rlc-resonance-voltage-gain.json) | electric circuits, AC circuits |
| [Does a coil waste energy like a resistor?](blocks/json/ac-reactive-power-slosh.json) | electric circuits, AC power |
| [Adding a parallel branch lowers total resistance and pulls more current](blocks/json/kirchhoff-series-parallel.json) | electric circuits, Kirchhoff's laws |
| [Does peak power to the load mean high efficiency?](blocks/json/thevenin-maximum-power.json) | electric circuits, Thevenin equivalent |
| [Can a magnet keep a current flowing?](blocks/json/faraday-lenz-induction.json) | electromagnetism, induction |
| [Why the stresses on all cuts lie on one circle](blocks/json/mohr-circle.json) | mechanics of materials, stress transformation |
| [How much torque can a drilled shaft carry?](blocks/json/shaft-torsion-shear.json) | mechanics of materials, torsion |
| [Three still coils make a field that turns](blocks/json/rotating-field.json) | electric machines, three-phase |
| [Does three-phase power need a neutral wire three times as thick?](blocks/json/three-phase-neutral-cancellation.json) | electric power, three-phase |
| [Cosine and sine are two shadows of one turning arrow](blocks/json/complex-exponential.json) | complex numbers, Euler's formula |
| [Near the pole, the same turn is a shorter way](blocks/json/spherical-coordinates.json) | spherical coordinates, vector analysis |
| [Which way does a phase shift move a sine wave?](blocks/json/unit-circle-trig-waves.json) | trigonometry, unit circle |
| [Convolution slides a flipped response across the input](blocks/json/lti-convolution-overlap.json) | signals and systems, convolution |
| [Sampling too slowly makes a fast wave look like a slow one](blocks/json/nyquist-sampling-aliasing.json) | signals and systems, sampling |
| [What happens to a lens image when half the lens is covered?](blocks/json/thin-lens-image.json) | optics, lenses, ray optics |
| [Why can light stay trapped inside a bent glass fibre?](blocks/json/total-internal-reflection-fibre.json) | optics, total internal reflection, optical fibre |
| [Electrons arrive one by one, and still make stripes](blocks/json/double-slit.json) | modern physics, wave-particle duality |
| [What an electron does at a wall that is too high](blocks/json/tunnelling.json) | quantum mechanics, tunnelling |
| [Why the piston turns around faster at the top](blocks/json/slider-crank.json) | kinematics, machine dynamics |
| [The gear you hold decides how the others turn](blocks/json/planetary-gear-ratios.json) | kinematics, machine elements, gears |
| [Some arrows keep their direction as the grid stretches](blocks/json/eigenvectors.json) | linear algebra, eigenvectors |
| [The determinant measures how a matrix scales or flips every area](blocks/json/matrix-2d-transformation-det.json) | linear algebra, matrices |
| [How does the angle change the dot product?](blocks/json/vector-dot-projection-3d.json) | linear algebra, vectors |
| [Which point in the column space makes the error smallest?](blocks/json/least-squares-orthogonal-projection.json) | linear algebra, least squares |
| [Divergence counts what leaves a box](blocks/json/divergence.json) | vector calculus, divergence |
| [Curl measures the spin of a tiny wheel](blocks/json/curl.json) | vector calculus, curl |
| [More compression turns a larger share of heat into work](blocks/json/otto-cycle.json) | heat engines, thermodynamics |
| [Does the same squeeze take the same work?](blocks/json/isothermal-vs-adiabatic.json) | thermodynamics, ideal gas |
| [Why must a steam engine give heat away?](blocks/json/rankine-cycle.json) | heat engines, thermodynamics |
| [Random steps spread a drop through still water](blocks/json/diffusion.json) | chemistry, diffusion |
| [What sets the buoyant push on a sunken block?](blocks/json/archimedes-buoyancy-depth.json) | fluid statics, Archimedes' principle |
| [If a 95% accurate test says positive, how likely is a defect?](blocks/json/bayes-base-rate-updating.json) | probability and statistics, Bayes theorem |
| [Why can a little heat speed up a reaction so much?](blocks/json/maxwell-arrhenius-tail.json) | chemistry, chemical kinetics |
| [At equilibrium, forward and reverse reactions keep running at equal speed](blocks/json/equilibrium-q-vs-k.json) | chemistry, chemical equilibrium |
| [The same volume cleans far better as a tube than as a stirred tank](blocks/json/cstr-vs-pfr-decay.json) | chemical engineering, reactors |
| [Less reflux saves heat, but below a limit no number of trays is enough](blocks/json/mccabe-thiele-distillation-stages.json) | chemical engineering, distillation |
| [The nearer end of the bar has the larger share](blocks/json/binary-eutectic-lever-rule.json) | materials science, phase diagram |
| [Electrons go round through the wire, and ions through the salt bridge](blocks/json/galvanic-cell.json) | chemistry, electrochemistry |
| [A weak acid resists pH change most strongly when half neutralised](blocks/json/acid-base-buffer-curve.json) | chemistry, acid-base titration |
| [When does loaded clay settle?](blocks/json/terzaghi-consolidation-lag.json) | soil mechanics, consolidation |
| [Why does a slope that stood for years slide after rain?](blocks/json/slope-stability-slices.json) | geotechnics, slope stability, grains |
| [Is a higher heap of sand steeper?](blocks/json/angle-of-repose.json) | granular matter, friction |
| [What happens in a deep aquifer when a well pumps?](blocks/json/confined-artesian-theis.json) | groundwater, wells |
| [Sample averages turn bell-shaped even when raw data stay skewed](blocks/json/central-limit-theorem-skewed.json) | probability and statistics, central limit theorem |
| [A stricter alarm rings less often, also when it should ring](blocks/json/hypothesis-test-power-errors.json) | probability and statistics, hypothesis test |
| [What happens to pressure where a pipe narrows?](blocks/json/bernoulli-venturi-throat.json) | fluid mechanics, Bernoulli's law |
| [What does friction take from water in a long pipe?](blocks/json/pipe-flow-probe.json) | fluid mechanics, pipe friction |
| [Why does a slightly narrower pipe pass so much less?](blocks/json/laminar-pipe-velocity-shear-profile.json) | fluid mechanics, laminar flow |
| [What holds two hydrogen atoms together?](blocks/json/bond-energy.json) | chemistry, chemical bonds |
| [The smaller mass is not always used up first](blocks/json/limiting-reagent-stoichiometry.json) | chemistry, stoichiometry |
| [How does a hot wall boil water?](blocks/json/film-boiling.json) | heat transfer, boiling |
| [Where does a loaded beam bend most?](blocks/json/uniform-load.json) | civil engineering, bending |
| [What holds a crate on a ramp?](blocks/json/static-friction.json) | statics, friction |
| [A bridge brace can switch from pushing to pulling](blocks/json/truss.json) | civil engineering, trusses |
| [Why does water turn as it runs downhill?](blocks/json/contours.json) | geomatics, contour maps |
| [Which first road leads to the cheapest route?](blocks/json/dijkstra.json) | informatics, graphs, shortest paths |
| [Why can one misplaced value cost so much?](blocks/json/sorting-work.json) | informatics, sorting, algorithms |
| [A desk that is always busy has a line that never ends](blocks/json/mm1-queue-utilization-explosion.json) | industrial engineering, queueing theory |
| [The best plan sits on a corner](blocks/json/linear-programming-feasible-corner.json) | operations research, industrial engineering |
| [Where air is squeezed, its pressure falls](blocks/json/cylinder-flow.json) | fluid mechanics, aerodynamics |
| [A fridge uses work to move heat from cold to warm](blocks/json/refrigerator.json) | thermodynamics, refrigeration |
| [Why a drug leaves the blood in two stages](blocks/json/drug-compartments.json) | biomedical engineering, pharmacokinetics |
| [Blood pressure opens and shuts the valves of the heart](blocks/json/cardiac-cycle-pressure-valves.json) | biology, heart |
| [A controller that adds up the gap can flood the tank](blocks/json/pid-terms-windup-tradeoff.json) | control, PID |
| [Equal pills climb to a steady level, not for ever](blocks/json/pharmacokinetics-two-compartment-dosing.json) | pharmacology, pharmacokinetics |
| [A stronger push does not make a taller nerve spike](blocks/json/hodgkin-huxley-action-potential.json) | biomedical engineering, neuroscience |
| [More substrate can beat one inhibitor, but not the other](blocks/json/michaelis-menten-enzyme-inhibition.json) | biochemistry, bioprocess engineering |
| [The diode works only in short bursts](blocks/json/rectifier.json) | electronics, rectifier |
| [A pinched channel still carries its full current](blocks/json/mosfet-pinch-off-saturation.json) | electronics, semiconductors |
| [Ocean waves move water in circles that shrink with depth](blocks/json/wave-orbits.json) | ocean engineering, waves |
| [A water molecule is polar because it is bent](blocks/json/water-polarity.json) | chemistry, molecular polarity |
| [Lone electron pairs claim more space and squeeze bond angles smaller](blocks/json/vsepr-lone-pair-squeeze.json) | chemistry, VSEPR |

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
