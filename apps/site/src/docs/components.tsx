/** Small parts that only the docs use. Every export can be used in MDX without an import. */
import { lazy } from "react";
import { applyPatch, type StemDoc } from "@stemblocks/core";
import { ON_NPM } from "../site.ts";
import { CodeBlock, packages, snippet } from "../ui/code.tsx";
import { firstBlock } from "./first-block.ts";

const LiveBlock = lazy(() => import("../ui/live.tsx").then((m) => ({ default: m.LiveBlock })));
export const StemLink = lazy(() => import("@stemblocks/react").then((m) => ({ default: m.StemLink })));
export const StemValue = lazy(() => import("@stemblocks/react").then((m) => ({ default: m.StemValue })));
export const Functions = lazy(() => import("./formulas.tsx").then((m) => ({ default: m.Functions })));
export const Fluids = lazy(() => import("./formulas.tsx").then((m) => ({ default: m.Fluids })));
export const Properties = lazy(() => import("./properties.tsx").then((m) => ({ default: m.Properties })));
export const Binders = lazy(() => import("./formulas.tsx").then((m) => ({ default: m.Binders })));

/** The block of the tutorial after so many steps. */
export const Tutorial = ({ step }: { step: number }) => <div className="wide"><LiveBlock doc={{ ...firstBlock(step), id: `spring-mass-${step}` }} /></div>;

const NPM = packages(`pnpm add @stemblocks/core @stemblocks/react @stemblocks/blocks @ui-sdk/core@0.1.0-beta.26 @ui-sdk/react@0.1.0-beta.26`);
const PACK = snippet("sh", `# in the stemblocks folder
pnpm build
pnpm pack:all ~/stemblocks-packs`);
const USE = snippet("sh", `# in your project
npm install ~/stemblocks-packs/stemblocks-{core,react,blocks}-*.tgz @ui-sdk/core@0.1.0-beta.26 @ui-sdk/react@0.1.0-beta.26`);

/** How to get the packages. It changes to the npm command when ON_NPM in site.ts does. */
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

const WORDS = { play: "Reproducir", pause: "Pausa", reset: "Restablecer", speed: "Velocidad", restart: "Empezar de nuevo", time: "Tiempo", settings: "Ajustes", view: "Vista", keys: "Espacio reproduce o pausa. Las flechas izquierda y derecha avanzan en el tiempo. Mayúsculas con una flecha gira la escena." };
function spanish(): StemDoc {
  const { story: _, ...doc } = applyPatch(firstBlock(4), {
    id: "docs-spanish",
    title: { en: "The spring always pulls to the middle", es: "El resorte siempre tira hacia el centro" },
    about: { en: "A block slides on a smooth table. One swing takes {T:2}.", es: "Un bloque se desliza sobre una mesa lisa. Una oscilación dura {T:2}." },
    params: { m: { label: { en: "Mass", es: "Masa" } }, k: { label: { en: "Stiffness", es: "Rigidez del resorte" } }, A: { label: { en: "Start", es: "Posición inicial" } } },
    nodes: { force: { label: { en: "force", es: "fuerza" } } },
  });
  return doc as StemDoc;
}
/** The scene of the tutorial in another language. */
export const Spanish = () => <div className="wide" lang="es"><LiveBlock doc={spanish()} locale="es" strings={WORDS} hide={["plots", "readouts"]} /></div>;
