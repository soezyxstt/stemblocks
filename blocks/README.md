# @stemblocks/blocks

The finished models of [StemBlocks](https://github.com/soezyxstt/stemblocks), one JSON document each: machines, circuits, fluids, heat, structures, waves, chemistry, statistics and more. [All blocks with their titles](https://github.com/soezyxstt/stemblocks#the-blocks).

```sh
npm install @stemblocks/blocks
```

```tsx
import { StemBlock } from "@stemblocks/react";
import doc from "@stemblocks/blocks/slider-crank.json";

export const Engine = () => <StemBlock doc={doc} />;
```

A document is data, so you can copy one from `node_modules/@stemblocks/blocks/json` and change it. `npx stemblocks check my-block.json` from [`@stemblocks/core`](https://www.npmjs.com/package/@stemblocks/core) tests the result.

In plain Node, import with `with { type: "json" }`. The texts are in English. Licence: MIT.
