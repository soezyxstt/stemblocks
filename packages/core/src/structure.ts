import type { Kit } from "./circuit.ts";
import type { Env, Fn } from "./expr.ts";
import * as G from "./geo.ts";
import { painted, type Tone } from "./look.ts";
import { along, compose, len, mix, mul, sub, type V3 } from "./math.ts";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Props = Record<string, any>;
export const STRUCTURES = new Set(["joint", "member", "load", "support", "pulley", "cable", "slopeBlock"]);
const ends = ["from", "mid", "to"];
export function structurePorts(type: string) {
  switch (type) {
    case "pulley": return ["left", "right", "top", "bottom"];
    case "member": return [...ends, "station"];
    case "slopeBlock": case "cable": case "load": return ends;
  }
}
const point = (f: Fn[], e: Env): V3 => [f[0](e), f[1](e), f[2](e)];
function span(type: string, p: Props, e: Env, slot?: number) {
  const a = point(p.from, e), b = point(p.to, e);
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
  return { a, b, x, y, L, angle, size, at };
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

export function drawStructure(type: string, p: Props, k: Kit, slot?: number) {
  const { e, u, alpha, theme, flat } = k;
  const put = (g: G.Geo, m: ReturnType<typeof compose>, tone: Tone, opacity = alpha) =>
    k.put(g, mul(k.m, m), opacity, 0, { ...painted, glow: flat }, k.shade ?? theme.tones[tone]);
  const box = (c: V3, size: V3, angle: number, tone: Tone) => put(G.box(), compose(c, [0, 0, angle], size), tone);
  const disc = (x: number, y: number, r: number, d: number, tone: Tone) =>
    put(G.rod(k.sides(20, 48)), along([x, y, 0], [0, 0, 1], 1, [2*r, d, 2*r]), tone);
  function stroke(a: V3, b: V3, width: number, tone: Tone) {
    const v = sub(b, a), l = len(v);
    if (!(l > 1e-8)) return;
    if (flat) k.line([...a, ...b], alpha * flat, 2, tone);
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
  if (type === "joint" || type === "pulley") {
    const r = p.r?.(e) ?? 1.4*u;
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
    arrow(c,p.rx?.(e) ?? 0,0,"reaction");
    arrow(c,0,p.ry?.(e) ?? 0,"reaction");
    const m = p.moment?.(e);
    if (m) {
      const arc = (t: number): V3 => [Math.abs(m)*Math.cos(t),m*Math.sin(t),c[2]];
      for (let i=-12;i<12;i++) stroke(arc(i/8),arc((i+1)/8),u*0.6,"moment");
      arrow(arc(1.5),-Math.abs(m)*0.45,0,"moment");
    }
    return k.words([0,-1.4*h,0],"bottom");
  }
  const { at, L, angle, x, y, size } = span(type,p,e,slot);
  if (!(L > 0)) return;
  if (type === "slopeBlock") {
    const d = size/8;
    box(at(0.5,-d/2),[L,d,size],angle,"ink");
    const c = at(p.s?.(e) ?? 0.5,size/3);
    box(c,[size,size*2/3,size*0.8],angle,"muted");
    c[2] += size*0.42;
    const n = p.normal?.(e) ?? 0, f = p.friction?.(e) ?? 0;
    arrow(c,0,-(p.weight?.(e) ?? 0),"force");
    arrow(c,-y*n,x*n,"reaction");
    arrow(c,x*f,y*f,"moment");
    return k.words(at(p.s?.(e) ?? 0.5,size*0.72),"top");
  }
  if (type === "load") {
    const path: number[] = [], sample: V3 = [0,0,0];
    for (let i=0;i<=60;i++) {
      const q = at(i/60,0,sample), w = p.w(e);
      q[1] += w;
      path.push(...q);
      if (i%6 === 0) arrow(q,0,-w,"force");
    }
    k.line(path,alpha,1.6,"force");
    const mid = at(0.5);
    mid[1] += p.w(e);
    return k.words(mid,"top");
  }
  const width = type === "member" ? p.size?.(e) ?? u*1.6 : 2*(p.r?.(e) ?? u*0.32);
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
