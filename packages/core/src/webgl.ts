/**
 * The renderer. One WebGL2 context serves every block on the page: it draws each picture and
 * hands it to that block's own 2D canvas, so an article can hold as many as it likes. Every
 * mesh is drawn instanced. Metal reflects a studio that is a formula, not an image.
 */
import type { Camera } from "./camera.ts";
import { HALF, rate } from "./cut.ts";
import type { Geo } from "./geo.ts";
import type { Theme } from "./look.ts";
import { SUN, turned } from "./flat.ts";
import { mul, unit, type M4, type V3 } from "./math.ts";
import { boundsOf, type Item, type LineItem, type MeshItem } from "./scene.ts";

export type Frame = {
  items: readonly Item[];
  cam: Camera;
  theme: Theme;
  /** Height of the floor */
  ground?: number;
  /** How much of the shadow on the floor there is, 0 to 1. A flat drawing throws none */
  floor?: number;
  /** How much of a space the scene is, 1 by default. Shadows go in the first half of the way to a drawing */
  deep?: number;
  /** Drawn over what the canvas holds, with its corner here, instead of alone */
  into?: readonly [number, number];
  /** How much of a node is there, 0 to 1; for focus */
  fade?: (node: string) => number;
  shadows?: boolean;
  /** The node the reader picked */
  mark?: (node: string) => boolean;
};

const HEAD = "#version 300 es\nprecision highp float;\n";
const PLACE = `
vec3 place(mat4 M, vec3 c, vec3 n, float edge, float inset, out vec3 N) {
  vec3 s = max(vec3(length(M[0].xyz), length(M[1].xyz), length(M[2].xyz)), 1e-7);
  vec3 b = vec3(edge) / s;
  vec3 q = edge > 0. ? n : n / s;
  N = M[0].xyz / s.x * q.x + M[1].xyz / s.y * q.y + M[2].xyz / s.z * q.z;
  return (M * vec4(c * (1. - inset * 2. * b) + n * b, 1.)).xyz;
}`;
const MESH_V = `${HEAD}
layout(location=0) in vec3 aC; layout(location=1) in vec3 aN; layout(location=2) in vec3 aK;
layout(location=3) in mat4 iM; layout(location=7) in vec4 iK; layout(location=8) in float iE;
uniform mat4 uVP; uniform float uInset;
out vec3 vP; out vec3 vN; out vec4 vK;
${PLACE}
void main() {
  vP = place(iM, aC, aN, iE, uInset, vN);
  vK = vec4(iK.rgb * aK, iK.a);
  gl_Position = uVP * vec4(vP, 1.);
}`;
const GAMMA = "vec3 gamma(vec3 c) { return mix(c * 12.92, 1.055 * pow(max(c, 0.), vec3(1. / 2.4)) - .055, step(.0031308, c)); }";
// uCuts: 0 whole, 1 a plane, 2 a wedge that is below both planes, 3 one that is below one of them
const GONE = `
uniform vec4 uCut; uniform vec4 uCut2; uniform float uCuts;
bool gone(vec3 p) {
  if (uCuts < .5) return false;
  bool a = dot(p, uCut.xyz) + uCut.w < 0.; if (uCuts < 1.5) return a;
  bool b = dot(p, uCut2.xyz) + uCut2.w < 0.; return uCuts < 2.5 ? a && b : a || b;
}`;
const SHADE = `
uniform highp sampler2DShadow uShadow; uniform mat4 uLight; uniform vec3 uSun; uniform float uSoft; uniform float uShade;
float lit(vec3 p, vec3 n) {
  if (uShade < .004) return 1.;
  vec4 q = uLight * vec4(p + n * uSoft * 6., 1.);
  vec3 s = q.xyz * .5 + .5;
  if (any(lessThan(s, vec3(0.))) || any(greaterThan(s, vec3(1.)))) return 1.;
  float t = 0., px = 1. / float(textureSize(uShadow, 0).x);
  for (int i = 0; i < 4; i++) for (int j = 0; j < 4; j++)
    t += texture(uShadow, vec3(s.xy + (vec2(i, j) - 1.5) * px * 1.35, s.z - .0012));
  return mix(1., t / 16., uShade);
}`;
const MESH_F = `${HEAD}
in vec3 vP; in vec3 vN; in vec4 vK; out vec4 o;
uniform vec3 uEye; uniform vec3 uLook; uniform float uPaper; uniform float uFade; uniform float uDark; uniform float uGlass; uniform vec4 uMark; uniform vec2 uTurn;
${GONE}
${SHADE}
// From the world into the studio, whose lamps stand with the reader
vec3 home(vec3 d) { return vec3(d.x * uTurn.x - d.z * uTurn.y, d.y, d.x * uTurn.y + d.z * uTurn.x); }
float soft(float d, float w, float s) { return smoothstep(w + s, w - s, d); }
// A photo studio: bright ceiling, two softboxes, dark walls between them, a pale floor
vec3 studio(vec3 d, float r) {
  float s = mix(.03, 1.1, r * r) ;
  vec3 c = mix(vec3(.52, .51, .50), vec3(.92, .94, .97), smoothstep(-.7 - s, .8 + s, d.y));
  float wall = exp(-pow(abs(d.y - .02) / (.2 + s * .8), 2.));
  c *= 1. - .55 * wall * (1. - r * .75);
  float p = 1. / (1. + s * 1.6);
  vec3 a = normalize(vec3(-.42, .86, .48)); vec3 u = normalize(cross(a, vec3(0, 0, 1))); vec3 v = cross(u, a);
  float f = max(dot(d, a), 0.);
  c += vec3(1.9, 1.86, 1.78) * p * soft(abs(dot(d, u)), .55, s * .7 + .04) * soft(abs(dot(d, v)), .34, s * .7 + .04) * smoothstep(0., .3, f);
  vec3 e = normalize(vec3(.92, .22, .5)); vec3 w = normalize(cross(e, vec3(0, 1, 0)));
  c += vec3(1.05, 1.12, 1.25) * p * soft(abs(dot(d, w)), .13, s * .6 + .03) * soft(abs(d.y - .25), .55, s * .6 + .05) * smoothstep(0., .3, dot(d, e));
  return c;
}
vec3 neutral(vec3 c) {
  float x = min(c.r, min(c.g, c.b)); float k = x < .08 ? x - 6.25 * x * x : .04; c -= k;
  float p = max(c.r, max(c.g, c.b)); if (p < .76) return c;
  float d = 1. - .76; float n = 1. - d * d / (p + d - .76); c *= n / p;
  return mix(c, vec3(n), 1. - 1. / (.15 * (p - n) + 1.));
}
${GAMMA}
void main() {
  bool back = !gl_FrontFacing;
  if (gone(vP)) discard;
  float a = vK.a * uFade;
  vec3 base = vK.rgb;
  vec3 N = normalize(back ? -vN : vN); vec3 V = normalize(uEye - vP); vec3 L = uSun; vec3 H = normalize(L + V);
  float rough = uLook.x, metal = uLook.y, glow = uLook.z;
  float nv = max(dot(N, V), .001), nl = max(dot(N, L), 0.), nh = max(dot(N, H), 0.), vh = max(dot(V, H), 0.);
  float sh = nl > 0. ? lit(vP, N) : 0.;
  vec3 f0 = mix(vec3(.04), base, metal);
  float al = rough * rough; float al2 = max(al * al, 1e-4);
  float dn = nh * nh * (al2 - 1.) + 1.; float D = al2 / (3.14159 * dn * dn);
  float k = (rough + 1.) * (rough + 1.) / 8.; float G = 1. / ((nv * (1. - k) + k) * (nl * (1. - k) + k) * 4.);
  vec3 F = f0 + (1. - f0) * pow(1. - vh, 5.);
  float key = 2.0 * nl * sh;
  vec3 sky = mix(vec3(.50, .48, .46), vec3(.98, 1.0, 1.03), N.y * .5 + .5);
  float fill = .22 * max(dot(home(N), normalize(vec3(.8, .25, .55))), 0.);
  vec3 dif = base * (1. - metal) * (sky * .62 + fill + key * .36 * vec3(1., .975, .94));
  vec4 r4 = rough * vec4(-1, -.0275, -.572, .022) + vec4(1, .0425, 1.04, -.04);
  float a4 = min(r4.x * r4.x, exp2(-9.28 * nv)) * r4.x + r4.y; vec2 ab = vec2(-1.04, 1.04) * a4 + r4.zw;
  // The floor and the parts around it hide some of the studio
  float hide = mix(.72, 1., smoothstep(-.5, .35, reflect(-V, N).y + (sh - .5) * .5));
  vec3 spec = studio(home(reflect(-V, N)), rough) * (f0 * ab.x + ab.y) * hide + min(D * G, 14.) * F * key * .55;
  vec3 c = mix(dif, base * .92, glow) + spec * (1. - glow * .55) * (1. - uPaper);
  // Dark metal on a dark page needs an edge
  c += (1. - uPaper) * uDark * vec3(.16, .185, .2) * pow(1. - nv, 2.5) * (1. - smoothstep(.02, .3, dot(base, vec3(.3, .6, .1))));
  c = mix(c, uMark.rgb, uMark.a * (.22 + .78 * pow(1. - nv, 2.)));
  // Light has no surface: most of it in the middle, nothing at the rim
  if (uGlass > 1.5) { float g = min(a * 1.7 * nv * nv, .9); o = vec4(gamma(neutral(base)) * g, g); return; }
  if (uGlass > .5) {
    float fr = .04 + .96 * pow(1. - nv, 4.);
    float s = clamp(dot(spec, vec3(.33)) * .75, 0., .85);
    float g = clamp(a * (1. + fr * 3.2) + s * a * 2.4 * uFade, 0., .9);
    vec3 t = mix(base, uDark > .5 ? vec3(.62, .72, .78) : vec3(.40, .50, .55), fr * .65);
    // On paper it is an even tint
    o = mix(vec4(gamma(neutral(mix(t * .95, spec + .25, clamp(s, 0., 1.)))) * g, g), vec4(gamma(neutral(c)) * a, a), uPaper); return;
  }
  o = vec4(gamma(neutral(c)) * a, a);
}`;
const DEPTH_V = `${HEAD}
layout(location=0) in vec3 aC; layout(location=1) in vec3 aN; layout(location=3) in mat4 iM; layout(location=8) in float iE;
uniform mat4 uVP; uniform float uInset; out vec3 vP;
${PLACE}
void main() { vec3 n; vP = place(iM, aC, aN, iE, uInset, n); gl_Position = uVP * vec4(vP, 1.); }`;
const DEPTH_F = `${HEAD}
in vec3 vP;
${GONE}
void main() { if (gone(vP)) discard; }`;
// The face of a cut. A line of sight leaves the part that is gone at one place. It is inside the solid there if it
// comes out of more faces after that than it goes in: the first run counts them in the stencil, the second one paints
const CAP_F = `${HEAD}
in vec3 vP; in vec4 vK; out vec4 o;
uniform mat4 uVP; uniform vec3 uEye; uniform float uFade; uniform float uCount; uniform float uBack;
uniform vec3 uFace; uniform vec3 uInk; uniform vec3 uScore;
${GONE}
${GAMMA}
void main() {
  if (gone(vP)) discard;
  float lo = 0., hi = 1.; vec4 cap = uCut;
  int n = uCuts < 1.5 ? 1 : 2;
  bool both = uCuts > 1.5 && uCuts < 2.5;
  if (!both) hi = -1.;
  for (int i = 0; i < n; i++) {
    vec4 c = i == 0 ? uCut : uCut2;
    float a = dot(uEye, c.xyz) + c.w, b = dot(vP, c.xyz) + c.w, s = a / (a - b);
    if (both) {
      if (a < 0. && b >= 0. && s < hi) { hi = s; cap = c; }
      if (a >= 0.) lo = b < 0. ? max(lo, s) : 2.;
    } else if (a < 0. && b >= 0. && s > hi) { hi = s; cap = c; }
  }
  if (hi < 0. || hi >= 1. || lo >= hi) discard;
  if (uCount > .5) { o = vec4(0.); gl_FragDepth = 0.; return; }
  vec3 h = mix(uEye, vP, hi);
  vec3 t = normalize(cross(cap.xyz, abs(cap.y) < .9 ? vec3(0, 1, 0) : vec3(1, 0, 0))); vec3 q = cross(cap.xyz, t);
  float g = dot(h, t * uScore.x + q * uScore.y); float w = fwidth(g);
  float line = smoothstep(${HALF} + w, ${HALF} - w, abs(fract(g) - .5)) * step(w, .5) * uScore.z;
  float k = vK.a * uFade; o = vec4(gamma(mix(uFace, uInk, line)) * k, k);
  // Of two parts cut by the same plane, the smaller one lies inside the other
  vec4 z = uVP * vec4(mix(uEye, h, 1. + uBack), 1.); gl_FragDepth = z.z / z.w * .5 + .5;
}`;
const FLOOR_V = `${HEAD}
uniform mat4 uVP; uniform vec4 uBox; out vec3 vP; out vec2 vQ; out vec3 vC;
void main() { vQ = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.; vP = vec3(uBox.x + vQ.x * uBox.w, uBox.y, uBox.z + vQ.y * uBox.w); gl_Position = uVP * vec4(vP, 1.); vC = gl_Position.xyw; }`;
const FLOOR_F = `${HEAD}
in vec3 vP; in vec2 vQ; in vec3 vC; out vec4 o; uniform float uDark; uniform float uDeep;
${SHADE}
void main() { float a = uDeep * (1. - lit(vP, vec3(0, 1, 0))) * (uDark > .5 ? .55 : .26) * smoothstep(1., .55, length(vQ));
  // The picture has no visible border, so the shadow fades before it gets there
  a *= smoothstep(0., .16, 1. - max(abs(vC.x), abs(vC.y)) / vC.z); o = vec4(vec3(.05, .05, .06) * a * (uDark > .5 ? 0. : 1.), a); }`;
const LINE_V = `${HEAD}
layout(location=0) in vec3 iA; layout(location=1) in vec3 iB; layout(location=2) in vec3 iKa; layout(location=3) in vec3 iKb; layout(location=4) in vec2 iS;
uniform mat4 uVP; uniform vec2 uPx; uniform float uW; uniform float uPull;
out vec2 vQ; out float vL; out vec3 vK; out float vS;
void main() {
  vec4 a = uVP * vec4(iA, 1.), b = uVP * vec4(iB, 1.);
  vec2 p = a.xy / a.w * uPx * .5, q = b.xy / b.w * uPx * .5;
  vec2 d = q - p; vL = length(d); d = vL > 1e-4 ? d / vL : vec2(1, 0);
  float e = float(gl_VertexID & 1), s = float(gl_VertexID >> 1) * 2. - 1.; float r = uW * .5 + 1.;
  vec2 at = mix(p, q, e) + d * (e * 2. - 1.) * r + vec2(-d.y, d.x) * s * r;
  vQ = vec2(mix(-r, vL + r, e), s * r); vK = mix(iKa, iKb, e); vS = mix(iS.x, iS.y, e);
  vec4 c = mix(a, b, e);
  gl_Position = vec4(at / uPx * 2. * c.w, c.z - uPull * c.w, c.w);
}`;
const LINE_F = `${HEAD}
in vec2 vQ; in float vL; in vec3 vK; in float vS; out vec4 o; uniform float uW; uniform float uA; uniform float uDash;
${GAMMA}
void main() {
  float d = length(vec2(max(max(-vQ.x, vQ.x - vL), 0.), vQ.y));
  float a = uA * clamp(uW * .5 - d + .5, 0., 1.);
  if (uDash > 0.) a *= smoothstep(.0, .08, .58 - fract(vS / uDash));
  if (a < .01) discard;
  o = vec4(gamma(vK) * a, a);
}`;

type GL = WebGL2RenderingContext;
type Prog = { p: WebGLProgram; u: Record<string, WebGLUniformLocation | null> };
type Buffers = { vao: WebGLVertexArrayObject; own: (WebGLBuffer | null)[]; geo: Geo; count: number; seen: number };
const STRIDE = 21;
const SHADOW = 1024;
/** The bit in the stencil where a sheet that lets light through was painted. */
const SHEET = 128;

let shared: Painter | null | undefined;
/** The renderer of this page, or null where there is no WebGL2. */
export function painter(): Painter | null {
  if (shared === undefined) {
    try {
      shared = new Painter();
    } catch {
      shared = null;
    }
  }
  return shared;
}

/** The items of one of the two looks, as they are when it is alone. */
const lookOf = (items: readonly Item[], drawn: boolean): Item[] => items.flatMap((i): Item[] => {
  if (i.t === "label" || i.t === "loupe" || !i.turn) return [i];
  const { by } = i.turn;
  if (i.turn.drawn !== drawn) return [];
  if (i.t === "line") return [{ ...i, c: [i.c[0], i.c[1], i.c[2], i.c[3] / by] }];
  const c = i.c.slice(0, i.n * 4);
  for (let q = 3; q < c.length; q += 4) c[q] /= by;
  return [{ ...i, c }];
});

export class Painter {
  readonly canvas: HTMLCanvasElement;
  private gl: GL;
  private mesh!: Prog;
  private depth!: Prog;
  /** Made when the first cut solid comes */
  private cap: Prog | null = null;
  private floor!: Prog;
  private lines!: Prog;
  private inst!: WebGLBuffer;
  private lineBuf!: WebGLBuffer;
  private lineVao!: WebGLVertexArrayObject;
  private empty!: WebGLVertexArrayObject;
  private fbo!: WebGLFramebuffer;
  private map!: WebGLTexture;
  private geos = new Map<object, Buffers>();
  private frame = 0;
  private strokeData = new Float32Array(0);
  /** Told when the graphics card is lost and when it is back */
  readonly changed = new Set<() => void>();
  private data = new Float32Array(STRIDE * 256);
  lost = false;
  /** Where the solid scene and the drawing are mixed */
  private readonly both = document.createElement("canvas").getContext("2d")!;
  constructor() {
    this.canvas = document.createElement("canvas");
    const gl = this.canvas.getContext("webgl2", { alpha: true, antialias: true, premultipliedAlpha: true, stencil: true });
    if (!gl) throw new Error("WebGL2 is not available");
    this.gl = gl;
    this.canvas.addEventListener("webglcontextlost", (e) => {
      e.preventDefault();
      this.lost = true;
      for (const f of this.changed) f();
    });
    this.canvas.addEventListener("webglcontextrestored", () => {
      this.geos.clear();
      this.setup();
      this.lost = false;
      for (const f of this.changed) f();
    });
    this.setup();
  }
  private program(vs: string, fs: string): Prog {
    const { gl } = this;
    const p = gl.createProgram()!;
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as const) {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      gl.attachShader(p, s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s) ?? "shader");
    }
    gl.linkProgram(p);
    const u: Prog["u"] = {};
    const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) ?? 0;
    for (let i = 0; i < n; i++) {
      const { name } = gl.getActiveUniform(p, i)!;
      u[name] = gl.getUniformLocation(p, name);
    }
    return { p, u };
  }
  private setup() {
    const { gl } = this;
    this.mesh = this.program(MESH_V, MESH_F);
    this.depth = this.program(DEPTH_V, DEPTH_F);
    this.floor = this.program(FLOOR_V, FLOOR_F);
    this.lines = this.program(LINE_V, LINE_F);
    this.cap = null;
    this.inst = gl.createBuffer()!;
    this.lineBuf = gl.createBuffer()!;
    this.empty = gl.createVertexArray()!;
    this.lineVao = gl.createVertexArray()!;
    gl.bindVertexArray(this.lineVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.lineBuf);
    [3, 3, 3, 3, 2].reduce((o, n, i) => {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, n, gl.FLOAT, false, 56, o);
      gl.vertexAttribDivisor(i, 1);
      return o + n * 4;
    }, 0);
    this.map = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.map);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, SHADOW, SHADOW);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE], [gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    this.fbo = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.map, 0);
    gl.drawBuffers([gl.NONE]);
    gl.readBuffer(gl.NONE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  private buffers(g: Geo): Buffers {
    const { gl } = this;
    const home = g.home ?? g;
    let b = this.geos.get(home);
    // A shape that moves keeps its buffers while it has the same corners
    if (b && b.geo !== g && (b.geo.c.length !== g.c.length || b.geo.i !== g.i || !b.geo.col !== !g.col)) {
      this.free(home, b);
      b = undefined;
    }
    if (!b) {
      const vao = gl.createVertexArray()!;
      gl.bindVertexArray(vao);
      const own = [g.c, g.n, g.col].map((d, i) => {
        if (!d) return null;
        const buf = gl.createBuffer()!;
        gl.bindBuffer(gl.ARRAY_BUFFER, buf);
        gl.bufferData(gl.ARRAY_BUFFER, d, g.home ? gl.STREAM_DRAW : gl.STATIC_DRAW);
        gl.enableVertexAttribArray(i);
        gl.vertexAttribPointer(i, 3, gl.FLOAT, false, 0, 0);
        return buf;
      });
      const index = gl.createBuffer()!;
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, index);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, g.i, gl.STATIC_DRAW);
      own.push(index);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.inst);
      for (let i = 3; i <= 8; i++) {
        gl.enableVertexAttribArray(i);
        gl.vertexAttribDivisor(i, 1);
      }
      b = { vao, own, geo: g, count: g.i.length, seen: 0 };
      this.geos.set(home, b);
    } else if (b.geo !== g) {
      [g.c, g.n, g.col].forEach((d, i) => {
        if (!d) return;
        gl.bindBuffer(gl.ARRAY_BUFFER, b!.own[i]);
        gl.bufferData(gl.ARRAY_BUFFER, d, gl.STREAM_DRAW);
      });
      b.geo = g;
    }
    b.seen = this.frame;
    return b;
  }
  private free(key: object, b: Buffers) {
    this.gl.deleteVertexArray(b.vao);
    b.own.forEach((x) => this.gl.deleteBuffer(x));
    this.geos.delete(key);
  }

  /** Draws a frame into a 2D canvas of w by h device pixels. Returns false if it could not. */
  /**
   * On the way from the solid scene to a drawing each of the two is painted whole, and the pictures are mixed. Their parts
   * overlap in too many ways to be mixed one by one: one of them would hide the other, or shine through it, and then leap.
   */
  paint(target: CanvasRenderingContext2D, w: number, h: number, f: Frame): boolean {
    const share = f.items.find((i): i is MeshItem | LineItem => i.t !== "label" && i.t !== "loupe" && !!i.turn)?.turn?.flat;
    const [x, y] = f.into ?? [0, 0];
    // Some graphics cards hand over the picture before this one when a frame is cleared and nothing is drawn in it
    if (!f.items.length) {
      if (this.lost || this.gl.isContextLost()) return false;
      if (!f.into) target.clearRect(0, 0, w, h);
      return true;
    }
    if (share === undefined) {
      if (!this.shoot(w, h, f)) return false;
      if (!f.into) target.clearRect(0, 0, w, h);
      target.drawImage(this.canvas, 0, this.canvas.height - h, w, h, x, y, w, h);
      return true;
    }
    const { both } = this;
    if (both.canvas.width < w || both.canvas.height < h) [both.canvas.width, both.canvas.height] = [Math.max(both.canvas.width, w), Math.max(both.canvas.height, h)];
    both.clearRect(0, 0, w, h);
    both.globalCompositeOperation = "lighter";
    for (const drawn of [false, true]) {
      const items = lookOf(f.items, drawn);
      if (!items.length) continue;
      if (!this.shoot(w, h, { ...f, items })) return false;
      both.globalAlpha = drawn ? share : 1 - share;
      both.drawImage(this.canvas, 0, this.canvas.height - h, w, h, 0, 0, w, h);
    }
    if (!f.into) target.clearRect(0, 0, w, h);
    target.drawImage(both.canvas, 0, 0, w, h, x, y, w, h);
    return true;
  }
  /** Paints one picture on the canvas of the GPU, in its lower left corner. */
  private shoot(w: number, h: number, f: Frame): boolean {
    const { gl, canvas } = this;
    if (this.lost || gl.isContextLost()) return false;
    this.frame++;
    // Grows to the largest picture and stays there, so blocks of different sizes do not fight
    if (canvas.width < w || canvas.height < h) {
      canvas.width = Math.max(canvas.width, w);
      canvas.height = Math.max(canvas.height, h);
    }
    const all = f.items.filter((i): i is MeshItem => i.t === "mesh" && i.n > 0);
    // One upload for all instances of the frame
    const total = all.reduce((n, i) => n + i.n, 0);
    if (this.data.length < total * STRIDE) this.data = new Float32Array(total * STRIDE * 1.5);
    const { data } = this;
    const starts = new Map<MeshItem, number>();
    let k = 0;
    for (const it of all) {
      starts.set(it, k);
      for (let i = 0; i < it.n; i++, k++) {
        const o = k * STRIDE;
        for (let j = 0; j < 16; j++) data[o + j] = it.m[i * 16 + j];
        for (let j = 0; j < 4; j++) data[o + 16 + j] = it.c[i * 4 + j];
        data[o + 20] = it.b[i];
      }
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, this.inst);
    gl.bufferData(gl.ARRAY_BUFFER, data.subarray(0, total * STRIDE), gl.STREAM_DRAW);

    const fade = (n: string) => f.fade?.(n) ?? 1;
    const clear = (it: MeshItem) => it.glass || it.c[3] * fade(it.node) < 0.985;
    const opaque = all.filter((i) => !clear(i));
    const see = all.filter(clear);
    const ball = boundsOf(all);
    const sun = turned(SUN, f.cam.light);
    const light = this.lightOf(sun, ball.c, ball.r);
    // Half way to a drawing the solid parts stop throwing shadows, so these are gone by then
    const round = Math.max(0, Math.min(1, 2 * (f.deep ?? 1) - 1));
    const shade = f.shadows !== false && all.length > 0 && round > 0;

    gl.disable(gl.CULL_FACE);
    gl.enable(gl.DEPTH_TEST);
    if (shade) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
      gl.viewport(0, 0, SHADOW, SHADOW);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.disable(gl.BLEND);
      gl.enable(gl.POLYGON_OFFSET_FILL);
      gl.polygonOffset(1.5, 3);
      gl.useProgram(this.depth.p);
      gl.uniformMatrix4fv(this.depth.u.uVP, false, light);
      for (const it of all) if (!it.glass && it.c[3] * fade(it.node) > 0.5) {
        this.hide(it);
        this.draw(it, starts.get(it)!, this.depth);
      }
      gl.disable(gl.CULL_FACE);
      gl.disable(gl.POLYGON_OFFSET_FILL);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, w, h);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.map);
    const vp = Float32Array.from(f.cam.vp);
    const common = (q: Prog) => {
      gl.useProgram(q.p);
      gl.uniformMatrix4fv(q.u.uVP, false, vp);
      gl.uniformMatrix4fv(q.u.uLight, false, light);
      gl.uniform3f(q.u.uSun, ...sun);
      if (q.u.uTurn) gl.uniform2f(q.u.uTurn, Math.cos(f.cam.light), Math.sin(f.cam.light));
      gl.uniform1i(q.u.uShadow, 0);
      gl.uniform1f(q.u.uSoft, (ball.r * 2) / SHADOW);
      gl.uniform1f(q.u.uShade, shade ? round : 0);
      gl.uniform1f(q.u.uDark, f.theme.dark ? 1 : 0);
    };
    common(this.mesh);
    const tint = f.theme.tones.velocity;
    const paint = (it: MeshItem, k: number, side?: number, blind = false) => {
      gl.uniform4f(this.mesh.u.uMark, tint[0], tint[1], tint[2], f.mark?.(it.node) ? 1 : 0);
      const open = it.cut && it.geo.solid;
      if (open && !it.glass) {
        gl.enable(gl.CULL_FACE);
        gl.cullFace(gl.BACK);
      }
      this.draw(it, starts.get(it)!, this.mesh, k);
      if (!open || (it.glass && side === gl.FRONT)) return;
      this.close(it, starts.get(it)!, k, f, vp, blind);
      if (it.glass) {
        gl.enable(gl.CULL_FACE);
        gl.cullFace(side!);
      }
      gl.useProgram(this.mesh.p);
    };
    gl.uniform3f(this.mesh.u.uEye, ...f.cam.eye);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.disable(gl.BLEND);
    for (const it of opaque) {
      this.hide(it);
      paint(it, 1);
    }
    gl.disable(gl.CULL_FACE);

    gl.enable(gl.BLEND);
    gl.depthMask(false);
    const deep = f.floor ?? 1;
    if (f.ground !== undefined && shade && deep > 0.01 && f.cam.dir[1] > 0.02) {
      common(this.floor);
      gl.uniform1f(this.floor.u.uDeep, deep);
      gl.uniform4f(this.floor.u.uBox, ball.c[0], f.ground, ball.c[2], ball.r * 2.2);
      gl.bindVertexArray(this.empty);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    this.strokes(f, w, h, vp, fade);
    if (see.length) {
      const far = (it: MeshItem) => {
        const m = it.m;
        return (m[12] - f.cam.eye[0]) * f.cam.dir[0] + (m[13] - f.cam.eye[1]) * f.cam.dir[1] + (m[14] - f.cam.eye[2]) * f.cam.dir[2];
      };
      common(this.mesh);
      // What only fades away still hides what is behind it; glass does not. Its depth comes first,
      // so that only its front is seen and not every wall inside it
      gl.depthMask(true);
      const sheets = see.filter((i) => !i.glass && !i.pale).sort((a, b) => far(a) - far(b));
      gl.clear(gl.STENCIL_BUFFER_BIT);
      for (const it of sheets) {
        gl.colorMask(false, false, false, false);
        paint(it, fade(it.node), undefined, true);
        gl.colorMask(true, true, true, true);
        gl.depthFunc(gl.LEQUAL);
        gl.enable(gl.STENCIL_TEST);
        gl.stencilFunc(gl.ALWAYS, SHEET, 255);
        gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE);
        paint(it, fade(it.node));
        gl.disable(gl.STENCIL_TEST);
        gl.depthFunc(gl.LESS);
      }
      gl.depthMask(false);
      // Lines before a sheet that lets light through were painted first, and the sheet has covered them
      if (sheets.length) {
        gl.enable(gl.STENCIL_TEST);
        gl.stencilFunc(gl.EQUAL, SHEET, SHEET);
        gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
        this.strokes(f, w, h, vp, fade);
        gl.disable(gl.STENCIL_TEST);
        common(this.mesh);
      }
      // A liquid that rests on a solid shares a face with it. The solid shows there, and not a bit of each
      gl.enable(gl.POLYGON_OFFSET_FILL);
      gl.polygonOffset(1, 2);
      gl.enable(gl.CULL_FACE);
      for (const it of see.filter((i) => i.glass).sort((a, b) => far(a) - far(b))) {
        for (const side of [gl.FRONT, gl.BACK]) {
          gl.cullFace(side);
          paint(it, fade(it.node), side);
        }
      }
      gl.disable(gl.CULL_FACE);
      const pale = see.filter((i) => i.pale);
      // Where the scene of now covers a pinned part, its edge shows through. Before the part itself, which would cover it too
      if (pale.length) {
        gl.disable(gl.POLYGON_OFFSET_FILL);
        gl.depthFunc(gl.GREATER);
        this.strokes(f, w, h, vp, fade, true);
        gl.enable(gl.POLYGON_OFFSET_FILL);
        common(this.mesh);
      }
      // A pinned setting comes last, so that it hides nothing, and a little behind what is at the same place now
      gl.polygonOffset(2, 4);
      gl.depthMask(true);
      for (const blind of [true, false]) {
        gl.colorMask(!blind, !blind, !blind, !blind);
        gl.depthFunc(blind ? gl.LESS : gl.LEQUAL);
        for (const it of pale) paint(it, fade(it.node), undefined, blind);
      }
      gl.colorMask(true, true, true, true);
      gl.depthFunc(gl.LESS);
      gl.disable(gl.POLYGON_OFFSET_FILL);
    }
    this.strokes(f, w, h, vp, fade, false, true);
    gl.depthMask(true);
    gl.disable(gl.SCISSOR_TEST);
    gl.bindVertexArray(null);

    if (this.frame % 24 === 0) this.sweep();
    return true;
  }
  /** The faces that look away from the reader are hidden by the shape itself, and they are half of it. A spring is open at its ends. */
  private hide(it: MeshItem) {
    const { gl } = this;
    if (it.cut || !it.geo.solid || it.geo.hull) return gl.disable(gl.CULL_FACE);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
  }
  private draw(it: MeshItem, first: number, q: Prog, fade?: number) {
    const { gl } = this;
    const b = this.buffers(it.geo);
    gl.bindVertexArray(b.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.inst);
    const at = first * STRIDE * 4;
    for (let i = 0; i < 4; i++) gl.vertexAttribPointer(3 + i, 4, gl.FLOAT, false, STRIDE * 4, at + i * 16);
    gl.vertexAttribPointer(7, 4, gl.FLOAT, false, STRIDE * 4, at + 64);
    gl.vertexAttribPointer(8, 1, gl.FLOAT, false, STRIDE * 4, at + 80);
    if (!it.geo.col) gl.vertexAttrib3f(2, 1, 1, 1);
    gl.uniform1f(q.u.uInset, it.geo.inset);
    const { cut } = it;
    gl.uniform1f(q.u.uCuts, !cut ? 0 : !cut.b ? 1 : cut.either ? 3 : 2);
    if (cut) gl.uniform4f(q.u.uCut, ...cut.a);
    if (cut?.b) gl.uniform4f(q.u.uCut2, ...cut.b);
    if (fade !== undefined) {
      if (q.u.uLook) gl.uniform3f(q.u.uLook, it.look.rough, it.look.metal, it.look.glow);
      if (q.u.uPaper) gl.uniform1f(q.u.uPaper, it.look.paper ?? 0);
      gl.uniform1f(q.u.uFade, fade);
      gl.uniform1f(q.u.uGlass, it.glass ? (it.look.halo ? 2 : 1) : 0);
    }
    gl.drawElementsInstanced(gl.TRIANGLES, b.count, gl.UNSIGNED_INT, 0, it.n);
  }
  /** Closes a solid that is cut: paints the faces of the cut where the plane runs through it. */
  private close(it: MeshItem, first: number, fade: number, f: Frame, vp: Float32Array, blind: boolean) {
    const { gl } = this;
    const q = (this.cap ??= this.program(MESH_V, CAP_F));
    const cut = it.cut!;
    gl.useProgram(q.p);
    gl.uniformMatrix4fv(q.u.uVP, false, vp);
    gl.uniform3f(q.u.uEye, ...f.cam.eye);
    gl.uniform3f(q.u.uFace, ...cut.face);
    gl.uniform3f(q.u.uInk, ...cut.ink);
    const { m } = it;
    gl.uniform1f(q.u.uBack, (3e-4 * it.geo.r * Math.max(Math.hypot(m[0], m[1], m[2]), Math.hypot(m[4], m[5], m[6]), Math.hypot(m[8], m[9], m[10]))) / f.cam.width);
    const k = rate(cut, f.cam.width);
    gl.uniform3f(q.u.uScore, Math.cos(cut.slant) * k, Math.sin(cut.slant) * k, cut.lines ? 1 : 0);
    gl.enable(gl.STENCIL_TEST);
    // The highest bit keeps where the sheets are
    gl.stencilMask(SHEET - 1);
    gl.clear(gl.STENCIL_BUFFER_BIT);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.DEPTH_TEST);
    gl.colorMask(false, false, false, false);
    gl.depthMask(false);
    gl.stencilFunc(gl.ALWAYS, 0, SHEET - 1);
    gl.stencilOpSeparate(gl.BACK, gl.KEEP, gl.INCR_WRAP, gl.INCR_WRAP);
    gl.stencilOpSeparate(gl.FRONT, gl.KEEP, gl.DECR_WRAP, gl.DECR_WRAP);
    gl.uniform1f(q.u.uCount, 1);
    this.draw(it, first, q, fade);
    gl.enable(gl.DEPTH_TEST);
    gl.colorMask(!blind, !blind, !blind, !blind);
    gl.depthMask(!it.glass);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.FRONT);
    gl.stencilFunc(gl.NOTEQUAL, 0, SHEET - 1);
    gl.stencilOp(gl.KEEP, gl.ZERO, gl.ZERO);
    gl.uniform1f(q.u.uCount, 0);
    this.draw(it, first, q, fade);
    gl.disable(gl.CULL_FACE);
    gl.stencilMask(255);
    gl.disable(gl.STENCIL_TEST);
  }
  private strokes(f: Frame, w: number, h: number, vp: Float32Array, fade: (n: string) => number, behind = false, over = false) {
    const { gl } = this;
    const ls = f.items.filter((i): i is LineItem => i.t === "line" && !!i.behind === behind && !!i.over === over);
    if (!ls.length) return;
    if (over) gl.disable(gl.DEPTH_TEST);
    gl.useProgram(this.lines.p);
    gl.uniformMatrix4fv(this.lines.u.uVP, false, vp);
    gl.uniform2f(this.lines.u.uPx, w, h);
    // A little towards the eye, so that a line on a surface is not half inside it. One that is covered lies under it
    gl.uniform1f(this.lines.u.uPull, behind ? -0.0006 : 0.0006);
    gl.bindVertexArray(this.lineVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.lineBuf);
    const scale = this.dpr;
    for (const l of ls) {
      const by = l.pieces ? 2 : 1;
      const n = Math.floor((l.p.length / 3 - 1 + by - 1) / by);
      if (this.strokeData.length < n * 14) this.strokeData = new Float32Array(n * 21);
      const d = this.strokeData;
      let s = 0;
      for (let i = 0; i < n; i++) {
        const o = i * 14;
        for (let j = 0; j < 6; j++) {
          d[o + j] = l.p[i * by * 3 + j];
          d[o + 6 + j] = l.col ? l.col[i * by * 3 + j] : l.c[j % 3];
        }
        d[o + 12] = s;
        s += Math.hypot(d[o + 3] - d[o], d[o + 4] - d[o + 1], d[o + 5] - d[o + 2]);
        d[o + 13] = s;
      }
      gl.bufferData(gl.ARRAY_BUFFER, d, gl.STREAM_DRAW, 0, n * 14);
      gl.uniform1f(this.lines.u.uW, l.width * scale);
      gl.uniform1f(this.lines.u.uA, l.c[3] * fade(l.node));
      gl.uniform1f(this.lines.u.uDash, l.dash ? f.cam.width * 0.016 * +l.dash : 0);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
    }
    if (over) gl.enable(gl.DEPTH_TEST);
  }
  /** Device pixels for one CSS pixel; the caller sets it before it paints. */
  dpr = 1;
  private lightOf(sun: V3, c: V3, r: number): Float32Array {
    const right = unit([sun[2], 0, -sun[0]]);
    const up: V3 = [sun[1] * right[2] - sun[2] * right[1], sun[2] * right[0] - sun[0] * right[2], sun[0] * right[1] - sun[1] * right[0]];
    const d = (a: V3) => -(a[0] * c[0] + a[1] * c[1] + a[2] * c[2]);
    const view = Float64Array.of(right[0], up[0], sun[0], 0, right[1], up[1], sun[1], 0, right[2], up[2], sun[2], 0, d(right), d(up), d(sun), 1) as M4;
    const s = 1 / (r * 1.02 || 1);
    const z = 1 / (r * 2.4 || 1);
    return Float32Array.from(mul(Float64Array.of(s, 0, 0, 0, 0, s, 0, 0, 0, 0, -z, 0, 0, 0, 0, 1), view));
  }
  private sweep() {
    for (const [g, b] of this.geos) if (this.frame - b.seen >= (b.geo.brief ? 12 : 400)) this.free(g, b);
  }
}
