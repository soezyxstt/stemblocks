# Changelog

This page covers the whole repository. From the first release on npm, each package has its own `CHANGELOG.md` too, made from the files in [.changeset](.changeset/README.md). All packages share one version number.

The document format can change in any 0.x version. Such a change is marked **Breaking**.

## 0.1.0

The first version. Not on npm yet.

- The document format: one JSON file with a model, a scene, plots and a story, and no code.
- Stories that ask before they show. The scene waits, the reader predicts, and then it runs (`ask`). `show` names what stands beside the scene in a beat.
- `@stemblocks/core`: formulas with units, a solver with events, fields along a line, WebGL2, SVG and pixel painters, a checker, tools for assistants and the command line.
- Circuits: eight parts that are solid in 3D and IEC symbols in 2D, and `flow` for moving charge.
- `@stemblocks/react`: components for React 19, with controls from UI SDK.
- `@stemblocks/mcp`: a server with which an assistant writes, checks, looks at and edits blocks.
- `@stemblocks/blocks`: twenty-three blocks about civil engineering, geomatics, mechanics, heat, circuits, electric machines, mathematics, chemistry and quantum physics. Each asks the reader to predict.
- Limits on the size of a document and on the work it can ask for. [SECURITY.md](SECURITY.md) describes them.
- A site with documentation, all blocks and elements, and a Studio. A skill for coding agents.
