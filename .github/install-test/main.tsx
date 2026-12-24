import { createRoot } from "react-dom/client";
import { StemBlock } from "@stemblocks/react";
import "@stemblocks/react/styles.css";
import doc from "@stemblocks/blocks/slider-crank.json";

createRoot(document.getElementById("root")!).render(<StemBlock doc={doc} />);
