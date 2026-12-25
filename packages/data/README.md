# @stemblocks/data

Physical constants, conversion factors and properties for StemBlocks: fluids, solids, soils, elements, planets and more. Each value names its source and the condition it holds for. See [SOURCES.md](SOURCES.md).

```sh
npx stemblocks data "g, R, k_B, c, epsilon_0"
npx stemblocks data 100 psi in kPa
npx stemblocks data "aluminum yield"
npx stemblocks data gas/air --kelvin 300
npx stemblocks data gas/air --property mu --curve T --as air_mu --into block.json --write
```

```js
import { data } from "@stemblocks/data";

const air = await data("gas/air", { kelvin: 300 });
```

The values are for teaching. For a design that people rely on, use the data sheet of the material you have.
