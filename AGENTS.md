# Working on this repository

StemBlocks turns a JSON document into a physics model that a reader can play, turn, take apart and change. Read [DESIGN.md](DESIGN.md) before you change anything a reader sees, and [skills/stemblocks/SKILL.md](skills/stemblocks/SKILL.md) before you write or edit a block.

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
| `fluids.ts` | Properties of water, steam and R134a, for formulas |
| `model.ts`, `field.ts` | Time: the solver with events, and fields along a line |
| `scene.ts`, `geo.ts` | From nodes to shapes |
| `plant.ts` | Pumps, turbines, boilers and pipes: ports, loops and looks |
| `fieldmap.ts` | Maps of a quantity over a region: colours, contour lines, arrows, streamlines and probes |
| `webgl.ts`, `svg.ts`, `raster.ts` | Three painters: the browser, the server, the command line |
| `stem.ts` | A running block: time, parameters, camera, story, edits |
| `check.ts` | The checker |
| `agent.ts` | What an assistant can read and do |

`packages/react/src` has the components, one file for each kind of part. `blocks/json` has the documents.

## Rules

- A document is data. Never let it carry code, HTML or a URL that is loaded.
- After a change in `spec.ts`, write the schema again: `pnpm stem schema > packages/core/schema.json`.
- Numbers that a reader sees come from the model. Do not type them into a text.
- Reuse buffers in renderer and solver loops. Scene items still allocate each frame. Measure hot-path changes and avoid adding allocations per point, copy or solver stage.
- The core has one dependency. Think twice before you add another.
- A new block needs `checks` that would fail if the physics were wrong, a story, and a change worth trying in `apps/site/src/blocks.ts`.
- Look at what you made. `pnpm stem render <file> --beat <id>` draws a beat, and the site shows the real thing.
