/**
 * Water, steam and the refrigerant R134a, for formulas. Water follows the IAPWS Industrial Formulation 1997
 * (regions 1 to 4), R134a the equation of state of Tillner-Roth and Baehr (1994).
 * Pressure is in kPa, temperature in K, enthalpy in kJ/kg, entropy in kJ/kg/K, volume in m^3/kg.
 */

type Terms = { i: number[]; j: number[]; n: number[]; l?: number[] };
const nums = (s: string) => s.split(" ").map(Number);
const terms = (i: string, j: string, n: string, l?: string): Terms => ({ i: nums(i), j: nums(j), n: nums(n), l: l ? nums(l) : undefined });
const LIQUID = terms("0 0 0 0 0 0 0 0 1 1 1 1 1 1 2 2 2 2 2 3 3 3 4 4 4 5 8 8 21 23 29 30 31 32", "-2 -1 0 1 2 3 4 5 -9 -7 -1 0 1 3 -3 0 1 3 17 -4 0 6 -5 -2 10 -8 -11 -6 -29 -31 -38 -39 -40 -41", ".14632971213167 -.84548187169114 -3.756360367204 3.3855169168385 -.95791963387872 .15772038513228 -.016616417199501 .00081214629983568 .00028319080123804 -.00060706301565874 -.018990068218419 -.032529748770505 -.021841717175414 -.00005283835796993 -.00047184321073267 -.00030001780793026 .000047661393906987 -.0000044141845330846 -7.2694996297594e-16 -.000031679644845054 -.0000028270797985312 -8.5205128120103e-10 -.0000022425281908 -6.5171222895601e-7 -1.4341729937924e-13 -4.0516996860117e-7 -1.2734301741641e-9 -1.7424871230634e-10 -6.8762131295531e-19 1.4478307828521e-20 2.6335781662795e-23 -1.1947622640071e-23 1.8228094581404e-24 -9.3537087292458e-26");
const STEAM = terms("1 1 1 1 1 2 2 2 2 2 3 3 3 3 3 4 4 4 5 6 6 6 7 7 7 8 8 9 10 10 10 16 16 18 20 20 20 21 22 23 24 24 24", "0 1 2 3 6 1 2 4 7 36 0 1 3 6 35 1 2 3 7 3 16 35 0 11 25 8 36 13 4 10 14 29 50 57 20 35 48 21 53 39 26 40 58", "-.0017731742473213 -.017834862292358 -.045996013696365 -.057581259083432 -.05032527872793 -.000033032641670203 -.00018948987516315 -.0039392777243355 -.043797295650573 -.000026674547914087 2.0481737692309e-8 4.3870667284435e-7 -.00003227767723857 -.0015033924542148 -.040668253562649 -7.8847309559367e-10 1.2790717852285e-8 4.8225372718507e-7 .0000022922076337661 -1.6714766451061e-11 -.0021171472321355 -23.895741934104 -5.905956432427e-18 -.0000012621808899101 -.038946842435739 1.1256211360459e-11 -8.2311340897998 1.9809712802088e-8 1.0406965210174e-19 -1.0234747095929e-13 -1.0018179379511e-9 -8.0882908646985e-11 .10693031879409 -.33662250574171 8.9185845355421e-25 3.0629316876232e-13 -.0000042002467698208 -5.9056029685639e-26 .0000037826947613457 -1.2768608934681e-15 7.3087610595061e-29 5.5414715350778e-17 -9.436970724121e-7");
const IDEAL = terms("0 0 0 0 0 0 0 0 0", "0 1 -5 -4 -3 -2 -1 2 3", "-9.6927686500217 10.086655968018 -.005608791128302 .071452738081455 -.40710498223928 1.4240819171444 -4.383951131945 -.28408632460772 .021268463753307");
const DENSE = terms("0 0 0 0 0 0 0 1 1 1 1 2 2 2 2 2 2 3 3 3 3 3 4 4 4 4 5 5 5 6 6 6 7 8 9 9 10 10 11", "0 1 2 7 10 12 23 2 6 15 17 0 2 6 7 22 26 0 2 4 16 26 0 2 4 26 1 3 26 0 2 26 2 26 2 26 0 1 26", "-15.732845290239 20.944396974307 -7.6867707878716 2.6185947787954 -2.808078114862 1.2053369696517 -.0084566812812502 -1.2654315477714 -1.1524407806681 .88521043984318 -.64207765181607 .38493460186671 -.85214708824206 4.8972281541877 -3.0502617256965 .039420536879154 .12558408424308 -.2799932969871 1.389979956946 -2.018991502357 -.0082147637173963 -.47596035734923 .0439840744735 -.44476435428739 .90572070719733 .70522450087967 .10770512626332 -.32913623258954 -.50871062041158 -.022175400873096 .094260751665092 .16436278447961 -.013503372241348 -.014834345352472 .00057922953628084 .0032308904703711 .000080964802996215 -.00016557679795037 -.000044923899061815");
const R134A = terms("2 1 3 6 6 1 1 2 5 2 2 4 1 4 1 2 4 1 5 3 10", "-.5 0 0 0 1.5 1.5 2 2 1 3 5 1 5 5 6 10 10 10 18 22 50", ".05586817 .498223 .02458698 .0008570145 .0004788584 -1.800808 .2671641 -.04781652 .01423987 .3324062 -.007485907 .0001017263 -.5184567 -.08692288 .2057144 -.005000457 .0004603262 -.003497836 .006995038 -.01452184 -.0001285458", "0 0 0 0 0 0 0 0 1 1 1 2 2 2 2 2 2 3 3 3 4");
/** Enthalpy, entropy, volume */
type Props = readonly [h: number, s: number, v: number];

type Fluid = {
  /** The coldest and the hottest that the equations cover, the critical point, and the highest pressure */
  cold: number; hot: number; Tc: number; Pc: number; most: number;
  Psat: (T: number) => number;
  Tsat: (P: number) => number;
  /** One phase. `wet` picks the liquid where both could be */
  one: (P: number, T: number, wet: boolean) => Props;
  /** Boiling liquid, or dry vapour */
  edge: (T: number, wet: boolean) => Props;
};

/** Where a rising function meets a value, between two ends. */
function meet(f: (x: number) => number, want: number, a: number, b: number): number {
  let [fa, fb] = [f(a) - want, f(b) - want];
  if (Math.abs(fa) < 1e-9) return a;
  if (Math.abs(fb) < 1e-9) return b;
  if (!(fa < 0 && fb > 0)) return NaN;
  let side = 0;
  for (let k = 0; k < 80; k++) {
    // The false position, with the end that stays put losing weight. Now and then a plain halving
    const x = k % 4 === 3 ? (a + b) / 2 : (a * fb - b * fa) / (fb - fa);
    const y = f(x) - want;
    if (Math.abs(y) < 1e-10 * Math.max(1, Math.abs(want)) || b - a < 1e-12 * Math.abs(b)) return x;
    if (y < 0) {
      [a, fa] = [x, y];
      if (side < 0) fb /= 2;
      side = -1;
    } else {
      [b, fb] = [x, y];
      if (side > 0) fa /= 2;
      side = 1;
    }
  }
  return (a + b) / 2;
}

/** A free energy over density and temperature, both reduced: pressure, enthalpy and entropy from its slopes. */
function helmholtz(q: Terms, R: number, Tr: number, rhor: number, ideal: (tau: number) => [value: number, slope: number], log: number) {
  return (T: number, rho: number) => {
    const [d, tau] = [rho / rhor, Tr / T];
    const [f0, ft0] = ideal(tau);
    let [f, fd, ft] = [f0 + log * Math.log(d), log, ft0 * tau];
    for (let k = 0; k < q.n.length; k++) {
      const l = q.l?.[k] ?? 0;
      const dl = l ? d ** l : 0;
      const v = q.n[k] * d ** q.i[k] * tau ** q.j[k] * (l ? Math.exp(-dl) : 1);
      f += v;
      fd += v * (q.i[k] - l * dl);
      ft += v * q.j[k];
    }
    return { P: rho * R * T * fd, h: R * T * (ft + fd), s: R * (ft - f) };
  };
}

// ------------------------------------------------------------------ water

const R = 0.461526;
const N4 = [1167.0521452767, -724213.16703206, -17.073846940092, 12020.82470247, -3232555.0322333, 14.91510861353, -4823.2657361591, 405113.40542057, -0.23855557567849, 650.17534844798];
function boilsAt(T: number): number {
  const x = T + N4[8] / (T - N4[9]);
  const [a, b, c] = [x * x + N4[0] * x + N4[1], N4[2] * x * x + N4[3] * x + N4[4], N4[5] * x * x + N4[6] * x + N4[7]];
  return 1000 * ((2 * c) / (-b + Math.sqrt(b * b - 4 * a * c))) ** 4;
}
function boils(P: number): number {
  const b = (P / 1000) ** 0.25;
  const [e, f, g] = [b * b + N4[2] * b + N4[5], N4[0] * b * b + N4[3] * b + N4[6], N4[1] * b * b + N4[4] * b + N4[7]];
  const d = (2 * g) / (-f - Math.sqrt(f * f - 4 * e * g));
  return (N4[9] + d - Math.sqrt((N4[9] + d) ** 2 - 4 * (N4[8] + N4[9] * d))) / 2;
}
/** Liquid water, region 1 */
function liquid(P: number, T: number): Props {
  const [p, t] = [P / 16530, 1386 / T];
  const [a, b] = [7.1 - p, t - 1.222];
  let [g, gp, gt] = [0, 0, 0];
  for (let k = 0; k < LIQUID.n.length; k++) {
    const [i, j] = [LIQUID.i[k], LIQUID.j[k]];
    const v = LIQUID.n[k] * a ** i * b ** j;
    g += v;
    gp -= (v * i) / a;
    gt += (v * j) / b;
  }
  return [R * T * t * gt, R * (t * gt - g), (p * gp * R * T) / P];
}
/** Steam, region 2 */
function steam(P: number, T: number): Props {
  const [p, t] = [P / 1000, 540 / T];
  let [g, gp, gt] = [Math.log(p), 1, 0];
  for (let k = 0; k < IDEAL.n.length; k++) {
    const v = IDEAL.n[k] * t ** IDEAL.j[k];
    g += v;
    gt += (v * IDEAL.j[k]) / t;
  }
  const b = t - 0.5;
  for (let k = 0; k < STEAM.n.length; k++) {
    const [i, j] = [STEAM.i[k], STEAM.j[k]];
    const v = STEAM.n[k] * p ** i * b ** j;
    g += v;
    gp += v * i;
    gt += (v * j) / b;
  }
  return [R * T * t * gt, R * (t * gt - g), (gp * R * T) / P];
}
/** Close to the critical point, region 3. Its equation asks for the density */
const dense = helmholtz(DENSE, R, 647.096, 322, () => [0, 0], 1.0658070028513);
const pow = (x: number, n: number[], e: number[]) => n.reduce((a, c, k) => a + c * x ** e[k], 0);
/** Densities on the dome: IAPWS SR1-86 */
function domeOf(T: number, wet: boolean): number {
  const x = Math.max(0, 1 - T / 647.096) ** (1 / 6);
  return 322 * (wet ? 1 + pow(x, [1.99274064, 1.09965342, -0.510839303, -1.75493479, -45.5170352, -674694.45], [2, 4, 10, 32, 86, 220])
    : Math.exp(pow(x, [-2.0315024, -2.6830294, -5.38626492, -17.2991605, -44.7586581, -63.9201063], [2, 4, 8, 18, 37, 71])));
}
const border = (T: number) => 1000 * (348.05185628969 - 1.1671859879975 * T + 0.0010192970039326 * T * T);

const water: Fluid = {
  cold: 273.16, hot: 1073.15, Tc: 647.096, Pc: 22064, most: 100000, Psat: boilsAt, Tsat: boils,
  one(P, T, wet) {
    if (T <= 623.15) return wet ? liquid(P, T) : steam(P, T);
    if (P <= border(T)) return steam(P, T);
    const [lo, hi] = T < 647.096 ? (wet ? [domeOf(T, true) * 0.98, 800] : [50, domeOf(T, false) * 1.02]) : [50, 800];
    const rho = meet((r) => dense(T, r).P, P, lo, hi);
    const q = dense(T, rho);
    return [q.h, q.s, 1 / rho];
  },
  edge(T, wet) {
    if (T <= 623.15) return wet ? liquid(boilsAt(T), T) : steam(boilsAt(T), T);
    const rho = domeOf(T, wet);
    const q = dense(T, rho);
    return [q.h, q.s, 1 / rho];
  },
};

// ------------------------------------------------------------------ R134a

const R1 = 8.314471 / 102.032;
const cold = helmholtz(R134A, R1, 374.18, 508, (t) => [
  -1.019535 + 9.047135 * t - 1.629789 * Math.log(t) - 9.723916 * t ** -0.5 - 3.92717 * t ** -0.75,
  9.047135 - 1.629789 / t + 0.5 * 9.723916 * t ** -1.5 + 0.75 * 3.92717 * t ** -1.75,
], 1);
const T1 = 374.21;
const press = (T: number) => 4059.28 * Math.exp((T1 / T) * pow(Math.max(0, 1 - T / T1), [0.4331478287291047, -9.090302559074352, 2.1476074125217703, -1.557687007603464, -3.5020328972698604, 14.958442337201044], [0.845, 0.99, 1.14, 2.651, 4.507, 17.235]));
function domeOf1(T: number, wet: boolean): number {
  const x = Math.max(0, 1 - T / T1);
  let rho = 511.9 * (wet ? 1 + pow(x, [18.772731940930015, -51.49939472178225, 40.793536440596085, -1481.6500471538966, 1600.534434298925, -67338.52423732559], [0.673, 0.994, 1.257, 5.783, 5.943, 19.94])
    : Math.exp((T1 / T) * pow(x, [-5.147386240766544, 5.34618043286371, -7.611015272838434, -28.85436432788653, -9.079306067130748, 64], [0.476, 0.966, 1.321, 8.491, 13.463, 13.463])));
  // The fit is close; the equation of state makes it agree with the pressure
  if (T < T1 - 1.5) for (let k = 0; k < 6; k++) {
    const [p, q] = [cold(T, rho).P, cold(T, rho * 1.0001).P];
    rho -= ((p - press(T)) * rho * 1e-4) / (q - p);
  }
  return rho;
}
const r134a: Fluid = {
  cold: 233.15, hot: 453.15, Tc: T1, Pc: 4059.28, most: 20000, Psat: press,
  Tsat: (P) => meet(press, P, 200, T1),
  one(P, T, wet) {
    const [lo, hi] = T < T1 ? (wet ? [domeOf1(T, true) * 0.999, 1600] : [1e-3, domeOf1(T, false) * 1.001]) : [1e-3, 1600];
    const rho = meet((r) => cold(T, r).P, P, lo, hi);
    const q = cold(T, rho);
    return [q.h, q.s, 1 / rho];
  },
  edge(T, wet) {
    const rho = domeOf1(T, wet);
    const q = cold(T, rho);
    return [q.h, q.s, 1 / rho];
  },
};

// ------------------------------------------------------------------ what formulas can ask for

/** Pressure, temperature, dryness, enthalpy, entropy, volume */
type State = { P: number; T: number; x: number; h: number; s: number; v: number };
const nothing: State = { P: NaN, T: NaN, x: NaN, h: NaN, s: NaN, v: NaN };

/** Answers are kept: a drawing asks for the same few states in every frame. */
function kept(f: (a: number, b: number) => State): (a: number, b: number) => State {
  const all = new Map<string, State>();
  return (a, b) => {
    const key = `${a},${b}`;
    let s = all.get(key);
    if (!s) {
      if (all.size > 2000) all.clear();
      all.set(key, (s = f(a, b)));
    }
    return s;
  };
}
function ask(q: Fluid) {
  const low = q.Psat(q.cold);
  const inside = (P: number, T: number) => P > 0 && P <= q.most && T >= q.cold - 1e-6 && T <= q.hot + 1e-6;
  const of = (P: number, T: number, x: number, [h, s, v]: Props): State => ({ P, T, x, h, s, v });
  const pt = kept((P, T) => {
    if (!inside(P, T)) return nothing;
    const wet = T < q.Tc ? P >= q.Psat(T) : P >= q.Pc;
    return of(P, T, +!wet, q.one(P, T, wet));
  });
  const ends = kept((P, wet) => {
    if (!(P >= low * 0.999999 && P <= q.Pc)) return nothing;
    const T = P >= q.Pc ? q.Tc : q.Tsat(P);
    return of(P, T, +!wet, q.edge(T, !!wet));
  });
  const px = kept((P, x) => {
    if (!(x >= 0 && x <= 1)) return nothing;
    const [f, g] = [ends(P, 1), ends(P, 0)];
    return of(P, f.T, x, [f.h + x * (g.h - f.h), f.s + x * (g.s - f.s), f.v + x * (g.v - f.v)]);
  });
  /** From the pressure and one other value that rises with the temperature: 0 enthalpy, 1 entropy */
  const by = (k: 0 | 1) => kept((P, want) => {
    if (!(P > 0 && P <= q.most)) return nothing;
    const name = k ? "s" : "h";
    const both = P >= low && P < q.Pc;
    const [f, g] = both ? [ends(P, 1), ends(P, 0)] : [nothing, nothing];
    if (both && want >= f[name] && want <= g[name]) return px(P, (want - f[name]) / (g[name] - f[name]));
    const wet = both && want < f[name];
    const [a, b] = !both ? [q.cold, q.hot] : wet ? [q.cold, f.T] : [g.T, q.hot];
    const side = (T: number) => (both ? wet : T < q.Tc && P >= q.Psat(T));
    // Close to the dome the two equations may differ in the last digits
    if (both && Math.abs(want - (wet ? f : g)[name]) < 1e-6 * Math.abs(want)) return wet ? f : g;
    const T = meet((t) => q.one(P, t, side(t))[k], want, a, b);
    return Number.isFinite(T) ? of(P, T, +!wet, q.one(P, T, side(T))) : nothing;
  });
  /** Along the edge of the dome: cold liquid at 0, the critical point at a half, cold vapour at 1 */
  const dome = kept((u) => {
    if (!(u >= 0 && u <= 1)) return nothing;
    // Steps get finer towards the top, where the edge turns over
    const T = q.cold + (q.Tc - q.cold) * (1 - (2 * u - 1) ** 2);
    return of(q.Psat(Math.min(T, q.Tc)), T, +(u > 0.5), q.edge(T, u <= 0.5));
  });
  return { pt, px, ps: by(1), ph: by(0), dome, Tsat: (P: number) => ends(P, 1).T, Psat: (T: number) => (T >= q.cold - 1e-6 && T <= q.Tc ? q.Psat(T) : NaN) };
}

export type FluidFn = { n: readonly [number, number]; f: (...a: number[]) => number; doc: string; /** Units it takes and the one it gives */ units: readonly [readonly string[], string] };
const UNIT: Record<string, string> = { P: "kPa", T: "K", h: "kJ/kg", s: "kJ/kg/K", v: "m^3/kg", x: "1", u: "1" };
const NAME: Record<string, string> = { P: "pressure", T: "temperature", h: "enthalpy", s: "entropy", v: "volume", x: "dryness, 0 liquid to 1 vapour" };

function functions(name: string, title: string, q: Fluid): Record<string, FluidFn> {
  const a = ask(q);
  const out: Record<string, FluidFn> = {};
  const add = (id: string, args: string, gives: string, doc: string, f: (...v: number[]) => number) => {
    out[`${name}_${id}`] = { n: [args.length, args.length], f, doc: `${name}_${id}(${[...args].join(", ")}): ${doc}`, units: [[...args].map((c) => UNIT[c]), UNIT[gives]] };
  };
  type K = keyof State;
  for (const k of ["h", "s", "v"] as K[]) add(k, "PT", k, `${NAME[k]} of ${title}, all liquid or all vapour, in ${UNIT[k]}. P in kPa, T in K`, (P, T) => a.pt(P, T)[k]);
  for (const k of ["h", "s", "v"] as K[]) add(`${k}_px`, "Px", k, `${NAME[k]} while it boils, at the dryness x: 0 is boiling liquid, 1 is dry vapour`, (P, x) => a.px(P, x)[k]);
  for (const k of ["T", "h", "x", "v"] as K[]) add(`${k}_ps`, "Ps", k, `${NAME[k]} from pressure and entropy, in any phase. For an ideal turbine, pump or compressor`, (P, s) => a.ps(P, s)[k]);
  for (const k of ["T", "s", "x", "v"] as K[]) add(`${k}_ph`, "Ph", k, `${NAME[k]} from pressure and enthalpy, in any phase. For a valve or a heater`, (P, h) => a.ph(P, h)[k]);
  add("Tsat", "P", "T", "temperature at which it boils", a.Tsat);
  add("Psat", "T", "P", "pressure at which it boils", a.Psat);
  for (const k of ["T", "P", "h", "s", "v"] as K[]) add(`dome_${k}`, "u", k, `${NAME[k]} along the edge of the dome: u from 0, cold liquid, over the critical point at 0.5 to 1, cold vapour`, (u) => a.dome(u, 0)[k]);
  return out;
}
export const FLUIDS: Record<string, FluidFn> = { ...functions("water", "water or steam", water), ...functions("r134a", "the refrigerant R134a", r134a) };
