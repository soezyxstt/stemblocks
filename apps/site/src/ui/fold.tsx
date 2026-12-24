import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "@ui-sdk/react/collapsible";
import type { ReactNode } from "react";

export type FoldProps = {
  /** Label shown in the button that opens and closes the fold. */
  summary: ReactNode;
  children: ReactNode;
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Keeps the panel mounted when closed. Off by default so closed content stays out of the DOM and focus order. */
  keepMounted?: boolean;
  className?: string;
  triggerClassName?: string;
  panelClassName?: string;
};

/**
 * Reusable disclosure that opens and closes its height smoothly in both directions,
 * clips overflow, rotates its chevron, can be interrupted mid-motion, and keeps closed
 * content unmounted (not focusable) unless `keepMounted` is set.
 */
export function Fold({
  summary,
  children,
  open,
  defaultOpen,
  onOpenChange,
  keepMounted,
  className,
  triggerClassName,
  panelClassName,
}: FoldProps) {
  return (
    <Collapsible
      className={className ? `fold ${className}` : "fold"}
      open={open}
      defaultOpen={defaultOpen}
      onOpenChange={onOpenChange}
    >
      <CollapsibleTrigger className={triggerClassName ? `fold-trigger ${triggerClassName}` : "fold-trigger"}>
        <svg className="fold-chevron" viewBox="0 0 16 16" aria-hidden="true">
          <path d="M6 3.5 11 8l-5 4.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <span>{summary}</span>
      </CollapsibleTrigger>
      <CollapsiblePanel className={panelClassName ? `fold-panel ${panelClassName}` : "fold-panel"} keepMounted={keepMounted}>
        <div className="fold-inner">{children}</div>
      </CollapsiblePanel>
    </Collapsible>
  );
}
