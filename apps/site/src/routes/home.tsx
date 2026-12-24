import "@stemblocks/react/styles.css";
import "../styles/live.css";
import "../styles/home.css";
import { lazy } from "react";
import { docOf, entries, engineDoc } from "../blocks.ts";
import { head } from "../site.ts";

// The models come after the page: all words are there without them
const live = () => import("../home/live.ts");
// Hydration otherwise suspends in turn on each chapter's document.
if (typeof document !== "undefined") {
  void Promise.all([engineDoc(), docOf("coupled-carts"), docOf(entries[0].id)]).catch(() => {});
  void live().catch(() => {});
}
const Machine = lazy(() => live().then((m) => ({ default: m.Machine })));
const Agent = lazy(() => live().then((m) => ({ default: m.Agent })));
const List = lazy(() => live().then((m) => ({ default: m.List })));
const Starter = lazy(() => live().then((m) => ({ default: m.Starter })));

export const meta = () => head("/", "StemBlocks: working physics models in React", "One JSON document becomes a physics model that students play, stop and take apart. Made to be written and edited by AI agents. Open source, for React 19.");

export default function Home() {
  return (
    <main id="main" className="home" tabIndex={-1}>
      <Machine />
      <Agent />
      <List />
      <Starter />
    </main>
  );
}
