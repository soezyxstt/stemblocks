/**
 * A waiting line with its servers, and a schedule that shows who had them when. The run comes from
 * events.ts. Here everyone gets a place at each moment, so that a line moves up when its head is called.
 */
import { compose, ease, clamp, mul, type V3 } from "./math.ts";
import { expr, f, list, node, obj, one, req, text, TONES } from "./form.ts";
import { queues, type Run, type Visit, type Work } from "./events.ts";
import * as G from "./geo.ts";
import { materials, onDark, painted, type RGB, type Tone } from "./look.ts";
import type { Env, Fn } from "./expr.ts";
import type { CNode, Draw, Props, Vocab, Words } from "./vocab.ts";

type P2 = [number, number];
/** From one to the next in a line, from row to row, and from server to server */
const [STEP, ROW, DESK] = [0.46, 0.72, 1.12];
const num = (f: Fn | undefined, e: Env, d: number) => {
  const v = f ? f(e) : d;
  return Number.isFinite(v) ? v : d;
};
const pale = (c: RGB, dark: boolean, k: number): RGB => c.map((v) => v + ((dark ? 0.03 : 0.93) - v) * k) as RGB;

type Shape = { c: number; lanes: number; columns: number; rows: number };
const shapeOf = (n: CNode, e: Env): Shape => {
  const c = clamp(Math.round(num(n.p.servers, e, 1)) || 1, 1, 24);
  const own = n.raw.lines === "each";
  return { c, lanes: own ? c : 1, columns: clamp(Math.round(num(n.p.columns, e, 8)), 1, 40), rows: own ? 1 : clamp(Math.round(num(n.p.rows, e, 2)), 1, 12) };
};
const deskAt = (s: Shape, k: number): P2 => [0, ((s.c - 1) / 2 - k) * DESK];
/** The place of number k in a line. The rows wind, so that nobody has to jump. */
function slotAt(s: Shape, line: number, k: number): P2 {
  const y0 = s.lanes > 1 ? deskAt(s, line)[1] : ((s.rows - 1) / 2) * ROW;
  const at = (i: number): P2 => {
    const row = Math.floor(i / s.columns);
    const j = i % s.columns;
    return [-1.05 - (row % 2 ? s.columns - 1 - j : j) * STEP, y0 - row * ROW];
  };
  const i = Math.floor(k);
  const [a, b] = [at(i), at(i + 1)];
  return [a[0] + (b[0] - a[0]) * (k - i), a[1] + (b[1] - a[1]) * (k - i)];
}
const doorAt = (s: Shape): P2 => [-1.05 - (s.columns + 0.6) * STEP, 0];
const mixed = (a: P2, b: P2, t: number): P2 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

/** How long a step from one place to the next is shown, in units of time. */
function stride(r: Run, rate: number): number {
  const n = Math.max(1, r.visits.length);
  return Math.min(0.45 * rate, (0.35 * r.until * Math.max(1, r.servers)) / n);
}
export type Token = { who: number; at: P2; /** waiting, served, leaving, or turned away */ state: "wait" | "serve" | "go" | "lost"; alpha: number; share: number };
/** Everyone in the picture at t. Also how many more stand in each line than there is room for. */
export function tokensAt(r: Run, s: Shape, t: number, w: number): { all: Token[]; more: number[] } {
  const all: Token[] = [];
  const more = Array.from({ length: s.lanes }, () => 0);
  const ahead = Array.from({ length: s.lanes }, () => 0);
  const room = s.columns * s.rows;
  const door = doorAt(s);
  for (const v of r.visits) {
    if (v.join > t) break;
    const shut = v.again ? v.end : v.end + w;
    if (t >= shut) continue;
    const last: Visit | undefined = r.visits[v.last];
    const from = last ? deskAt(s, last.server) : door;
    const come = ease(clamp((t - v.join) / w, 0, 1));
    const slot = Math.min(ahead[v.line], room);
    if (t < v.start) {
      const place = ahead[v.line];
      ahead[v.line]++;
      if (place >= room - 0.5) {
        more[v.line]++;
        continue;
      }
      all.push({ who: v.who, at: mixed(from, slotAt(s, v.line, place), come), state: "wait", alpha: last ? 1 : clamp((t - v.join) / w * 2, 0, 1), share: 0 });
      continue;
    }
    // Those behind move up while this one walks to the server
    const gone = ease(clamp((t - v.start) / w, 0, 1));
    const desk = deskAt(s, v.server);
    const waited = v.start > v.join + 1e-9 * r.until;
    if (waited) ahead[v.line] += 1 - gone;
    if (t < v.end) {
      const start = waited ? mixed(from, slotAt(s, v.line, Math.min(slot, room - 1)), come) : from;
      all.push({ who: v.who, at: mixed(start, desk, gone), state: "serve", alpha: waited || last ? 1 : clamp((t - v.join) / w * 2, 0, 1), share: (t - v.start) / (v.end - v.start) });
    } else {
      const k = clamp((t - v.end) / w, 0, 1);
      all.push({ who: v.who, at: [desk[0] + 0.6 * ease(k), desk[1]], state: "go", alpha: (1 - k) * (1 - k), share: 1 });
    }
  }
  r.arrive.forEach((a, i) => {
    if (r.first[i] >= 0 || a > t || t >= a + 2 * w) return;
    const k = (t - a) / (2 * w);
    all.push({ who: i, at: [door[0] + 0.25 * Math.sin(Math.PI * k), door[1] - 0.8 * ease(k)], state: "lost", alpha: 1 - k * k, share: 0 });
  });
  return { all, more };
}

const words = (p: Props, s: string): Words => {
  const kept: Map<string, Words> = (p.kept ??= new Map());
  let w = kept.get(s);
  if (!w) {
    if (kept.size > 400) kept.clear();
    kept.set(s, (w = { "": [{ t: "text", s }] }));
  }
  return w;
};
const nameOf = (names: unknown, i: number) => (Array.isArray(names) ? String(names[i] ?? "") : names === true ? String(i + 1) : "");

function drawQueue(n: CNode, kit: Draw): void {
  const { p, raw } = n;
  const { e, m, theme, alpha, flat, sides, put } = kit;
  const s = shapeOf(n, e);
  const r = (p.run as Work).trace(e);
  const t = clamp(num(p.clock, e, e[kit.sim.p.t]), 0, r.until);
  const w = stride(r, kit.sim.p.doc.time?.rate ?? 1);
  const look = { ...painted, glow: flat };
  const ink = theme.tones.ink;
  const steel = theme.dark ? onDark(materials.steel.color) : materials.steel.color;
  const box = (x: number, y: number, z: number, W: number, H: number, D: number, c: RGB, a = 1, edge = 0.02) => put(G.box(), mul(m, compose([x, y, z], [0, 0, 0], [W, H, D])), alpha * a, edge, look, c);
  const tone = (raw.tone as Tone | undefined) ?? "velocity";
  const paint = raw.tones as Tone[] | undefined;
  const people = (raw.look ?? "people") === "people";
  const deep = 0.3 - 0.27 * flat;

  // The floor of the line, with a mark for each place
  const mat = pale(ink, theme.dark, 0.9);
  for (let k = 0; k < (s.lanes > 1 ? s.lanes : s.rows); k++) {
    const [x, y] = s.lanes > 1 ? slotAt(s, k, 0) : slotAt(s, 0, k * s.columns + (k % 2 ? s.columns - 1 : 0));
    box(x - ((s.columns - 1) * STEP) / 2, y - 0.02, -deep / 2 - 0.04, s.columns * STEP + 0.1, ROW - 0.12, 0.04, mat, 1, 0);
  }
  // The servers. A busy one is filled as far as its work is done
  const { all, more } = tokensAt(r, s, t, w);
  const now = Array.from({ length: s.c }, () => -1);
  for (const v of r.visits) {
    if (v.join > t) break;
    if (v.start <= t && t < v.end) now[v.server] = (t - v.start) / (v.end - v.start);
  }
  const done = theme.tones.reaction;
  for (let k = 0; k < s.c; k++) {
    const [x, y] = deskAt(s, k);
    const busy = now[k] >= 0;
    const frame = busy ? done : pale(ink, theme.dark, 0.55);
    box(x, y, -deep / 2 - 0.05, 0.86, 0.94, 0.06, frame, 1, 0.03);
    box(x, y, -deep / 2 - 0.035, 0.78, 0.86, 0.06, pale(busy ? done : ink, theme.dark, busy ? 0.8 : 0.93), 1, 0);
    // The counter, and the bar of its work on it
    box(x, y - 0.35, 0, 0.78, 0.1, deep, steel, 1, 0.02);
    if (busy) box(x - 0.36 + 0.36 * now[k], y - 0.35, deep / 2 + 0.012, Math.max(0.01, 0.72 * now[k]), 0.055, 0.012, done, 1, 0);
    const name = Array.isArray(raw.serverNames) ? nameOf(raw.serverNames, k) : "";
    if (name) kit.say([x + 0.5, y, deep / 2], "right", words(p, name), { tone: "ink", key: `s${k}` });
  }
  // The people, or the boxes
  const mark = p.mark ? Math.round(p.mark(e)) : -1;
  const round = sides(14, 28);
  for (const q of all) {
    const [x, y] = q.at;
    const c = theme.tones[q.who === mark ? "accent" : q.state === "lost" ? "warn" : paint ? paint[q.who % paint.length] : tone];
    const a = alpha * q.alpha;
    if (a < 0.01) continue;
    if (people) {
      const body = G.extrude(G.link(0.1, 0.115, 0.115, sides(8, 14)).map(([u, v]): P2 => [v * 1.0, u - 0.05]), [], 0.1);
      const low = q.state === "serve" ? y - 0.02 : y - 0.05;
      put(body, mul(m, compose([x, low - 0.06, 0], [0, 0, 0], [1.15, 1, 1.4 - flat])), a, 0, look, c);
      put(G.ball(round), mul(m, compose([x, low + 0.17, 0], [0, 0, 0], [0.18, 0.18, 0.18])), a, 0, look, c);
    }
    const name = nameOf(raw.names, q.who);
    if (!people) {
      box(x, y, 0, 0.36, 0.36, 0.26 - 0.2 * flat, c, q.alpha, 0.02);
      // A name needs a light face
      if (name) box(x, y, 0.14 - 0.1 * flat, 0.29, 0.29, 0.02, pale(c, theme.dark, 0.72), q.alpha, 0);
    }
    if (name && q.alpha > 0.4) kit.say([x, people ? y + 0.24 : y, 0.2], people ? "top" : "center", words(p, name), { tone: "ink", key: `n${q.who}`, size: clamp(0.22 / (kit.u * 1.9), 0.55, 1.2) });
  }
  more.forEach((k, line) => {
    if (!k) return;
    const [x, y] = slotAt(s, line, s.columns * s.rows - 1);
    const left = s.rows % 2 === 1;
    kit.say([x + (left ? -0.35 : 0.1), y - (left ? 0 : 0.36), 0.1], left ? "left" : "bottom", words(p, `+${k}`), { tone: "warn", key: `m${line}` });
  });
  kit.words([(doorAt(s)[0] + 0.43) / 2, Math.max(deskAt(s, 0)[1] + 0.5, ((s.rows - 1) / 2) * ROW + 0.4), 0], "top");
}

// ------------------------------------------------------------------ the schedule

type Bar = { row: number; from: number; to: number; tone: Tone; name: string; wait?: boolean };
function drawSchedule(n: CNode, kit: Draw): void {
  const { p, raw } = n;
  const { e, m, theme, alpha, flat, put } = kit;
  const [W, H] = p.size ? [p.size[0](e), p.size[1](e)] : [6, 0];
  const from: Work | undefined = p.run;
  const bars: Bar[] = [];
  const names: string[] = [];
  let end = 0;
  let clock = p.clock ? p.clock(e) : e[kit.sim.p.t];
  const base = (raw.tone as Tone | undefined) ?? "velocity";
  if (from) {
    const r = from.trace(e);
    end = r.until;
    const byServer = raw.rows === "servers";
    const src = p.source as CNode;
    if (!p.clock && src.p.clock) clock = src.p.clock(e);
    const mark = src.p.mark ? Math.round(src.p.mark(e)) : -1;
    const count = byServer ? r.servers : Math.min(r.arrive.length, 24);
    for (let k = 0; k < count; k++) names.push(byServer ? nameOf(src.raw.serverNames, k) || (r.servers > 1 ? `Server ${k + 1}` : "Server") : nameOf(src.raw.names, k) || String(k + 1));
    const paint = (raw.tones ?? src.raw.tones ?? []) as Tone[];
    for (const v of r.visits) {
      const row = byServer ? v.server : v.who;
      const tone = v.who === mark ? "accent" : paint[v.who % paint.length] ?? base;
      const name = byServer ? nameOf(src.raw.names, v.who) || String(v.who + 1) : "";
      if (row >= 0 && row < count && v.start < end) bars.push({ row, from: v.start, to: v.end, tone, name });
      if (!byServer && v.who < count && v.start > v.join) bars.push({ row: v.who, from: v.join, to: Math.min(v.start, end), tone, name: "", wait: true });
    }
  }
  for (const [i, q] of ((p.tasks ?? []) as Props[]).entries()) {
    const t = (raw.tasks as Props[])[i];
    const label = String(t.row ?? t.name);
    if (!names.includes(label)) names.push(label);
    const b = { row: names.indexOf(label), from: q.start(e), to: q.end(e), tone: (t.tone as Tone) ?? base, name: t.row === undefined ? "" : String(t.name ?? "") };
    end = Math.max(end, b.to);
    bars.push(b);
  }
  const [lo, hi] = p.span ? [p.span[0](e), p.span[1](e)] : [0, end];
  if (!(hi > lo) || !names.length) return;
  const high = H || Math.min(0.5, 4 / names.length) * names.length;
  const tall = high / names.length;
  const X = (t: number) => -W / 2 + (clamp((t - lo) / (hi - lo), 0, 1)) * W;
  const Y = (row: number) => high / 2 - (row + 0.5) * tall;
  const look = { ...painted, glow: flat };
  const depth = 0.12 - 0.1 * flat;
  const mat = pale(theme.tones.ink, theme.dark, 0.9);
  names.forEach((s, k) => {
    put(G.box(), mul(m, compose([0, Y(k), -depth], [0, 0, 0], [W, tall * 0.84, 0.02])), alpha, 0, look, mat);
    if (s && tall > kit.u * 1.6) kit.say([-W / 2, Y(k), 0], "left", words(p, s), { tone: "ink", key: `r${k}`, size: clamp((tall * 0.62) / (kit.u * 1.9), 0.6, 1) });
  });
  const until = raw.future === true ? hi : Math.min(hi, clock);
  bars.forEach((b, i) => {
    const [a, z] = [X(b.from), X(Math.min(b.to, until))];
    if (!(b.from < until) || !(z - a > 1e-4)) return;
    const c = theme.tones[b.tone];
    if (b.wait) return kit.stroke([a, Y(b.row), 0, z, Y(b.row), 0], alpha, 2, b.tone, true);
    const paint = b.name ? pale(c, theme.dark, 0.45) : c;
    const now = clamp(X(clock), a, z);
    // What is still to come is paler
    for (const [u, v, k] of [[a, now, 1], [now, z, 0.3]] as const) if (v - u > 1e-3) put(G.box(), mul(m, compose([(u + v) / 2, Y(b.row), 0], [0, 0, 0], [Math.max(0.01, v - u - (v === z ? 0.015 : 0)), tall * 0.62, depth])), alpha * k, 0.01, look, paint);
    if (b.name && X(b.to) - a > kit.u * (b.name.length + 1) * 1.7 && z - a > (X(b.to) - a) * 0.5) kit.say([(a + X(Math.min(b.to, hi))) / 2, Y(b.row), depth], "center", words(p, b.name), { tone: "ink", key: `b${i}`, size: 0.85 });
  });
  if (clock >= lo && clock <= hi) kit.line([X(clock), high / 2 + 0.06, depth, X(clock), -high / 2 - 0.06, depth], alpha, 2, "accent");
  kit.words([0, high / 2 + 0.08, 0], "top");
}

const COME = "Rate at which customers come, such as 4 per hour: written in the unit of t. Or a list with the time at which each one comes";
export const lines: Vocab = {
  name: "Queues and schedules",
  turns: true,
  types: {
    queue: {
      doc: "A waiting line and its servers. Customers come at random, wait, are served and leave. The run is worked out from event to event, with the same luck each time. For a queue named desk use desk_waiting(t), desk_busy(t), desk_inside(t), desk_arrived(t), desk_served(t) and desk_lost(t) for counts, desk_mean_wait(t) and desk_mean_stay(t) for those who have left, desk_mean_waiting(t), desk_mean_inside(t) and desk_use(t) for means over time, and desk_wait(i), desk_arrive(i), desk_start(i) and desk_leave(i) for one customer, counted from 0. Ports: in, out, line, server1, server2, ...",
      fields: {
        arrive: req({ ...expr(COME), or: list(expr(), undefined, { min: 1, max: 200 }) }),
        work: req({ ...expr("How many one server finishes in one unit of time when it never rests. Or a list with the time that each customer needs"), or: list(expr(), undefined, { min: 1, max: 200 }) }),
        servers: expr("How many servers, 1 by default, at most 24"),
        lines: one(["one", "each"], "one, the default: a single line for all servers. each: every server has a line, customers take one at random and stay in it"),
        order: one(["first", "last", "shortest", "priority"], "Who is next: the first that came, by default. shortest: the least work left. priority: the highest `rank`"),
        rank: list(expr(), "Priority of each customer, for lists"),
        slice: expr("Longest turn at a server. Who needs more goes back to the end of the line (round robin)"),
        change: expr("Time that a server loses when it turns to another customer"),
        room: expr("Places in the line. Who finds it full is turned away. No limit by default"),
        spread: expr("How random the arrivals and the work are: 1, the default, is fully random (Poisson), 0 is like clockwork"),
        workSpread: expr("The same for the work alone"),
        seed: expr("Another number gives other luck, 1 by default"),
        until: expr("The run ends here, at `time.duration` by default"),
        clock: expr("The moment that is shown, t by default"),
        mark: expr("Number of one customer to follow, from 0. It has the accent colour"),
        look: one(["people", "boxes"], "people by default. boxes for jobs, parts and packets"),
        names: { ...list(f("string"), "Names of the customers, for lists"), or: f("bool", "true numbers them") },
        serverNames: list(f("string"), "Names beside the servers"),
        columns: expr("Places in a row, 8 by default"), rows: expr("Rows of the line, 2 by default. More people are written as +7"),
        tone: one(TONES, "velocity by default"), tones: list(one(TONES), "One colour after the other for the customers. A schedule of this queue takes them over"),
      },
      whole: true, sign: "dot", tone: "velocity", start: { arrive: 2, work: 2.5, until: 10 }, words: "waiting line server customer arrivals poisson buffer cpu packets discrete event simulation",
    },
    schedule: {
      doc: "A Gantt chart: bars along time. Give `of` for the customers of a queue, with a dashed line while they wait, or write `tasks`. It fills as time goes on.",
      fields: {
        of: node(["queue"], "The queue that it shows"), rows: one(["customers", "servers"], "One row for each customer, by default, or for each server"),
        tasks: list(obj({ name: req(text("Its name, at the left or on the bar")), row: f("string", "Several tasks in one row, such as a machine"), start: req(expr("When it begins")), end: req(expr("When it ends")), tone: one(TONES) }), "Bars of your own, as { \"name\": \"Paint\", \"start\": 2, \"end\": 5 }", { min: 1, max: 60 }),
        size: f("point", "Width and height, 6 wide by default"), span: f("span", "From when to when. The whole run by default"), clock: expr("The moment that is shown, t by default"),
        future: f("bool", "true also shows what is still to come, paler"), tone: one(TONES, "velocity by default"), tones: list(one(TONES), "One colour after the other for the customers"),
      },
      oneOf: [["of", "tasks"]], whole: true, start: { size: [1, 0.4], future: true, tasks: [{ name: "Cut", start: 0, end: 2 }, { name: "Paint", start: 2, end: 5 }] }, words: "gantt timeline schedule jobs machine",
    },
  },
  model: queues,
  gives: ["waiting", "busy", "inside", "arrived", "served", "lost", "mean_waiting", "mean_inside", "use", "mean_wait", "mean_stay", "arrive", "start", "leave", "wait"],
  compile: (n, c) => {
    const { p, raw } = n;
    const id = n.type === "queue" ? n.id : raw.of === undefined ? undefined : String(raw.of);
    if (n.type === "schedule" && id === undefined && !raw.tasks) return c.err(c.path, "Has nothing to show", 'Give "of": "desk" for a queue, or `tasks`');
    if (id === undefined) return void c.deps.add(c.program.t);
    const run = c.program.runs.get(id) as Work | undefined;
    if (!run) return;
    p.run = run;
    run.deps.forEach((d) => c.deps.add(d));
    c.deps.add(c.program.t);
    if (n.type === "schedule") p.source = c.follow(id);
  },
  ports: (n) => (n.type === "queue" ? ["in", "out", "line", ...Array.from({ length: 24 }, (_, i) => `server${i + 1}`)] : undefined),
  place: (n, port, e) => {
    if (n.type !== "queue" || !port) return;
    const s = shapeOf(n, e);
    if (port === "in") return { at: [...doorAt(s), 0] as V3, out: [-1, 0, 0] };
    if (port === "out") return { at: [0.7, 0, 0], out: [1, 0, 0] };
    if (port === "line") return { at: [...slotAt(s, 0, 0), 0] as V3, out: [0, 1, 0] };
    const k = Number(port.slice(6)) - 1;
    return k < s.c ? { at: [...deskAt(s, k), 0] as V3, out: [1, 0, 0] } : null;
  },
  draw: (n, kit) => (n.type === "queue" ? drawQueue(n, kit) : drawSchedule(n, kit)),
};
