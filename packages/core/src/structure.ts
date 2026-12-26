import type { Kit } from "./circuit.ts";
import { compile, parse, symbols, type Env } from "./expr.ts";
import * as G from "./geo.ts";
import { painted, type Tone } from "./look.ts";
import { along, compose, len, mix, mul, sub, type V3 } from "./math.ts";

import { ENDS, expr, f, node, one, req, SHADE, TONES, type Field } from "./form.ts";
import { v3 } from "./place.ts";
import type { Part } from "./text.ts";
import type { Text } from "./types.ts";
import type { CNode, Vocab } from "./vocab.ts";
import type { Program } from "./model.ts";
import { infer, ONE, parseUnit, sameDim } from "./units.ts";

type Tell = (key: string, at: V3, side: string, tone: Tone, name: string, value: number, unit?: string) => void;
const forces = ["weight", "normal", "friction", "rx", "ry"];

/** Freeze the reference at compile time. Sample each control at both ends with
 * the others at their defaults. No time integration or field solves here. */
export function prepareStructures(nodes: readonly CNode[], model: Program, unitOf: (name: string) => string | undefined) {
  const groups = new Map<CNode | undefined, Record<string, number>>();
  const probes: ((e: Env) => void)[] = [];
  for (const n of nodes) {
    if (!["slopeBlock","support","load","diagram"].includes(n.type)) continue;
    const refs: Record<string, number> = groups.get(n.parent) ?? {};
    groups.set(n.parent, refs);
    n.p.refs = refs;
    n.p.units = {};
    n.p.factors = {};
    for (const key of [...forces, "moment", "w", "value"]) {
      if (n.raw[key] === undefined) continue;
      const src = n.raw[key] as string | number;
      const group = key === "value" ? "graph:" + n.id : key === "w" ? "load" : key === "moment" ? "moment" : "force";
      const fallback = key === "value" ? "" : key === "w" ? "N/m" : key === "moment" ? "N*m" : "N";
      let unit = unitOf(String(src));
      try {
        const ast = parse(src);
        const known = infer(ast, s => s === "px" ? ONE : parseUnit(unitOf(s) ?? "1"), s => n.scope.fns.get(s));
        // Numeric multipliers make the general unit checker leave the scale
        // open. Preserve the prefix of the force in e.g. R*(1-2*px).
        const prefix = known?.f ?? [...symbols(ast)].map(s => parseUnit(unitOf(s) ?? "1")?.f).find(f => f && f !== 1) ?? 1;
        if (!unit && known && !known.lit) unit = ["N","kN","MN","N/m","kN/m","MN/m","N*m","kN*m","MN*m"].find(s => {
          const u = parseUnit(s)!;
          return sameDim(u.d, known.d) && u.f === prefix;
        });
      } catch { /* The compiler reports invalid expressions. */ }
      n.p.units[key] = unit ?? fallback;
      const factor = n.p.factors[key] = parseUnit(unit ?? fallback)?.f ?? 1;
      const slot = n.scope.slots.get("px");
      if (model.fields.length || n.loops.length) continue;
      try {
        const f = compile(src, n.scope).f;
        probes.push(e => {
          for (let i = 0; i <= (slot === undefined ? 0 : 60); i++) {
            if (slot !== undefined) e[slot] = i / 60;
            const v = Math.abs(f(e) * factor);
            if (Number.isFinite(v)) refs[group] = Math.max(refs[group] ?? 0, v);
          }
          if (key === "value") n.p.peak = refs[group];
        });
      } catch { /* The scene compiler already reported this formula. */ }
    }
  }
  if (!probes.length) return;
  const e: Env = new Float64Array(model.scope.size.n + 8);
  for (const { name, slot } of model.params) e[slot] = model.doc.params![name].value;
  const sample = () => {
    for (const v of model.vars) e[v.slot] = v.f(e);
    for (const probe of probes) probe(e);
  };
  try {
    sample();
    for (const { name, slot } of model.params) {
      const p = model.doc.params![name];
      for (const v of [p.min, p.max, ...(p.options ?? []).map(o => o.value)]) {
        if (v !== undefined && v !== p.value) { e[slot] = v; sample(); }
      }
      e[slot] = p.value;
    }
  } catch { /* A formula may need a live state. Use its live magnitude below. */ }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Props = Record<string, any>;
export const STRUCTURES = new Set(["diagram", "joint", "member", "load", "support", "pulley", "cable", "slopeBlock"]);
const ends = ["from", "mid", "to"];
export function structurePorts(type: string) {
  switch (type) {
    case "pulley": return ["left", "right", "top", "bottom"];
    case "member": return [...ends, "station"];
    case "slopeBlock": case "cable": case "load": return ends;
  }
}
function span(type: string, p: Props, e: Env, slot?: number) {
  const a = v3(p.from, e), b = v3(p.to, e);
  const wraps: { centre: V3; radius: number; angle: number }[] = [];
  if (type === "cable") for (const end of ["from","to"]) {
    if (!p[end+"Wheel"]) continue;
    const centre = v3(p[end+"Wheel"],e), rim = end === "from" ? a : b;
    const radius = len(sub(rim,centre)), other = end === "from" ? b : a;
    const dx = other[0]-centre[0], dy = other[1]-centre[1], distance = Math.hypot(dx,dy);
    if (distance <= radius) continue;
    const side = p[end+"Side"];
    let t = Math.atan2(dy,dx)+side*Math.acos(radius/distance);
    rim[0] = centre[0]+radius*Math.cos(t);
    rim[1] = centre[1]+radius*Math.sin(t);
    if (side < 0 && t < 0) t += 2*Math.PI;
    wraps.push({ centre, radius, angle: t });
  }
  const angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
  const L = len(sub(b, a)), size = p.size?.(e) ?? L / 5;
  const x = Math.cos(angle), y = Math.sin(angle);
  const at = (s: number, offset = 0, out: V3 = [0,0,0]): V3 => {
    if (slot !== undefined) e[slot] = s;
    const dy = type === "member" ? p.bend?.(e) ?? 0 : type === "cable" ? -4 * s * (1 - s) * (p.sag?.(e) ?? 0) : 0;
    out[0] = mix(a[0], b[0], s) - y * offset;
    out[1] = mix(a[1], b[1], s) + x * offset + dy;
    out[2] = mix(a[2], b[2], s);
    return out;
  };
  return { a, b, x, y, L, angle, size, at, wraps };
}

export function structurePlace(type: string, p: Props, port: string | undefined, e: Env, slot?: number): V3 {
  if (type === "pulley") {
    const r = p.r(e);
    return [port === "left" ? -r : port === "right" ? r : 0, port === "top" ? r : port === "bottom" ? -r : 0, 0];
  }
  const q = span(type, p, e, slot);
  if (!port && type === "slopeBlock") return q.at(p.s?.(e) ?? 0.5, q.size / 3);
  return q.at(port === "from" ? 0 : port === "to" ? 1 : port === "station" ? p.s?.(e) ?? 0.5 : 0.5);
}

export function drawStructure(type: string, p: Props, k: Kit, slot: number | undefined, tell: Tell) {
  const { e, u, alpha, theme, flat } = k;
  const put = (g: G.Geo, m: ReturnType<typeof compose>, tone: Tone, opacity = alpha) =>
    k.put(g, mul(k.m, m), opacity, 0, { ...painted, glow: flat }, k.shade ?? theme.tones[tone]);
  const box = (c: V3, size: V3, angle: number, tone: Tone) => put(G.box(), compose(c, [0, 0, angle], size), tone);
  const disc = (x: number, y: number, r: number, d: number, tone: Tone) =>
    put(G.rod(k.sides(20, 48)), along([x, y, 0], [0, 0, 1], 1, [2*r, d, 2*r]), tone);
  function stroke(a: V3, b: V3, width: number, tone: Tone) {
    const v = sub(b, a), l = len(v);
    if (!(l > 1e-8)) return;
    if (flat) k.line([...a, ...b], alpha * flat, tone === "ink" ? 2 : 3.2, tone);
    if (flat < 1) put(G.rod(12), along([a[0]+v[0]/2, a[1]+v[1]/2, a[2]+v[2]/2], v, 1, [width, l, width]), tone, alpha*(1-flat));
  }
  function arrow(a: V3, dx: number, dy: number, tone: Tone) {
    const l = Math.hypot(dx, dy);
    if (!(l > 1e-7)) return;
    const h = Math.min(3.2*u, l*0.38);
    const neck: V3 = [a[0]+dx*(1-h/l), a[1]+dy*(1-h/l), a[2]];
    stroke(a, neck, u*0.65, tone);
    put(G.cone(16), along(neck, [dx,dy,0], 1, [h*0.7,h,h*0.7]), tone);
  }
  const force = (key: string) => {
    const value = p[key]?.(e) ?? 0;
    return value ? value*p.factors[key]*18*u/(p.refs.force || Math.abs(value)*p.factors[key]) : 0;
  };
  const label = (key: string, pt: V3, side: string, tone: Tone, name: string) =>
    tell(key,pt,side,tone,name,p[key](e),p.units[key]);
  if (type === "joint" || type === "pulley") {
    const r = p.r?.(e) ?? 1.4*u;
    if (type === "joint") {
      disc(0,0,r,r*1.6,"accent");
      return k.words([0,r,0],"top");
    }
    disc(0,0,r,r*0.6,"ink");
    disc(0,0,r*0.86,r*0.64,"muted");
    disc(0,0,r*0.23,r*0.8,"accent");
    return k.words([0,r,0],"top");
  }
  if (type === "support") {
    const h = p.size?.(e) ?? 6*u;
    const fixed = p.kind === "fixed", roller = p.kind === "roller";
    const line = (x: number,y: number,X: number,Y: number) => stroke([x*h,y*h,0],[X*h,Y*h,0],h*0.1,"ink");
    if (fixed) {
      box([-h*0.1,0,0],[h*0.2,2*h,h],0,"muted");
      for (let i=-4;i<5;i++) line(0,i/5,-0.36,i/5-0.18);
    } else {
      const y = roller ? -0.68 : -1;
      for (const sign of [-1,1]) {
        line(0,0,sign*0.6,y);
        if (roller) disc(sign*h*0.38,-0.84*h,h*0.15,h*0.55,"muted");
      }
      line(-0.6,y,0.6,y);
      disc(0,0,0.15*h,0.6*h,"ink");
      box([0,-1.06*h,0],[1.6*h,0.12*h,h],0,"muted");
      for (let i=-2;i<=2;i++) line(i*0.3,-1.1,i*0.3-0.18,-1.3);
    }
    const c: V3 = [0,0,h*0.55];
    const rx = force("rx"), ry = force("ry");
    if (rx) {
      arrow(c,rx,0,"reaction");
      label("rx",[rx,0,c[2]],rx>0?"right":"left","reaction","Rx");
    }
    if (ry) {
      arrow([0,-ry,c[2]],0,ry,"reaction");
      label("ry",[0,Math.min(-ry,-1.4*h),c[2]],"bottom","reaction",rx?"Ry":"R");
    }
    const m = Math.sign(p.moment?.(e) ?? 0)*9*u;
    if (m) {
      label("moment",[Math.abs(m),0,c[2]],"right","moment","M");
      const arc = (t: number): V3 => [Math.abs(m)*Math.cos(t),m*Math.sin(t),c[2]];
      for (let i=-12;i<12;i++) stroke(arc(i/8),arc((i+1)/8),u*0.6,"moment");
      arrow(arc(1.5),-Math.abs(m)*0.45,0,"moment");
    }
    return k.words([0,-1.4*h,0],"bottom");
  }
  const { at, L, angle, x, y, size, wraps } = span(type,p,e,slot);
  if (!(L > 0)) return;
  if (type === "slopeBlock") {
    const a = at(0), b = at(1), floor = Math.min(a[1],b[1])-1.6*u;
    const z = size*0.52, s = p.s?.(e) ?? 0.5;
    const face = (outline: [number,number][], depth: number, tone: Tone, opacity: number) =>
      put(G.extrude(outline,[],depth),compose([0,0,a[2]],[0,0,0],[1,1,1]),tone,opacity);
    face([[a[0],floor],[b[0],floor],[b[0],b[1]],[a[0],a[1]]],size,"muted",alpha*(1-0.8*flat));
    stroke(a,b,u,"ink");
    const base = (t: number, dy = 0): V3 => [mix(a[0],b[0],t),floor+dy,a[2]+z];
    stroke(base(0),base(1),u*0.65,"ink");
    for (let i=1;i<=20;i++) k.line([...base(i/20),...base(i/20-0.02,-1.5*u)],alpha,1.3,"muted");
    const c = at(s,size/3), foot = at(s);
    box(c,[size,size*2/3,size*0.8],angle,"accent");
    const corner = (dx: number, dy: number): V3 => [c[0]+size*(x*dx-y*dy),c[1]+size*(y*dx+x*dy),c[2]+size*0.401];
    k.line([...corner(-0.5,-1/3),...corner(0.5,-1/3),...corner(0.5,1/3),...corner(-0.5,1/3),...corner(-0.5,-1/3)],alpha,1.7,"ink");
    c[2] += z+u;
    foot[2] += z+u;
    const n = force("normal"), f = force("friction"), w = force("weight");
    arrow(foot,-y*n,x*n,"reaction");
    const contact = at(s+Math.sign(f)*0.45*size/L);
    contact[2] = foot[2];
    arrow(contact,x*f,y*f,"moment");
    arrow(c,0,-w,"force");
    if (n) {
      const tip: V3 = [foot[0]-y*n,foot[1]+x*n,c[2]];
      const pt: V3 = [f ? at(f>0 ? 0.22 : 0.78)[0] : tip[0],tip[1]+3*u,c[2]];
      k.line([...tip,...pt],alpha,1.3,"reaction");
      label("normal",pt,"top","reaction","Normal");
    }
    if (f) {
      const end: V3 = [contact[0]+x*f,contact[1]+y*f,c[2]];
      const pt: V3 = [at(f>0?0.83:0.17)[0],Math.max(a[1],b[1],end[1])+4*u,c[2]];
      k.line([...end,pt[0],pt[1]-u,pt[2]],alpha,1.3,"moment");
      label("friction",pt,"top","moment","Friction");
    }
    if (w) {
      const pt: V3 = [at(y>=0?0.65:0.35)[0],Math.min(c[1]-w-u,floor-2*u),c[2]];
      k.line([c[0],c[1]-w,c[2],pt[0],pt[1],pt[2]],alpha,1.2,"force");
      label("weight",pt,"bottom","force","Weight");
    }
    const origin = y >= 0 ? a : b, dir = y >= 0 ? 1 : -1;
    const arc: number[] = [];
    for (let i=0;i<=24;i++) {
      const t = Math.abs(angle)*i/24;
      arc.push(origin[0]+dir*L*0.2*Math.cos(t),origin[1]+L*0.2*Math.sin(t),a[2]+z);
    }
    if (angle) k.line(arc,alpha,2,"ink");
    tell("angle",[origin[0]+dir*L*0.14,floor-2*u,a[2]+z],"bottom","ink","",Math.abs(angle)*180/Math.PI,"deg");
    return k.words(at(s,size*0.72),"top");
  }
  if (type === "load" || type === "diagram") {
    const graph = type === "diagram", key = graph ? "value" : "w";
    const baseline = graph ? (p.row ? 12 + p.row*24 : 0)*u : 0;
    const values: Float64Array = p.samples ??= new Float64Array(61);
    let extreme = 0;
    for (let i=0;i<=60;i++) {
      e[slot!] = i/60;
      values[i] = p[key](e);
      if (Math.abs(values[i]) > Math.abs(values[extreme])) extreme = i;
    }
    const max = values[extreme], factor = p.factors[key];
    const ref = (graph ? p.peak : p.refs.load) || Math.abs(max)*factor || 1;
    const scale = (graph ? 7 : 12)*u*factor/ref;
    const path: number[] = [], sample: V3 = [0,0,0];
    const tone = graph ? p.tone ?? "cold" : "force";
    const q = (t: number, value: number, out?: V3) => {
      const pt = at(t,0,out);
      pt[1] += value*scale-baseline;
      return pt;
    };
    if (graph) k.line([...q(0,0),...q(1,0)],alpha,1.4,"muted");
    let start = 0;
    const fill = (end: number, sign: number) => {
      const outline: [number,number][] = [];
      const add = (t: number, v: number) => { const pt = q(t,v,sample); outline.push([pt[0],pt[1]]); };
      add(start,0);
      for (let j=Math.ceil(start*60);j<=end*60;j++) if (values[j]) add(j/60,values[j]);
      add(end,0);
      if (outline.length >= 3 && end > start) put(G.extrude(outline,[],u*0.3),compose([0,0,sample[2]],[0,0,0],[1,1,1]),sign<0?"hot":tone,alpha*0.32);
      start = end;
    };
    for (let i=0;i<=60;i++) {
      const v = values[i];
      if (graph && i && values[i-1] && v*values[i-1]<=0) fill((i-1+values[i-1]/(values[i-1]-v))/60,values[i-1]);
      const pt = q(i/60,v,sample);
      path.push(...pt);
      if (!graph && i%6===0) arrow(pt,0,-v*scale,"force");
    }
    if (graph && values[60]) fill(1,values[60]);
    if (max) k.line(path,alpha,2.4,tone);
    const peak = q(extreme/60,max);
    if (!graph) {
      if (max) tell("w",[at(0.5)[0],peak[1],peak[2]],max>0?"top":"bottom",tone,"",max,p.units.w);
      return;
    }
    const title = p.valueLabel ?? "Peak";
    const left = q(0,0);
    tell("value",[left[0],left[1]+(11-3*flat)*u,left[2]],"right",tone,title,max,p.units.value);
    const atPeak = q(extreme/60,max);
    disc(atPeak[0],atPeak[1],0.85*u,u,tone);
    if (p.s) {
      const t = p.s(e);
      e[slot!] = t;
      const v = p.value(e), mark = q(t,v), right = q(1,0);
      k.line([...q(t,0),...mark],alpha,2.5,"accent");
      disc(mark[0],mark[1],1.2*u,u*1.6,"accent");
      tell("section",[right[0],right[1]+(11-3*flat)*u,right[2]],"left","accent","",v,p.units.value);
    }
    return;
  }
  const width = type === "member" ? p.size?.(e) ?? u*1.6 : 2*(p.r?.(e) ?? u*0.32);
  for (const { centre, radius, angle } of wraps) {
    const arc: V3[] = [];
    for (let i=0;i<=24;i++) {
      const t = mix(angle,Math.PI/2,i/24);
      arc.push([centre[0]+radius*Math.cos(t),centre[1]+radius*Math.sin(t),centre[2]]);
    }
    if (Math.abs(angle-Math.PI/2)>1e-6) put(G.wire(arc,10,width/2,false),compose([0,0,0],[0,0,0],[1,1,1]),"ink");
  }
  const count = p.bend || p.sag ? 32 : 1;
  let a = at(0), b: V3 = [0,0,0];
  const v: V3 = [0,0,0], mid: V3 = [0,0,0];
  for (let i=1;i<=count;i++) {
    at(i/count, 0, b);
    for (let j = 0; j < 3; j++) {
      v[j] = b[j] - a[j];
      mid[j] = a[j] + v[j]/2;
    }
    const l = len(v);
    if (l > 0) put(G.rod(16),along(mid,v,1,[width,l,width]),"ink");
    const previous = a;
    a = b;
    b = previous;
  }
  k.words(at(0.5,width/2),"top");
}

// ------------------------------------------------------------------ the vocabulary

/** A field for the name of each value that is drawn */
const named = (...keys: string[]): Record<string, Field> => Object.fromEntries(keys.map((key) => [key + "Label", f("string", "Name before the " + key + " value and its unit")]));
/** What the legend says when the quantity has no name of its own */
const SHOWN: Record<string, [key: string, name: string, tone: Tone][]> = {
  support: [["rx", "Horizontal reaction", "reaction"], ["ry", "Vertical reaction", "reaction"], ["moment", "Reaction moment", "moment"]],
  slopeBlock: [["weight", "Weight", "force"], ["normal", "Normal force", "reaction"], ["friction", "Friction", "moment"]],
  load: [["w", "Load per length", "force"]],
};

export const structures: Vocab = {
  name: "Statics",
  turns: true,
  types: {
    joint: { doc: "A named hinge. Use its name as an end of a member or cable.", fields: { r: expr("Pin radius") }, start: { r: 0.02 } },
    support: { doc: "Support at a joint. Rotate about z to change the bearing face.", sign: "arrow", fields: { kind: req(one(["pin", "roller", "fixed"], "Fixed wall faces right")), size: expr("Symbol height"), rx: expr("Horizontal force, positive right"), ry: expr("Vertical force, positive up"), moment: expr("Reaction moment, positive anticlockwise"), ...named("rx", "ry", "moment") }, start: { kind: "roller", ry: 0.16 } },
    member: { doc: "A bar between joints. Set color to its axial force and give a range. Places .from, .mid, .to and .station follow the bend.", fields: { ...ENDS, size: expr("Thickness"), bend: expr("Vertical displacement at fraction px from 0 to 1. Use zero at both ends"), s: expr("Fraction for .station, default 0.5"), ...SHADE }, locals: ["px"], start: { size: 0.02 } },
    load: { doc: "Distributed load between places such as beam.from and beam.to.", sign: "arrow", fields: { ...ENDS, w: req(expr("Load per length at fraction px from 0 to 1. Positive points down")), ...named("w") }, locals: ["px"], start: { w: "0.12*px" } },
    cable: { doc: "A cable between places. Use wheel.left and wheel.right for tangent legs with an automatic wrap.", fields: { ...ENDS, sag: expr("Vertical drop at midspan"), r: expr("Cable radius") }, start: { sag: 0.08 } },
    pulley: { doc: "Wheel at its axle with cable places .left, .right, .top and .bottom.", fields: { r: req(expr("Wheel radius")) }, start: { r: 0.08 } },
    slopeBlock: { doc: "A ramp and a block resting on it in the xy plane. Name the node to attach at the block centre.", sign: "arrow", fields: { ...ENDS, s: expr("Fraction along ramp, default 0.5"), size: expr("Block width, default one fifth of ramp length"), weight: expr("Weight force down"), normal: expr("Normal force out"), friction: expr("Friction force, positive towards to"), ...named("weight", "normal", "friction", "angle") }, start: { to: [0.2, 0.16, 0] } },
    diagram: { doc: "Filled signed graph along a member, with its largest absolute value. Add a section with s.", fields: { member: req(node(["member"], "Member name", { here: true })), value: req(expr("Ordinate at fraction px from 0 to 1")), row: f("number", "0 on the chord, 1 below, 2 below that. Defaults to order on this member"), s: expr("Mark and read this fraction along the member"), tone: one(TONES), ...named("value") }, locals: ["px"], start: { member: "beam", value: "1-2*px" }, with: { beam: { type: "member", from: [-0.2, 0, 0], to: [0.2, 0, 0], size: 0.02 } } },
  },
  compile: (n, c) => {
    const { type, raw, p } = n;
    if (type === "diagram") {
      const beam = String(raw.member);
      if (c.doc.nodes[beam]?.type !== "member") return c.err(c.path + ".member", "Name a member to draw the diagram along");
      p.from = c.place(beam + ".from", c.path + ".member");
      p.to = c.place(beam + ".to", c.path + ".member");
      p.row ??= 1 + [...n.all.values()].filter(q => q.type === "diagram" && q.raw.member === beam).length;
    }
    if (type === "cable") for (const end of ["from", "to"]) {
      const [wheel, side] = String(raw[end]).split(".");
      if (c.doc.nodes[wheel]?.type === "pulley" && (side === "left" || side === "right")) {
        p[end + "Wheel"] = c.place(wheel, c.path + "." + end);
        p[end + "Side"] = side === "left" ? -1 : 1;
      }
    }
  },
  link: (nodes, c) => prepareStructures(nodes, c.program, c.unitOf),
  ports: (n) => structurePorts(n.type),
  place: (n, port, e) => (structurePorts(n.type) ? { at: structurePlace(n.type, n.p, port, e, n.scope.slots.get("px")) } : undefined),
  draw: (n, kit) => drawStructure(n.type, n.p, kit, n.scope.slots.get("px"), (key, at, side, tone, name, value, unit) => {
    const title = n.p[key + "Label"] ?? name;
    const parts: Part[] = title ? [{ t: "text", s: title + " " }] : [];
    parts.push({ t: "value", f: () => value, src: key, unit, digits: 3, deps: new Set() });
    kit.say(at, side, { "": parts }, { tone, key });
  }),
  legend: (n) => (SHOWN[n.type] ?? []).flatMap(([key, or, tone]) => (n.raw[key] === undefined ? [] : [{ src: [String(n.raw[key])], label: n.raw[key + "Label"] as Text | undefined, or, tone, unit: n.p.units?.[key], signed: true }])),
};
