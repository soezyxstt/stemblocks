// Every entry of the packages, so that a fault in a type that no page uses is found too (skipLibCheck is off)
import * as core from "@stemblocks/core";
import * as agent from "@stemblocks/core/agent";
import * as node from "@stemblocks/core/node";
import * as still from "@stemblocks/core/still";
import * as svg from "@stemblocks/core/svg";
import * as webgl from "@stemblocks/core/webgl";
import schema from "@stemblocks/core/schema.json" with { type: "json" };
import doc from "@stemblocks/blocks/gyroscope.json" with { type: "json" };
import * as data from "@stemblocks/data";
import * as mcp from "@stemblocks/mcp";

for (const [name, entry] of Object.entries({ core, agent, node, still, svg, webgl, data, mcp })) if (!Object.keys(entry).length) throw new Error(`${name} exports nothing`);
if (!schema || doc.id !== "gyroscope") throw new Error("A JSON file is not what it should be");
console.log("All entries load");
