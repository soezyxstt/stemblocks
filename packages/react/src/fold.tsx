"use client";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "@ui-sdk/react/collapsible";
import type { ComponentProps, ReactNode } from "react";

export type StemFoldProps = {
  /** Trigger contents (button label and icon). */
  trigger: ReactNode;
  children: ReactNode;
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Extra props passed to the trigger button (such as `data-kind="more"`). */
  triggerProps?: Omit<ComponentProps<typeof CollapsibleTrigger>, "children"> & { "data-kind"?: string };
  /** Extra props passed to the panel container (such as `data-slot="stem-rest"`). */
  panelProps?: Omit<ComponentProps<typeof CollapsiblePanel>, "children">;
} & Omit<ComponentProps<typeof Collapsible>, "children" | "open" | "defaultOpen" | "onOpenChange">;

/**
 * Reusable smooth disclosure for StemBlocks panels.
 * Animates height and opacity in both directions via @ui-sdk/react Collapsible,
 * unmounting closed children so hidden plots and readouts do no work.
 */
export function StemFold({ trigger, children, open, defaultOpen, onOpenChange, triggerProps, panelProps, ...props }: StemFoldProps) {
  return (
    <Collapsible open={open} defaultOpen={defaultOpen} onOpenChange={onOpenChange} {...props}>
      <CollapsibleTrigger data-slot="button" {...triggerProps}>{trigger}</CollapsibleTrigger>
      <CollapsiblePanel {...panelProps}>
        <div data-slot="stem-fold-inner">{children}</div>
      </CollapsiblePanel>
    </Collapsible>
  );
}
