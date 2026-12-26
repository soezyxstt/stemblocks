import { useState, type ReactNode } from "react";
import type { Picture as Pic } from "../ai/types.ts";
import { Window } from "../dialogs.tsx";

/** Pictures behind a button. A press shows them large. */
export function Picture({ pictures, title, label, children, className }: { pictures: readonly Pic[]; title: string; label: string; children: ReactNode; className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={className} aria-label={label} title={label} onClick={() => setOpen(true)}>{children}</button>
      <Window title={title} open={open} onOpenChange={setOpen} wide>
        <div className="st-large">{pictures.map((p, i) => <img key={i} src={srcOf(p)} alt={pictures.length > 1 ? `${title}, page ${i + 1}` : title} />)}</div>
      </Window>
    </>
  );
}
export const srcOf = (p: Pic) => `data:${p.mime};base64,${p.base64}`;
