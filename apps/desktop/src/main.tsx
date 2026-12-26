import "@ui-sdk/core/layer.css";
import "@stemblocks/studio/base.css";
import "@stemblocks/studio/controls.css";
import "./desktop.css";
import Studio from "@stemblocks/studio";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { host } from "./host.ts";

document.documentElement.dataset.ready = "";
createRoot(document.getElementById("root")!).render(<StrictMode><Studio host={host} /></StrictMode>);
