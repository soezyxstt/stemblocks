/** Small parts that only the docs use. Every export can be used in MDX without an import. */
import { lazy, type ReactNode } from "react";
import { ON_NPM } from "../site.ts";
import { CodeBlock, packages, snippet } from "../ui/code.tsx";
import { firstBlock } from "./first-block.ts";
import { spanish } from "./spanish.ts";

const LiveBlock = lazy(() => import("../ui/live.tsx").then((m) => ({ default: m.LiveBlock })));
export const StemLink = lazy(() => import("@stemblocks/react").then((m) => ({ default: m.StemLink })));
export const StemValue = lazy(() => import("@stemblocks/react").then((m) => ({ default: m.StemValue })));
export const Functions = lazy(() => import("./formulas.tsx").then((m) => ({ default: m.Functions })));
export const Fluids = lazy(() => import("./formulas.tsx").then((m) => ({ default: m.Fluids })));
export const Properties = lazy(() => import("./properties.tsx").then((m) => ({ default: m.Properties })));
export const Binders = lazy(() => import("./formulas.tsx").then((m) => ({ default: m.Binders })));

/** The block of the tutorial after so many steps. */
export const Tutorial = ({ step }: { step: number }) => <div className="wide"><LiveBlock doc={{ ...firstBlock(step), id: `spring-mass-${step}` }} still={`doc-first-${step}`} /></div>;

const NPM = packages(`pnpm add @stemblocks/core @stemblocks/react @stemblocks/blocks @ui-sdk/core@0.1.0-beta.26 @ui-sdk/react@0.1.0-beta.26`);
const PACK = snippet("sh", `# in the stemblocks folder
pnpm build
pnpm pack:all ~/stemblocks-packs`);
const USE = snippet("sh", `# in your project
npm install ~/stemblocks-packs/stemblocks-{core,react,blocks}-*.tgz @ui-sdk/core@0.1.0-beta.26 @ui-sdk/react@0.1.0-beta.26`);

/** How to get the packages. It changes to the npm command when ON_NPM in release.ts does. */
export function Install() {
  if (ON_NPM) return <CodeBlock code={NPM} />;
  return (
    <>
      <p>The packages are <strong>not on npm yet</strong>. Until then, build them and install the files:</p>
      <CodeBlock code={PACK} />
      <CodeBlock code={USE} wrap />
      <p>Use npm for this, even if your project uses another package manager. The packages depend on each other by version, and npm finds them among the files that you name.</p>
    </>
  );
}

/** Words that hold only until the packages are on npm, and words that hold from then on. ON_NPM in release.ts turns them round. */
export const BeforeNpm = ({ children }: { children: ReactNode }) => (ON_NPM ? null : children);
export const OnNpm = ({ children }: { children: ReactNode }) => (ON_NPM ? children : null);

const WORDS = { play: "Reproducir", pause: "Pausa", reset: "Restablecer", speed: "Velocidad", restart: "Empezar de nuevo", time: "Tiempo", settings: "Ajustes", view: "Vista", keys: "Espacio reproduce o pausa. Las flechas izquierda y derecha avanzan en el tiempo. Mayúsculas con una flecha gira la escena." };
/** The scene of the tutorial in another language. */
export const Spanish = () => <div className="wide" lang="es"><LiveBlock doc={spanish()} still="doc-spanish" locale="es" strings={WORDS} hide={["plots", "readouts"]} /></div>;
