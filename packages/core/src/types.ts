import type { Tone } from "./look.ts";
export type { Tone };

/** A number, or a formula over the names the document declares. */
export type Expr = number | string;
/** Plain text, or one text for each language. */
export type Text = string | Record<string, string>;
export type Vec = [Expr, Expr] | [Expr, Expr, Expr];

export type Param = {
  value: number;
  min?: number;
  max?: number;
  step?: number;
  /** A choice instead of a slider */
  options?: { value: number; label: Text }[];
  label?: Text;
  tex?: string;
  unit?: string;
  about?: Text;
  /** A slider and a field to type in by default, or one of the two */
  control?: "both" | "slider" | "field";
  /** Usable in formulas, without a control of its own */
  hidden?: boolean;
};
export type Var = { expr: Expr; label?: Text; tex?: string; unit?: string; about?: Text };
export type UserFunction = { args: string[]; expr?: Expr; table?: { x: number[]; y: number[]; input: string; output: string }; about?: Text };
export type State = { init: Expr; rate: Expr; count?: number; index?: string; live?: boolean; label?: Text; tex?: string; unit?: string; about?: Text };
/** What happens at one end: held at a value, given a slope, coupled to something around it, or open. */
export type FieldEnd = { value: Expr } | { slope: Expr } | { to: Expr; by: Expr } | { open: true };
export type Field = {
  kind: "heat" | "wave" | "quantum";
  over: Record<string, [Expr, Expr]>;
  n?: number;
  c: Expr;
  v?: Expr;
  damp?: Expr;
  start: Expr | [Expr, Expr];
  left?: FieldEnd;
  right?: FieldEnd;
  label?: Text;
  tex?: string;
  unit?: string;
  about?: Text;
};
export type StemEvent = { when: string; dir?: "up" | "down" | "any"; set: Record<string, Expr>; label?: Text; slow?: boolean | number; about?: Text };
/** Numbers worked out once for each setting, such as 500 random draws. */
export type List = { count: number; index?: string; expr: Expr; label?: Text; tex?: string; unit?: string; about?: Text };
/** Settings for automatic slow motion around events and moments. */
export type TimeSlow = { factor?: number; span?: number; before?: number; after?: number; events?: boolean };
/** A named moment on the time bar. */
export type TimeMoment = { at: Expr; label: Text; slow?: boolean | number; span?: number; before?: number; after?: number; about?: Text };
export type Time = { duration: Expr; rate?: number; maxStep?: number; tol?: number; loop?: boolean; autoplay?: boolean; slow?: boolean | number | TimeSlow; moments?: TimeMoment[]; label?: Text; tex?: string; unit?: string };

export type Mode = "2d" | "iso" | "3d";
/** A look straight along an axis of the scene, without perspective */
export type Face = "front" | "top" | "side";
/** Plane in which measuring tools work in 3D */
export type MeasurePlane = "xy" | "xz" | "yz";
/** Reader measuring tool */
export type MeasureTool = "ruler" | "protractor";
/** True-to-scale calibration of the scene, needed for measuring tools */
export type ViewScale = {
  /** Physical units per one scene unit, 1 by default */
  per?: number;
  /** Length unit of the scene, such as "m", "cm" or "mm" */
  unit: string;
  /** Measuring plane in 3D, derived from view.flat by default */
  plane?: MeasurePlane;
  /** Coordinate of the measuring plane along its normal, 0 by default */
  at?: number;
};
export type View = {
  mode?: Mode;
  /** The views a reader can switch between */
  modes?: Mode[];
  center?: [number, number, number];
  width?: number;
  aspect?: number;
  /** The same on a phone */
  phone?: number;
  yaw?: number;
  pitch?: number;
  /** Direction of the flat view */
  flat?: { yaw?: number; pitch?: number };
  ground?: number;
  /** A small second picture from there */
  mini?: Face;
  /** True-to-scale calibration for the ruler and protractor */
  scale?: ViewScale;
};

export type SceneNode = { type: string; in?: string; about?: Text; [prop: string]: unknown };

export type Series = { expr: Expr; label?: Text; tex?: string; unit?: string; tone?: string; fill?: boolean; dash?: boolean; x?: Expr; inside?: boolean; mark?: boolean; as?: "line" | "stems" | "bars" | "dots" | "boxes"; width?: Expr;
  /** The other end of a band, a bar, a stem or a residual line */
  to?: Expr; between?: [Expr, Expr]; err?: Expr | [Expr, Expr]; errX?: Expr | [Expr, Expr]; sample?: Record<string, Expr>; axis?: "left" | "right" };
export type Plot = {
  points?: Record<string, { x: Expr; y: Expr; label?: Text; side?: Expr }>;
  high?: number;
  log?: "x" | "y" | "both";
  /** The plot above this one, with which it shares its x axis */
  under?: string;
  /** Shows what is still to come also before a question */
  future?: boolean;
  title?: Text;
  over?: Record<string, [Expr, Expr] | [Expr, Expr, Expr]>;
  x?: Expr;
  xLabel?: Text;
  xUnit?: string;
  y: (string | Series)[];
  yLabel?: Text;
  yUnit?: string;
  now?: Expr;
  range?: [Expr, Expr];
  equal?: boolean;
  /** The second vertical axis */
  right?: { label?: Text; unit?: string; range?: [Expr, Expr]; log?: boolean };
  /** Round: the running variable is an angle, and the value the distance from the middle */
  polar?: boolean | { zero?: "right" | "top"; clockwise?: boolean; angles?: "degrees" | "radians" | "none" };
  /** Names under the axis in place of whole numbers */
  names?: Text[];
  about?: Text;
};
export type Readout = { expr: Expr; label?: Text; tex?: string; unit?: string; digits?: number };
/** A row of the legend. `value` is a name of the model or a formula; "none" leaves the row out. */
export type LegendRow = { value: Expr; label?: Text; tex?: string; unit?: string; digits?: number; tone?: Tone; sign?: "arrow" | "line" | "dot" | "area" };
/** The parts of the interface around the scene. */
export type UiPart = "title" | "views" | "mini" | "keys" | "player" | "controls" | "legend" | "trials" | "story" | "readouts" | "plots" | "equations" | "units";
/** "box" is under the scene in its box, "over" floats on the scene, "more" is folded away at the end. */
export type UiPlace = "above" | "box" | "over" | "beside" | "below" | "more" | "none";
export type UiCorner = "auto" | "top-left" | "top" | "top-right" | "left" | "right" | "bottom-left" | "bottom" | "bottom-right";
export type UiBox = {
  place?: UiPlace;
  /** On the scene: a corner or an edge, `auto` for wherever the scene is empty, or `x` and `y` as shares of its width and height */
  at?: UiCorner; x?: number; y?: number;
  /** Pixels. A part that is higher than `height` scrolls */
  width?: number; height?: number;
  size?: "small" | "medium" | "large";
  columns?: number;
  order?: number;
  /** false starts folded. `fold: false` leaves out the button that folds it */
  open?: boolean; fold?: boolean;
  /** Whether readers can drag it over the scene, true by default */
  move?: boolean;
};
export type Ui = Partial<Record<UiPart, UiPlace | UiBox>> & {
  scene?: { /** Its share of the width when something stands beside it */ share?: number; side?: "left" | "right"; /** Pixels */ height?: number; frame?: boolean; /** The buttons for the full screen, and for a small picture that stays in sight. Both are there by default */ full?: boolean; float?: boolean };
};
/** What an own part is given. Without a value every part must say it. */
export type PartInput = { value?: unknown; kind?: "number" | "place" | "text" | "tone" | "material" | "word"; label?: Text; tex?: string; unit?: string; about?: Text };
/** A part of the document's own, used like a type of node. */
export type Part = {
  about?: Text;
  inputs?: Record<string, number | PartInput>;
  vars?: Record<string, Expr | Var>;
  nodes: Record<string, SceneNode>;
  /** Places that others can join, in the space of the part: three numbers, or "child.port" */
  ports?: Record<string, Vec | string>;
  legend?: Expr | LegendRow;
};
/** A colour of the document's own, on a light and on a dark page. */
export type OwnTone = string | { light: string; dark?: string; about?: Text };
export type OwnMap = (string | [number, string])[];
export type EquationTerm = {
  /** Formula for this term's live value. Defaults to the term id when that is a name in the model. */
  expr?: Expr;
  label?: Text;
  unit?: string;
  digits?: number;
  /** Scene nodes this term belongs to, when dependencies alone are not enough. */
  nodes?: string[];
  /** Plot curves this term belongs to: "Ec", "energy.Ec", or a single-curve plot id. */
  series?: string[];
};
export type Equation = {
  tex: string;
  about?: Text;
  /** Named terms marked with \term{id}{...} in `tex`. */
  terms?: Record<string, EquationTerm>;
  /** Formula that the additive terms in `terms` must sum to (checked over all settings). */
  sum?: Expr;
};
/** A question that comes before a beat runs. */
export type BeatAsk = {
  question: Text;
  /** The reader chooses. Exactly one of `options`, `sketch` and `place` is there */
  options?: { text: Text; reply: Text; right?: boolean }[];
  /** The reader draws how a curve over time goes on */
  sketch?: { plot: string; curve?: Expr };
  /** The reader puts a mark where something will be at the end of the beat */
  place?: { of: string | Expr[]; start: Expr[]; over?: "x" | "y" | "z" | "xy" | "xz" | "yz" };
  /** What a drawing or a mark is answered with: the first one that is true */
  replies?: { when?: Expr; text: Text; right?: boolean }[];
  /** Parameters while the question waits */
  set?: Record<string, number>;
};
/** Another setting that stays beside the live one: pale in the scene, dashed in the charts. */
export type PinSpec = {
  /** Parameters that differ from the setting of the document, or of the beat */
  set?: Record<string, number>;
  label?: Text;
  /** false keeps it out of the scene, true shows it there also when it is crowded */
  scene?: boolean;
};
/** The same model run many times, with other values of a few parameters. `k` is the number of the run. */
export type EnsembleSpec = { runs: number; vary: Record<string, Expr>; nodes?: string[]; label?: Text };
export type Beat = {
  id: string;
  title: Text;
  say: Text;
  ask?: BeatAsk;
  /** Plots, equations, parameters and readouts that stand beside the scene during this beat */
  show?: string[];
  set?: Record<string, number>;
  at?: number;
  until?: number;
  play?: boolean;
  view?: Partial<Pick<View, "mode" | "center" | "width" | "yaw" | "pitch">> & { at?: string; zoom?: number };
  focus?: string[];
  /** Term or symbol to highlight across the equation, scene and plots during this beat, such as "left.link" */
  look?: string;
  explode?: number;
  hold?: number;
  pin?: PinSpec;
  ensemble?: EnsembleSpec;
};
export type Check = {
  about: string;
  expr: Expr;
  equals?: Expr;
  constant?: boolean;
  scale?: Expr;
  tol?: number;
  with?: Record<string, number>;
  at?: number;
};

/** A document from a JSON file. TypeScript widens every value in such a file, so its details are checked when it runs. */
export type AnyDoc = StemDoc | { stem: number; id: string; title: unknown; about: unknown; nodes: object };

export type StemDoc = {
  $schema?: string;
  stem: 1;
  id: string;
  title: Text;
  about: Text;
  topics?: string[];
  params?: Record<string, Param>;
  vars?: Record<string, Expr | Var>;
  fns?: Record<string, UserFunction>;
  states?: Record<string, State>;
  lists?: Record<string, List>;
  fields?: Record<string, Field>;
  events?: StemEvent[];
  time?: Time;
  view?: View;
  pin?: PinSpec;
  ensemble?: EnsembleSpec;
  nodes: Record<string, SceneNode>;
  plots?: Record<string, Plot>;
  readouts?: (string | Readout)[];
  /** Columns of the Trials table: parameter names, "t", readouts or formulas. */
  log?: (string | Readout)[];
  legend?: (string | LegendRow)[];
  /** Other units that a reader can have the values shown in */
  units?: Record<string, string[]>;
  ui?: Ui;
  /** Parts of its own, used like types of nodes */
  parts?: Record<string, Part>;
  /** Looks by name: `all`, a type of node, or a name that nodes ask for with `style` */
  styles?: Record<string, Record<string, unknown>>;
  tones?: Record<string, OwnTone>;
  maps?: Record<string, OwnMap>;
  equations?: Record<string, Equation>;
  story?: Beat[];
  checks?: Check[];
};

export type Issue = {
  level: "error" | "warning";
  /** Where, as in "nodes.spring.from.0" */
  path: string;
  message: string;
  hint?: string;
};
