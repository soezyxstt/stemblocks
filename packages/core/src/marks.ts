/**
 * Teacher marks drawn on top of a scene: stroboscopic ghosts, diagram marks (centre of mass,
 * pivot, hinge, wave node and antinode, fixed point, right angle, equal lengths, instant centre),
 * vector projections along chosen axes, and free-body diagram (FBD) mode.
 */
import { parse, symbols, type Env, type Fn } from "./expr.ts";
import { expr, f, list, node, obj, one, place, req, side, text, TONES, vec } from "./form.ts";
import * as G from "./geo.ts";
import { painted, type RGB, type Surface, type Tone } from "./look.ts";
import { along, apply, clamp, compose, cross, dot, ident, invert, len, mix, mul, scaled, sub, turn, unit, type M4, type V3 } from "./math.ts";
import { matrixOf, v3 } from "./place.ts";
import type { Item, LineItem, MeshItem } from "./scene.ts";
import type { Part } from "./text.ts";
import type { Text } from "./types.ts";
import { infer, ONE, parseUnit, sameDim } from "./units.ts";
import type { CNode, Draw, Props, Row, Vocab, Words } from "./vocab.ts";

const MARK_KINDS = ["com", "pivot", "hinge", "node", "antinode", "fixed", "right-angle", "equal", "instant"] as const;
const SKIP_GHOST = new Set(["ghosts", "trail", "fbd", "projection"]);
const NON_FORCE_TONES = new Set(["velocity", "acceleration", "field", "current"]);
const MAX_GHOSTS = 50;

const flatly = (): Surface => ({ ...painted, glow: 1 });
const pageBg = (dark: boolean): RGB => (dark ? [0.02, 0.021, 0.024] : [0.96, 0.96, 0.96]);
const atM = (q: V3): M4 => Float64Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, q[0], q[1], q[2], 1);
const rotZM = (a: number): M4 => {
  const [c, s] = [Math.cos(a), Math.sin(a)];
  return Float64Array.of(c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1);
};

// Cached unit shapes (built once, zero per-frame allocations)
const quadGeo = () => G.shape("marks-quad", () => {
  const seg = 16;
  const pts: [number, number][] = [[0, 0]];
  for (let i = 0; i <= seg; i++) {
    const a = (i / seg) * (Math.PI / 2);
    pts.push([Math.cos(a), Math.sin(a)]);
  }
  return G.extrude(pts, [], 1);
});
const triGeo = () => G.shape("marks-pivot-tri", () => G.extrude([[0, 0], [-0.58, -1], [0.58, -1]], [], 1));

// ------------------------------------------------------------------ shared helpers

function arrowShape(kit: Draw, m: M4, from: V3, d: V3, r: number, alpha: number, color: RGB, flat: number) {
  const L = len(d);
  if (!(L > r * 0.6) || !Number.isFinite(L) || alpha < 0.004) return;
  const h = Math.min(r * 6.5, L * 0.55);
  const w = Math.min(r * 2.5, h * 0.44) * 2;
  const dir = unit(d);
  const neck: V3 = [from[0] + dir[0] * (L - h), from[1] + dir[1] * (L - h), from[2] + dir[2] * (L - h)];
  const mid: V3 = [(from[0] + neck[0]) * 0.5, (from[1] + neck[1]) * 0.5, (from[2] + neck[2]) * 0.5];
  const look: Surface = { ...painted, glow: 0.3 + 0.7 * flat };
  if (L - h > 1e-6) kit.put(G.rod(kit.sides(8, 18)), mul(m, along(mid, d, 1, [2 * r, L - h, 2 * r])), alpha, 0, look, color);
  kit.put(G.cone(kit.sides(10, 24)), mul(m, along(neck, d, 1, [w, h, w])), alpha, 0, look, color);
}

function sideOf(d: V3): string {
  if (Math.abs(d[0]) > Math.abs(d[1]) * 1.1) return d[0] >= 0 ? "right" : "left";
  return d[1] >= 0 ? "top" : "bottom";
}

function inferExprUnit(src: string | number, scope: CNode["scope"], unitOf: (name: string) => string | undefined): string | undefined {
  const direct = unitOf(String(src).replace(/^\s*-|\s/g, ""));
  if (direct) return direct;
  try {
    const ast = parse(src);
    const known = infer(ast, (s) => parseUnit(unitOf(s) ?? "1") ?? ONE, (s) => scope.fns.get(s));
    if (!known || known.lit || !known.d.some((x) => x)) return undefined;
    const prefix = known.f ?? [...symbols(ast)].map((s) => parseUnit(unitOf(s) ?? "1")?.f).find((x) => x && x !== 1) ?? 1;
    return ["N", "kN", "MN", "m/s", "km/h", "m/s^2", "N*m", "kN*m", "m", "cm", "mm", "kg", "V", "A", "T", "Pa", "kPa", "W", "J"].find((u) => {
      const pu = parseUnit(u);
      return pu && sameDim(pu.d, known.d) && Math.abs(pu.f / prefix - 1) < 1e-6;
    });
  } catch {
    return undefined;
  }
}

function arrowUnit(arr: CNode, unitOf: (name: string) => string | undefined): string | undefined {
  const vec = arr.raw.vec;
  if (!Array.isArray(vec)) return undefined;
  for (const comp of vec) {
    const u = inferExprUnit(comp as string | number, arr.scope, unitOf);
    if (u && u !== "1") return u;
  }
  return undefined;
}

function chainShow(node: CNode, e: Env): number {
  let a = 1;
  for (const c of node.chain) {
    if (c.p.show) a *= clamp((c.p.show as Fn)(e), 0, 1);
    if (a < 0.004) return 0;
  }
  return a;
}

function readArrow(arr: CNode, e: Env, u: number): { origin: V3; rawWorld: V3; visWorld: V3; lenScale: number; r: number; tone: Tone; alpha: number } | null {
  const show = chainShow(arr, e);
  if (show < 0.004) return null;
  const op = arr.p.opacity ? clamp((arr.p.opacity as Fn)(e), 0, 1) : 1;
  const alpha = show * op;
  if (alpha < 0.004) return null;
  const am = matrixOf(arr, e);
  const lenScale = arr.p.len ? (arr.p.len as Fn)(e) : 1;
  const rawLocal = v3(arr.p.vec, e);
  const visLocal: V3 = [rawLocal[0] * lenScale, rawLocal[1] * lenScale, rawLocal[2] * lenScale];
  const tailLocal: V3 = arr.raw.head ? [-visLocal[0], -visLocal[1], -visLocal[2]] : [0, 0, 0];
  const origin = apply(am, ...tailLocal);
  const visWorld = turn(am, ...visLocal);
  const rawWorld = turn(am, ...rawLocal);
  const r = arr.p.r ? (arr.p.r as Fn)(e) : u * 0.55;
  const tone = (arr.raw.tone as Tone | undefined) ?? "force";
  if (!Number.isFinite(origin[0] + visWorld[0] + visWorld[1] + visWorld[2])) return null;
  return { origin, rawWorld, visWorld, lenScale, r, tone, alpha };
}

function velocityOf(kit: Draw, id: string, t: number): { pos: V3; vel: V3 } | null {
  const pos = kit.where(id, t);
  if (!pos || !Number.isFinite(pos[0] + pos[1] + pos[2])) return null;
  const dur = kit.sim.duration;
  if (!(dur > 0)) return { pos, vel: [0, 0, 0] };
  const eps = Math.min(dur * 1e-4, 1e-3);
  const t0 = Math.max(0, t - eps);
  const t1 = Math.min(dur, t + eps);
  if (t1 - t0 < 1e-12) return { pos, vel: [0, 0, 0] };
  const p0 = kit.where(id, t0);
  const p1 = kit.where(id, t1);
  if (!p0 || !p1) return { pos, vel: [0, 0, 0] };
  const inv = 1 / (t1 - t0);
  return { pos, vel: [(p1[0] - p0[0]) * inv, (p1[1] - p0[1]) * inv, (p1[2] - p0[2]) * inv] };
}

function descendantsOf(target: CNode, all: readonly CNode[], skip?: ReadonlySet<string>, exclude?: string): CNode[] {
  if (target.type !== "group") return [target];
  return all.filter((d) => d.type !== "group" && d.id !== exclude && (!skip || !skip.has(d.type)) && d.chain.includes(target));
}

function symbolRoot(label: Text | undefined): string | null {
  if (typeof label !== "string") return null;
  const s = label.trim();
  const m = /^\$([^$]+)\$$/.exec(s);
  if (m && m[1].length <= 6) return m[1];
  if (/^[A-Za-z][A-Za-z0-9]?$/.test(s)) return s;
  return null;
}

function makeParts(base: Words | undefined, locale: string, value?: number, unitStr?: string, digits = 3, fallback = ""): Words {
  let src: Part[];
  if (base) {
    src = base[""] ?? base[locale] ?? base.en ?? Object.values(base)[0] ?? [];
  } else if (fallback) {
    src = [];
    let i = 0;
    for (const m of fallback.matchAll(/\$([^$]+)\$/g)) {
      if (m.index! > i) src.push({ t: "text", s: fallback.slice(i, m.index!) });
      src.push({ t: "tex", s: m[1] });
      i = m.index! + m[0].length;
    }
    if (i < fallback.length) src.push({ t: "text", s: fallback.slice(i) });
  } else {
    src = [];
  }
  const parts: Part[] = [...src];
  if (value !== undefined) {
    if (parts.length) parts.push({ t: "text", s: " " });
    parts.push({ t: "value", f: () => value, src: "", unit: unitStr, digits, deps: new Set() });
  }
  return { "": parts };
}

// ------------------------------------------------------------------ 1. ghosts

type GhostSnap = { items: Item[]; pos: V3 | null; vel: V3 | null };
type GhostCache = { sig: string; snaps: Map<number, GhostSnap> };

function drawGhosts(n: CNode, kit: Draw): void {
  const { e, sim, theme, u, flat } = kit;
  const { p, raw } = n;
  const target = n.all.get(String(raw.of));
  const dur = sim.duration;
  if (!target || !(dur > 0)) return;

  const now = e[sim.p.t];
  const fromT = clamp(p.from ? (p.from as Fn)(e) : 0, 0, dur);
  const untilT = clamp(p.until ? (p.until as Fn)(e) : dur, fromT, dur);
  const showAll = raw.all === true;

  const ts: number[] = [];
  if (p.times) {
    for (const f_ of p.times as Fn[]) {
      const tk = f_(e);
      if (Number.isFinite(tk) && tk >= 0 && tk <= dur) ts.push(tk);
    }
  } else if (p.step) {
    const dt = (p.step as Fn)(e);
    if (!(dt > 1e-6)) return;
    for (let tk = fromT; tk <= untilT + 1e-9 && ts.length < MAX_GHOSTS; tk += dt) ts.push(Math.min(tk, dur));
  } else {
    const count = clamp(Math.round(p.count ? (p.count as Fn)(e) : 6), 1, MAX_GHOSTS);
    for (let i = 0; i < count; i++) ts.push(count === 1 ? fromT : fromT + ((untilT - fromT) * i) / (count - 1));
  }
  if (!ts.length) return;

  const active: number[] = [];
  for (const tk of ts) {
    if (!showAll && tk > now + 1e-9) continue;
    // Avoid z-fighting directly on top of the live body
    if (Math.abs(tk - now) < Math.max(1e-4, dur * 1e-4)) continue;
    active.push(tk);
  }
  if (!active.length) return;

  const subNodes = descendantsOf(target, kit.scene.nodes, SKIP_GHOST, n.id);
  const subIds = subNodes.map((d) => d.id);
  if (!subIds.length) return;

  const cache = kit.stay(`ghosts:${n.id}`) as GhostCache;
  const sig = `${kit.scene.settings.map((s) => e[s]).join()}|${theme.id}|${kit.coarse ? 1 : 0}|${flat}|${kit.width}|${raw.tone ?? ""}`;
  if (cache.sig !== sig) {
    cache.sig = sig;
    cache.snaps = new Map();
  }

  const getSnap = (tk: number): GhostSnap => {
    const key = Math.round(tk * 1e6);
    let s = cache.snaps.get(key);
    if (!s) {
      const rawItems = kit.snapshot(subIds, tk);
      const items: Item[] = rawItems.map((it) => {
        if (it.t === "mesh" && it.geo.home) return { ...it, geo: { ...it.geo, home: undefined } };
        return it;
      });
      const kin = velocityOf(kit, target.id, tk);
      s = { items, pos: kin?.pos ?? null, vel: kin?.vel ?? null };
      cache.snaps.set(key, s);
    }
    return s;
  };

  // Deduplicate resting ghosts (e.g. after landing) when not using explicit times
  const shown: { tk: number; snap: GhostSnap }[] = [];
  for (const tk of active) {
    const snap = getSnap(tk);
    if (!snap.items.length) continue;
    if (!p.times && shown.length && snap.pos && shown[shown.length - 1].snap.pos) {
      const prev = shown[shown.length - 1].snap.pos!;
      const spd = snap.vel ? len(snap.vel) : 1;
      if (len(sub(snap.pos, prev)) < u * 0.08 && spd < 1e-3) continue;
    }
    shown.push({ tk, snap });
  }
  if (!shown.length) return;

  const baseA = (p.opacity ? clamp((p.opacity as Fn)(e), 0, 1) : 0.45) * kit.fade;
  const fadeAmt = raw.fade === false ? 0 : raw.fade === true || p.fade === undefined ? 0.7 : clamp((p.fade as Fn)(e), 0, 1);
  const tint: RGB | undefined = raw.tone ? theme.tones[raw.tone as Tone] : undefined;
  const tickMode = raw.ticks === true ? "path" : typeof raw.ticks === "string" ? raw.ticks : null;
  const tickTone: Tone = (raw.tone as Tone | undefined) ?? "accent";
  const velOn = raw.velocity === true || (p.velocity !== undefined && raw.velocity !== false);
  const velTone: Tone = (raw.velocityTone as Tone | undefined) ?? "velocity";
  const sz = p.size ? (p.size as Fn)(e) : u * 2.2;
  const baseLine = p.baseline ? (p.baseline as Fn)(e) : (kit.sim.p.doc.view?.ground ?? 0);
  const dashed = raw.dash !== false;

  let maxSpd = 0;
  if (velOn && raw.velocity === true) {
    for (const { snap } of shown) if (snap.vel) maxSpd = Math.max(maxSpd, len(snap.vel));
  }
  const velScale = !velOn ? 0 : raw.velocity === true ? (maxSpd > 1e-6 ? (10 * u) / maxSpd : 0) : (p.velocity as Fn)(e);

  const tMin = shown[0].tk;
  const tMax = shown[shown.length - 1].tk;
  const spanT = Math.max(showAll ? tMax - tMin : now - tMin, 1e-6);
  const invM = invert(kit.m);
  const toLocal = (q: V3): V3 => apply(invM, q[0], q[1], q[2]);

  for (let i = 0; i < shown.length; i++) {
    const { tk, snap } = shown[i];
    const age = showAll ? 1 - clamp((tk - tMin) / spanT, 0, 1) : clamp((now - tk) / spanT, 0, 1);
    const a = baseA * (1 - fadeAmt * 0.76 * age);
    if (a < 0.008) continue;

    for (const it of snap.items) {
      if (it.t === "mesh") {
        const c = new Float32Array(it.c.length);
        for (let k = 0; k < it.n; k++) {
          const o = k * 4;
          c[o] = tint ? tint[0] : it.c[o];
          c[o + 1] = tint ? tint[1] : it.c[o + 1];
          c[o + 2] = tint ? tint[2] : it.c[o + 2];
          c[o + 3] = it.c[o + 3] * a;
        }
        kit.out.push({ ...it, node: n.id, c, look: tint ? painted : it.look } as MeshItem);
      } else if (it.t === "line") {
        kit.out.push({
          ...it,
          node: n.id,
          c: [tint ? tint[0] : it.c[0], tint ? tint[1] : it.c[1], tint ? tint[2] : it.c[2], it.c[3] * a],
        } as LineItem);
      }
    }

    if (snap.pos) {
      const lp = toLocal(snap.pos);
      if (tickMode === "path") {
        const dir = snap.vel && len(snap.vel) > 1e-5 ? unit(snap.vel) : ([1, 0, 0] as V3);
        const perp = unit(cross(Math.abs(dir[2]) > 0.9 ? [0, 1, 0] : [0, 0, 1], dir));
        const hw = sz * 0.65;
        kit.stroke([lp[0] - perp[0] * hw, lp[1] - perp[1] * hw, lp[2] - perp[2] * hw, lp[0] + perp[0] * hw, lp[1] + perp[1] * hw, lp[2] + perp[2] * hw], Math.min(1, a * 1.8), 2, tickTone);
      } else if (tickMode === "x" || tickMode === "xy") {
        const floorY = baseLine + 0.02;
        if (Math.abs(lp[1] - floorY) > sz * 0.2) {
          kit.stroke([lp[0], lp[1], lp[2], lp[0], floorY, lp[2]], Math.min(0.6, a * 0.6), 1.1, tickTone, dashed);
        }
        kit.stroke([lp[0], floorY, lp[2], lp[0], floorY + sz * 1.4, lp[2]], Math.min(1, a * 1.8), 2.4, tickTone);
      }
      if (tickMode === "y" || tickMode === "xy") {
        const axisX = p.baseline ? baseLine : 0;
        if (Math.abs(lp[0] - axisX) > sz * 0.2) {
          kit.stroke([lp[0], lp[1], lp[2], axisX, lp[1], lp[2]], Math.min(0.6, a * 0.6), 1.1, tickTone, dashed);
        }
        kit.stroke([axisX, lp[1], lp[2], axisX + sz * 1.4, lp[1], lp[2]], Math.min(1, a * 1.8), 2.4, tickTone);
      }
      if (velOn && snap.vel && velScale > 0) {
        const vd: V3 = [snap.vel[0] * velScale, snap.vel[1] * velScale, snap.vel[2] * velScale];
        arrowShape(kit, ident(), snap.pos, vd, Math.min(sz * 0.2, u * 0.42), Math.min(1, a * 1.75), theme.tones[velTone], flat);
      }
      if (raw.labels === true) {
        const dir = snap.vel && len(snap.vel) > 1e-5 ? unit(snap.vel) : ([1, 0, 0] as V3);
        const up = unit(cross([0, 0, 1], dir));
        const off = sz * 1.2 + u * 1.2;
        const unitStr = sim.p.doc.time?.unit ?? "s";
        kit.say([lp[0] + up[0] * off, lp[1] + up[1] * off, lp[2] + up[2] * off], sideOf(up), makeParts(undefined, kit.locale, tk, unitStr, 2), { tone: tickTone, key: `t${i}`, alpha: Math.min(1, a * 1.8), size: 0.85 });
      }
    }
  }
}

// ------------------------------------------------------------------ 2. mark

function comOf(n: CNode, e: Env): V3 | null {
  const list_ = n.p.of as { at: Fn[]; mass?: Fn }[] | undefined;
  if (!list_?.length) return null;
  let [sx, sy, sz, sm] = [0, 0, 0, 0];
  for (const item of list_) {
    const m = item.mass ? item.mass(e) : 1;
    if (!Number.isFinite(m) || m < 0) continue;
    const q = v3(item.at, e);
    if (!Number.isFinite(q[0] + q[1] + q[2])) continue;
    sx += q[0] * m;
    sy += q[1] * m;
    sz += q[2] * m;
    sm += m;
  }
  return sm > 1e-12 ? [sx / sm, sy / sm, sz / sm] : null;
}

function circlePts(cx: number, cy: number, cz: number, r: number, n: number, a0 = 0, a1 = Math.PI * 2): number[] {
  const pts: number[] = [];
  for (let i = 0; i <= n; i++) {
    const a = a0 + ((a1 - a0) * i) / n;
    pts.push(cx + Math.cos(a) * r, cy + Math.sin(a) * r, cz);
  }
  return pts;
}

function drawMark(n: CNode, kit: Draw): void {
  const { e, theme, u, flat, alpha } = kit;
  const { p, raw } = n;
  const kind = String(raw.kind) as (typeof MARK_KINDS)[number];
  const tone: Tone = (raw.tone as Tone | undefined) ?? (kind === "com" ? "ink" : "ink");
  const col = theme.tones[tone];
  const bg = pageBg(theme.dark);
  const [solid, drawn] = [alpha * (1 - flat), alpha * flat];
  const look2d = flatly();
  const z2d = u * 2.2;
  const orig = p.at ? v3(p.at, e) : ([0, 0, 0] as V3);
  const sidePick = (raw.side as string | undefined);

  switch (kind) {
    case "com": {
      const cPos = comOf(n, e);
      const off: V3 = cPos ? [cPos[0] - orig[0], cPos[1] - orig[1], cPos[2] - orig[2]] : [0, 0, 0];
      const T = mul(kit.m, atM(off));
      const r = p.size ? (p.size as Fn)(e) : u * 2.4;
      if (!(r > 1e-6)) return;
      const seg = kit.sides(16, 32);
      const qg = quadGeo();
      if (drawn > 0.004) {
        kit.put(G.rod(seg), mul(T, along([0, 0, z2d], [0, 0, 1], 1, [2 * r, 0.004, 2 * r])), drawn, 0, look2d, bg);
        for (const ang of [0, Math.PI]) {
          kit.put(qg, mul(T, mul(atM([0, 0, z2d + 0.008]), mul(rotZM(ang), scaled(ident(), r * 0.96, r * 0.96, 0.005)))), drawn, 0, look2d, col);
        }
        kit.stroke(circlePts(off[0], off[1], off[2] + z2d + 0.015, r, seg), drawn, 1.8, tone);
        const cr = r * 1.3;
        kit.stroke([off[0] - cr, off[1], off[2] + z2d + 0.015, off[0] + cr, off[1], off[2] + z2d + 0.015], drawn, 1.4, tone);
        kit.stroke([off[0], off[1] - cr, off[2] + z2d + 0.015, off[0], off[1] + cr, off[2] + z2d + 0.015], drawn, 1.4, tone);
      }
      if (solid > 0.004) {
        const d = r * 0.28;
        kit.put(G.rod(seg), mul(T, along([0, 0, 0], [0, 0, 1], 1, [2 * r, d * 0.85, 2 * r])), solid, 0, painted, bg);
        for (const ang of [0, Math.PI]) {
          kit.put(qg, mul(T, mul(rotZM(ang), scaled(ident(), r * 0.98, r * 0.98, d))), solid, 0, painted, col);
        }
        for (const s of [-1, 1]) kit.stroke(circlePts(off[0], off[1], off[2] + s * d * 0.52, r, seg), solid, 1.5, tone);
        const cr = r * 1.35;
        kit.stroke([off[0] - cr, off[1], off[2], off[0] + cr, off[1], off[2]], solid * 0.85, 1.3, tone);
        kit.stroke([off[0], off[1] - cr, off[2], off[0], off[1] + cr, off[2]], solid * 0.85, 1.3, tone);
        kit.stroke([off[0], off[1], off[2] - cr, off[0], off[1], off[2] + cr], solid * 0.85, 1.3, tone);
      }
      const s = sidePick ?? "top";
      const dLab = r * 1.45 + u * 0.8;
      kit.say([off[0] + (s === "right" ? dLab : s === "left" ? -dLab : 0), off[1] + (s === "top" ? dLab : s === "bottom" ? -dLab : 0), off[2] + z2d], s, n.label, { tone });
      return;
    }
    case "pivot": {
      const s = p.size ? (p.size as Fn)(e) : u * 4.4;
      if (!(s > 1e-6)) return;
      const seg = kit.sides(12, 24);
      const pinR = s * 0.16;
      const tg = triGeo();
      if (drawn > 0.004) {
        kit.put(tg, mul(kit.m, mul(atM([0, 0, z2d]), scaled(ident(), s, s, 0.004))), drawn, 0, look2d, bg);
        kit.stroke([0, 0, z2d + 0.01, -0.58 * s, -s, z2d + 0.01, 0.58 * s, -s, z2d + 0.01, 0, 0, z2d + 0.01], drawn, 2, tone);
        kit.stroke([-0.82 * s, -s, z2d + 0.01, 0.82 * s, -s, z2d + 0.01], drawn, 2.2, tone);
        for (let i = -2; i <= 2; i++) {
          const hx = i * 0.32 * s;
          kit.stroke([hx, -s, z2d + 0.01, hx - 0.2 * s, -1.28 * s, z2d + 0.01], drawn * 0.8, 1.4, tone);
        }
        kit.put(G.rod(seg), mul(kit.m, along([0, 0, z2d + 0.012], [0, 0, 1], 1, [2 * pinR, 0.004, 2 * pinR])), drawn, 0, look2d, bg);
        kit.stroke(circlePts(0, 0, z2d + 0.018, pinR, seg), drawn, 1.8, tone);
      }
      if (solid > 0.004) {
        const d = s * 0.45;
        kit.put(tg, mul(kit.m, scaled(ident(), s, s, d)), solid * 0.85, 0, painted, theme.tones.muted);
        kit.put(G.box(), mul(kit.m, compose([0, -1.06 * s, 0], [0, 0, 0], [1.65 * s, 0.12 * s, d * 1.15])), solid, 0, painted, col);
        kit.put(G.rod(seg), mul(kit.m, along([0, 0, 0], [0, 0, 1], 1, [2.2 * pinR, d * 1.25, 2.2 * pinR])), solid, 0, painted, col);
      }
      const sp = sidePick ?? "bottom";
      kit.say([sp === "right" ? s : sp === "left" ? -s : 0, sp === "top" ? s * 0.45 : -s * 1.45, z2d], sp, n.label, { tone });
      return;
    }
    case "hinge": {
      const r = p.size ? (p.size as Fn)(e) : u * 1.8;
      if (!(r > 1e-6)) return;
      const seg = kit.sides(14, 28);
      if (drawn > 0.004) {
        kit.put(G.rod(seg), mul(kit.m, along([0, 0, z2d], [0, 0, 1], 1, [2 * r, 0.004, 2 * r])), drawn, 0, look2d, col);
        kit.put(G.rod(seg), mul(kit.m, along([0, 0, z2d + 0.008], [0, 0, 1], 1, [1.24 * r, 0.004, 1.24 * r])), drawn, 0, look2d, bg);
        kit.put(G.rod(seg), mul(kit.m, along([0, 0, z2d + 0.014], [0, 0, 1], 1, [0.42 * r, 0.004, 0.42 * r])), drawn, 0, look2d, col);
      }
      if (solid > 0.004) {
        const d = r * 0.8;
        kit.put(G.rod(seg), mul(kit.m, along([0, 0, 0], [0, 0, 1], 1, [2 * r, d, 2 * r])), solid, r * 0.1, painted, col);
        kit.put(G.rod(seg), mul(kit.m, along([0, 0, 0], [0, 0, 1], 1, [1.15 * r, d * 1.06, 1.15 * r])), solid, 0, painted, bg);
      }
      const sp = sidePick ?? "top";
      const dLab = r * 1.4 + u * 0.7;
      kit.say([sp === "right" ? dLab : sp === "left" ? -dLab : 0, sp === "top" ? dLab : sp === "bottom" ? -dLab : 0, z2d], sp, n.label, { tone });
      return;
    }
    case "node": {
      const r = p.size ? (p.size as Fn)(e) : u * 1.5;
      if (!(r > 1e-6)) return;
      const seg = kit.sides(12, 24);
      if (drawn > 0.004) {
        kit.put(G.rod(seg), mul(kit.m, along([0, 0, z2d], [0, 0, 1], 1, [2.7 * r, 0.004, 2.7 * r])), drawn * 0.9, 0, look2d, bg);
        kit.put(G.rod(seg), mul(kit.m, along([0, 0, z2d + 0.008], [0, 0, 1], 1, [2 * r, 0.004, 2 * r])), drawn, 0, look2d, col);
        kit.stroke([0, -r * 1.75, z2d + 0.012, 0, r * 1.75, z2d + 0.012], drawn * 0.85, 1.6, tone);
      }
      if (solid > 0.004) {
        kit.put(G.ball(seg), mul(kit.m, scaled(ident(), 2 * r, 2 * r, 2 * r)), solid, 0, painted, col);
        kit.stroke([0, -r * 1.85, 0, 0, r * 1.85, 0], solid * 0.85, 1.6, tone);
      }
      const sp = sidePick ?? "bottom";
      const dLab = r * 1.9 + u * 0.7;
      kit.say([sp === "right" ? dLab : sp === "left" ? -dLab : 0, sp === "top" ? dLab : sp === "bottom" ? -dLab : 0, z2d], sp, n.label, { tone });
      return;
    }
    case "antinode": {
      const s = p.size ? (p.size as Fn)(e) : u * 3.6;
      if (!(s > 1e-6)) return;
      const r = Math.max(u * 0.36, s * 0.11);
      arrowShape(kit, kit.m, [0, 0, flat > 0.5 ? z2d : 0], [0, s, 0], r, alpha, col, flat);
      arrowShape(kit, kit.m, [0, 0, flat > 0.5 ? z2d : 0], [0, -s, 0], r, alpha, col, flat);
      const cr = r * 1.9;
      if (drawn > 0.004) {
        kit.put(G.rod(kit.sides(12, 20)), mul(kit.m, along([0, 0, z2d + 0.01], [0, 0, 1], 1, [2 * cr, 0.004, 2 * cr])), drawn, 0, look2d, bg);
        kit.stroke(circlePts(0, 0, z2d + 0.016, cr, 18), drawn, 1.7, tone);
      }
      if (solid > 0.004) kit.put(G.ball(kit.sides(10, 18)), mul(kit.m, scaled(ident(), 2 * cr, 2 * cr, 2 * cr)), solid, 0, painted, col);
      const sp = sidePick ?? "top";
      kit.say([sp === "right" ? s * 0.65 : sp === "left" ? -s * 0.65 : 0, sp === "top" ? s + u * 0.9 : sp === "bottom" ? -s - u * 0.9 : 0, z2d], sp, n.label, { tone });
      return;
    }
    case "fixed": {
      const r = p.size ? (p.size as Fn)(e) : u * 2.0;
      if (!(r > 1e-6)) return;
      const seg = kit.sides(16, 28);
      const z = flat > 0.5 ? z2d : 0;
      if (drawn > 0.004) {
        kit.put(G.rod(seg), mul(kit.m, along([0, 0, z2d], [0, 0, 1], 1, [2 * r, 0.004, 2 * r])), drawn, 0, look2d, bg);
        kit.put(G.rod(seg), mul(kit.m, along([0, 0, z2d + 0.008], [0, 0, 1], 1, [0.9 * r, 0.004, 0.9 * r])), drawn, 0, look2d, col);
      }
      if (solid > 0.004) kit.put(G.ball(seg), mul(kit.m, scaled(ident(), 1.1 * r, 1.1 * r, 1.1 * r)), solid, 0, painted, col);
      kit.stroke(circlePts(0, 0, z + 0.014, r, seg), alpha, 2, tone);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        kit.stroke([dx * r * 0.85, dy * r * 0.85, z + 0.014, dx * r * 1.55, dy * r * 1.55, z + 0.014], alpha, 1.7, tone);
      }
      const sp = sidePick ?? "top";
      const dLab = r * 1.65 + u * 0.7;
      kit.say([sp === "right" ? dLab : sp === "left" ? -dLab : 0, sp === "top" ? dLab : sp === "bottom" ? -dLab : 0, z], sp, n.label, { tone });
      return;
    }
    case "right-angle": {
      const s = p.size ? (p.size as Fn)(e) : u * 2.8;
      if (!(s > 1e-6)) return;
      let u1: V3 = [1, 0, 0];
      let u2: V3 = [0, 1, 0];
      if (p.from && p.to) {
        const a = sub(v3(p.from, e), orig);
        const b = sub(v3(p.to, e), orig);
        if (len(a) < 1e-8 || len(b) < 1e-8) return;
        u1 = unit(a);
        const proj = dot(b, u1);
        const orth: V3 = [b[0] - proj * u1[0], b[1] - proj * u1[1], b[2] - proj * u1[2]];
        u2 = len(orth) > 1e-8 ? unit(orth) : unit(b);
      }
      const z = flat > 0.5 ? z2d : 0;
      const p1: V3 = [u1[0] * s, u1[1] * s, u1[2] * s + z];
      const p2: V3 = [u2[0] * s, u2[1] * s, u2[2] * s + z];
      const pc: V3 = [(u1[0] + u2[0]) * s, (u1[1] + u2[1]) * s, (u1[2] + u2[2]) * s + z];
      kit.stroke([p1[0], p1[1], p1[2], pc[0], pc[1], pc[2], p2[0], p2[1], p2[2]], alpha, 1.9, tone);
      if (n.label) {
        const diag = unit([u1[0] + u2[0], u1[1] + u2[1], u1[2] + u2[2]]);
        kit.say([diag[0] * (s * 1.55 + u), diag[1] * (s * 1.55 + u), diag[2] * (s * 1.55 + u) + z], sidePick ?? sideOf(diag), n.label, { tone });
      }
      return;
    }
    case "equal": {
      const s = p.size ? (p.size as Fn)(e) : u * 2.2;
      if (!(s > 1e-6)) return;
      const count = clamp(Math.round((raw.count as number | undefined) ?? 1), 1, 3);
      const segs: [V3, V3][] = [];
      if (p.segments) {
        for (const pair of p.segments as Fn[][][]) segs.push([sub(v3(pair[0], e), orig), sub(v3(pair[1], e), orig)]);
      } else if (p.from && p.to) {
        segs.push([sub(v3(p.from, e), orig), sub(v3(p.to, e), orig)]);
      } else {
        segs.push([[-s, 0, 0], [s, 0, 0]]);
      }
      const z = flat > 0.5 ? z2d : 0;
      let labelAt: V3 | null = null;
      let labelNorm: V3 = [0, 1, 0];
      for (const [a, b] of segs) {
        const d = sub(b, a);
        if (len(d) < 1e-8) continue;
        const t = unit(d);
        const norm = unit(cross(Math.abs(t[2]) > 0.9 ? [0, 1, 0] : [0, 0, 1], t));
        const mid: V3 = [(a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5, (a[2] + b[2]) * 0.5 + z];
        const gap = s * 0.42;
        const half = s * 0.65;
        for (let k = 0; k < count; k++) {
          const shift = (k - (count - 1) * 0.5) * gap;
          const cx = mid[0] + t[0] * shift;
          const cy = mid[1] + t[1] * shift;
          const cz = mid[2] + t[2] * shift;
          kit.stroke([cx - norm[0] * half, cy - norm[1] * half, cz - norm[2] * half, cx + norm[0] * half, cy + norm[1] * half, cz + norm[2] * half], alpha, 2.2, tone);
        }
        if (!labelAt) {
          labelAt = [mid[0] + norm[0] * (half + u), mid[1] + norm[1] * (half + u), mid[2] + norm[2] * (half + u)];
          labelNorm = norm;
        }
      }
      if (n.label && labelAt) kit.say(labelAt, sidePick ?? sideOf(labelNorm), n.label, { tone });
      return;
    }
    case "instant": {
      const r = p.size ? (p.size as Fn)(e) : u * 2.1;
      if (!(r > 1e-6)) return;
      const seg = kit.sides(16, 28);
      const z = flat > 0.5 ? z2d : 0;
      // Optional dashed construction rays to points on the body
      if (p.rays) {
        const dashed = raw.dash !== false;
        for (const rf of p.rays as Fn[][]) {
          const q = sub(v3(rf, e), orig);
          kit.stroke([0, 0, z, q[0], q[1], q[2] + z], alpha * 0.55, 1.35, tone, dashed);
          kit.put(G.rod(10), mul(kit.m, along([q[0], q[1], q[2] + z], [0, 0, 1], 1, [r * 0.55, 0.006, r * 0.55])), alpha * 0.85, 0, flat > 0.5 ? look2d : painted, col);
        }
      }
      if (drawn > 0.004) kit.put(G.rod(seg), mul(kit.m, along([0, 0, z2d], [0, 0, 1], 1, [2 * r, 0.004, 2 * r])), drawn, 0, look2d, bg);
      if (solid > 0.004) kit.put(G.ball(seg), mul(kit.m, scaled(ident(), r * 0.75, r * 0.75, r * 0.75)), solid, 0, painted, col);
      kit.stroke(circlePts(0, 0, z + 0.014, r, seg), alpha, 2, tone);
      const cr = r * 1.4;
      kit.stroke([-cr, 0, z + 0.014, cr, 0, z + 0.014], alpha, 1.5, tone);
      kit.stroke([0, -cr, z + 0.014, 0, cr, z + 0.014], alpha, 1.5, tone);
      // Curved rotation-sense arc around the instant centre
      const ar = r * 1.65;
      const a0 = 0.25;
      const a1 = Math.PI * 1.35;
      kit.stroke(circlePts(0, 0, z + 0.014, ar, 18, a0, a1), alpha * 0.85, 1.6, tone);
      const tip: V3 = [Math.cos(a1) * ar, Math.sin(a1) * ar, z + 0.014];
      const tan: V3 = [-Math.sin(a1), Math.cos(a1), 0];
      const aw = Math.max(u * 0.8, r * 0.55);
      kit.put(G.cone(kit.sides(8, 16)), mul(kit.m, along([tip[0] - tan[0] * aw, tip[1] - tan[1] * aw, tip[2]], tan, 1, [aw * 0.7, aw, aw * 0.7])), alpha * 0.85, 0, flat > 0.5 ? look2d : painted, col);
      const sp = sidePick ?? "bottom";
      const dLab = ar + u * 1.1;
      kit.say([sp === "right" ? dLab : sp === "left" ? -dLab : 0, sp === "top" ? dLab : sp === "bottom" ? -dLab : 0, z], sp, n.label, { tone });
      return;
    }
  }
}

// ------------------------------------------------------------------ 3. projection

function projectionBasis(n: CNode, rawWorld: V3, kit: Draw): { dirs: V3[]; kind: "scene" | "turned" | "along" } | null {
  const { e } = kit;
  const { p, raw } = n;
  if (p.angle !== undefined) {
    const a = (p.angle as Fn)(e);
    if (!Number.isFinite(a)) return null;
    const dirs: V3[] = [[Math.cos(a), Math.sin(a), 0], [-Math.sin(a), Math.cos(a), 0]];
    if (Math.abs(rawWorld[2]) > 0.02 * (len(rawWorld) || 1)) dirs.push([0, 0, 1]);
    return { dirs, kind: "turned" };
  }
  if (raw.along !== undefined) {
    let e1: V3 | null = null;
    if (typeof raw.along === "string") {
      const ref = n.all.get(raw.along.split(".")[0]);
      if (ref) {
        if (ref.p.from && ref.p.to) {
          const rm = ref.parent ? matrixOf(ref.parent, e) : ident();
          const d = sub(apply(rm, ...v3(ref.p.to, e)), apply(rm, ...v3(ref.p.from, e)));
          if (len(d) > 1e-8) e1 = unit(d);
        } else if (Array.isArray(ref.p.points) && ref.p.points.length >= 2) {
          const rm = ref.parent ? matrixOf(ref.parent, e) : ident();
          const pts = ref.p.points as Fn[][];
          const d = sub(apply(rm, ...v3(pts[pts.length - 1], e)), apply(rm, ...v3(pts[0], e)));
          if (len(d) > 1e-8) e1 = unit(d);
        } else if (ref.type === "trail" || ref.moves) {
          const kin = velocityOf(kit, ref.id, e[kit.sim.p.t]);
          if (kin && len(kin.vel) > 1e-6) e1 = unit(kin.vel);
        }
        if (!e1) {
          const d = turn(matrixOf(ref, e), 1, 0, 0);
          if (len(d) > 1e-8) e1 = unit(d);
        }
      }
    } else if (p.along) {
      const d = v3(p.along, e);
      if (len(d) > 1e-8) e1 = unit(d);
    }
    if (!e1) return null;
    let e2: V3;
    if (Math.abs(e1[2]) < 0.05 && Math.abs(rawWorld[2]) < 1e-4 * (len(rawWorld) || 1)) {
      e2 = unit([-e1[1], e1[0], 0]);
    } else {
      const par = dot(rawWorld, e1);
      const perp: V3 = [rawWorld[0] - par * e1[0], rawWorld[1] - par * e1[1], rawWorld[2] - par * e1[2]];
      e2 = len(perp) > 1e-6 ? unit(perp) : unit(cross(Math.abs(e1[2]) > 0.9 ? [0, 1, 0] : [0, 0, 1], e1));
    }
    return { dirs: [e1, e2], kind: "along" };
  }
  const dirs: V3[] = [[1, 0, 0], [0, 1, 0]];
  if (Math.abs(rawWorld[2]) > 0.02 * (len(rawWorld) || 1)) dirs.push([0, 0, 1]);
  return { dirs, kind: "scene" };
}

function drawProjection(n: CNode, kit: Draw): void {
  const { e, theme, u, flat, alpha } = kit;
  const { p, raw } = n;
  const arr = n.all.get(String(raw.of));
  if (!arr || arr.type !== "arrow") return;
  const info = readArrow(arr, e, u);
  if (!info) return;
  const totalVis = len(info.visWorld);
  if (!(totalVis > u * 0.5)) return;

  const basis = projectionBasis(n, info.rawWorld, kit);
  if (!basis) return;

  const a = alpha * Math.min(1, info.alpha > 0.01 ? 1 : 0);
  if (a < 0.004) return;

  const shaftR = p.r ? (p.r as Fn)(e) : info.r * 0.84;
  const showBox = raw.box !== false;
  const dashed = raw.dash !== false;
  const showValues = raw.values !== false;
  const signed = raw.signed === true;
  const digits = (raw.digits as number | undefined) ?? 3;
  const unitStr = (raw.unit as string | undefined) ?? (p.inferredUnit as string | undefined);
  const nameList = (p.compiledNames as (Words | undefined)[] | undefined) ?? [];
  const root = symbolRoot(arr.raw.label as Text | undefined);
  const defSub = basis.kind === "scene" ? ["x", "y", "z"] : ["\\parallel", "\\perp", "n"];
  const defTones: Tone[] = raw.tone
    ? [raw.tone as Tone, raw.tone as Tone, raw.tone as Tone]
    : info.tone === "force"
      ? ["accent", "reaction", "moment"]
      : ["accent", "velocity", "moment"];
  const tones = (raw.tones as Tone[] | undefined) ?? defTones;
  const invM = invert(kit.m);
  const toLocal = (q: V3): V3 => apply(invM, q[0], q[1], q[2]);

  type Comp = { i: number; val: number; vis: V3; end: V3; tone: Tone; active: boolean };
  const comps: Comp[] = basis.dirs.map((dir, i) => {
    const val = dot(info.rawWorld, dir);
    const visLen = val * info.lenScale;
    const vis: V3 = [dir[0] * visLen, dir[1] * visLen, dir[2] * visLen];
    const end: V3 = [info.origin[0] + vis[0], info.origin[1] + vis[1], info.origin[2] + vis[2]];
    return { i, val, vis, end, tone: tones[i] ?? defTones[i % 3], active: Math.abs(visLen) > Math.max(u * 0.65, totalVis * 0.025) };
  });
  const active = comps.filter((c) => c.active);
  if (!active.length) return;

  const zLift = flat > 0.5 ? u * 2.0 : 0;
  const origZ: V3 = [info.origin[0], info.origin[1], info.origin[2] + zLift];
  const tip: V3 = [origZ[0] + info.visWorld[0], origZ[1] + info.visWorld[1], origZ[2] + info.visWorld[2]];

  // Component arrows
  for (const c of active) {
    arrowShape(kit, ident(), origZ, c.vis, shaftR, a, theme.tones[c.tone], flat);
  }

  // Dashed projection box
  if (showBox && active.length >= 2) {
    const boxTone: Tone = (raw.tone as Tone | undefined) ?? "muted";
    const tLoc = toLocal(tip);
    if (active.length === 2) {
      for (const c of active) {
        const pLoc = toLocal([c.end[0], c.end[1], c.end[2] + zLift]);
        kit.stroke([pLoc[0], pLoc[1], pLoc[2], tLoc[0], tLoc[1], tLoc[2]], a * 0.6, 1.35, boxTone, dashed);
      }
    } else {
      const [c0, c1, c2] = active;
      const sum2 = (x: Comp, y: Comp): V3 => toLocal([origZ[0] + x.vis[0] + y.vis[0], origZ[1] + x.vis[1] + y.vis[1], origZ[2] + x.vis[2] + y.vis[2]]);
      const p0 = toLocal([c0.end[0], c0.end[1], c0.end[2] + zLift]), p1 = toLocal([c1.end[0], c1.end[1], c1.end[2] + zLift]), p2 = toLocal([c2.end[0], c2.end[1], c2.end[2] + zLift]);
      const p01 = sum2(c0, c1), p02 = sum2(c0, c2), p12 = sum2(c1, c2);
      for (const [q0, q1] of [[p0, p01], [p1, p01], [p0, p02], [p2, p02], [p1, p12], [p2, p12], [p01, tLoc], [p02, tLoc], [p12, tLoc]] as const) {
        kit.stroke([q0[0], q0[1], q0[2], q1[0], q1[1], q1[2]], a * 0.5, 1.2, boxTone, dashed);
      }
    }
  }

  // Labels placed strictly OUTSIDE the projection box so they never cover each other or the main arrow
  for (const c of active) {
    const other = active.find((o) => o !== c);
    const cDir = unit(c.vis);
    const outDir: V3 = other
      ? unit([-other.vis[0], -other.vis[1], -other.vis[2]])
      : unit(cross(Math.abs(cDir[2]) > 0.9 ? [0, 1, 0] : [0, 0, 1], cDir));
    const lift = shaftR * 2.5 + u * 1.9;
    const wPos: V3 = [
      info.origin[0] + c.vis[0] * 0.65 + outDir[0] * lift,
      info.origin[1] + c.vis[1] * 0.65 + outDir[1] * lift,
      info.origin[2] + c.vis[2] * 0.65 + outDir[2] * lift,
    ];
    const fallbackName = root ? `$${root}_{${defSub[c.i]}}$` : `$${defSub[c.i]}$`;
    const numVal = showValues ? (signed ? c.val : Math.abs(c.val)) : undefined;
    const words = makeParts(nameList[c.i], kit.locale, numVal, unitStr, digits, nameList[c.i] ? "" : fallbackName);
    kit.say(toLocal(wPos), sideOf(outDir), words, { tone: c.tone, key: `c${c.i}`, alpha: a });
  }
}

// ------------------------------------------------------------------ 4. fbd

function findFbdForces(n: CNode, nodes: readonly CNode[]): { bodyNodes: CNode[]; forceNodes: CNode[]; projNodes: CNode[] } {
  const target = n.all.get(String(n.raw.of));
  if (!target) return { bodyNodes: [], forceNodes: [], projNodes: [] };
  const bodyNodes = descendantsOf(target, nodes, SKIP_GHOST, n.id);
  const bodyIds = new Set([target.id, ...bodyNodes.map((b) => b.id)]);

  // Also include any `com` mark whose `of` references this body
  const comIds = new Set<string>();
  for (const q of nodes) {
    if (q.type !== "mark" || q.raw.kind !== "com" || !Array.isArray(q.raw.of)) continue;
    const refs = q.raw.of as { at?: unknown }[];
    if (refs.some((r) => typeof r.at === "string" && bodyIds.has(r.at.split(".")[0]))) comIds.add(q.id);
  }

  let forceNodes: CNode[];
  if (Array.isArray(n.raw.forces)) {
    forceNodes = (n.raw.forces as string[]).map((id) => n.all.get(id)).filter((q): q is CNode => !!q && q.type === "arrow");
  } else {
    forceNodes = nodes.filter((q) => {
      if (q.type !== "arrow") return false;
      if (typeof q.raw.body === "string") return bodyIds.has(q.raw.body);
      if (NON_FORCE_TONES.has(String(q.raw.tone ?? ""))) return false;
      if (typeof q.raw.at === "string") {
        const ref = q.raw.at.split(".")[0];
        if (bodyIds.has(ref) || comIds.has(ref)) return true;
      }
      return q.chain.some((c) => bodyIds.has(c.id));
    });
  }
  const forceIds = new Set(forceNodes.map((f_) => f_.id));
  const projNodes = nodes.filter((q) => q.type === "projection" && forceIds.has(String(q.raw.of)));
  return { bodyNodes, forceNodes, projNodes };
}

function fbdDelta(n: CNode, bodyPos: V3, e: Env): V3 {
  if (n.p.aside) return v3(n.p.aside, e);
  if (n.p.at) return sub(v3(n.p.at, e), bodyPos);
  return [0, 0, 0];
}

function drawFbd(n: CNode, kit: Draw): void {
  const { e, theme, u, flat, alpha } = kit;
  const { p, raw } = n;
  const target = n.all.get(String(raw.of));
  if (!target || alpha < 0.004) return;

  const bodyPos = kit.where(target.id);
  if (!bodyPos) return;

  const delta = fbdDelta(n, bodyPos, e);
  const movedAside = len(delta) > 1e-6;
  const bodyNodes = (p.bodyNodes as CNode[] | undefined) ?? [];
  const forceNodes = (p.forceNodes as CNode[] | undefined) ?? [];
  const center: V3 = [bodyPos[0] + delta[0], bodyPos[1] + delta[1], bodyPos[2] + delta[2]];
  const invM = invert(kit.m);
  const toLocal = (q: V3): V3 => apply(invM, q[0], q[1], q[2]);

  // Moved aside: emit a clean copy of the isolated body at center
  let bodyRadius = u * 6;
  if (movedAside && bodyNodes.length) {
    const snap = kit.snapshot(bodyNodes.map((b) => b.id));
    let maxR = 0;
    for (const it of snap) {
      if (it.t === "mesh") {
        const m = new Float32Array(it.m);
        const c = new Float32Array(it.c);
        for (let k = 0; k < it.n; k++) {
          m[k * 16 + 12] += delta[0];
          m[k * 16 + 13] += delta[1];
          m[k * 16 + 14] += delta[2];
          c[k * 4 + 3] *= alpha;
          const s = it.geo.r * Math.max(Math.hypot(m[k * 16], m[k * 16 + 1], m[k * 16 + 2]), Math.hypot(m[k * 16 + 4], m[k * 16 + 5], m[k * 16 + 6]), Math.hypot(m[k * 16 + 8], m[k * 16 + 9], m[k * 16 + 10]));
          maxR = Math.max(maxR, Math.hypot(m[k * 16 + 12] - center[0], m[k * 16 + 13] - center[1], m[k * 16 + 14] - center[2]) + s);
        }
        const geo = it.geo.home ? { ...it.geo, home: undefined } : it.geo;
        kit.out.push({ ...it, node: n.id, geo, m, c } as MeshItem);
      } else if (it.t === "line") {
        const q = new Float32Array(it.p.length);
        for (let i = 0; i < it.p.length; i += 3) {
          q[i] = it.p[i] + delta[0];
          q[i + 1] = it.p[i + 1] + delta[1];
          q[i + 2] = it.p[i + 2] + delta[2];
        }
        kit.out.push({ ...it, node: n.id, p: q, c: [it.c[0], it.c[1], it.c[2], it.c[3] * alpha] } as LineItem);
      }
    }
    if (maxR > 1e-4) bodyRadius = maxR;
  }

  // Optional dashed isolation ring around the body
  const showFrame = raw.frame === true || (movedAside && raw.frame !== false);
  if (showFrame) {
    const r = Math.max(bodyRadius * 1.22, u * 5.5);
    const lc = toLocal(center);
    kit.stroke(circlePts(lc[0], lc[1], lc[2], r, kit.sides(24, 40)), alpha * 0.5, 1.4, (raw.tone as Tone | undefined) ?? "muted", raw.dash !== false);
  }

  const keepTails = raw.tails === "keep";
  const drawForces = movedAside || !keepTails;
  const zLift = flat > 0.5 ? u * 2.4 : 0;
  const centerZ: V3 = [center[0], center[1], center[2] + zLift];
  let [sumRx, sumRy, sumRz] = [0, 0, 0];
  let [sumVx, sumVy, sumVz] = [0, 0, 0];
  let maxShaft = u * 0.55;
  let countForces = 0;
  const placedTips: V3[] = [];

  for (let i = 0; i < forceNodes.length; i++) {
    const arr = forceNodes[i];
    const info = readArrow(arr, e, u);
    if (!info) continue;
    const L = len(info.visWorld);
    if (!(L > u * 0.3)) continue;
    countForces++;
    sumRx += info.rawWorld[0];
    sumRy += info.rawWorld[1];
    sumRz += info.rawWorld[2];
    sumVx += info.visWorld[0];
    sumVy += info.visWorld[1];
    sumVz += info.visWorld[2];
    maxShaft = Math.max(maxShaft, info.r);

    if (!drawForces) continue;
    const tail: V3 = keepTails
      ? [info.origin[0] + delta[0], info.origin[1] + delta[1], info.origin[2] + delta[2] + zLift]
      : movedAside
        ? centerZ
        : [mix(info.origin[0], center[0], alpha), mix(info.origin[1], center[1], alpha), mix(info.origin[2], center[2], alpha) + zLift];
    arrowShape(kit, ident(), tail, info.visWorld, info.r, alpha * info.alpha, theme.tones[info.tone], flat);
    const dir = unit(info.visWorld);
    const tip: V3 = [tail[0] + info.visWorld[0] + dir[0] * u * 1.4, tail[1] + info.visWorld[1] + dir[1] * u * 1.4, tail[2] + info.visWorld[2] + dir[2] * u * 1.4];
    placedTips.push(tip);
    if (arr.label) {
      kit.say(toLocal(tip), sideOf(dir), arr.label, { tone: info.tone, key: `f${i}`, alpha: alpha * info.alpha });
    }
  }
  // Small dot at the shared tail origin in 2D FBD mode
  if (drawForces && !keepTails && countForces > 0 && flat > 0.5) {
    const dr = maxShaft * 2.6;
    kit.put(G.rod(14), along([centerZ[0], centerZ[1], centerZ[2] + u * 0.4], [0, 0, 1], 1, [dr, 0.005, dr]), alpha, 0, flatly(), theme.tones.ink);
  }

  // Optional net force (resultant) arrow
  if (raw.sum === true && countForces > 0) {
    const sumVis: V3 = [sumVx, sumVy, sumVz];
    const sumRaw: V3 = [sumRx, sumRy, sumRz];
    const sumLen = len(sumVis);
    const sumTone: Tone = (raw.sumTone as Tone | undefined) ?? "accent";
    const unitStr = p.forceUnit as string | undefined;
    const sumName = (p.compiledSumLabel as Words | undefined);
    if (sumLen > u * 0.85) {
      const dir = unit(sumVis);
      // Slight perpendicular nudge if a force arrow already runs collinear with the sum
      const perp = unit(cross(Math.abs(dir[2]) > 0.9 ? [0, 1, 0] : [0, 0, 1], dir));
      const tip: V3 = [centerZ[0] + sumVis[0] + dir[0] * u * 1.5, centerZ[1] + sumVis[1] + dir[1] * u * 1.5, centerZ[2] + sumVis[2] + dir[2] * u * 1.5];
      const nearTip = placedTips.some((q) => len(sub(q, tip)) < u * 4.5);
      const start: V3 = nearTip ? [centerZ[0] + perp[0] * maxShaft * 2.4, centerZ[1] + perp[1] * maxShaft * 2.4, centerZ[2] + perp[2] * maxShaft * 2.4] : centerZ;
      arrowShape(kit, ident(), start, sumVis, maxShaft * 1.15, alpha, theme.tones[sumTone], flat);
      const labPos: V3 = nearTip
        ? [start[0] + sumVis[0] + perp[0] * u * 1.6 + dir[0] * u * 1.2, start[1] + sumVis[1] + perp[1] * u * 1.6 + dir[1] * u * 1.2, start[2] + sumVis[2]]
        : tip;
      placedTips.push(labPos);
      const words = makeParts(sumName, kit.locale, len(sumRaw), unitStr, 3, sumName ? "" : "$\\Sigma F$");
      kit.say(toLocal(labPos), sideOf(nearTip ? perp : dir), words, { tone: sumTone, key: "sum", alpha });
    } else {
      const words = makeParts(undefined, kit.locale, undefined, undefined, 3, "$\\Sigma F = 0$");
      const eqPos: V3 = [centerZ[0], centerZ[1] + Math.max(bodyRadius * 0.95, u * 4.6), centerZ[2]];
      placedTips.push(eqPos);
      kit.say(toLocal(eqPos), "top", words, { tone: sumTone, key: "sum", alpha });
    }
  }

  if (n.label) {
    const rLab = Math.max(bodyRadius * 1.32, u * 6.2);
    const topPos: V3 = [centerZ[0], centerZ[1] + rLab, centerZ[2]];
    const botPos: V3 = [centerZ[0], centerZ[1] - rLab, centerZ[2]];
    const topClear = placedTips.reduce((d, q) => Math.min(d, len(sub(q, topPos))), Infinity);
    const botClear = placedTips.reduce((d, q) => Math.min(d, len(sub(q, botPos))), Infinity);
    const useTop = topClear >= botClear;
    kit.say(toLocal(useTop ? topPos : botPos), useTop ? "top" : "bottom", n.label, { tone: (raw.tone as Tone | undefined) ?? "ink", alpha });
  }
}

function postFbd(nodes: readonly CNode[], items: Item[], e: Env): Item[] {
  const active: { node: CNode; k: number; aside: boolean; restFade: number; keep: Set<string>; swapForces: Set<string> }[] = [];
  for (const n of nodes) {
    if (n.type !== "fbd") continue;
    const k = chainShow(n, e) * (n.p.opacity ? clamp((n.p.opacity as Fn)(e), 0, 1) : 1);
    if (k < 0.004) continue;
    const target = n.all.get(String(n.raw.of));
    if (!target) continue;
    const aside = !!(n.p.aside && len(v3(n.p.aside, e)) > 1e-6) || (!!n.p.at && !n.p.aside);
    if (aside && n.p.fade === undefined) continue;
    const restFade = mix(1, n.p.fade ? clamp((n.p.fade as Fn)(e), 0, 1) : 0.12, k);
    const bodyNodes = (n.p.bodyNodes as CNode[] | undefined) ?? [];
    const forceNodes = (n.p.forceNodes as CNode[] | undefined) ?? [];
    const keep = new Set<string>([n.id, target.id, ...bodyNodes.map((b) => b.id)]);
    const swapForces = new Set<string>();
    if (!aside) {
      if (n.raw.tails === "keep") for (const f_ of forceNodes) keep.add(f_.id);
      else for (const f_ of forceNodes) swapForces.add(f_.id);
    }
    active.push({ node: n, k, aside, restFade, keep, swapForces });
  }
  if (!active.length) return items;

  const out: Item[] = [];
  for (const it of items) {
    let m = 1;
    for (const a of active) {
      if (a.keep.has(it.node)) continue;
      if (a.swapForces.has(it.node)) m = Math.min(m, 1 - a.k);
      else m = Math.min(m, a.restFade);
    }
    if (m >= 0.999) {
      out.push(it);
    } else if (m >= 0.004) {
      if (it.t === "mesh") {
        const c = new Float32Array(it.c);
        for (let i = 3; i < c.length; i += 4) c[i] *= m;
        out.push({ ...it, c });
      } else if (it.t === "line") {
        out.push({ ...it, c: [it.c[0], it.c[1], it.c[2], it.c[3] * m] });
      } else {
        out.push({ ...it, alpha: it.alpha * m });
      }
    }
  }
  return out;
}

// ------------------------------------------------------------------ the vocabulary

export const marks: Vocab = {
  name: "Marks",
  types: {
    ghosts: {
      doc: "Stroboscopic copies of any node or group from the solved run, faded with age, with optional tick marks and velocity arrows.",
      words: "strobe stroboscopic snapshot copies motion trail",
      fields: {
        of: req(node([], "The node or group to copy")),
        step: expr("Time step between copies, in the unit of t"),
        count: expr("Number of copies across the run, 6 by default when neither step nor times is given"),
        times: list(expr(), "Specific moments to show copies at", { min: 1 }),
        from: expr("Earliest moment, 0 by default"),
        until: expr("Latest moment, the end of the run by default"),
        all: f("bool", "Show copies from the whole run at once instead of only up to the current time"),
        opacity: expr("Opacity of the newest copy, 0.45 by default"),
        fade: f("expr", "How much older copies fade, 0 to 1 (0.7 by default; false keeps all equal)", { or: f("bool") }),
        tone: one(TONES, "Tint all copies with one tone instead of their own colours"),
        ticks: f("enum", "Tick marks at each copy: path (across the path), x (drop to floor), y (drop to vertical axis), xy (both)", { values: ["path", "x", "y", "xy"], or: f("bool") }),
        baseline: expr("Floor height for x ticks, or x position for y ticks; view.ground (or 0) by default"),
        velocity: f("expr", "Draw velocity arrows at each copy: true for automatic scale, or scene units per unit speed", { or: f("bool") }),
        velocityTone: one(TONES, "Tone of the velocity arrows, velocity by default"),
        dash: f("bool", "Dashed drop lines for x and y ticks, true by default"),
        size: expr("Size of tick marks and velocity shafts, automatic by default"),
        labels: f("bool", "Label each copy with its time"),
      },
      oneOf: [["step", "count", "times"]],
      start: { of: "ball", count: 5, all: true, velocity: true },
      with: { ball: { type: "sphere", r: 0.06, at: ["(t/6 - 0.5)*0.7", "0.18*(1 - (t/3 - 1)^2)", 0], material: "copper" } },
    },
    mark: {
      doc: "A diagram mark: centre of mass (com), pivot, hinge, wave node or antinode, fixed point, right-angle, equal lengths, or instant centre.",
      words: "com centre center mass centroid pivot fulcrum hinge pin node antinode fixed point right angle perpendicular equal lengths hash tick instant centre ic",
      fields: {
        kind: req(one(MARK_KINDS, "The symbol to draw")),
        size: expr("Size in scene units, automatic from view width by default"),
        of: list(obj({ at: req(place("Body, port, or [x, y, z]")), mass: expr("Mass of this part, 1 by default") }), "For com: computes the centre of mass of these bodies automatically", { min: 1 }),
        from: place("For right-angle (first ray point) or equal (one end of the segment)"),
        to: place("For right-angle (second ray point) or equal (other end of the segment)"),
        segments: list(list(place(), "[from, to]", { min: 2, max: 2 }), "For equal: several segments to mark as equal length", { min: 1 }),
        rays: list(place(), "For instant: points on the body to draw dashed construction rays to", { min: 1 }),
        count: f("number", "For equal: number of hash ticks (1, 2 or 3; 1 by default)"),
        tone: one(TONES, "Colour meaning, ink by default"),
        dash: f("bool", "Dashed construction rays for instant, true by default"),
        opacity: expr("0 to 1"),
        side: side("Where its label stands"),
      },
      start: { kind: "com" },
    },
    projection: {
      doc: "Decomposes an arrow into components along chosen axes (scene, turned, or along and normal to a slope or path) with a dashed box, names and values.",
      words: "components resolve decompose vector projection parallel normal slope",
      sign: "arrow",
      fields: {
        of: req(node(["arrow"], "The arrow to decompose")),
        angle: expr("Turn the axes anticlockwise in the xy plane, in radians"),
        along: place("Axis direction: [dx, dy, dz], a sloped line/member/box/slopeBlock, or a moving node/trail for tangent and normal"),
        names: list(text(), 'Names for the components, e.g. ["$W_\\\\parallel$", "$W_\\\\perp$"]', { min: 1, max: 3 }),
        values: f("bool", "Show numeric values beside the component names, true by default"),
        signed: f("bool", "Show signed component values instead of magnitudes"),
        digits: f("number", "Significant digits for component values, 3 by default"),
        unit: f("string", "Unit for component values. Found from the arrow by default"),
        tones: list(one(TONES), "Tone for each component arrow", { min: 1, max: 3 }),
        tone: one(TONES, "Single tone for all components and box"),
        box: f("bool", "Draw the dashed projection box, true by default"),
        dash: f("bool", "Dashed projection box lines, true by default"),
        r: expr("Shaft radius of component arrows, 0.84 times the arrow shaft by default"),
        opacity: expr("0 to 1"),
      },
      oneOf: [["angle", "along"]],
      start: { of: "force", values: true },
      with: { force: { type: "arrow", at: [-0.16, -0.1, 0], vec: [0.32, 0.2, 0], tone: "force", label: "$F$" } },
    },
    fbd: {
      doc: "Free-body diagram of a body or group: isolates it in place (fading the rest) or moves a copy aside, with only the forces on it, tails on the body, and an optional net force arrow.",
      words: "free body diagram forces isolate net resultant sum",
      sign: "arrow",
      fields: {
        of: req(node([], "The body or group to isolate")),
        forces: list(node(["arrow"]), "Specific force arrows to include. Found automatically from arrows with body or at on this body by default", { min: 1 }),
        aside: vec("Move the isolated body aside by [dx, dy, dz] instead of fading the rest in place"),
        fade: expr("Opacity of the rest of the scene when shown in place, 0.12 by default"),
        tails: one(["body", "keep"], "Place all force tails on the body (body, default), or keep their original contact points (keep)"),
        sum: f("bool", "Draw the net (resultant) force arrow"),
        sumLabel: text('Label for the net force arrow, "$\\\\Sigma F$" by default'),
        sumTone: one(TONES, "Tone of the net force arrow, accent by default"),
        frame: f("bool", "Draw a dashed boundary around the isolated body, true when moved aside"),
        dash: f("bool", "Dashed boundary line, true by default"),
        tone: one(TONES, "Tone of the boundary ring, muted by default"),
        opacity: expr("0 to 1"),
      },
      start: { of: "block", aside: [0.45, 0, 0], sum: true },
      with: {
        block: { type: "box", size: [0.16, 0.12, 0.12], material: "copper" },
        pull: { type: "arrow", at: "block", vec: [0.22, 0.08, 0], tone: "force", label: "$F$" },
        weight: { type: "arrow", at: "block", vec: [0, -0.18, 0], tone: "force", label: "$W$" },
      },
    },
  },

  compile: (n, c) => {
    const { type, raw, p } = n;
    c.followAll();
    if (type === "ghosts") {
      const ofId = String(raw.of);
      const target = c.doc.nodes[ofId];
      if (target && SKIP_GHOST.has(target.type)) c.err(`${c.path}.of`, `Cannot make ghosts of a ${target.type}`, "Name a body or a group");
      if (!c.doc.time) c.err("time", "Ghosts need a time section", 'Add "time": { "duration": 5 }');
      c.deps.add(c.program.t);
    } else if (type === "projection") {
      if (typeof raw.along === "string") {
        const refId = raw.along.split(".")[0];
        const ref = c.follow(refId);
        if (ref && (ref.type === "trail" || ref.moves)) c.deps.add(c.program.t);
      }
      if (Array.isArray(raw.names)) p.compiledNames = (raw.names as Text[]).map((t, i) => c.say(t, `names.${i}`));
    } else if (type === "fbd") {
      if (Array.isArray(raw.forces)) {
        (raw.forces as string[]).forEach((id, i) => {
          const t = c.doc.nodes[id];
          if (!t) c.err(`${c.path}.forces.${i}`, `There is no node "${id}"`);
          else if (t.type !== "arrow") c.err(`${c.path}.forces.${i}`, `"${id}" is a ${t.type}, not an arrow`);
          else c.follow(id);
        });
      }
      if (raw.sumLabel !== undefined) p.compiledSumLabel = c.say(raw.sumLabel as Text, "sumLabel");
    }
  },

  link: (nodes, c) => {
    for (const n of nodes) {
      if (n.type === "ghosts") {
        const target = n.all.get(String(n.raw.of));
        if (target?.type === "group") {
          for (const d of descendantsOf(target, nodes, SKIP_GHOST, n.id)) for (const s of d.deps) n.deps.push(s);
        }
      } else if (n.type === "projection") {
        const arr = n.all.get(String(n.raw.of));
        if (arr) n.p.inferredUnit = arrowUnit(arr, c.unitOf);
      } else if (n.type === "fbd") {
        const found = findFbdForces(n, nodes);
        n.p.bodyNodes = found.bodyNodes;
        n.p.forceNodes = found.forceNodes;
        n.p.projNodes = found.projNodes;
        for (const q of [...found.bodyNodes, ...found.forceNodes]) for (const s of q.deps) n.deps.push(s);
        for (const f_ of found.forceNodes) {
          const u = arrowUnit(f_, c.unitOf);
          if (u) {
            n.p.forceUnit = u;
            break;
          }
        }
      }
    }
  },

  place: (n, _port, e) => {
    if (n.type === "mark") {
      if (n.raw.kind === "com" && n.p.of) {
        const q = comOf(n, e);
        if (q) return { at: q };
      }
      if (n.raw.kind === "equal" && n.p.from && n.p.to) {
        const [a, b] = [v3(n.p.from, e), v3(n.p.to, e)];
        return { at: [(a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5, (a[2] + b[2]) * 0.5] };
      }
    }
    return undefined;
  },

  draw: (n, kit) => {
    switch (n.type) {
      case "ghosts": return drawGhosts(n, kit);
      case "mark": return drawMark(n, kit);
      case "projection": return drawProjection(n, kit);
      case "fbd": return drawFbd(n, kit);
    }
  },

  post: (nodes, items, e) => postFbd(nodes, items, e),

  legend: (n) => {
    if (n.type === "projection") {
      const arr = n.all.get(String(n.raw.of));
      if (!arr || !Array.isArray(arr.raw.vec)) return [];
      const [vx, vy] = arr.raw.vec.map(String);
      const unit = (n.raw.unit as string | undefined) ?? (n.p.inferredUnit as string | undefined);
      if (!unit || unit === "1") return [];
      const names = (n.raw.names as Text[] | undefined) ?? [];
      const plainLabel = (t: Text | undefined): Text | undefined => (typeof t === "string" && /^\$.*\$$/.test(t.trim()) ? undefined : t);
      const tones = (n.raw.tones as Tone[] | undefined) ?? (n.raw.tone ? [n.raw.tone as Tone, n.raw.tone as Tone] : arr.raw.tone === "force" ? ["accent", "reaction"] : ["accent", "velocity"]);
      const out: Row[] = [];
      if (n.raw.angle === undefined && n.raw.along === undefined) {
        if (!/^\s*-?0*\.?0*\s*$/.test(vx)) out.push({ src: [vx], label: plainLabel(names[0]), or: "Horizontal component", unit, tone: tones[0], signed: n.raw.signed === true });
        if (!/^\s*-?0*\.?0*\s*$/.test(vy)) out.push({ src: [vy], label: plainLabel(names[1]), or: "Vertical component", unit, tone: tones[1], signed: n.raw.signed === true });
      } else if (n.raw.angle !== undefined) {
        const a = String(n.raw.angle);
        out.push({ src: [`(${vx})*cos(${a})+(${vy})*sin(${a})`], label: plainLabel(names[0]), or: "Along component", unit, tone: tones[0], signed: n.raw.signed === true });
        out.push({ src: [`-(${vx})*sin(${a})+(${vy})*cos(${a})`], label: plainLabel(names[1]), or: "Normal component", unit, tone: tones[1], signed: n.raw.signed === true });
      }
      return out;
    }
    if (n.type === "fbd" && n.raw.sum === true) {
      const forces = (n.p.forceNodes as CNode[] | undefined) ?? [];
      const unit = n.p.forceUnit as string | undefined;
      if (!forces.length || !unit || unit === "1") return [];
      const sumComp = (k: number) => forces.map((f_) => `(${String((f_.raw.vec as unknown[])[k] ?? 0)})`).join("+");
      const sx = sumComp(0), sy = sumComp(1), sz = sumComp(2);
      return [{ src: [sx, sy, sz], label: n.raw.sumLabel as Text | undefined, or: "Net force", unit, tone: (n.raw.sumTone as Tone | undefined) ?? "accent" }];
    }
    return [];
  },
};
