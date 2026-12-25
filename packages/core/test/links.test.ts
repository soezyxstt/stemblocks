import assert from "node:assert/strict";
import test from "node:test";
import { describe, moment } from "../src/agent.ts";
import { compileBlock, compiled } from "../src/block.ts";
import { check } from "../src/check.ts";
import { describeLinks, seriesKey, termReadings } from "../src/links.ts";
import { Stem, UNFOCUSED } from "../src/stem.ts";
import { checkTex, math, texText } from "../src/text.ts";
import type { Issue, StemDoc } from "../src/types.ts";

function coupledDoc(overrides: Partial<StemDoc> = {}): StemDoc {
  return {
    stem: 1,
    id: "linked-carts",
    title: "Linked carts",
    about: "Two carts joined by a middle spring.",
    params: {
      m: { value: 2, min: 1, max: 4, unit: "kg", tex: "m" },
      k: { value: 200, min: 80, max: 400, unit: "N/m", tex: "k" },
      kc: { value: 30, min: 5, max: 200, unit: "N/m", tex: "k_c" },
      c: { value: 0, min: 0, max: 2, unit: "N*s/m", tex: "c" },
      A: { value: 0.06, min: 0.02, max: 0.07, unit: "m", tex: "A" },
    },
    vars: {
      a1: { expr: "(-k*x1 + kc*(x2 - x1) - c*v1)/m", unit: "m/s^2" },
      a2: { expr: "(-k*x2 - kc*(x2 - x1) - c*v2)/m", unit: "m/s^2" },
      E1: { expr: "m*v1^2/2 + k*x1^2/2", unit: "J", label: "Left energy" },
      E2: { expr: "m*v2^2/2 + k*x2^2/2", unit: "J", label: "Right energy" },
      Ec: { expr: "kc*(x2 - x1)^2/2", unit: "J", label: "Middle spring energy" },
    },
    states: {
      x1: { init: "A", rate: "v1", unit: "m", tex: "x_1" },
      v1: { init: 0, rate: "a1", unit: "m/s", tex: "v_1" },
      x2: { init: 0, rate: "v2", unit: "m", tex: "x_2" },
      v2: { init: 0, rate: "a2", unit: "m/s", tex: "v_2" },
    },
    time: { duration: 4 },
    nodes: {
      base: { type: "box", size: [1, 0.02, 0.2], at: [0, -0.02, 0], material: "graphite" },
      leftCart: { type: "box", size: [0.1, 0.08, 0.1], at: ["-0.15 + x1", 0.05, 0], material: "aluminium" },
      rightCart: { type: "box", size: [0.1, 0.08, 0.1], at: ["0.15 + x2", 0.05, 0], material: "aluminium" },
      springL: { type: "spring", from: [-0.4, 0.05, 0], to: ["-0.2 + x1", 0.05, 0], r: 0.02 },
      springC: { type: "spring", from: ["-0.1 + x1", 0.05, 0], to: ["0.1 + x2", 0.05, 0], r: 0.02, wire: "0.002 + 0.002*kc/200" },
      springR: { type: "spring", from: ["0.2 + x2", 0.05, 0], to: [0.4, 0.05, 0], r: 0.02 },
      vel1: { type: "arrow", at: ["-0.15 + x1", 0.12, 0], vec: ["v1", 0], len: 0.2, tone: "ink" },
    },
    plots: {
      motion: { title: "Positions", y: [{ expr: "x1", tone: "force" }, { expr: "x2", tone: "velocity" }] },
      energy: { title: "Energy", y: [{ expr: "E1", tone: "force" }, { expr: "E2", tone: "velocity" }, { expr: "Ec", tone: "current" }, { expr: "E1 + E2 + Ec", label: "All", tone: "ink", dash: true }] },
    },
    equations: {
      left: {
        tex: "\\sym{m}\\,\\ddot{x}_1 = \\term{outer}{-\\sym{k}\\,\\sym{x1}} \\term{link}{+\\sym{kc}\\,(\\sym{x2}-\\sym{x1})} \\term{drag}{-\\sym{c}\\,\\sym{v1}}",
        sum: "m*a1",
        terms: {
          outer: { expr: "-k*x1", label: "Outer spring", unit: "N", nodes: ["springL"] },
          link: { expr: "kc*(x2 - x1)", label: "Middle spring", unit: "N" },
          drag: { expr: "-c*v1", label: "Bearing friction", unit: "N" },
        },
        about: "Newton for cart 1.",
      },
      modes: {
        tex: "\\omega_2 = \\sqrt{\\frac{\\sym{k} + 2\\,\\sym{kc}}{\\sym{m}}}",
      },
    },
    story: [
      { id: "beat1", title: "Middle spring", say: "Watch the middle spring.", look: "left.link", show: ["energy", "left"], at: 0, until: 2 },
      {
        id: "askbeat",
        title: "Predict",
        say: "After the choice.",
        look: "left.link",
        show: ["energy", "left"],
        at: 0,
        until: 2,
        ask: {
          question: "Which way does the middle spring push first?",
          options: [
            { text: "Left on cart 1", reply: "Right, cart 1 is pulled right.", right: true },
            { text: "Right on cart 1", reply: "Not this one." },
          ],
        },
      },
    ],
    ...overrides,
  };
}

test("TeX \\term parses cleanly, preserves non-interactive HTML, and keeps interactive controls accessible", () => {
  const plainSrc = "\\sym{m}\\,\\ddot{x}_1 = -\\sym{k}\\,\\sym{x1}";
  const plainHtml = math(plainSrc);
  assert.match(plainHtml, /role="math"/);
  assert.match(plainHtml, /<span aria-hidden="true">/);
  assert.match(plainHtml, /data-stem-ref="m"/);

  const termSrc = "\\sym{m}\\,\\ddot{x}_1 = \\term{outer}{-\\sym{k}\\,\\sym{x1}} \\term{link}{+\\sym{kc}\\,(\\sym{x2}-\\sym{x1})}";
  const issues: Issue[] = [];
  checkTex(termSrc, "equations.left.tex", issues);
  assert.equal(issues.length, 0);
  const withoutTerm = "\\sym{m}\\,\\ddot{x}_1 = -\\sym{k}\\,\\sym{x1} + \\sym{kc}\\,(\\sym{x2}-\\sym{x1})";
  assert.equal(texText(termSrc), texText(withoutTerm));

  const interHtml = math(termSrc, (n) => (n === "kc" ? "k_c" : n), {
    interactive: true,
    labelOf: (kind, id) => (kind === "term" ? `Term ${id}` : `Sym ${id}`),
    numbers: new Map([["outer", { ch: 8 }], ["link", { ch: 8 }]]),
  });
  // Interactive terms are focusable buttons, NOT inside an outer aria-hidden wrapper
  assert.match(interHtml, /data-stem-term="outer" data-has-val="" role="button" tabindex="0" aria-label="Term outer"/);
  assert.match(interHtml, /data-stem-term="link" data-has-val="" role="button" tabindex="0" aria-label="Term link"/);
  // Standalone \sym{m} is interactive, while \sym inside \term does not nest buttons
  assert.match(interHtml, /data-stem-ref="m" role="button" tabindex="0" aria-label="Sym m"/);
  assert.doesNotMatch(interHtml, /data-stem-ref="kc"/);
  // Leading binary operator inside second \term gets line-break opportunity and binary spacing
  assert.match(interHtml, /<wbr><span data-stem-term="link".*?<b data-o="b">\+<\/b>/);
  // Number & bar container is rendered with reserved width
  assert.match(interHtml, /data-slot="stem-term-num" style="--term-w:8ch"/);
});

test("derives bidirectional links from dependencies without inventing scene parts for unlinked symbols", () => {
  const b = compileBlock(coupledDoc());
  assert.ok(compiled(b), "block should compile");

  // `link` has no explicit `nodes` or `series`: both derive cleanly from kc*(x2 - x1)
  const fromTerm = b.links.resolve({ kind: "term", id: "left.link" });
  assert.ok(fromTerm);
  assert.deepEqual([...fromTerm.nodes], ["springC"]);
  assert.deepEqual([...fromTerm.series], [seriesKey("energy", 2)]);
  assert.ok(fromTerm.syms.has("kc"));

  // `outer` explicitly specifies nodes: ["springL"], and derives E1 automatically
  const fromOuter = b.links.resolve({ kind: "term", id: "left.outer" });
  assert.ok(fromOuter);
  assert.deepEqual([...fromOuter.nodes], ["springL"]);
  assert.deepEqual([...fromOuter.series], [seriesKey("energy", 0)]);

  // Reverse: pointing at springC highlights left.link, Ec, and \sym{kc} (NOT x1 or outer)
  const fromSpring = b.links.resolve({ kind: "node", id: "springC" });
  assert.ok(fromSpring);
  assert.deepEqual([...fromSpring.nodes], ["springC"]);
  assert.deepEqual([...fromSpring.terms], ["left.link"]);
  assert.deepEqual([...fromSpring.series], [seriesKey("energy", 2)]);
  assert.ok(fromSpring.syms.has("kc"));
  assert.ok(!fromSpring.terms.has("left.outer"));

  // Reverse: pointing at Ec curve in energy plot highlights left.link and springC
  const fromSeries = b.links.resolve({ kind: "series", id: seriesKey("energy", 2) });
  assert.ok(fromSeries);
  assert.deepEqual([...fromSeries.terms], ["left.link"]);
  assert.deepEqual([...fromSeries.nodes], ["springC"]);

  // Symbol with NO part in the scene (m, c) does not pretend to have one
  const fromM = b.links.resolve({ kind: "sym", id: "m" });
  assert.ok(fromM);
  assert.equal(fromM.nodes.size, 0);

  // Decorative static node (base) returns null so hovering it does not dim anything
  assert.equal(b.links.resolve({ kind: "node", id: "base" }), null);
});

test("checker verifies term units and catches wrong signs in equation sum across settings", () => {
  // Valid document passes unit & sum checks
  const ok = check(coupledDoc());
  assert.equal(ok.ok, true, ok.issues.map((i) => `${i.path}: ${i.message}`).join("\n"));

  // Wrong sign on drag term (+c*v1 instead of -c*v1) is caught when checker tries c > 0!
  const wrongSign = coupledDoc();
  wrongSign.equations!.left.terms!.drag.expr = "c*v1";
  const badSign = check(wrongSign);
  assert.equal(badSign.ok, false);
  assert.ok(
    badSign.issues.some((i) => i.level === "error" && i.path === "equations.left.sum"),
    `expected sum error, got: ${badSign.issues.map((i) => `${i.path}: ${i.message}`).join("; ")}`,
  );

  // Wrong unit on a term (J instead of N) is caught by unit checker
  const wrongUnit = coupledDoc();
  wrongUnit.equations!.left.terms!.link.unit = "J";
  const badUnit = check(wrongUnit);
  assert.equal(badUnit.ok, false);
  assert.ok(
    badUnit.issues.some((i) => i.level === "error" && i.path === "equations.left.terms.link.expr"),
    `expected unit error, got: ${badUnit.issues.map((i) => `${i.path}: ${i.message}`).join("; ")}`,
  );
});

test("validates invalid term nodes, series, undeclared \\term, and bad beat.look", () => {
  const bad = coupledDoc();
  bad.equations!.left.terms!.outer.nodes = ["missingSpring"];
  bad.equations!.left.terms!.outer.series = ["missingCurve"];
  bad.equations!.left.tex += " + \\term{ghost}{x}";
  bad.story![0].look = "left.nope";
  const b = compileBlock(bad);
  assert.ok(b.issues.some((i) => i.path === "equations.left.terms.outer.nodes.0"));
  assert.ok(b.issues.some((i) => i.path === "equations.left.terms.outer.series.0"));
  assert.ok(b.issues.some((i) => i.path === "equations.left.tex" && i.message.includes("ghost")));
  assert.ok(b.issues.some((i) => i.path === "story.0.look"));
});

test("Stem pointing/pinning does not fire Snap subscribers, handles unlinked symbols and beat.look, and computes termReadings", () => {
  const stem = new Stem(coupledDoc(), { calm: true });
  stem.show(true);
  let snapCalls = 0;
  let linkCalls = 0;
  stem.subscribe(() => snapCalls++);
  stem.onLink(() => linkCalls++);

  // Hovering springC notifies onLink only (zero Snap re-renders!) and dims other nodes
  stem.hover({ kind: "node", id: "springC" });
  assert.equal(snapCalls, 0);
  assert.equal(linkCalls, 1);
  assert.equal(stem.focused, true);
  stem.step(0.016);
  assert.equal(stem.fade("springC"), 1);
  assert.ok(Math.abs(stem.fade("base") - UNFOCUSED) < 1e-12);

  // Hovering symbol `m` (no scene part) does not dim the scene
  stem.hover({ kind: "sym", id: "m" });
  assert.equal(stem.focused, false);
  stem.step(0.016);
  assert.equal(stem.fade("base"), 1);

  // Pinning and clearing (phone tap cycle)
  stem.hover(null);
  stem.holdLink({ kind: "term", id: "left.link" });
  assert.equal(stem.linked?.target.id, "left.link");
  assert.equal(stem.focused, true);
  stem.clearLink();
  assert.equal(stem.linked, null);
  assert.equal(stem.focused, false);

  // Story beat `look` highlights automatically (and waits while a question is unanswered)
  const active = () => stem.linked;
  stem.goto("askbeat");
  assert.equal(active(), null, "beat.look must stay hidden while ask waits");
  stem.answer(0);
  const looked = active();
  assert.ok(looked !== null);
  assert.equal(looked.target.id, "left.link");
  assert.ok(looked.nodes.has("springC"));
  assert.ok(looked.series.has(seriesKey("energy", 2)));

  // Live term readings at t = 0: x1 = 0.06, x2 = 0, v1 = 0 -> outer = -12 N (lead), link = -1.8 N, drag = 0 N
  stem.seek(0);
  stem.sim.at(0);
  const tops = new Map<string, number>();
  const readings = termReadings(stem.block.equations[0], stem.env, tops);
  assert.equal(readings.length, 3);
  assert.ok(Math.abs(readings[0].value - -12) < 1e-6);
  assert.equal(readings[0].lead, true);
  assert.equal(readings[0].ratio, -1);
  assert.ok(Math.abs(readings[1].value - -1.8) < 1e-6);
  assert.equal(readings[1].lead, false);
  assert.ok(Math.abs(readings[1].ratio - -0.15) < 1e-6);
  assert.equal(readings[2].value, 0);
  assert.equal(readings[2].ratio, 0);

  // agent.ts lists links in describe() and active link in moment()
  const desc = describe(stem.block);
  assert.match(desc, /Links between equations, scene and plots:/);
  assert.match(desc, /term left\.link \(Middle spring\) -> scene: springC; plots: energy\.Ec/);
  assert.ok(describeLinks(stem.block.links, stem.block.plots).length > 0);
  const mom = moment(stem);
  assert.match(mom, /Highlighted link: term left\.link/);
});
