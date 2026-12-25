import "@stemblocks/react/styles.css";
import "../styles/live.css";
import "../styles/home.css";
import { lazy, Suspense } from "react";
import { docOf, engineDoc } from "../blocks.ts";
import { head } from "../site.ts";

// The models come after the page: all words are there without them
const live = () => import("../home/live.ts");
// Hydration otherwise suspends in turn on each chapter's document.
if (typeof document !== "undefined") {
  void Promise.all([engineDoc(), docOf("coupled-carts"), docOf("contours")]).catch(() => {});
  void live().catch(() => {});
}
const Machine = lazy(() => live().then((m) => ({ default: m.Machine })));
const Agent = lazy(() => live().then((m) => ({ default: m.Agent })));
const Kit = lazy(() => live().then((m) => ({ default: m.Kit })));
const List = lazy(() => live().then((m) => ({ default: m.List })));
const Starter = lazy(() => live().then((m) => ({ default: m.Starter })));

export const meta = () => head("/", "StemBlocks: interactive physics models for React", "StemBlocks is an open source React 19 library for physics models. Edit the JSON for a spring or see how an AI tutor changes a model of two carts.");

/** Each chapter wakes up by itself, so that the header and the first scene do not wait for the others. */
export default function Home() {
  return (
    <main id="main" className="home" tabIndex={-1}>
      <Suspense><Machine /></Suspense>
      <Suspense><Agent /></Suspense>
      <Suspense><Kit /></Suspense>
      <Suspense><List /></Suspense>
      <Suspense><Starter /></Suspense>
    </main>
  );
}
