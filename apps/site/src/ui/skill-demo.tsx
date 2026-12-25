import "@stemblocks/react/styles.css";
import "../styles/live.css";
import type { StemDoc } from "@stemblocks/core";
import { StemPlayer, StemRoot, StemStage, useStem } from "@stemblocks/react";
import { SegmentedControl, SegmentedControlIndicator, SegmentedControlItem } from "@ui-sdk/react/segmented-control";
import { use, useEffect, useState } from "react";
import { needs } from "../needs.ts";

/** Example of a block written without reading SKILL.md: floating spring, inverted force arrow, clipping block, no checks. */
const BEFORE_DOC: StemDoc = {
  stem: 1,
  id: "skill-example",
  title: "Spring block (without the skill)",
  about: "An example before the agent reads the skill.",
  params: {
    m: { value: 1, min: 0.5, max: 3, step: 0.1, label: "Mass", unit: "kg" },
    k: { value: 40, min: 10, max: 80, step: 5, label: "Stiffness", unit: "N/m" },
  },
  states: {
    x: { init: 0.12, rate: "v", unit: "m" },
    v: { init: 0, rate: "-k*x/m", unit: "m/s" },
  },
  time: { duration: 4 },
  view: { mode: "3d", aspect: 1.75, yaw: -20, pitch: 18 },
  nodes: {
    table: { type: "box", at: [0, -0.02, 0], size: [0.84, 0.04, 0.24], material: "graphite" },
    wall: { type: "box", at: [-0.4, 0.07, 0], size: [0.04, 0.14, 0.24], material: "graphite" },
    block: { type: "box", at: ["x + 0.06", 0.02, 0], size: [0.12, 0.1, 0.12], material: "graphite" },
    spring: { type: "spring", from: [-0.38, 0.09, 0], to: ["x - 0.06", 0.09, 0], r: 0.024, material: "graphite" },
    force: { type: "arrow", at: ["x + 0.06", 0.11, 0], vec: ["k*x", 0], len: 0.024, tone: "muted", label: "F" },
  },
};

/** Example after the agent runs checks, inspects renders, and fixes geometry, sign and materials. */
const AFTER_DOC: StemDoc = {
  stem: 1,
  id: "skill-example",
  title: "Spring block (after correction)",
  about: "The same block after the agent follows the skill.",
  params: {
    m: { value: 1, min: 0.5, max: 3, step: 0.1, label: "Mass", unit: "kg" },
    k: { value: 40, min: 10, max: 80, step: 5, label: "Stiffness", unit: "N/m" },
  },
  states: {
    x: { init: 0.12, rate: "v", unit: "m" },
    v: { init: 0, rate: "-k*x/m", unit: "m/s" },
  },
  vars: {
    E: { expr: "m*v^2/2 + k*x^2/2", unit: "J" },
  },
  time: { duration: 4 },
  view: { mode: "3d", aspect: 1.75, yaw: -20, pitch: 18 },
  nodes: {
    table: { type: "box", at: [0, -0.02, 0], size: [0.84, 0.04, 0.24], material: "wood" },
    wall: { type: "box", at: [-0.4, 0.07, 0], size: [0.04, 0.14, 0.24], material: "graphite" },
    block: { type: "box", at: ["x + 0.06", 0.05, 0], size: [0.12, 0.1, 0.12], material: "aluminium" },
    spring: { type: "spring", from: [-0.38, 0.05, 0], to: ["x", 0.05, 0], r: 0.024, material: "steel" },
    force: { type: "arrow", at: ["x + 0.06", 0.13, 0], vec: ["-k*x", 0], len: 0.024, tone: "force", label: "force" },
  },
  checks: [{ about: "Energy stays constant", expr: "E", constant: true }],
};

function AutoPlay() {
  const stem = useStem();
  useEffect(() => {
    stem.seek(0.25);
    if (!stem.calm) stem.play();
  }, [stem]);
  return null;
}

export function SkillDemo() {
  use(needs([BEFORE_DOC, AFTER_DOC]));
  const [after, setAfter] = useState(true);
  return (
    <div className="skill-demo">
      <div className="skill-demo-bar">
        <span className="skill-demo-note">Example</span>
        <SegmentedControl className="skill-toggle" aria-label="Before and after the skill" value={after ? "after" : "before"} onValueChange={(v) => v && setAfter(v === "after")}>
          <SegmentedControlIndicator />
          <SegmentedControlItem value="before">Without the skill</SegmentedControlItem>
          <SegmentedControlItem value="after">After correction</SegmentedControlItem>
        </SegmentedControl>
      </div>
      <StemRoot doc={after ? AFTER_DOC : BEFORE_DOC}>
        <AutoPlay />
        <figure data-slot="stem">
          <StemStage />
          <StemPlayer />
        </figure>
      </StemRoot>
      <p className="skill-demo-caption">
        {after
          ? "After correction: the spring joins wall to block, the block sits on the table, the force pulls towards the centre, and energy conservation is checked."
          : "Without the skill: the spring stops short of the block, the block sinks into the table, the force arrow points the wrong way, and nothing is checked."}
      </p>
    </div>
  );
}
