---
name: stemblocks
description: Write, check, look at and edit StemBlocks documents, the JSON behind interactive 2D and 3D physics models. Use it to explain a physical phenomenon with a model that can be played, to change a block, or to answer a question about one with numbers from its own equations.
---

# StemBlocks

A block is one JSON document with a model and a scene. The library solves, draws, animates and checks it. Run the tools in the StemBlocks repository with `pnpm stem <command>`. In a project of your own, install `@stemblocks/core` and `@stemblocks/blocks`, write `npx stemblocks` for `pnpm stem`, and read `node_modules/@stemblocks/blocks/json` for `blocks/json`. Do not run `npx stemblocks` where the package is not installed: npm would look for another one of that name.

## Before you write

Answer these in one line each.

1. What does the student get wrong today? The title states what they will understand: "The deepest sag is not under the load", not "Beam deflection".
2. Which picture shows the law best? For a machine that moves, build the machine. For a plant or a circuit, a clean flat scheme comes first and the solid view second. For a relation between two quantities, a chart in `plots` belongs beside the scene. Never draw axes or a chart out of lines and labels: `axes` draws them in the scene.
3. Which quantity must be visible, and where does it sit on the object?
4. Which law would fail if the model were wrong? That becomes a check.

## Work in this order

1. `pnpm stem format` lists the sections and node types. Read this list before you plan the scene: a part that exists is better than one made of boxes and cylinders. `format <section>`, `format <node type>`, `format nodes`, `format formulas` and `format fluids` give the details. Do not guess a field.
2. Write `params`, `states`, `vars` and `checks` first. Run `pnpm stem check file.json` until the physics holds.
3. Add `nodes`. Look at them: `pnpm stem render file.json -o out.png --t 1.2`. It draws what a reader sees, and lists words that overlap or leave the picture. `--marks` puts numbers on the parts, so you can tell which node is which. `--times 0,0.5,2` draws several moments on one sheet. Look at every view in `view.modes`, and at the first, a middle and the last moment.
4. Add `story`, `plots`, `readouts` and `equations`. Render the whole story with `--beats`, or one beat with `--beat <id>`.
5. Run `check` again. Fix every error, and every warning that a reader would see. Two of them mean that the block does not do its work yet. `Play changes nothing you can see`: the scene stands still over the whole run with the opening settings, and only charts or numbers go on. Let a part of the scene follow `t` or a state. `This control changes nothing you can see`: scene, charts and texts are the same over the whole range, at every moment and in the beats that show the control. Use it, hide it or take it out.

A close example saves time. `blocks/json` has machines (`slider-crank`, `heat-exchanger`), motion over time (`coupled-carts`, `gyroscope`), events (`collision`), diagrams (`mohr-circle`), calculus (`double-integral`), circuits (`rc-circuit`) and plants (`rankine-cycle`, `refrigerator`).

## The model

- Calculate what the picture shows. A shape that is switched on when a limit is passed, such as `"P > limit ? 0.4*sin(pi*u) : 0"`, is a drawing and teaches a wrong idea. Make it a state or a solution of the balance, so that it grows for the right reason (see `blocks/json/euler-column-buckling.json`).
- `states` follow a differential equation: `init` and `rate`. `events` change them at a crossing of zero, for impacts and switches. Give an event a short `label` (or `about`) to place a mark on the time bar that readers can step to with touch or `[` and `]`.
- `time.slow` slows playback briefly around named events and `time.moments`, and shows a quiet note beside the speed. Off by default, so existing runs keep constant speed. Use `"slow": true`, a factor such as `0.2`, or `{ "factor": 0.15, "before": 0.04, "after": 0.18 }` for brief impacts, slips and snaps; set `"slow": false` on `time` or on a single event to switch it off. `time.moments` adds named marks at known times: `[{ "at": "tPeak", "label": "Peak" }]`.
- `equations` link scene parts, plot curves and symbols from their existing dependencies. Group composite terms with `\term{id}{...}` and declare them in `terms` (`expr`, `label`, `unit`, and `nodes` or `series` only where dependencies cannot derive them) to enable "Show numbers" with live values and direction bars. Give `sum` so `check` verifies the terms really add up across all settings. Story beats can highlight a term with `"look": "eq.term"`.
- `vars` are formulas. Order does not matter. `fns` are functions, for shapes and curves, by formula or by a table of points.
- `fields` are values along a line that change with time: `heat`, `wave` or `quantum`. A field `T` is read as `T(x)`. An electron that meets a wall: `"psi": { "kind": "quantum", "over": { "x": ["-far", "far"] }, "n": 800, "c": "hm", "v": "x > 0 && x < w ? V : 0", "start": ["g(x)*cos(k*x)", "g(x)*sin(k*x)"] }`.
- `lists` are numbers worked out once for each setting: `"draw": { "count": 500, "expr": "rand(i)" }`. Read one as `draw[i]`, and add them up with `sum(k, 0, 499, draw[k])`. They may read parameters and other lists, not time. Use them for random draws and long sums.
- `time.duration` may be a formula of parameters. With `"3*T"` the run always shows three periods.
- Give every quantity a `unit`. The checker walks through each formula with them.
- Angles are in radians. For a parameter in degrees write `a*pi/180`.
- A product needs its `*`. A name cannot be `t`, `pi`, `tau`, `none`, `px`, `py` or `pz`.
- `none` leaves a value out: a readout shows nothing, a curve has a gap.
- `sum(i, 0, n - 1, f(i))` and `integral(s, a, b, f(s))` work anywhere. `quantile(x, a, b, density(x), rand(i))` draws at random from a density.
- A list can hold a table of numbers, row by row. `svd_size(A, rows, k)`, `svd_left(A, rows, i, k)` and `svd_right(A, rows, j, k)` take it apart into patterns, the strongest first. Use them for the singular value decomposition, for images and for principal directions, and do not type finished vectors.
- `ln`, `log10`, `exp`, `sinh`, `asin` and the functions below take a plain number. Divide by a reference in the same unit first: `ln(r/r0)`, `exp(-t/tau_c)`, `ln(p/p0)`.
- Special functions: `expint(u)` is E1, the well function W(u) of Theis. `erf`, `erfc`, `gamma_fn`, `bessel_J0` and `bessel_J1` are there too. Do not write them as an integral.
- Helpers for spacing, timing and choices: `pick(k, a, b, ...)` picks by rounded clamped 0-based index (avoid long nested `? :` chains); `even(i, n, a, b)` spaces `n` points from `a` to `b` inclusive; `slot(i, n, a, b)` gives the centre of cell `i` of `n` in `[a, b]`; `unmix(a, b, x)` gives clamped linear progress 0 to 1 (linear partner to `smooth(a, b, x)`); `remap(x, a, b, c, d)` maps `[a, b]` to `[c, d]`; `bounce(x)` is a triangle wave 0 to 1 to 0 over period 2; `pulse(a, b, c, d, x)` rises smoothly over `[a, b]`, holds 1, and falls over `[c, d]`.
- Seeded chance and normal functions: `hash01(i, k)` gives a uniform number strictly between 0 and 1 (never 0 or 1), `rnorm(i, k)` draws from a standard normal distribution, `norm_cdf(z)` is the cumulative probability up to `z`, and `norm_inv(p)` is its inverse (`norm_inv(0.975)` is 1.959964).
- A parameter can count things: `"repeat": { "i": "n" }`.
- `hidden: true` keeps a constant out of the controls. A story can still set it, which is useful to switch a drawing on. A beat that names it in `show` brings its control out, if it has `min` and `max`: do this for a control that only matters in one beat, so that no slider in the open does nothing.

## The scene

- x is right, y is up, z points at the reader.
- Leave out `view.center` and `view.width`. The whole run is measured and framed.
- `"view": { "mini": "top" }` adds a small second picture from the `front`, the `top` or the `side`, with part names and an eye where the large one looks from. Use it in a 3D scene where two angles or depths are easily mixed up, and nowhere else. Look at each side first: `pnpm stem render file.json --view 3d --from top`.
- Put moving parts in a `group` with `at` and `rot`, and place the rest `in` it.
- `material` says what a part is made of. `tone` says what an arrow or a mark means: `force`, `velocity`, `moment`, `field`, `hot` and so on. Copper and `accent` mark what matters, nothing else. `tone` also accepts a state formula such as `"bad[i] ? accent : cold"` or `"pick(k, cold, warn, accent)"` (using built-in or document `tones`), so do not create fake two-colour `maps` just to switch between states.
- `color` with `map` and `range` shows a value on a part. Add `key` to say what the ends mean.
- `cut` opens a part so that the inside shows (see "Probes and cutaways"), `explode` says how far it moves when the reader takes the model apart, `drag` lets a hand change a parameter.
- `"drag": { "tip": true }` on an `arrow` lets the reader take it by its end, to turn and stretch it. The parameters behind `vec` and `len` are found and worked out backwards, one or two of them, each with `min` and `max`. More than two: name them, `"tip": ["F", "a"]`. Use it for the force or velocity that the block is about, where a slider would say less. If the arrow follows from a state, the run starts again from the new value.
- Build circuits from `wire`, `resistor`, `capacitor`, `inductor`, `source`, `switch`, `lamp` and `ground`. They are solid parts in 3D and IEC symbols in 2D. `flow` moves charge by the distance `moved`: give it the integral of the current, and it reverses by itself. End its path at the plates of a capacitor.
- Build plants from machines and pipes, see below.
- The same few nodes twice? Make a part of your own (see "Parts and styles of your own"). For equal copies in a row or a ring use `repeat`.
- A place (`at`, `from`, `to`, a point of a line) can be another node or its port: `"pump.out"`, `"beam.from"`. It then follows that node, and you calculate no coordinates.
- `"only": "2d"` or `"only": "3d"` keeps a node to one of the two looks, such as a board that a drawing does not need.
- The 2D view is a drawing, not the solid seen from the front. Every element has a look for it: the usual symbol where there is one, else an even colour and an edge. A `spring` is a zigzag and a `damper` a pot with a plate. Lengths and places stay those of the model. More than 20 copies of a box or an extrude count as tiles and get no edge. `"outline": false` leaves the edge out where several shapes of one colour make one thing.
- An outline carried along a path is a `sweep`: beams that bend, ducts, rails.
- A label that names a part belongs beside it, with a thin `line` to it. Words that cover each other are reported.
- Say in `about` what a part is and what it does here. Readers see it when they click the part, and assistants read it.

## The picture

A block can pass every check and still teach nothing. Judge the picture as strictly as the numbers.

- Hide the text in your mind. Can a beginner still name the parts, see which way things go, and find what this beat is about? If not, change the picture and not the text.
- Keep one layout for the whole story. Each beat has one highlighted process and one main quantity.
- Names and values stand at the thing they belong to. Everything second goes to `readouts` or the text. More than about eight labels at once is too many.
- The legend under the picture gives arrows and machines a name and a value by itself. Give an arrow a `label` or an `about` that starts with its short name. `"legend": "none"` on a node leaves out an axis or a helper, `"legend": { "value": "omega", "label": "Spin" }` adds a row for any other part. In a beat only the rows of what is in the picture at some moment of it stand there, and of what its controls bring.
- Arrows that `repeat` share one row: their common value, or `≤` and the largest one.
- The name of an arrow stands past the tip and steps aside from lines and words. `"labelAt": "middle"` or `"tail"` and `"side": "left"` put it where you want it.
- `ui` places controls, legend, trials, values and plots. `"ui": { "legend": "over" }` floats the legend where the scene is empty over the whole run, or puts it below a scene that is full. `"at": "top-right"` fixes the corner. `"ui": { "trials": "none" }` hides the folded Trials panel. Every block has buttons for the full screen and for a small floating picture; `"ui": { "scene": { "full": false, "float": false } }` leaves them out. Leave `ui` out unless the user asks.
- `log` optionally chooses the columns of the folded **Trials** table (up to 12 reader-saved rows, with numbered dots on parameter-axis plots and pale curves on time plots): `"log": ["d", "lossB", "lossJ"]` or `{ "expr": "...", "label": "...", "unit": "..." }`. Leave `log` out to log differing parameters and readouts automatically (constant parameters move to a "Same in all" line above the table).
- Readers can have values shown in other units (km/h for m/s, bar for kPa, °F for °C) and see what a unit is made of. It works without JSON. `"units": { "kPa": ["bar"], "deg": [] }` gives a list of your own or none, and `"ui": { "units": "none" }` leaves the panel out. Write temperatures in `degC` and differences between two temperatures in `K`, and take numbers in texts from the model (`{v}`), or they cannot follow.
- `view.scale` (`{ "unit": "m", "per": 1, "plane": "xy", "at": 0 }`) offers a stowed **ruler** and **protractor** in the scene. Set it only when both axes of the plane are true to scale; without it, measuring tools are not offered.
- A colour keeps its meaning for the whole block: hot, cold, force. `accent` marks the one thing to follow.
- Show the same moment in the scene and in the chart, so that the eye can go from one to the other.
- Render the story for a phone as well: `--beats --phone`. Many students read there.

### Places you do not type

Type coordinates where they mean something: a distance, an angle, a path. For the rest let the scene place things.

```json
"nodes": {
  "cups": { "type": "group", "layout": "row", "wrap": true },
  "a": { "type": "cylinder", "in": "cups", "r": "r", "h": 1, "material": "steel", "label": "Steel" },
  "b": { "type": "cylinder", "in": "cups", "r": 0.4, "h": 1.4, "material": "copper", "label": "Copper" },
  "sum": { "type": "sphere", "r": 0.2, "tone": "accent", "at": { "right": "cups" } },
  "name": { "type": "label", "text": "Two cups", "at": { "above": "cups" } }
}
```

- `"layout": "row"`, `"column"` or `"grid"` on a `group` places everything in it that has no `at`, in the order of the document. Real sizes count, words included. `gap` is in units of the scene, `align` lines up the shapes, and `columns` is for a grid. Groups can be in groups.
- `"wrap": true` breaks a line where that gives a larger picture. Use it for two things side by side that both carry names, because on a phone names take a lot of room. The row above can be a column on a phone, and the picture gets a square there. `"view": { "phone": 0.8 }` sets another shape for phones.
- `"at": { "right": "pump" }` puts a node beside another one, also `left`, `above` and `below`, with `gap`, `align` and `shift`. Two of them take x from one node and y from the other.
- Nothing moves while the block plays. A row keeps room for all settings, so it never moves. A node beside another one follows when a setting makes that one grow. `room` changes this: `"all"` for every setting, `"run"` for the settings of now.
- Parts that are joined by lines and have no `at` find a place by themselves: machines with pipes, gates and blocks with signals, resistors and sources with wires. See the sections of these parts.
- A typed `at` always wins, and that node takes no part in the row.

### Charts

```json
{
  "x": { "title": "Position", "y": ["x"], "points": { "top": { "x": "T/4", "y": "A", "label": "Highest" } } },
  "v": { "title": "Speed", "under": "x", "y": ["v"] },
  "bode": { "title": "Gain", "over": { "w": [1, 100000] }, "log": "both", "y": [{ "expr": "gain(w)", "label": "Gain" }] },
  "tones": { "title": "Harmonics", "over": { "k": [1, 15, 14] }, "y": [{ "expr": "1/k", "as": "stems", "label": "Size" }] }
}
```

- These stand in `plots`. A curve runs over time, or over a parameter or a name of its own in `over`. A third number there is how many steps it takes.
- `"log": "x"`, `"y"` or `"both"` gives an axis in powers of ten. Nothing at or below zero can stand on it.
- `"as": "stems"`, `"bars"` or `"dots"` is for values that stand alone: samples, spectra, shares. Put a plain curve beside them to show the law.
- `under` puts a chart below another one with the same x axis, so that a reader can compare one moment: position and speed, shear and moment.
- Names of `points` keep off the curves by themselves. Leave out `side`. A name can hold values: `"label": "Best {Z:2}"`.
- While a question lies ahead, a chart over time shows only what has been played. `"future": true` shows the whole run anyway. Outside the story the whole run is there from the start: set `"future": false` where it would answer the first question.

More than one line:

```json
{
  "tail": { "title": "False alarms", "over": { "x": [-4, 7] }, "now": "zc", "y": [{ "expr": "pdf(x)", "label": "No effect" }, { "expr": "pdf(x)", "to": 0, "between": ["zc", 7], "label": "False alarm" }] },
  "fit": { "title": "Fit", "over": { "k": [0, 11] }, "y": [{ "expr": "a + b*k", "err": "s", "label": "Fit" }, { "expr": "data[k]", "to": "a + b*k", "as": "dots", "tone": "force", "label": "Measured" }] },
  "groups": { "title": "Scores", "over": { "k": [0, 1] }, "names": ["Old", "New"], "y": [{ "expr": "score[i + 20*k]", "as": "boxes", "sample": { "i": 20 } }] },
  "two": { "title": "Heating", "y": [{ "expr": "T", "unit": "degC" }, { "expr": "P", "unit": "Pa", "axis": "right" }], "right": { "label": "Pressure" } },
  "beam": { "title": "Directivity", "over": { "a": [0, "2*pi"] }, "polar": { "zero": "top" }, "range": [-40, 0], "y": ["dB(a)"] }
}
```

- `to` is the other end of a value. On a line it shades the region between both, without an outline: a tail, the room between two curves, or what several limits allow with `"expr": "min(6 - x, 9 - 2*x)", "to": 0`. Draw the curves themselves beside it. On dots it draws the residual, and bars or stems begin there.
- `between` keeps a curve or a region to a part of the running variable, and ends exactly there.
- `err` is half an error bar, or `[down, up]`. On a line it is a band around it, for a confidence interval. `errX` is the same along x, for dots.
- A box plot takes the values that `sample` runs through. The quartiles, the whiskers and the values far out come by themselves. `names` writes words under whole numbers.
- `"axis": "right"` is for a quantity with another unit. Two curves of one unit belong on one axis, or a reader compares what cannot be compared.
- `polar` makes the chart round. The running variable or `x` is an angle in radians. For a Nyquist curve let the frequency run with `"log": "x"`, give the phase as `x` and the size as `expr`.

### Parts and styles of your own

When the same few nodes come back a second time, define them once in `parts` and use the name as a `type`.

```json
{
  "parts": {
    "cell": {
      "about": "One cell of the battery.",
      "inputs": { "V": { "value": 3.7, "unit": "V", "label": "Voltage" }, "paint": { "kind": "tone", "value": "cold" }, "h": 1 },
      "vars": { "fill": "h*V/4.2" },
      "nodes": {
        "case": { "type": "cylinder", "r": 0.3, "h": "h", "material": "glass" },
        "charge": { "type": "cylinder", "at": [0, "(fill - h)/2", 0], "r": 0.26, "h": "fill", "tone": "paint" }
      },
      "ports": { "plus": [0, "h/2", 0], "minus": [0, "-h/2", 0], "label": [0, "h/2 + 0.3", 0] },
      "legend": { "value": "V", "tone": "paint" }
    }
  },
  "tones": { "charge": { "light": "#7a2fd0", "dark": "#c79bff" } },
  "styles": { "all": { "labelSize": 1.1 }, "arrow": { "tip": "bar" }, "dim": { "opacity": 0.5 } },
  "nodes": {
    "c1": { "type": "cell", "V": "V1", "label": "A" },
    "c2": { "type": "cell", "at": [1.5, 0, 0], "paint": "charge", "style": "dim" },
    "lead": { "type": "line", "points": ["c1.plus", "c2.minus"] }
  }
}
```

- An input is a number, or has a `kind`: `place`, `text`, `tone`, `material` or `word`. Give each a `value`, and a use says only what differs. An input without a value must be given each time. Formulas inside also read the parameters and `vars` of the document.
- Places inside are seen from the origin of the part, so `at`, `rot`, `in`, `drag`, `explode` and `cut` work on the whole part, as on a group. Nodes outside join it at its `ports`, or at `"c1/case"`.
- Names inside never meet names outside. A part can hold other own parts, but not itself.
- A `label` of the part stands at its port `label`. With `legend` each one gets a row, named by its label.
- `styles`: `all` is for every node, the name of a type for all of that type, any other name for nodes with `"style": "name"` or a list of names. A group passes its style on. What the node says itself wins.
- A style can set `tone`, `material`, `finish`, `map`, `opacity`, `width`, `dash`, `labelSize`, `tip`, `tipSize` and `hatch`. A style named after a type can set the other optional fields of that type too.
- `finish` is `matt`, `satin`, `gloss`, `metal` or `glow`. `tip` of an arrow is `cone`, `none`, `both`, `dot` or `bar`. `dash` is true, or a number for longer dashes.
- `tones` are colours of your own, with one for light and one for dark pages. `check` warns when one is hard to see. Keep the tones of the format for what they mean.
- `maps` are colour maps of your own: `"ice": ["#ffffff", "#7fb4d8", "#123a63"]`, or with places from 0 to 1. For glowing bodies there is `"map": "incandescent"` with `"range": [800, 3000]` in kelvin.
- `pnpm stem format cell file.json` explains a part of a file like one of the format.
- `blocks/json/planetary-gear-ratios.json` is a whole example.

### Everyday parts

One node for a whole thing: a container that fills, a stream that falls, a wheel, a piston with its crank, specks in a flow, bars beside what they measure. Reach for these before you build something from boxes, lines and `repeat`.

```json
{
  "tank": { "type": "bucket", "at": [-2, 1, 0], "size": [1.6, 2.4], "level": "V/Vmax", "spout": "right", "spoutAt": 0.2, "tone": "cold" },
  "cup": { "type": "bucket", "at": [1.4, -1, 0], "size": [1.8, 1], "level": "out/Vcup", "tone": "cold" },
  "leak": { "type": "jet", "from": "tank.spout", "to": "cup.surface", "vx": "v", "g": 5, "r": "0.08*sqrt(q/q0)", "tone": "cold" },
  "engine": { "type": "piston", "at": [5, 1, 0], "size": [1.3, 1.9], "dir": "down", "crank": { "r": 0.5, "rod": 2.1, "angle": "A", "clearance": 0.25 }, "tone": "hot" },
  "flywheel": { "type": "wheel", "at": "engine.crank", "r": 0.72, "angle": "pi/2 - A" },
  "energy": { "type": "bars", "at": [-2, 3, 0], "size": [2.6, 1.4], "values": ["Ek", "Ep"], "max": "E0", "labels": ["Motion", "Height"], "tone": "pick(i, velocity, force)" }
}
```

- `bucket`: open at the top, `rect` or `round`. `at` is its middle. `level` goes from 0 to 1, or stack `layers` (`{ "count": 12, "height": "m[i]/Vmax", "color": "i" }` with the `map` and `range` of the node). `wave` lifts the surface at `px` (0 to 1 across). `mark` is a dashed line with `markLabel`, and `spout` is `left` or `right` at `spoutAt`. Ports: `top`, `bottom`, `left`, `right`, `surface`, `mark`, `spout`. `glassware` has the shapes of a laboratory, and `tank` stands in a plant.
- `jet`: leaves `from`, falls with `g` and lands at `to` or at the height `floor`. With `vx` the speed decides where it lands, and only the height of `to` counts. Without `vx` it hits `to`. It gets thinner as it gets faster, because the same flow goes through it everywhere. Let `r` follow the square root of the flow, and 0 closes the tap. A tap that points down has a negative `vy`. Join it to `cup.surface`, so that it ends on the water while that rises. Ports: `from`, `land`, `mid`.
- `wheel`: `spokes`, `blades`, `gear`, `disc` or `tyre` with radius `r`, `count`, `thick`, `axis` and `angle`, counter-clockwise. A wheel that rolls to the right without slipping has the angle `-x/r`. `mark: true` paints one spoke or spot, so that the turn can be read. Ports: `center`, `top`, `bottom`, `left`, `right`, and `rim` and `mark`, which turn with it.
- `piston`: a cylinder with a head, a piston and its gas. `volume` from 0 to 1 moves a plain piston, or `crank` moves it with an `angle`, 0 where the gas is smallest. `dir` is the way it opens. `valves` are two openings from 0 to 1. A wheel on the port `crank` turns with the shaft with the angle `A - pi/2` for `dir` up and `pi/2 - A` for down. Colour the gas with `color`, `map` and `range`. Ports: `head`, `open`, `face`, `gas`, `rod`, `crank`, `pin`, `left`, `right`, `inlet`, `exhaust`.
- `particles`: up to 1,200 dots in one node. `kind` is `stream` (from `from` to `to`, as wide as `width`), `rise` (bubbles or smoke, with `spread`, `grow` and `fade`), `gas` (atoms that bounce inside `size`) or `radial` (a burst out to `width`). `speed`, `r`, `color` and `tone` may read `i`, `u` (0 to 1 on the way), `px` (0 to 1 along) and `py` (-0.5 to 0.5 across), so `"speed": "v*(1 - (2*py)^2)"` is the flow in a pipe. When the speed changes in time, give `moved`, the distance so far, or they jump.
- `bars`: `values` is a list with a formula for each bar, or one formula with `i` and `count`. `max` is the value as high as `size` says. Keep it fixed while things move. Negative values go below the line. `ghost` shows earlier values as pale bars with a line. `labels` name them, `reads` write values at their ends, and `"dir": "right"` leaves room for long names. `at` is the middle of the base line, and the ports `bar1`, `bar2` and so on are their ends. A quantity over time belongs in `plots`.
- `bulb`: a lamp that stands alone. `power` is a share of the full one, such as `"P/P0"`: 0 is off, 1 is full, up to 2 is whiter. Glass, halo and rays follow it, so do not add a sphere for the glow. `socket` is `down`, `up` or `none`, and `tone` colours the light. Ports: `center`, `base`, `top`, `bottom`, `left`, `right`. In a circuit with two ends use `lamp`.
- `person`: `at` is on the ground between the feet, `height` is 1.75 by default. `pose` is `stand`, `push`, `pull` or `sit`, and `dir` the way it looks. To push a crate, put the person 0.43 of the height behind it. Ports: `feet`, `top`, `eyes`, `hands`, `hip`. Use it in a scene to scale where the reader has no feeling for the size, once, and not as decoration. When colour carries a value, a thicker shape shows it better.
- `vehicle`: `car`, `truck`, `bicycle` or `cart` in metres, or any `length`. `at` is on the ground in the middle between the axles. `moved` turns the wheels as far as it goes forward, also with `"dir": "left"`. Ports: `ground`, `front`, `back`, `top`, `axle1` (rear), `axle2` (front). A load on an axle goes to `truck.axle1`.
- Whole examples: `blocks/json/otto-cycle.json` (piston and wheel), `lti-convolution-overlap.json` (bucket, jet and bars), `pid-terms-windup-tradeoff.json` (bars and jets) and `laminar-pipe-velocity-shear-profile.json` (particles).

### Plants and cycles

Steam engines, refrigerators, heat pumps, gas turbines and cooling circuits are loops of machines.

```json
{
  "plant": { "type": "group", "layout": "loop", "size": [8.4, 5.2] },
  "pump": { "type": "pump", "in": "plant", "label": "Pump", "energy": "wp" },
  "boiler": { "type": "boiler", "in": "plant", "label": "Boiler", "energy": "qin" },
  "feed": { "type": "pipe", "in": "plant", "from": "pump.out", "to": "boiler.in", "label": "2" },
  "drop": { "type": "tracer", "loop": "plant", "s": "t" }
}
```

- List the machines in the order in which the fluid meets them. The loop starts at the left and goes clockwise. Leave out `at` and `dir`.
- One pipe between each two machines, port to port. `dry` is the share of vapour in it, as a formula. Its `label` is the number of the state.
- `energy` draws the work or heat of a machine. All arrows share a scale, so give them the same unit.
- The `tracer` passes machine number k, counted from 0, while `s` goes from k to k + 1. With `"time": { "duration": 4, "rate": 0.4, "unit": "1" }` and `"s": "t"`, each beat plays one machine: `"at": 2, "until": 3`.
- The chart uses `"now": "passed(t)"`. Its marker rests while the drop is in a pipe, where nothing changes.
- Take properties from functions: `water_h(P, T)`, `water_h_ps(P, s)`, `r134a_h_px(P, x)`. `pnpm stem format fluids` lists them. Do not type values from a table, except in a check that compares with one.
- For the chart write functions of the place in the cycle, such as `P(u)` and `S(u)`, and give the curve its own `x`: `{ "expr": "water_T_ps(P(u), S(u))", "x": "S(u)", "inside": true }`. The dome is `{ "expr": "water_dome_T(u/4)", "x": "water_dome_s(u/4)", "mark": false }`. `points` names the states.
- `blocks/json/rankine-cycle.json` is a whole example.

### Structures and statics

Name joints once. A support takes a joint as its `at`. Set `kind` to `pin`, `roller` or `fixed`. Give `rx`, `ry`, `weight`, `normal` and `friction` as real forces. Arrows in a group share a scale. Loads per length share a separate scale. For a member use `color` and `range` for signed force. In `bend` and `w`, `px` runs from zero to one along the chord. Positive bend goes up and positive load points down. Use model units. Change a caption with `ryLabel`, `wLabel` or `frictionLabel`.

```json
{
  "a": { "type": "joint" },
  "b": { "type": "joint", "at": [4,0,0] },
  "beam": { "type": "member", "from": "a", "to": "b", "s": 0.25 },
  "seat": { "type": "support", "at": "a", "kind": "pin" },
  "rain": { "type": "load", "from": "beam.station", "to": "beam.to", "w": "px" }
}
```

A `diagram` names its `member` and gives a signed `value` formula in `px`. Diagrams stack below the beam. Set `row` to zero for an overlay. Give the diagram and member the same `s` for a moving section.

A cable can sag or wrap over a pulley with `wheel.left` or `wheel.right`. For a `slopeBlock`, give the ramp ends from left to right. The block sits at fraction `s`. Its name gives its centre. Write the force laws in the model. The part only draws the arrows.

### Graphs and memory

```json
{
  "net": { "type": "group", "layout": "tree" },
  "A": { "type": "vertex", "in": "net", "current": "t<1" },
  "B": { "type": "vertex", "in": "net", "visited": "t>=1" },
  "branch": { "type": "edge", "from": "A", "to": "B", "directed": true, "weight": 0.6 },
  "dot": { "type": "token", "edge": "branch", "s": "t" }
}
```

- Leave out vertex positions. Tree grows down from parents to children. Layered grows right. Circle follows document order and suits state diagrams. Use a short name. A custom label replaces the name and distance or the weight.
- Weights can be probabilities. Write the probabilities, distances and visit rules in the model. An edge back to its start makes a loop. Use `bend` for crowded routes. Put a token in the same group as its edge. Progress runs from zero to one.
- An `array` holds `values`. Give `head` the top index of a stack or add `tail` for a queue. Indices start at zero. Use `none` for empty cells. With `"swap": [0, 2, "t"]`, keep the original values and run time to one. The address `row.cell0` stays put.

#### Run an algorithm

Give a group `"run": "dijkstra", "start": "A", "step": "t"`. Use named edges, with nonnegative weights. A missing weight costs one. The start defaults to the first vertex. Each step inspects an edge and its fractional part moves a token. Green marks the current tree. The number under a name is a distance. An infinity sign means no route is known yet. Leave out custom vertex labels to see distances.

- For a group named `net`, use `net_steps()`, `net_comparisons(t)` (edges examined) and `net_distance(2,t)` in variables, plots and checks. Vertices count from zero in document order. Use `net_distance(2,net_steps())` for the final distance. An unreachable distance is infinite. Use a condition before putting it in a readout.
- Other runs are `bfs` and `dfs` (depth in the traversal tree), `prim` (cost of the cheapest connection) and `kruskal` (tree edges only). Use undirected edges for the last two. Keep all weights and input values in model scope. A run can have up to 128 vertices and 512 edges.
- Give an array `"run": "insertion", "step": "t"` or use `bubble`, `selection`, `quick` or `merge`. Copper compares, blue swaps, green marks sorted cells. Merge moves a winner into place by adjacent swaps. A comparison and a swap each take a step. For an array named `row`, use `row_steps()`, `row_comparisons(t)` and `row_value(0,t)`. Hyphens in names become underscores. Use `count` for a prefix of up to 64 values. Give a length slider an integer step and omit its unit so the plot samples whole lengths.
- Use `binary` on an ascending row with a `target`. The result `row_found(t)` is the index, or minus one until found. See `dijkstra` and `sorting-work` for whole lessons.
- For a table use `{"type":"grid","rows":["A","B"],"columns":["X","Y"],"value":"i+j","range":[0,2],"current":[1,1],"depends":[[0,1],[1,0]]}`. Row i and column j start at zero. Empty names hide headings. For images set `numbers` to false.

### Queues and schedules

For service desks, machines, processors and routers. The run goes from event to event by itself: no `states` and no `events`.

```json
{
  "time": { "duration": 480, "rate": 20, "unit": "min" },
  "nodes": {
    "desk": { "type": "queue", "arrive": 0.9, "work": 1, "servers": 1, "label": "{desk_waiting(t):1} waiting" },
    "cpu": { "type": "queue", "arrive": [0, 1, 2], "work": [8, 4, 9], "slice": 3, "look": "boxes", "names": ["A", "B", "C"] },
    "plan": { "type": "schedule", "of": "cpu", "at": { "below": "cpu" } }
  },
  "plots": { "line": { "title": "Waiting", "y": ["desk_waiting(t)"] } }
}
```

- `arrive` and `work` are both rates, in one per unit of `t`, or both lists: when each one comes, and how long each one needs. The use is `arrive/(servers*work)`.
- Read a queue named `desk` with `desk_waiting(t)`, `desk_busy(t)`, `desk_inside(t)`, `desk_served(t)` and `desk_lost(t)`. Means over time are `desk_mean_waiting(t)`, `desk_mean_inside(t)` and `desk_use(t)`. Means over those who have left are `desk_mean_wait(t)` and `desk_mean_stay(t)`. One customer, from 0: `desk_wait(3)`, `desk_arrive(3)`, `desk_start(3)`, `desk_leave(3)`. Write counts with `:1`, as in `{desk_waiting(t):1}`.
- The same `seed` gives the same customers, also at another rate, so two settings are compared fairly. One run is one day and not the mean: a law such as `rho/(work*(1 - rho))` is a curve beside it, and a check of it needs a long run and a wide `tol`. Little's law `inside = arrivals * stay` holds for every run that ends empty.
- `spread` 0 is clockwork, 1 is fully random. `"lines": "each"` gives every server its own line. `room` turns people away, `order` picks who is next, `slice` shares a server in turns, and `mark` follows one customer.
- `rows` and `columns` set how many people the line shows. The rest is written as +7. At most 4000 come in a run.
- A `schedule` also takes its own `tasks`: `[{ "name": "Dig", "start": 0, "end": 5 }]`. It fills with time. `"future": true` shows the rest, paler.

### Chance and statistics

`springFit`, `crowd` and `pile` draw collections, piles and spring-held fits. They also serve outside statistics: a crowd of molecules, a pile of parts or grains, or a rod held by springs to pins.

```json
{
  "rig": { "type": "springFit", "x": [0, 1, 2, 3, "xOut"], "y": [1, 2, 3, 4, "yOut"], "mark": 4, "ghost": true, "settle": "t" },
  "pop": { "type": "crowd", "count": 120, "look": "people", "rooms": [{ "id": "a", "at": [-2, 0], "size": [2.2, 1.8], "label": "Ward A" }, { "id": "b", "at": [2, 0], "size": [2.2, 1.8], "label": "Ward B" }], "where": "room[i]", "kind": "ok[i]", "sort": "smooth(6, 7.5, t)" },
  "bins": { "type": "pile", "values": "xbar[i]", "count": 200, "shown": "floor(200*t/10)", "range": [0, 6], "step": 0.25, "cut": "gate", "density": "pdf(px)" }
}
```

- `springFit`: `mode: "rod"` (default) fits a rigid rod on guide posts pulled by vertical Hooke springs (`loss: "l2"`, exact least squares) or constant-tension weighted cords (`loss: "l1"`, median regression). `mode: "trolley"` puts a sliding collar on a horizontal rail (`clamp` bolts it at a fixed centre; `anchor` draws the copper difference spring from a reference post to the free trolley). Readouts: `<id>_intercept()`, `<id>_slope()`, `<id>_sse()`, `<id>_energy()`, `<id>_r2()`, `<id>_center()`, `<id>_ghostSlope()`, `<id>_ghostIntercept()`, `<id>_leverage(i)` and `<id>_resid(i)`. Ports: `centroid`, `left`, `right`, `trolley`.
- `crowd`: packs up to 2,000 items (`look`: `dots`, `people`, `boxes`, `parts`) into named `rooms` (`shape`: `box` or `circle`). Give `where` (room index using `i`), optional `from` and `progress` for smooth movement between rooms, `trace: true` to leave pale copies in starting rooms after a walk, `cols` for fixed grid columns across rooms, `kind` for class colour and outline shape, `sort` (0 to 1) to separate classes into columns, `counts: true` to show live present headcounts, and `hide` on a room to cover it. Readouts: `<id>_total()`, `<id>_in(room)`, `<id>_kind_in(room, kind)` and `<id>_share(room, kind)`. Each room `id` is a port.
- `pile`: drops up to 2,000 `balls` or `blocks` into non-overlapping columns along a floor. Tie `shown` to `t` or pass `born` times for falling motion. `cut` draws a gate and recolours items strictly above it; `mark` draws a reference line; `fulcrum: true` draws a small fulcrum triangle under the floor at the sample mean; `clip: true` keeps out-of-range values off the floor instead of stacking them at the edge; `cap` fixes peak bin scaling so two piles share ball size and height; `density` overlays a theoretical curve in `px` scaled to match the pile area. Readouts: `<id>_count()`, `<id>_mean()`, `<id>_sd()`, `<id>_above()`, `<id>_below()`, `<id>_over()`, `<id>_under()` and `<id>_value(i)`. Ports: `left`, `right`, `mean`, `cut`, `mark`, `top`.

### Many runs at once

Where one path would look like the law, run the model many times: other days of a queue, other patients, a start that is a little off.

```json
"ensemble": { "runs": 12, "vary": { "angle": "angle + 0.02*randn(k)" }, "nodes": ["path", "ball"], "label": "12 throws" }
```

- It stands in the document, or in one beat, as `pin` does. `k` is the number of the run, from 0. A formula in `vary` reads the parameters of now, and has to stay inside their `min` and `max`.
- Charts over time show the runs by themselves. `nodes` adds a trail and the thing that leaves it to the scene. Only trails, lines, arrows, balls, rods and boxes work.
- Say what the pale lines are and what to see in them. Compare the run of now with them first: it may be an unusual one. Numbers about the runs come from a formula, such as `sum(k, 0, 11, ...)`.
- Two settings side by side are a `pin`, not an ensemble. Not for grains.
- `blocks/json/pharmacokinetics-two-compartment-dosing.json` is a whole example.

### Compartments, body and reactors

Drug kinetics, cell membranes, circulation and stirred chemical reactors are built from `compartment`, `exchange`, `membrane`, `vessel`, `heart` and `reactor`, combined with `pipe`, `tank` and `layout: "loop"` from plants where they fit.

```json
{
  "blood": { "type": "compartment", "at": [-2.3, 0, 0], "size": [2.2, 1.8], "level": "A1/D", "count": "round(30*A1/D)", "tone": "cold", "label": "Blood" },
  "tissue": { "type": "compartment", "at": [2.3, 0, 0], "size": [2.2, 1.8], "level": "A2/D", "count": "round(30*A2/D)", "tone": "reaction", "label": "Tissue" },
  "into": { "type": "exchange", "from": "blood.right", "to": "tissue.left", "rate": "k12*A1", "max": "r0", "tone": "accent", "label": "To tissue {k12*A1:2}" },
  "back": { "type": "exchange", "from": "tissue.left", "to": "blood.right", "rate": "k21*A2", "max": "r0", "tone": "reaction", "label": "Return {k21*A2:2}" }
}
```

- Give `exchange` a fixed `max` whenever rates decay or grow over time. Without `max`, arrows rescale to the largest rate at the current moment, which hides an overall drop.
- Two opposite `exchange` arrows between the same pair of nodes shift into separate lanes on their own. Do not type `shift` unless you have three or more parallel pathways.
- On `compartment`, `level` shows a fill height (0 to 1) and `count` shows countable particles (0 to 200). Use both or either one. Ports are `left`, `right`, `top`, `bottom`, `in`, `out`, `side`.
- On `membrane`, channels have `open` (0 to 1) and `flux` (positive moves toward the upper/left side of `from` to `to`); pumps have `rate`, `outTone` and optional `inTone`. If a flux changes over time, pass a `live` state to `moved` so particles never jump backwards.
- On `heart`, valves (`tricuspid`, `pulmonary`, `mitral`, `aortic`) and chamber fills (`ra`, `rv`, `la`, `lv`) are driven by your own formulas. Connect `vessel` to ports `vc`, `pa`, `pv` and `ao`.
- `reactor` works inside a `group` with `"layout": "loop"` alongside `pump`, `condenser`, `tank`, `pipe` and `tracer`.
- `blocks/json/pharmacokinetics-two-compartment-dosing.json` is a whole example.

### Process units

A flow sheet of chemical engineering: units with ports, and pipes between the ports. In 2D they are the usual symbols, in 3D real objects that stand open in front.

```json
{
  "feed": { "type": "pipe", "from": [-3.4, 0, 0], "to": "tank.in", "look": "line", "label": "Feed" },
  "tank": { "type": "reactor", "at": [-1.6, 0, 0], "level": 0.7, "jacket": 0.5, "mix": { "A": "cA/c0", "B": "cB/c0" } },
  "mid": { "type": "pipe", "from": "tank.out", "to": "bed.in", "look": "line" },
  "bed": { "type": "tubeReactor", "at": [1.9, 0, 0], "size": 1.8, "packed": true, "mix": { "A": "cA/c0*exp(-k*tr*px)" } }
}
```

| Type | Ports |
| --- | --- |
| `reactor` (stirred tank), `tubeReactor` (plug flow, `packed` for a bed) | `in`, `out` |
| `distillation`: `trays`, `feed` (number of the tray), `level` | `feed`, `top`, `bottom` |
| `absorber` | `gasIn`, `gasOut`, `liquidIn`, `liquidOut` |
| `flash`: `level`, `mix`, `vapour` | `feed`, `vapour`, `liquid` |
| `mixer`, `divider`: `share` | `a`, `b`, `out` and `in`, `a`, `b` |
| `membraneUnit`: `mix`, `permeate` | `feed`, `retentate`, `permeate` |
| `crystalliser`: `crystals`, `grain` | `feed`, `liquid`, `vapour`, `crystals` |
| `filter`: `cake`, `level` | `feed`, `filtrate`, `cake` |

- `mix` holds a share from 0 to 1 for each species and draws them as dots. What is missing to 1 is the solvent. A species has one colour in the whole document. `"mixTones": { "A": "hot" }` on one node changes it everywhere.
- In `tubeReactor`, `distillation`, `absorber` and `membraneUnit`, `mix` and `color` may use `px`, the place from 0 to 1: along the flow, or from the foot to the top.
- To let a reader compare amounts, give vessels of the same volume the same `dots`.
- `shares` is the key to the dots: `{ "type": "shares", "at": { "above": "tank" }, "mix": { "A": "x", "B": "1 - x" }, "values": true }`.
- `valve` takes `kind` (`gate`, `globe`, `ball`, `check`, `control`, `relief`) and `open`. `tank` takes `kind` (`closed`, `storage`, `open`, `sphere`). A `pipe` with `"look": "line"` is a thin stream line with an arrow head.
- Units run by themselves. `run` sets how far the flow has come, so `"run": 0` stops it. `"dir": "left"` turns a unit round.
- `splitter` is a beam splitter of optics. For streams take `divider`.
- `blocks/json/cstr-vs-pfr-decay.json` is a whole example.

### Laboratory

```json
{
  "flask": { "type": "glassware", "kind": "conical", "size": 1.3, "volume": "25 + V", "capacity": 100, "at": [0, -1.6, 0] },
  "burette": { "type": "burette", "at": [0, 1.2, 0], "used": "V", "capacity": 50, "open": "dV", "to": "flask.surface" }
}
```

- `glassware` has the kinds `beaker`, `conical`, `round`, `volumetric`, `cylinder`, `tube` and `dish`. Give `volume` and `capacity` in the same unit. The level follows from the shape. Do not work out a level yourself.
- Leave out `size`, and all vessels share one scale: the same volume then looks equally large in each. With `size` they do not.
- `burette`, `pipette` and `gasSyringe` have scales too. On a burette `used` counts from the top. `to` says where the drops land.
- `burner` (`flame`, `air`), `balance` (`digital` with `value`, `beam` with `tilt` in radians) and `liebig` (a condenser between `from` and `to`) complete the bench. The foot of a burette with `stand` is 0.36 of its size below the tip.
- `electrocell` is a whole galvanic or electrolytic cell. `moved` drives the electrons and the ions: give it the integral of the current, such as a state with `"rate": "I"`, and all of them stop with the current. `bridge` is 0 when the salt bridge is out, `pile` counts the charges left behind, `wear` thins one plate and thickens the other. The anode is on the left.
- `blocks/json/galvanic-cell.json` is a whole example.

### Living cells

`livingCell`, `ions`, `neuron` and `blood` are drawn ready to use. Channels, pumps, a simple vessel and the heart are in the section above.

```json
{
  "leaf": { "type": "livingCell", "kind": "plant", "volume": "V", "names": true },
  "wall": { "type": "membrane", "from": [-2.4, 0, 0], "to": [2.4, 0, 0] },
  "salts": { "type": "ions", "from": "wall.from", "to": "wall.to", "unit": "mM", "per": 5, "kinds": [{ "name": "K+", "up": 4, "down": 140 }, { "name": "Na+", "up": 145, "down": 12 }] },
  "nerve": { "type": "neuron", "from": [-3, 0, 0], "to": [3, 0, 0], "fire": [0.5, 3], "push": "q", "myelin": 5, "ions": true },
  "artery": { "type": "blood", "from": [-3, 0, 0], "to": [3, 0, 0], "r": "0.6 - 0.3*exp(-((px - 0.5)/0.1)^2)" }
}
```

- `livingCell` is `animal`, `plant` or `bacterium`. `names: true` names each organelle beside it, and a map names only the ones you list, in your words. Leave about the width of the cell free on both sides for them. `organelles` keeps only some, `parts` adds more, and `mark` makes the rest pale.
- `volume` is relative to a cell at rest. Below 1 an animal cell shrivels and a plant cell comes off its wall. Above 1 an animal cell swells, and a plant cell is held by its wall.
- `ions`: `up` is the upper or left side. All kinds share one scale. Give `per`, the amount for one dot, when a value changes.
- `neuron`: `fire` is a list of times or a rate, and `push` is the strength in mV above rest. Below the threshold nothing travels, above it each spike is the same, and within `width` after a spike nothing starts. `nerve_v(s, t)` is the voltage in mV at the share `s` of the axon, for a chart: `"expr": "nerve_v(0.5, t)"`. `nerve_spikes(t)` counts. `speed` is in lengths of the axon, also with myelin, so make it larger yourself for a coated axon.
- This spike has a fixed shape. For Hodgkin and Huxley, solve the states and give `v`, a formula of the place `px` from 0 to 1.
- `blood`: `r` may depend on `px`. The cells keep the flow the same everywhere, so they are fast where it is narrow. A `cell` as wide as the vessel makes a capillary.

### Electronics, logic and control

Circuits with a transformer, diodes, transistors or op-amps, logic circuits and block diagrams connect named ports. You name the two ends of a wire, and the wire finds its way round the parts.

```json
{
  "loop": { "type": "group", "layout": "flow" },
  "want": { "type": "terminal", "in": "loop", "label": "Wanted" },
  "error": { "type": "sum", "in": "loop" },
  "gain": { "type": "transfer", "in": "loop", "text": "$K$", "label": "Controller" },
  "motor": { "type": "transfer", "in": "loop", "text": "$1/(s+1)$", "label": "Motor" },
  "split": { "type": "takeoff", "in": "loop" },
  "speed": { "type": "terminal", "in": "loop", "label": "Speed {y:2}" },
  "s1": { "type": "signal", "in": "loop", "from": "want.out", "to": "error.in" },
  "s2": { "type": "signal", "in": "loop", "from": "error.out", "to": "gain.in", "label": "{e:2}" },
  "s3": { "type": "signal", "in": "loop", "from": "gain.out", "to": "motor.in" },
  "s4": { "type": "signal", "in": "loop", "from": "motor.out", "to": "split.in" },
  "s5": { "type": "signal", "in": "loop", "from": "split.out", "to": "speed.in" },
  "back": { "type": "signal", "in": "loop", "from": "split.bottom", "to": "error.bottom" }
}
```

- `"layout": "flow"` places gates, blocks and op-amps from left to right by their connections. Leave out `at` and `dir`. A block that only leads back, such as a sensor, goes below the main line.
- Logic: wires join `gate` ports `a`, `b` and `out`. Write each output in `vars` (`"carry": "a && b"`) and give it to the wire as `bit`. The wire then shows 0 or 1. The gate does not calculate.
- Circuits: leave out `from` and `to` of all parts with two ends (`source`, `resistor`, `diode`, `voltmeter`), and join them with wires: `{ "type": "wire", "from": "battery.to", "to": "R1.from" }`. The parts then stand around a loop, the source on the left. To say how large it is, put them in a group with `"layout": "circuit", "size": [4, 3]`. Or type `from` and `to` of every part. Transistor, op-amp and transformer stand at `at`. Put the ends of parts on common lines, and the wires stay straight. An end can also be a port: `"from": "coils.s1"`.
- Wires that start or end at the same port are joined and get a dot. Two wires that only cross get none.
- A `flow` with `along` runs through parts and wires by name, in the order of the current: `["w1", "diode", "w2", "lamp"]`. Through a transformer or a transistor name both ports: `"coils.s2", "coils.s1"`. Where a current splits, use one flow for each branch, each with its own `moved`.
- Traps: a wire goes round parts of its own group only, so keep a circuit in one group. Next to a transistor, an op-amp or a transformer type the ends of the other parts, because only plain circuits are placed for you. A `text` in a block has room for about five letters on a phone, so write `$G$` and give the formula in `equations`. In a long chain, name the blocks or the signals, not both.
- `blocks/json/rectifier.json` is a whole example.

### Earth, sea and reservoirs

Geological cross-sections, wells, waves, hulls and groundwater flow attach to named layers instead of typed coordinates.

```json
{
  "seabed": { "type": "stratum", "kind": "sand", "width": 12, "top": "-H", "thick": 1.1, "label": "Sand" },
  "ocean": { "type": "water", "kind": "sea", "above": "seabed", "level": 0, "wave": "A*cos(k*x - w*t)" },
  "orbits": { "type": "orbit", "layer": "ocean", "rows": 4, "cols": 5, "rx": "A*cosh(k*(H - d))/sinh(k*H)", "ry": "A*sinh(k*(H - d))/sinh(k*H)", "phase": "k*x - w*t" },
  "boat": { "type": "hull", "on": "ocean", "draft": 0.45, "heel": "theta", "cg": 0.5, "cb": ["0.2*sin(theta)", 0.22] }
}
```

- Stack `stratum` layers (`sand`, `clay`, `rock`, `water`, `oil`, `gas`, `air`) with `under` or `above`. They inherit `width`, `depth` and `at` offsets and split cleanly at faults (`x > 0 ? ... : ...`) and pinch-outs. Write `top`, `bottom` or `thick` as formulas of `x`.
- Use `water` with `kind: "sea"` (`above` a seabed stratum, `level` and `wave`) for waves, or `kind: "table"` (`across` a stratum, `level`) for a phreatic groundwater table with its inverted triangle mark. `kind: "pressure"` (`across` the confined layer, `level` as a formula of `x`) is a solid line that shows how high the water of that layer would stand in a pipe. With `"dash": true, "tone": "ink"` it marks the level from before.
- Attach a `well` with `from` and `to` layer names. Use `depth` (below `to`'s top) when a fluid contact moves underneath (such as water coning), or `into` (0 to 1) to stay at a fraction of the layer thickness. `reads` (the name of a `water` node) or `level` puts a water surface in it. `flow` moves the arrows, and they show only while `on` is above 0, such as `"on": "Q"`. Ports: `top`, `shoe`, `open`, `bottom`, `level`.
- A `piezometer` is a narrow pipe that stands in the layer `to` and shows its level: `{ "type": "piezometer", "x": 3, "to": "sand", "label": "60 m" }`. It takes the one `water` that lies `across` that layer. With several, name one in `reads`.
- For a slope, `slices` is the body above a slip circle: `{ "type": "slices", "top": "yt(x)", "circle": { "at": ["xc", "yc"], "r": "R" }, "count": "n", "wet": "m", "turn": "th", "chosen": "k" }`. It finds its ends by itself. Give the layer below `"top": "yt(x)", "without": "body"`, so that the body can slide out of it. Its ports `mid` and `base` belong to the chosen slice. The forces stay your formulas.
- To draw a liquid in a tube of any other kind, stand two cylinders on the same axis: the tube with `inner` and `"material": "glass"`, and the liquid with the inner radius, `from` the bottom `to` the level. An opaque tube hides the liquid. `glassware`, `tank`, `well` and `piezometer` do this by themselves.
- Attach a `hull` with `on` to ride a `water` surface. Give `cg` and `cb` as heights above the keel or `[x, y]` pairs in hull coordinates. Ports: `cg`, `cb`, `keel`, `deck`, `waterline`.
- `orbit` and `seepage` attach to a `layer` by name and bind local `x`, `y` and `d` (depth below top). Put `side: "left"` or `"right"` on strata when a central well crosses the middle so names stay clear of the borehole.
- `blocks/json/wave-orbits.json`, `confined-artesian-theis.json` and `slope-stability-slices.json` are whole examples.

### Sand and soil as grains

`grains` solves the motion of each grain: contact, friction, rolling, weight and water. Say where the grains lie at first. They settle before t = 0.

```json
{
  "soil": {
    "type": "grains", "fill": [-10, 10], "top": "clamp(0.6*x, 0, 6)", "ground": -3, "sides": "both", "count": 300,
    "density": 2.65, "friction": 0.5, "roll": 0.3, "water": "-3 + m*(clamp(0.6*x, 0, 6) + 3)", "chains": 1
  }
}
```

- `count` sets the size of the grains, or give `size`. 200 to 400 run well on a phone. At most 1,200 grains and 3 nodes. Too much is refused with a message: use fewer grains or a shorter run.
- The document needs `time`. Its unit is the second, and lengths are metres unless you give `gravity` in other units, such as 981 with cm. With `density` 2650 forces are in N for each metre of depth, with 2.65 in kN.
- `friction` belongs to two grains that touch. The slope that a heap keeps is something else: with friction 0.5 it is about 16° for `roll` 0.1, 28° for 0.3 and 31° for 0.5. Say so in the story.
- Other ways to start: `"pour": { "at": [0, 3], "rate": 40, "count": 150 }` with a `size`, or a gate, which is a wall with t in it: `"walls": [[[1, "2*t"], [1, "2 + 2*t"]]]`. `sides` closes the ends of `fill`. `shake` is an earthquake, `cohesion` is glue that breaks.
- `water` is a level, a formula of x and t. It lifts the grains, so they press and rub less. It does not flow with the soil. `pressure` takes a formula of x, y and t in its place.
- Read the run with functions named after the node: `soil_moved(t)`, `soil_angle(t)` (radians), `soil_force(t)` (mean between grains), `soil_speed(t)`, `soil_energy(t)`, `soil_slip(t)`, `soil_wall_y(0, t)` (0 is the ground, then `sides`, then `walls`), `soil_press(x, y, t)`, `soil_x(i, t)` and `soil_y(i, t)`. `format grains` lists all. Always give the time, such as `soil_moved(t)`.
- One run is one packing. A few hundred grains leave chance of some degrees in an angle and of some per cent in a water level. Give `seed` as an option, and write `checks` with room for it.
- Grains follow t, parameters and formulas of them. They cannot follow a `states` entry, and a chart over a parameter cannot read them. Use a chart over t.
- `"color": "shift"` shows what has moved, `"color": "speed"` and `"force"` work too, and `none` in the formula keeps the colour of sand. `chains` draws the forces. `layers` repeats the row in 3d.
- `blocks/json/angle-of-repose.json` and `slope-stability-slices.json` are whole examples.

### Chemistry and materials

Atoms, bonds, molecules, Bohr shells and crystal lattices draw themselves from names and formulas.

```json
{
  "water": { "type": "molecule", "formula": "H2O", "angle": "theta*pi/180", "charges": true },
  "guest": { "type": "molecule", "formula": "H2O", "at": [2.8, -0.5, 0], "charges": true },
  "hbond": { "type": "bond", "from": "water.H2", "to": "guest.O", "kind": "hydrogen", "order": "strength" }
}
```

- `atom` takes `element` ("O", "Na", "Fe") for colour and relative size, and `charge` (integers draw `+`, `2−`; fractions draw `δ+`, `δ−`).
- `bond` connects two atoms or molecule ports by name. `order` is a formula (1, 2, 3, or 0 to 1 for a partly formed bond); set `kind: "hydrogen"` for hydrogen bonds.
- `molecule` takes a known `formula` (`H2O`, `CO2`, `CH4`, `NH3`, `O2`, `C2H4`, `NaCl` and more) with real bond lengths and angles, or a short `atoms` and `bonds` list. Each atom id is a port (`"water.O"`, `"water.H1"`, `"water.mid"`).
- `shells` draws a Bohr picture from `element` and `charge`, or explicit `counts`. Its ports include `valence`.
- `crystal` draws `sc`, `bcc`, `fcc`, `hcp`, `NaCl` or `diamond` with a unit cell, a Miller `plane` such as `[1, 1, 1]`, rigid `slip` (+ optional `lift`), or a gliding `dislocation` from 0 to 1.
- Traps: `angle` on `molecule` is in radians, so write `theta*pi/180` when a parameter is in degrees. Leave `charges` off when a scene already has many labels, or check with `--phone` so `δ+` marks stay clear of arrows.
- `blocks/json/water-polarity.json` is a whole example.

### Optics

Lenses, mirrors, prisms, slabs, fibres, apertures, screens, splitters, polarizers, eye and camera trace `ray` nodes automatically in 2D and 3D. Look up refractive indices with `pnpm stem data optics/crown-glass --property n --as n1`.

```json
{
  "obj": { "type": "object", "at": [-3, 0], "height": 1, "label": "Object" },
  "L": { "type": "lens", "at": [0, 0], "f": 1.5 },
  "rays": { "type": "ray", "from": "obj", "kind": "principal" }
}
```

- `lens`: give `f` (positive converging, negative diverging) for a thin lens, or `r1`, `r2`, `thick` and `n` for a thick spherical lens (exact Lensmaker equation and Snell refraction at both surfaces). Add `abbe` or `dispersion` for chromatic dispersion.
- `mirror`: `kind: "plane" | "concave" | "convex"`, with `f` or `r` (`r = 2*f`). Set `thin: true` for ideal paraxial reflection, or leave it off for a real spherical arc.
- `prism` (`apex`, `size`, `n`, `abbe`, or `kind: "right"`) and `slab` (`width`, `height`, `n`, `abbe`): exact Snell refraction, total internal reflection and dispersion.
- `fibre`: step-index waveguide (`length`, `core`, `cladding`, `n`, `nClad`, optional `bend` in radians). Ports `in` and `out` sit at the ends of the core.
- `aperture`: `kind: "stop"` (`open`, `offset`), `"mask"` (`cover` 0 to 1, `side: "top" | "bottom" | "center"`), `"slit"` (`count`, `spacing`, `slit`) or `"grating"` (`pitch` in nm, `orders`).
- `screen`, `splitter` (`kind: "plate" | "cube"`, `reflect`), `polarizer` (`kind: "linear" | "quarter" | "half" | "retarder"`, `axis`, `retard`), `eye` (`f`, `pupil`) and `camera` (`f`, `sensor`, `aperture`).
- `ray`: `kind: "single" | "bundle" | "fan" | "principal"`. Set `wavelength` (nm), `wavelengths` or `spectrum: true` for coloured dispersion; `fresnel: true` splits reflected and transmitted Fresnel power shares; `normal: true` draws dashed surface normals. With `from` naming an `object`, `ray` draws the real image solid and a virtual image dashed (with dashed extensions) and dims it when a mask blocks part of the aperture.
- `wavefront` (`kind: "plane" | "circular" | "converging"`, `wavelength`, `phase`) slows and compresses inside refractive `slab` nodes. `polarization` (`kind: "linear" | "circular" | "elliptical"`, `ex`, `ey`, `delta`, `magnetic: true`) draws turning transverse E-field arrows and reacts to `polarizer` and wave-plate nodes along its path.
- Read traced results in formulas and checks: for a `ray` named `R`, use `R_hitX()`, `R_hitY()`, `R_angle()`, `R_incident()`, `R_refract()`, `R_deviation()`, `R_power()`, `R_bounces()`, `R_tir()`, `R_imageX()`, `R_imageY()`, `R_imageDist()`, `R_mag()` and per-ray `R_rayAngle(i)`, `R_rayHitX(i)`, `R_rayHitY(i)`, `R_rayPower(i)`. A `lens` or `mirror` `L` gives `L_f()`, `L_imageDist()`, `L_mag()`; a `fibre` `F` gives `F_critical()`, `F_na()`, `F_accept()`; a `screen` `S` gives `S_hits()`, `S_power()`, `S_hitY()`; an `eye` or `camera` gives `_f()`, `_imageDist()`, `_blur()`.
- `blocks/json/thin-lens-image.json` and `blocks/json/total-internal-reflection-fibre.json` are whole examples.

### Maps of fields

Pressure around a body, temperature in a plate, the potential of charges, the height of land: a quantity over a plane region.

```json
{
  "site": { "type": "group", "layout": "table" },
  "map": { "type": "fieldmap", "in": "site", "x": [-4, 4], "y": [-2.5, 2.5], "where": "hypot(px, py) > R", "value": "p(px, py)", "unit": "Pa", "map": "signed", "height": 0.005, "label": "Pressure" },
  "air": { "type": "streamlines", "on": "map", "field": ["u(px, py)", "v(px, py)"], "from": "left", "run": "t" },
  "mark": { "type": "probe", "on": "map", "at": ["qx", "qy"] }
}
```

- `px` and `py` are the place on the map. Write the physics as `fns` of x and y, then the map, the arrows, a chart and the checks use the same law.
- `on` puts arrows, streamlines and probes on a map. They take its region, its hole and its height, so leave out `x`, `y`, `where` and `in`.
- The scale, the contour lines and their numbers come by themselves. `label` is the title of the scale. Give `range` when a reader compares settings, because the ends of the scale otherwise follow the settings.
- `signed` is for values on both sides of zero, `thermal` for the rest. Near a point where the value has no limit, such as a charge, give `range`, and `"equal": true` for the arrows.
- In 3D a map rises by `height` for one unit of the value. Its group needs `"layout": "table"`, or it stands upright. Aim at a rise of about a tenth of the width.
- Show one thing at a time: streamlines or arrows, not both. `opacity` with a hidden parameter lets a beat change between them.
- A solid body in a hole goes a little below the map (negative z), or it covers a probe at its edge.
- `where` that uses `t` cuts the map again in every frame. It works, but costs about twice the time.
- `blocks/json/cylinder-flow.json` is a whole example.

### Probes and cutaways

A `probe` is an instrument that the reader puts somewhere to see what is there. `cut` opens a solid. Use a probe when a reader can test a wrong idea by measuring at two places.

```json
{
  "pipe": { "type": "cylinder", "axis": "x", "h": 9, "r": 0.5, "inner": 0.42, "material": "steel", "cut": { "amount": "open" } },
  "gauge": { "type": "probe", "look": "gauge", "label": "Pressure", "value": "p(px)", "unit": "kPa", "at": ["x", 0.5, 0], "slide": "x", "range": [0, 50], "minus": "inlet", "secret": true },
  "inlet": { "type": "probe", "label": "Start", "value": "p(px)", "unit": "kPa", "at": [-4, 0.5, 0], "tone": "ink" },
  "meter": { "type": "probe", "look": "voltmeter", "value": "V(px, py)", "unit": "V", "from": [-1, 0, 0], "to": [1, 0, 0] },
  "screen": { "type": "probe", "look": "scope", "value": "u", "at": "lamp", "last": 0.1 }
}
```

- What it reads is `value`, a formula with its place as `px`, `py` and `pz`, in the same numbers as `at`. Or `of`: what another node shows, such as the size of an arrow. Or `on`: the `fieldmap` it lies on.
- `look`: `ring` (a plain mark, the default), `thermometer`, `gauge`, `speed`, `voltmeter`, `ammeter`, `force` or `scope`. `range` gives the ends of the scale. Give it when a reader compares settings.
- `from` and `to` are two leads. A `value` with `px` in it is then the one at `from` less the one at `to`. Any other value is read as it is.
- With a parameter alone in `at`, such as `["x", 0.5, 0]`, a reader can drag it. `slide` names the parameter when the place is a formula of it, such as `["2*cos(q)", "2*sin(q)"]`. `stops` with `stop` lets it jump between places: `"stops": ["pump.out", "valve.in"], "stop": "k"`, and `k` is a parameter from 0 with step 1.
- Its reading is a formula: `gauge_value()` in a plot, a readout, `checks` or `{gauge_value():3|kPa}` in the story. With `minus` there is `gauge_minus()` too, this one less the other. A `-` in the name becomes `_`.
- `secret` shows ? while a question waits. Use it when the instrument would give the answer away.
- The instrument stands above its place. `aside` moves it, `size` makes it larger, `side` moves the words. Look at `--phone` too.
- `"cut": {}` takes the front half off. `at` and `normal` give another plane, both in the scene, and `normal` points to the side that stays. `"wedge": "pi/2"` takes out a quarter around the `axis` (y unless you say so).
- `amount` from 0 (whole) to 1 (cut) can be a parameter with a slider, or change from beat to beat: first the outside, then the inside.
- `"amount": "open", "drag": true` puts a tab on the rim of a plane, and the reader pulls it open. `open` is a parameter with `min` and `max`. Not for a `wedge`. Use it only where the inside is worth finding.
- A cut on a `group` goes through all solids in it at one plane. `"cut": "none"` keeps one of them whole, as drawings do with shafts, bolts and balls. Lines, arrows and labels always stay.
- Only a solid has a face. The `profile` of a lathe has to end where it starts, or on the axis at both ends. An open one is a thin shell.
- The face is copper with lines. `"face": "part"` uses the colour of each part, with lines that turn from part to part: good for many parts that touch. `"local": true` lets the cut turn with a moving part.
- `blocks/json/pipe-flow-probe.json` and `blocks/json/heat-exchanger.json` are whole examples.

### A zoom lens

A `group` with `magnify` is a small world. Its parts are drawn only in a round picture, and a ring shows where in the scene that is.

```json
{
  "lens": { "type": "group", "magnify": { "on": ["x", "sag(x)", 0], "r": 0.05, "at": [-1.4, 1, 0], "size": 0.6, "label": "Bend drawn 60 times stronger", "drag": "x" } },
  "fibre": { "type": "box", "in": "lens", "at": [0, -0.5, 0], "size": ["1 + 60*strain(x)", 0.1, 0.3] }
}
```

- `on` is the spot and `r` the radius of the ring, `at` the middle of the round picture and `size` its radius, all in the scene. In the group, the middle is `[0, 0, 0]` and the radius is 1, whatever `size` is.
- The lens looks from the same side as the reader, so what points right in the object points right in it. It always faces the reader. Make the parts solid when there is a 3d view.
- Every part in it follows from the value of the model at the spot: `strain(x)`, not a motion that you made up. When nothing happens there, nothing moves.
- Say in the `label` or the story by how much something is enlarged or exaggerated, and how many real things one drawn thing stands for.
- `drag` names the parameter behind `on`. It needs `min` and `max`, or `options` for a few spots, and it may be hidden. Then the reader moves the ring, also with the arrow keys. Use it when another spot looks different.
- Put `at` where the scene is empty at every setting. A formula can move it: `"a < 1 ? 1.4 : -1.4"`. On a phone the round picture stands below the scene by itself. That makes the picture tall, so where the scene has free room beside the object write `"below": false`: it stays at `at`, and the words of the story fit below the scene.
- One lens for a block, two at most. A lens cannot be repeated or be in a group. Use it only when the small world explains something that the large one cannot show.
- `blocks/json/beam-deflection.json` and `blocks/json/galvanic-cell.json` are whole examples.

### Marks of motion and forces

Trajectories, stroboscopic ghosts, diagram marks, vector components and free-body diagrams sit on top of any scene without hand-typed copies.

```json
{
  "com": { "type": "mark", "kind": "com", "of": [{ "at": "head", "mass": "mh" }, { "at": "handle", "mass": "ms" }], "tone": "accent" },
  "path": { "type": "trail", "at": "com", "fade": true, "future": true, "tone": "accent" },
  "strobe": { "type": "ghosts", "of": "hammer", "step": 0.25, "ticks": "x", "velocity": true },
  "parts": { "type": "projection", "of": "weight", "angle": "theta", "names": ["$W_\\parallel$", "$W_\\perp$"] },
  "diagram": { "type": "fbd", "of": "crate", "show": "showFbd", "sum": true }
}
```

- `trail`: follows any node, port or point in `at`. Add `"fade": true` to fade older parts with age, `"last": 2` for a rolling window, and `"future": true` (or seconds ahead) for the dashed path still to come.
- `ghosts`: copies any node or `group` (`of`) from the solved run at equal `step`, `count` or given `times`. Set `"all": true` to show the whole run at once, `"ticks": "path"` or `"x"`/`"y"` for tick marks and drop lines, and `"velocity": true` (or a scale factor) for velocity arrows.
- `mark`: `kind` is `"com"` (quartered circle; give `of: [{ at, mass }, ...]` to compute the centre of mass automatically so other nodes can attach to `"com"`), `"pivot"`, `"hinge"`, `"node"`, `"antinode"`, `"fixed"`, `"right-angle"` (rays from `at` to `from` and `to`), `"equal"` (`from`/`to` or `segments`, with `count` 1 to 3), or `"instant"` (optional `rays` for dashed construction lines).
- `projection`: decomposes an `arrow` (`of`) into component arrows and a dashed box with names and values. Leave out axes for scene x/y/z, set `angle` for turned axes, or set `along` to a vector, a sloped node, or a moving node/`trail` for tangent and normal components.
- `fbd`: isolates a body or `group` (`of`) with only the forces acting on it, making the body pale with an outline (`pale: true` by default) so tails show through, moving force tails to the body (`tails: "body"` by default), and adding the resultant with `"sum": true` when two or more forces act. Toggle it with a parameter in `show`. Leave out `aside` to fade the rest in place, or set `"aside": [dx, dy, dz]` to place a clean copy beside the scene. Force arrows belong to a body automatically when they start at it (`at: "crate"`), or explicitly via `"body": "crate"` on the arrow.
- `blocks/json/projectile-independence.json` is a whole example. `blocks/json/center-of-mass-throw.json` shows a `com` mark on a body that bends.

### Axes, points and phasors

`axes` is a system of coordinates in the scene. `point` and `phasor` stand `on` it, with coordinates in that system. Angles are in radians: write `"th*pi/180"` for a parameter in degrees.

```json
"frame": { "type": "axes", "system": "spherical" },
"P": { "type": "point", "on": "frame", "at": ["r", "th*pi/180", "ph*pi/180"], "basis": 0.3, "label": "$P$" }
```

| `system` | A point is | Say how far it reaches with |
| --- | --- | --- |
| `cartesian` | `[x, y]` or `[x, y, z]` | `"x": [0, 5]`, `y`, and `z` for 3D axes, or `r` for all |
| `polar` | `[r, angle]` | `r` |
| `cylindrical` | `[r, angle around, z]` | `r`, `z` |
| `spherical` | `[r, angle from the pole, angle around]` | `r` |
| `complex` | `phasor` with `at: [real, imaginary]` or `polar: [size, angle]` | `r` |

- Ticks, numbers and a grid come by themselves. `size` is the length in the scene: one number keeps one scale, `[5, 3]` gives each axis its own. `names`, `unit`, `ticks`, `grid`, `origin` and `heads` change the rest.
- `up: "z"` stands z upright, as in most books. Cylindrical and spherical do so already. Books differ in the names of the angles: `"angles": ["$\\varphi$", "$\\theta$"]` on the axes changes them.
- For a frame that moves with a body, put the axes `in` its group. `triad: true` is the small form.
- `point`: `drop` draws its projections (`foot`, `axes`, `box`), `feet` puts words there, `basis` draws the unit vectors. `at` can be the name of a node: then the point shows the coordinates of that node. A reader can drag a point whose coordinates are parameters.
- `phasor`: give a value, or make it from others: `sum: ["a", "b"]`, `product`, `conjugate: "a"`, `root: "a"` with `n`. `after: "a"` starts it at the tip of `a`. `parts`, `arc` and `arcFrom: "a"` draw its parts, its angle and the angle between two.
- Phasors turn when the axes have `"turn": "w*t"`. `"wave": 5` draws their waves beside them, on a strip 5 long. `circle` is a radius to compare with.

Three-phase voltages with their waves:

```json
"plane": { "type": "axes", "system": "complex", "turn": "w*t", "wave": 5 },
"a": { "type": "phasor", "on": "plane", "polar": [1, 0], "label": "$V_a$" },
"b": { "type": "phasor", "on": "plane", "polar": [1, "-tau/3"], "label": "$V_b$", "tone": "field" },
"c": { "type": "phasor", "on": "plane", "polar": [1, "tau/3"], "label": "$V_c$", "tone": "reaction" }
```

A series circuit: `vR` with `polar: ["I*R", 0]`, `vL` with `["I*w*L", "pi/2"]` and `after: "vR"`, `vC` with `["I/(w*C)", "-pi/2"]` and `after: "vL"`, and the source with `sum: ["vR", "vL", "vC"]`.

## The story

- Four to six beats. Each has one idea: what to look at, what happens, why.
- `{name}` is a live value and `{name:4}` has four digits. A formula works too: `{60*f:4|rpm}`.
- A formula in a text has no unit of its own: `{top - h0:2|m}`, not `{top - h0:2}`. The checker warns.
- It works in maths too: `$v = {v}$`. The braces of a command are not a value, so a fraction of values is `$\frac{{F}}{{m}}$`.
- Every symbol in a text is maths, also in a question and its options: `$K_{12}$` and `$x_G$`, not K_12 and x_G. So is a formula: `$d_1 = L/6 - x_G$`. A `label` is words only, "Centre of mass", because its `tex` stands beside it.
- A dollar sign starts maths (in labels, stories, plot titles, axis labels and series keys). Write `\$` for the sign itself, which is `"\\$"` in JSON: `"It costs \\$5"`.
- `[words](node)` points at a part. A value inside those square brackets is not filled in, so keep it outside.
- `set` moves parameters, `at` and `until` play a stretch of time (the same moment for both makes a still beat), `view` turns the scene or comes closer (`"at": "node", "zoom": 1.8`), and `focus` lets the rest fade.
- `show` names the plots, equations, parameters and readouts that stand beside the scene in this beat. A readout goes by its formula. Name only what the text sends the reader to, mostly one thing. Without `show` the reader gets the controls of the parameters that the beat changes; `[]` shows nothing.
- `pin` holds another setting beside the one of the beat, at the same time: `"set": { "w": 0.8 }, "pin": { "set": { "w": 0.4 }, "label": "The thin wall" }`. It is pale in the scene, dashed in the charts and a difference beside the values. Use it when the beat is about a comparison, and let the two settings differ in one parameter. It is drawn only where it differs, without names. Where many parts move it stays out of the scene; `"scene": true` asks for it, so look at the picture. `pin` at the top of the document holds outside the story, but a reader can pin any setting without it. Look with `--beat <id>`, or try one with `--pin w=0.4`.
- Set every parameter that the text relies on. The reader may have changed it.
- Write for someone who reads English as a second language. Short sentences, common words, and the name of the thing instead of "it". 

### Ask before you show

A student who only watches learns little. In one or two beats, let them predict first with `ask`. The scene waits, they choose, and then it runs.

```json
{
  "id": "lean", "title": "The tilt of the rod makes the difference", "at": 0, "until": 0.25,
  "ask": {
    "question": "The crank makes a quarter of a turn. Where is the [blue mark](now) then?",
    "options": [
      { "text": "Exactly at the middle", "reply": "The crank pin is then exactly halfway down, so this sounds right. But the rod has tilted and reaches less far up. The mark ends below the middle line." },
      { "text": "Below the middle", "right": true, "reply": "The pin has come down by half of the stroke. The tilt of the rod brings the piston down a little more." }
    ]
  },
  "say": "The rod tilts by {asin(r/l)*180/pi:2|deg}.", "show": ["place"]
}
```

- Ask about one wrong idea that students really have. Each wrong option is what somebody with such an idea would say. Two or three options are enough, four is the most.
- The scene must show the answer after the choice, without a calculation. If the reader has to compare with something, draw it: a line at the middle, a mark at the old place.
- The scene waits at `at`, or at 0, and then plays to `until`. If the answer is a change of a setting, or the block has no time, put the values from before the choice in `ask.set`. What stands only in the `set` of the beat is on the screen already while the reader thinks.
- A `reply` explains. For a wrong option say which idea it comes from and what the scene shows instead. Do not scold, and do not write "Right" or "Wrong": the block does that.
- A live value has the value of now. For "it ends at" or "it settles at" write a formula for the end, or a reader sees a wrong number while the scene still runs: `{V*(1 - exp(-1)):2|V}` and not `{vC:2}`. Test it with a check against the run. Where no formula gives it, say that it is the value now: "It is now at {T:3}". The checker warns about "settles at", "drops to" and the like in English, but not about every wording.
- Words that count on a translucent thing getting brighter where copies overlap need single nodes: the browser draws only the nearest copy of one `repeat`.
- Nothing may give the answer away before the choice. The title, `say` and what `show` names stay hidden until then. You look after the rest: a live value in the question, a label or an arrow in the scene, and the `title` and `about` of the block. Keep parts that tell too much out of `focus`, or hide them with a parameter in `ask.set`.
- Exactly one option has `"right": true`. The question names all of its options or none.
- `pnpm stem render file.json --beat <id>` draws the end of the beat. For the moment of the question use `--t` with the value of `at`, and `--set` with the values of `ask.set`.
- An assistant sees the question and the answer in `stem_read`, and `stem_control` with `answer` can answer for the reader. While it waits, give a hint and not the answer.

### Let the reader draw or point

An option names the answer for the reader. A drawing shows what they really think. Instead of `options`, use `sketch` to let them draw how a curve goes on, or `place` to let them drag a mark to where something ends. Both need `replies`.

```json
"ask": {
  "question": "The ball is climbing. Draw its horizontal speed from here to the very top.",
  "sketch": { "plot": "vel", "curve": "vxPlot" },
  "replies": [
    { "when": "my_end < 0.25*my_start", "text": "The ball stops rising at the top, so a full stop is tempting. But it still flies sideways at {true_end:3}." },
    { "when": "my_end < 0.9*my_start", "text": "You let it slow down. But nothing pushes it backwards." },
    { "right": true, "text": "Nothing pushes it sideways, so this speed stays the same." }
  ]
}
```

```json
"ask": {
  "question": "Where will the steel puck be a moment later?",
  "place": { "of": "puck2", "start": [0, 0.01, 0], "over": "xz" },
  "replies": [
    { "when": "miss < 0.1", "right": true, "text": "It goes away from the point where it was touched." },
    { "text": "The push points away from the point where it was touched." }
  ]
}
```

- Choose `sketch` if the shape is the lesson: does it stay, turn around, level off? Choose `place` for a direction or a distance. Choose `options` for a reason, which nobody can draw.
- The first reply whose `when` is true is read. The last one has no `when`. There are two to eight, and at least one is `right`. Write one for each wrong idea that you know, and let the last one fit everything else.
- A sketch gives `my_start`, `my_end`, `my_max`, `my_max_at`, `my_min`, `my_min_at`, `my_mean` and `my_slope`. A mark gives `my_x`, `my_y` and `my_z`. The same names with `true_` tell what really happens, and `miss` is how far off the answer is. Names of the model have their values at the end of the beat. All of them work in the text of a reply too.
- Be generous. A finger is not exact, so test the shape and not the number, and compare with `my_start` or `true_...` instead of a typed value.
- A sketch over time goes from `at` to `until`. The chart stands in the question by itself, and its future is blank. `curve` is only needed if the plot has more than one.
- A sketch can also go over a place or a parameter, such as the bending along a beam. Then the whole curve is blank, and `my_max_at` is a place. Give this plot a fixed `range` with room for the wrong ideas. Level lines stay visible as a measure, all other curves wait for the answer.
- No earlier beat may show this part of the curve with the same settings. The checker refuses it. It also refuses an exact answer that gets a wrong reply, and a mark that starts at the answer or cannot reach it.
- `"over": "xz"` names the directions in which the mark moves. Turn the scene with `view` so that the reader looks straight at them.
- Use it once in a story. It takes longer than a click.

## Edit a block

Edits are JSON Merge Patches: send only what changes. `null` deletes.

```json
{
  "params": { "k": { "value": 300 } },
  "nodes": { "damper": null },
  "story": { "start": { "say": "A new text." }, "extra": { "title": "One more", "say": "Added at the end." } },
  "checks": { "0": { "tol": 0.01 } }
}
```

- Story beats go by `id`. Other lists of objects go by position: `"0"` is the first, and the next free number adds one.
- A list that you send as a list replaces the old one. So send all points of a `points` list.
- `pnpm stem patch file.json edit.json` tells whether the result passes. `--write` keeps it.
- On a page, `stem_patch` does the same. Read the document first with `stem_read`.

## Answer a question about a block

- Take every number from the model: `pnpm stem compute file.json "m*v^2/2" --t 1.2 --set k=300`, or `stem_compute` on a page. `--over k:100:500:8` gives a table.
- Point at what you talk about: `[words](stem:block-id?t=2.4&k=300&sel=part&view=2d)`. `beat=<id>` opens a step of the story.
- "What happens if" is a change of a parameter. Show it with `stem_control`, and do not only describe it. `"pin": {}` in the same call keeps the setting of before beside it, and `stem_read` then gives the values of both.

## Properties, constants and units

Look up each property and constant. Never type it from memory.

- Constants by symbol, several at once: `pnpm stem data "g, R, k_B, c, epsilon_0"`, or `stem_data` with that query. It gives hidden parameters. Merge them into `params`. Case matters: `g` is not `G`. `pnpm stem data constant` lists all.
- A conversion: `pnpm stem data 100 psi in kPa`. Formulas also know `psi`, `ft`, `lbf`, `Btu`, `hp`, `mmHg`, `M` and more (`pnpm stem data unit`), so you can keep the unit of the problem.
- Search with `pnpm stem data copper conductivity`, or `stem_data` with that query. Read a record by its id: `pnpm stem data gas/air --kelvin 300`. Check its condition.
- One value: add `--property mu --as air_mu`. It gives a hidden parameter. Merge it into `params` and keep its `about`.
- A temperature that the reader changes: `--property mu --curve T --as air_mu` gives a function. Merge it into `fns` and call `air_mu(temp)`. Keep the slider inside the range of the table, or the check fails.
- `--into file.json --write` merges either one and checks the block.
