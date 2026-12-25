# @stemblocks/core

The engine of [StemBlocks](https://github.com/soezyxstt/stemblocks): it solves, checks and draws interactive physics models that are written as one JSON document. It has no React in it. For a page with a player, a story and controls, use [`@stemblocks/react`](https://www.npmjs.com/package/@stemblocks/react).

```sh
npm install @stemblocks/core @stemblocks/blocks
```

## The command line

It needs Node 22.18 or later, and no browser.

```sh
npx stemblocks check my-block.json                       # names, units, physics, layout
npx stemblocks render my-block.json --beats -o out.png   # every step of the story as a picture
npx stemblocks compute my-block.json "m*v^2/2" --t 1.2   # values of the model
npx stemblocks format spring                             # the format, one piece at a time
npx stemblocks data 100 psi in kPa                       # constants, materials and units
npx stemblocks help
```

Run it in a project where this package is installed. Elsewhere, write `npx -p @stemblocks/core stemblocks`: the name `stemblocks` alone is another package for npm.

## A scene on a page

```ts
import { mountStage, Stem, type StemDoc } from "@stemblocks/core";
import doc from "@stemblocks/blocks/gyroscope.json";

const stem = new Stem(doc as unknown as StemDoc);
mountStage(stem, document.querySelector<HTMLElement>("#scene")!);
stem.play();
```

The element needs a height.

## Entries

| Entry | What is in it |
| --- | --- |
| `@stemblocks/core` | A running block, patches, and the scene in the browser |
| `@stemblocks/core/agent` | Tools with which an assistant reads and moves a block, and the checker |
| `@stemblocks/core/svg` | A moment as SVG |
| `@stemblocks/core/node` | A moment as PNG, and the checker. For Node only |
| `@stemblocks/core/schema.json` | The JSON Schema of a document |

`./still` and `./webgl` are for the library itself and can change without notice. The package is ESM only and has its types with it. While the version is 0.x, the document format can change.

[Documentation](https://github.com/soezyxstt/stemblocks#documentation). Licence: MIT. Outlines of characters in the command line come from two fonts with [licences of their own](THIRD-PARTY.md).
