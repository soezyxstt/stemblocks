# Working on this repository

StemBlocks turns a JSON document into an interactive physics model. Read [DESIGN.md](DESIGN.md) before you change anything a reader sees, and [skills/stemblocks/SKILL.md](skills/stemblocks/SKILL.md) before you write or edit a block.

## Commands

| Command | What it does |
| --- | --- |
| `pnpm dev` | The site, with all blocks |
| `pnpm check` | Checks every block: names, units, physics, layout |
| `pnpm test` | Tests of the core, about 5 seconds |
| `pnpm stem <command>` | The command line. `pnpm stem help` lists it |
| `pnpm typecheck`, `pnpm build` | TypeScript for the whole repository, and the packages |

Node runs the TypeScript sources directly. So write only syntax that can be erased (no `enum`, no parameter properties), and import with the `.ts` ending.

## Where things are

| File in `packages/core/src` | Holds |
| --- | --- |
| `spec.ts` | The document format. Everything else about the format is made from it: validation, `schema.json`, the help of the command line |
| `expr.ts`, `units.ts` | Formulas, and their units |
| `special.ts` | erf, gamma, Bessel functions and the exponential integral, for formulas |
| `svd.ts` | The singular value decomposition of a list that holds a table, for formulas |
| `fluids.ts` | Properties of water, steam and R134a, for formulas |
| `model.ts`, `field.ts` | Time: the solver with events, and fields along a line |
| `scene.ts`, `geo.ts` | From nodes to shapes. Draws the basic shapes and marks itself |
| `drawn.ts` | The 2D look of solid shapes: even colours, edges, and the symbols of a spring and a damper |
| `vocab.ts`, `vocabularies.ts` | The interface of a vocabulary, and the table of all of them |
| `parts.ts`, `walk.ts` | Own parts of a document: written out once before anything is compiled. `walk.ts` goes through its formulas, texts and names |
| `style.ts`, `look.ts` | Own styles, tones and colour maps; the themes, materials, finishes and maps of the format |
| `layout.ts`, `arrange.ts` | Rows, columns, grids, places beside a node, and parts placed by their lines. The first decides who places what, the second measures the scene and writes the places |
| `float.ts` | Free room for panels that float on the scene |
| `form.ts`, `place.ts` | Builders for fields of a node, and places of nodes and ports. Vocabularies use both |
| `circuit.ts`, `signal.ts` | Circuits; electronics, logic, control and wires |
| `structure.ts`, `graph.ts` | Joints, supports and loads; graphs, arrays and their algorithms |
| `living.ts`, `nerve.ts` | Whole cells with organelles, ions on both sides of a membrane, blood in a vessel; a neuron and its travelling spike |
| `events.ts`, `queue.ts` | Runs of queues from event to event; the line, its servers and the schedule |
| `marking.ts`, `polar.ts` | Shaded regions, error bars and box plots; round charts |
| `basics.ts`, `streams.ts`, `bars.ts`, `bulb.ts`, `figures.ts`, `brush.ts` | Everyday parts: bucket, wheel and piston; particles and falling jets; bars in the scene; a lamp; people and vehicles; the shapes and strokes all of them draw with |
| `compartment.ts`, `ground.ts`, `matter.ts` | Pools, body and reactors; earth and sea; atoms, molecules and crystals |
| `section.ts`, `slices.ts` | Curves of x that are sampled where they bend, and slabs between two; the slices of a slope |
| `granular.ts`, `grains.ts` | Sand and soil as grains: the physics of the discs; the node, its kept runs and its picture |
| `optics.ts` | Lenses, mirrors, prisms, slabs, fibres, apertures, polarizers, eye, camera, traced rays, wavefronts and polarization |
| `plant.ts` | Pumps, turbines, boilers and pipes: ports, loops and looks |
| `process.ts`, `labware.ts` | Process units; laboratory apparatus |
| `apparatus.ts`, `fittings.ts` | What both draw with: outlines and their volumes, mixtures as dots, the pen for both looks; kinds of valves and tanks, stream lines |
| `fieldmap.ts` | Maps of a quantity over a region: colours, contour lines, arrows and streamlines |
| `probe.ts` | Probes and sensors: what they read, their looks, and how a hand moves them |
| `cut.ts` | Cutaways: planes and wedges, the closed face and its hatching. `webgl.ts` does the same for each pixel |
| `marks.ts` | Ghosts, centre of mass, pivots and nodes, projections and free-body diagrams |
| `axes.ts` | Systems of coordinates, points in them, the complex plane and phasors |
| `plot.ts`, `chart.ts` | Charts: the values of the curves, and where everything stands in pixels |
| `dodge.ts` | Names of arrows that step aside, and the gap in the line of a dimension |
| `text.ts`, `tidy.ts` | Words, numbers and maths, and a 0 where only rounding is left |
| `webgl.ts`, `svg.ts`, `raster.ts` | Three painters: the browser, the server, the command line |
| `guess.ts` | Questions that are answered by a drawing or a mark: their numbers, the reply, the blank part of the chart, and their checks |
| `target.ts` | The mark on the scene that a hand or the arrow keys move |
| `stem.ts` | A running block: time, parameters, camera, story, edits |
| `pin.ts` | A pinned setting to compare with: its model, its pale parts in the scene and its curves |
| `ensemble.ts`, `ensemblecheck.ts` | Many runs of the model beside the live one: their settings, models, curves and pale parts; their checks |
| `pace.ts` | How many pixels a moving picture gets on a slow device |
| `outline.ts` | The dashed edge of a pinned part where the live scene covers it |
| `facing.ts`, `mini.ts` | Looks from the front, the top and the side; the small second picture, its names and its eye |
| `cuttab.ts`, `cuthands.ts` | A cut that is pulled by a tab on its rim: from the plane back to its parameter, and its checks; the pointer, the keys and the words |
| `loupe.ts`, `loupehands.ts`, `loupecheck.ts` | A zoom lens: a group whose parts are drawn in a round picture beside the object, for every painter; its ring under a hand; its checks |
| `tip.ts`, `tiphands.ts` | An arrow that is dragged by its end: from the arrow back to its parameters, and its checks; the ring, the pointer, the keys and the words |
| `shown.ts` | Units on the screen: what each is made of, the others it can be shown in, readings against differences, and the change of a value on its way to the reader |
| `check.ts`, `sight.ts` | The checker; whether play and each control change what a reader sees |
| `saycheck.ts` | Numbers in the story that are named as an end while they still move |
| `agent.ts` | What an assistant can read and do |

`packages/react/src` has the components, one file for each kind of part. `blocks/json` has the documents.

`packages/studio/src` is the Studio. The site (`apps/site/src/studio.tsx`) and the desktop app (`apps/desktop`) both show it, and give it what they have through `host/host.ts`. So a change to the Studio is made once. Never import from `apps` there.

`apps/desktop/src-tauri` is the Rust side of the app: files, windows, and the MCP server (`rmcp`) through which Claude Code, Codex, Antigravity and OpenCode use the tools in `packages/studio/src/ai/tools.ts`. `packages/studio/src/host/agents.ts` is the contract between the two.

## How to add a vocabulary

A vocabulary is the node types of one field of study. It takes one new file and one line:

1. Write `packages/core/src/<field>.ts` and export a `Vocab` from it. `vocab.ts` explains every member. Only `name`, `types` and `draw` are needed. `compartment.ts` is a good example.
2. Import it in `vocabularies.ts` and add it to `VOCABS`.

`spec.ts`, `scene.ts`, `legend.ts` and the Studio look the types up in that table. Do not name a field of study there. If the interface lacks something, add an optional member to `Vocab`.

- Describe fields with the builders of `form.ts`. Mark a field that names another node with `node`, so that renaming in the Studio follows it. `start` and `with` say what a new node looks like there.
- Give `ports` and `place` when lines can join it, and `legend` when it shows a quantity. A row needs a name and a unit.
- Import no values from `spec.ts`, `scene.ts`, `model.ts` or `vocabularies.ts`. They import you.
- `draw` runs for every frame. Keep buffers with `home` or `stay`.
- Draw both looks (see below), and give each type a demo in `apps/site/src/elements/demos.ts`. The tests ask for it.
- Then write the schema again, add tests in `packages/core/test`, a section in the skill, and a block.

## Every element has a 2D look

The 2D view is a drawing, not the solid seen from the front. This holds for every new node type, in a new vocabulary or an old one. `flat` in the kit goes from 0 (3D) to 1 (2D). Take the first of these that fits:

1. **A standard symbol,** when the field has one: a zigzag for a spring, two lines for a capacitor, a triangle for a valve. Draw it with `kit.stroke`, and fade the solid out with `1 - flat`. `circuit.ts` is a good example.
2. **A flat section or outline,** when the inside matters: a tank with its level, a cell with its parts. `compartment.ts` is a good example.
3. **The outline that comes by itself.** `scene.ts` gives each solid shape an even colour and an edge in 2D. This is enough for a thing without a symbol, such as a wheel or a car.

The reader sees the way from the one look to the other. By default the scene does it for you: it fades from the look at `flat` 0 into the look at 1. Name a type in `turns` of its vocabulary only when it can do better by itself, such as a relief that sinks into a map. Then let `flat` change things bit by bit, with `mix(a, b, flat)` and never `flat > 0.5 ? a : b`.

`packages/core/test/flat.test.ts` draws the demo of every type. It fails when a type has no demo, shows nothing in 2D, still has light and shade there, or leaps anywhere on the way: shapes, colours, lines and words are compared at nine places. A type that relies on way 3 must be in the list `BY_ITSELF` of that test. Add it only after you made sure that no standard symbol exists. Then look at it: `pnpm stem render <file> --view 2d`.

## Rules

- A document is data. Never let it carry code, HTML or a URL that is loaded.
- After a change in `spec.ts`, write the schema again: `pnpm stem schema > packages/core/schema.json`.
- Numbers that a reader sees come from the model. Do not type them into a text.
- Reuse buffers in renderer and solver loops. Scene items still allocate each frame. Measure hot-path changes and avoid adding allocations per point, copy or solver stage.
- The core has one dependency. Think twice before you add another.
- A new block needs `checks` that would fail if the physics were wrong, a story, and a change worth trying in `apps/site/src/blocks.ts`.
- Look at what you made. `pnpm stem render <file> --beat <id>` draws a beat, and the site shows the real thing.
