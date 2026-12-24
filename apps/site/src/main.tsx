import "@fontsource/b612/latin-400.css";
import "@fontsource/b612/latin-700.css";
import "@fontsource/b612-mono/latin-400.css";
import "./site.css";
import "@stemblocks/react/styles.css";
import { lazy, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { Mark } from "./mark.tsx";

const Home = lazy(() => import("./home.tsx"));
const BlockPage = lazy(() => import("./page.tsx"));

const id = new URLSearchParams(location.search).get("b");
createRoot(document.getElementById("root")!).render(
  <>
    <header className="bar">
      <a className="mark" href="./"><Mark />StemBlocks</a>
      <nav aria-label="Site">
        <a href="./#blocks">Blocks</a>
        <a href="./#text">Linked text</a>
        <a href="./#use">Get started</a>
        <a href="https://github.com/soezyxstt/stemblocks">GitHub</a>
      </nav>
    </header>
    <Suspense fallback={<main className="wait" />}>{id ? <BlockPage id={id} /> : <Home />}</Suspense>
    <footer className="foot">
      <p>StemBlocks is open source under the MIT licence.</p>
    </footer>
  </>,
);
