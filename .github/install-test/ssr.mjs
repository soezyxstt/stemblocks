import { createElement } from "react";
import { prerender } from "react-dom/static";
import { StemBlock } from "@stemblocks/react";
import doc from "@stemblocks/blocks/slider-crank.json" with { type: "json" };
const { prelude } = await prerender(createElement(StemBlock, { doc }));
const html = await new Response(prelude).text();
console.log(html.length, "characters,", (html.match(/<path/g) ?? []).length, "paths, title:", html.includes(doc.title));
if (!html.includes("<svg")) throw new Error("No picture in the HTML from the server");
