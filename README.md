<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/logo-dark.svg" />
    <img src="docs/logo-light.svg" alt="StemBlocks" height="56" />
  </picture>
</h1>

Working physics models for engineering students, as React components.

You can play a block, turn it around, take it apart and change it. Its numbers come from equations that run in the page, so you can stop at any moment and ask about it. An AI assistant can read the same model, calculate with it, point at a part and edit it while the student watches.

![A shell and tube heat exchanger, cut open, with hot water in the tubes and cold water around them](docs/heat-exchanger.png)

| | |
| --- | --- |
| ![A spinning wheel that moves around a post](docs/gyroscope.png) | ![A piston engine, cut open, with arrows for speed and acceleration](docs/slider-crank.png) |
| ![Two carts between three springs](docs/coupled-carts.png) | ![The cage rotor of an induction motor, with the current and the push on each bar](docs/induction-motor.png) |

## Status

Version 0.1, not on npm yet. The document format can still change. To try it, run the site from this repository:

```sh
git clone https://github.com/soezyxstt/stemblocks
cd stemblocks
pnpm install
pnpm dev
```

You need Node 22.18 or later and pnpm. The browser needs WebGL2.

## A block is one JSON document

It holds the model, the scene, the plots and the story, and no code. This one is complete:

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

The library solves the equations, frames the scene, draws it in 2D and 3D, makes the controls and writes the numbers. Before a document runs, it is checked: names, units, values that are not numbers, words that cover each other, and the physical laws under `checks`, which are tested over many settings.

## Use it in React

```tsx
import { StemBlock } from "@stemblocks/react";
import "@stemblocks/react/styles.css";
import doc from "@stemblocks/blocks/slider-crank.json";

export default function Page() {
  return <StemBlock doc={doc} />;
}
```

React 19 is required. The controls are built on [UI SDK](https://ui-sdk.dev), and the colours come from your shadcn/ui variables where you have them. You can also place the parts yourself:

```tsx
import { StemLink, StemPlayer, StemRoot, StemStage, StemValue } from "@stemblocks/react";

<StemRoot doc={doc}>
  <StemStage />
  <StemPlayer />
  <p>
    The piston is fastest <StemLink href="stem:slider-crank?t=0.207">here</StemLink>, at <StemValue name="v" />.
  </p>
</StemRoot>;
```

A server sends the first picture as SVG, so there is something to see before any script runs.

## Let an assistant use it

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

The tools run in the browser, next to the block. `registerStemTools()` offers them to a browser that supports WebMCP. In its answer, an assistant can link to a moment, a setting or a part: `[about two seconds later](stem:coupled-carts?t=2.24)`. Render such links with `StemLink`.

`onAsk` on `StemBlock` adds an "Ask about this moment" button and gives you the moment in words and numbers, to send with the question.

## Without a browser

A coding agent can write and check blocks from a terminal:

```sh
pnpm stem check my-block.json                       # names, units, physics, layout
pnpm stem render my-block.json -o out.png --t 1.2   # a picture with numbered parts
pnpm stem compute my-block.json "m*v^2/2" --t 1.2   # values of the model
pnpm stem patch my-block.json edit.json --write     # applies an edit if it passes
pnpm stem format spring                             # the format, one piece at a time
```

[skills/stemblocks/SKILL.md](skills/stemblocks/SKILL.md) teaches an agent to write a good block.

## The blocks

| Block | Topic |
| --- | --- |
| [Why hot and cold water should flow opposite ways](blocks/json/heat-exchanger.json) | heat transfer, heat exchangers |
| [Why a spinning wheel turns sideways and does not fall](blocks/json/gyroscope.json) | dynamics, gyroscope |
| [Where a beam sags, and where its stress peaks](blocks/json/beam-deflection.json) | mechanics of materials, bending |
| [Two carts trade their energy](blocks/json/coupled-carts.json) | mechanical vibration, two degrees of freedom |
| [This motor only pulls because it runs a little slow](blocks/json/induction-motor.json) | electric machines, induction motor |
| [A double integral stacks columns into slices, and slices into a volume](blocks/json/double-integral.json) | multivariable calculus, double integrals |
| [Smooth pucks only push along one line](blocks/json/collision.json) | dynamics, impact |
| [Turn a cut, and its stress moves around a circle](blocks/json/mohr-circle.json) | mechanics of materials, stress transformation |
| [Three still coils make a field that turns](blocks/json/rotating-field.json) | electric machines, three-phase |
| [Cosine and sine are two shadows of one turning arrow](blocks/json/complex-exponential.json) | complex numbers, Euler's formula |
| [Electrons arrive one by one, and still make stripes](blocks/json/double-slit.json) | modern physics, wave-particle duality |
| [An electron can get past a wall it cannot climb](blocks/json/tunnelling.json) | quantum mechanics, tunnelling |
| [Why the piston turns around faster at the top](blocks/json/slider-crank.json) | kinematics, machine dynamics |

## How it is built

- `packages/core`: the formula language, units, solver, scene, renderer, checker, agent tools and the command line. It has one small dependency, for cutting outlines into triangles.
- `packages/react`: the React components.
- `blocks`: the documents.
- `apps/site`: the site.

The renderer is written for this library and draws with WebGL2. Formulas become closures over typed arrays. A scene that does not move is not drawn again, and a block that is off the screen does not run.

## Contribute

New blocks are welcome. A block should explain one thing that students often get wrong. Read [AGENTS.md](AGENTS.md) for the commands and [DESIGN.md](DESIGN.md) for the look and the words. Then run:

```sh
pnpm check
pnpm test
```

## Licence

[MIT](LICENSE)
