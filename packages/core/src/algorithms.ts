import { Scope, spend, type Compiled, type Env, type Fn } from "./expr.ts";
import type { StemDoc } from "./types.ts";

/** Each snapshot is the state before one comparison or move. The last is the answer. */
export type Frame = {
  values: number[]; done: boolean[]; tree: number[]; current: number; edge: number; reverse: boolean;
  comparisons: number; pair?: number[]; swap?: number[];
};
export type Link = { a: number; b: number; directed: boolean };
export type Run = {
  valid: (e: Env) => string | undefined; deps: Set<number>; index: number; step: unknown; kind: string; trace: (e: Env) => Frame[];
};
export function frameAt(trace: Frame[], s: number) {
  return trace[Math.min(trace.length - 1, Math.max(0, Math.floor(s) || 0))];
}

export function arrayTrace(kind: string, input: number[], target = 0): Frame[] {
  const values = input.slice(), n = values.length, trace: Frame[] = [];
  const done = values.map(() => false);
  let comparisons = 0, current = -1;
  const save = (pair?: number[], swap?: number[]) => trace.push({
    values: values.slice(), done: done.slice(), comparisons, current, tree: [], edge: -1, reverse: false, pair, swap,
  });
  const compare = (i: number, j: number) => {
    save([i,j]);
    comparisons++;
    return values[i] - values[j];
  };
  const swap = (i: number, j: number) => {
    if (i === j) return;
    save(undefined, [i,j]);
    [values[i],values[j]] = [values[j],values[i]];
  };
  const sort = (lo: number, hi: number) => {
    if (lo >= hi) {
      if (lo === hi) done[lo] = true;
      return;
    }
    if (kind === "quick") {
      let pivot = lo;
      for (let i = lo; i < hi; i++) if (compare(i,hi) < 0) swap(i,pivot++);
      swap(pivot,hi);
      done[pivot] = true;
      sort(lo,pivot-1);
      sort(pivot+1,hi);
    } else {
      const mid = (lo+hi) >> 1;
      sort(lo,mid);
      sort(mid+1,hi);
      done.fill(false,lo,hi+1);
      // Merge in place by rotating a right-hand winner into the left run.
      let i = lo, j = mid+1;
      while (i < j && j <= hi) {
        if (compare(i,j) > 0) {
          for (let k = j; k > i; k--) swap(k,k-1);
          j++;
        }
        done[i++] = true;
      }
      done.fill(true,lo,hi+1);
    }
  };
  if (kind === "binary") {
    let lo = 0, hi = n-1;
    while (lo <= hi) {
      const mid = (lo+hi) >> 1;
      save([mid]);
      comparisons++;
      if (values[mid] === target) { current = mid; break; }
      if (values[mid] < target) lo = mid+1;
      else hi = mid-1;
      for (let i = 0; i < n; i++) done[i] = i < lo || i > hi;
    }
  } else {
    if (kind === "bubble") {
      for (let end = n-1; end > 0; end--) {
        let changed = false;
        for (let i = 0; i < end; i++) if (compare(i,i+1) > 0) {
          swap(i,i+1);
          changed = true;
        }
        done[end] = true;
        if (!changed) break;
      }
    } else if (kind === "selection") {
      for (let i = 0; i < n-1; i++) {
        let best = i;
        for (let j = i+1; j < n; j++) if (compare(j,best) < 0) best = j;
        swap(i,best);
        done[i] = true;
      }
    } else if (kind === "insertion") {
      for (let i = 1; i < n; i++) {
        done.fill(true,0,i);
        for (let j = i; j > 0 && compare(j-1,j) > 0; j--) swap(j-1,j);
      }
    } else sort(0,n-1);
    done.fill(true);
  }
  save();
  return trace;
}

export function graphTrace(kind: string, n: number, links: Link[], weights: number[], start: number): Frame[] {
  const trace: Frame[] = [], tree: number[] = [];
  const values = Array<number>(n).fill(Infinity), done = Array<boolean>(n).fill(false);
  const save = (current: number, edge: number) => trace.push({
    values: values.slice(), done: done.slice(), tree: tree.slice(), current, edge,
    reverse: edge >= 0 && links[edge].b === current, comparisons: trace.length,
  });
  if (kind === "kruskal") {
    const roots = values.map((_,i) => i);
    for (const k of links.map((_,i) => i).sort((a,b) => weights[a]-weights[b])) {
      const { a,b } = links[k];
      save(a,k);
      const old = roots[b];
      if (roots[a] === old) continue;
      for (let i = 0; i < n; i++) if (roots[i] === old) roots[i] = roots[a];
      done[a] = done[b] = true;
      tree.push(k);
      if (tree.length === n-1) break;
    }
  } else {
    values[start] = 0;
    const queue = [start];
    const visit = (u: number) => {
      done[u] = true;
      links.forEach(({ a,b,directed },k) => {
        const v = a === u ? b : b === u && !directed ? a : -1;
        if (v < 0 || done[v]) return;
        save(u,k);
        if (kind === "bfs" || kind === "dfs") {
          if (values[v] !== Infinity) return;
          values[v] = values[u]+1;
          tree[v] = k;
          if (kind === "dfs") visit(v);
          else queue.push(v);
        } else {
          const candidate = kind === "prim" ? weights[k] : values[u]+weights[k];
          if (candidate < values[v]) {
            values[v] = candidate;
            tree[v] = k;
          }
        }
      });
    };
    if (kind === "dfs" || kind === "bfs") {
      for (let i = 0; i < queue.length; i++) visit(queue[i]);
    } else for (;;) {
      let best = -1;
      for (let i = 0; i < n; i++) if (!done[i] && values[i] < (best < 0 ? Infinity : values[best])) best = i;
      if (best < 0) break;
      visit(best);
    }
  }
  save(-1,-1);
  return trace;
}

/** Register document-local functions, sharing a bounded cache with the painter. */
export function algorithms(doc: StemDoc, scope: Scope, compile: (x: unknown, path: string) => Compiled | null, error: (path: string, message: string) => void) {
  const runs = new Map<string, Run>();
  const entries = Object.entries(doc.nodes);
  for (const [id,node] of entries) {
    if (!node.run || (node.type !== "array" && node.type !== "group")) continue;
    const array = node.type === "array", kind = String(node.run), path = "nodes."+id;
    const names = array ? [] : entries.filter(([,v]) => v.type === "vertex" && v.in === id).map(([k]) => k);
    const edges = array ? [] : entries.filter(([,v]) => v.type === "edge" && names.includes(String(v.from)) && names.includes(String(v.to)));
    const links = edges.map(([,v]) => ({ a: names.indexOf(String(v.from)), b: names.indexOf(String(v.to)), directed: !!v.directed }));
    const start = node.start === undefined ? 0 : names.indexOf(String(node.start));
    if (!array && (start < 0 || !names.length)) { error(path,"Choose a start vertex in the group"); continue; }
    if (names.length > 128 || edges.length > 512 || (array && (node.values as unknown[]).length > 64)) {
      error(path,"Use at most 128 vertices, 512 edges or 64 cells for a run");
      continue;
    }
    if ((kind === "prim" || kind === "kruskal") && links.some(l => l.directed)) error(path,"Use undirected edges for a spanning tree");
    if (kind === "binary" && node.target === undefined) error(path,"Give binary search a target");
    const deps = new Set<number>();
    const input = (x: unknown, key: string): Fn => {
      const c = compile(x,key);
      c?.deps.forEach(d => deps.add(d));
      return c?.f ?? (() => NaN);
    };
    const inputs = array ? (node.values as unknown[]).map((x,i) => input(x,path+".values."+i))
      : edges.map(([k,v]) => input(v.weight ?? 1,"nodes."+k+".weight"));
    const count = inputs.length;
    if (array) inputs.push(input(node.count ?? count,path+".count"),input(node.target ?? 0,path+".target"));
    const cache: { key: number[]; frames: Frame[] }[] = [];
    const key = inputs.map(() => 0);
    const slots = [...deps];
    const previous = new Float64Array(slots.length);
    let last: Frame[] | undefined;
    const trace = (e: Env) => {
      // A graph has many children. Read its input expressions once per change.
      let same = !!last;
      for (let i = 0; i < slots.length; i++) {
        const v = e[slots[i]];
        if (previous[i] !== v) same = false;
        previous[i] = v;
      }
      if (same) return last!;
      for (let i = 0; i < inputs.length; i++) key[i] = inputs[i](e);
      for (const saved of cache) if (saved.key.every((x,i) => Object.is(x,key[i]))) return last = saved.frames;
      // Charge only new work, including snapshots, against the expression budget.
      spend(e, array ? count ** 3 : names.length * (links.length + names.length));
      const frames = array ? arrayTrace(kind,key.slice(0,Math.max(1,Math.min(count,Math.floor(key[count]) || 1))),key[count+1])
        : graphTrace(kind,names.length,links,key,start);
      cache.unshift({ key: key.slice(), frames });
      if (cache.length > (frames.length > 512 ? 2 : 12)) cache.pop();
      return last = frames;
    };
    const valid = (e: Env) => {
      if (kind === "dijkstra" && inputs.some(f => f(e) < 0)) return "Dijkstra needs nonnegative weights";
      if (kind === "binary") {
        const n = Math.min(count, Math.floor(inputs[count](e)));
        for (let i = 1; i < n; i++) if (inputs[i-1](e) > inputs[i](e)) return "Binary search needs ascending values";
      }
    };
    const run = { deps, trace, valid, kind, step: node.step ?? "t" };
    runs.set(id,{ ...run,index: 0 });
    names.forEach((k,index) => runs.set(k,{ ...run,index }));
    edges.forEach(([k],index) => runs.set(k,{ ...run,index }));
    const register = (suffix: string, args: string[], read: (frames: Frame[], a: number, b: number) => number) => {
      const name = id.replaceAll("-","_")+"_"+suffix;
      if (scope.fns.has(name) || scope.has(name)) return error(path,"Choose another name. "+name+" is taken");
      const inner = new Scope(scope), slots = args.map(a => inner.add(a));
      scope.fns.set(name,{ args, slots, deps, native: true, ast: { k: "sym", name: "none", pos: 0 },
        body: e => read(trace(e),e[slots[0]],e[slots[1]]) });
    };
    register("steps",[],frames => frames.length-1);
    register("comparisons",["step"],(frames,s) => frameAt(frames,s).comparisons);
    register(array ? "value" : "distance",["index","step"],(frames,i,s) => frameAt(frames,s).values[i] ?? NaN);
    if (kind === "binary") register("found",["step"],(frames,s) => frameAt(frames,s).current);
  }
  return runs;
}
