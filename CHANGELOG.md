# Changelog

This page covers the whole repository. From the first release on npm, each package has its own `CHANGELOG.md` too, made from the files in [.changeset](.changeset/README.md). All packages share one version number.

The document format can change in any 0.x version. Such a change is marked **Breaking**.

## 0.1.0

The first version. Not on npm yet.

- `@stemblocks/data`, `stemblocks data` and `stem_data` look up physical properties of 428 materials, fluids, elements and constants, with units, conditions and sources. `--curve T` writes a property as a function of temperature.
- The document format: one JSON file with a model, a scene, plots and a story, and no code.
- Stories that ask before they show. The scene waits, the reader predicts, and then it runs (`ask`). `show` names what stands beside the scene in a beat.
- `@stemblocks/core`: formulas with units, a solver with events, fields along a line, WebGL2, SVG and pixel painters, a checker, tools for assistants and the command line.
- Circuits: eight parts that are solid in 3D and IEC symbols in 2D, and `flow` for moving charge.
- Plants: pumps, compressors, turbines, boilers, evaporators, condensers, valves and tanks with ports, a `loop` that places them, pipes that find their way, and a `tracer` that moves in the scene and on a chart at once.
- A frame of its own for phones, so that words fit in the picture. `stemblocks render --phone` draws it.
- A legend under the picture with the name and the value of each force, velocity and heat. It makes itself.
- Controls and legend in the box of the picture, each with a button that folds it. Sliders have a field to type in.
- `ui` places every part of the interface: on the scene, in its box, beside it, above or below, at any size. Readers can drag what floats.
- Functions from a table of points: `table` in `fns`.
- Properties of water, steam and R134a in formulas, such as `water_h(P, T)`.
- Charts with a closed loop, an own `x` for each curve, and named points.
- `@stemblocks/react`: components for React 19, with controls from UI SDK.
- `@stemblocks/mcp`: a server with which an assistant writes, checks, looks at and edits blocks.
- `@stemblocks/blocks`: twenty-five blocks about civil engineering, geomatics, mechanics, heat, circuits, electric machines, mathematics, chemistry and quantum physics. Each asks the reader to predict.
- Limits on the size of a document and on the work it can ask for. [SECURITY.md](SECURITY.md) describes them.
- A site with documentation, all blocks and elements, and a Studio. A skill for coding agents.
