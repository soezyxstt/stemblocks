import { Component, lazy, Suspense, type ComponentType, type ReactNode } from "react";
import { head } from "../site.ts";
import { all } from "../needs.ts";
import { useHydrated } from "../ui/hooks.ts";

/** src/studio/index.tsx has the studio as its default export. It runs only in the browser. */
const found = Object.values(import.meta.glob<{ default: ComponentType }>("../studio/index.tsx")).at(0);
const Studio = found && lazy(() => all().then(found));

export const meta = () => head("/studio", "Studio", "Build and edit a StemBlocks model in the browser, by hand or by writing what you want.");
export default function StudioPage() {
  const here = useHydrated();
  const wait = <main id="main" className="page"><h1>Studio</h1><p>{Studio ? "Loading the studio." : "The studio is not here yet."}</p></main>;
  if (!Studio || !here) return wait;
  return <Broken><Suspense fallback={wait}><Studio /></Suspense></Broken>;
}
class Broken extends Component<{ children: ReactNode }, { error: Error | null }> {
  override state: { error: Error | null } = { error: null };
  static getDerivedStateFromError = (error: Error) => ({ error });
  override render() {
    const { error } = this.state;
    return error ? <main id="main" className="page"><h1>The studio stopped</h1><p>{error.message}. Load the page again to go on.</p></main> : this.props.children;
  }
}
