# Changelog

This page covers the whole repository. From the first release on npm, each package has its own `CHANGELOG.md` too, made from the files in [.changeset](.changeset/README.md). All packages share one version number.

The document format can change in any 0.x version. Such a change is marked **Breaking**.

## 0.1.0

The first version. Not on npm yet.

- The assistant in the Studio reads far fewer tokens. Its instructions hold what every block needs, and the guide of a field comes with the first part of that field that it looks up. A new question starts from the document and a short memory of what was said. A change can bring its picture in the same step, the assistant is reminded once to look at a scene that it changed, and the tokens of an answer stand below it if the provider counts them.
- Trials: a folded "Trials" panel lets readers save up to 12 settings with their moment and main readouts on demand, press any row to return to it (marked current only when both settings and moment match), remove one or clear all, and see numbered dots on parameter-axis plots and pale curves on time plots. From two rows on, differing columns come first and constant parameters move to a "Same in all" line above the table. Works without JSON, accepts optional `log` columns, stays hidden on blocks without parameters and while a question waits, and is reported to assistants in `agent.ts`.
- Full screen and a picture that stays in sight: two quiet buttons beside the views of every block. The first gives the block the whole window, with the settings and the story beside a large scene, or below it on a phone. The second keeps the scene, play and the time bar in a small box in a corner while the reader scrolls. The box moves and changes size by hand or with the arrow keys. `ui.scene.full` and `ui.scene.float` set to `false` leave a button out.
- Every live example in the docs shows a picture until its model has drawn itself, as the blocks do. While time runs, the hold of an arrow tells a screen reader its new setting. The header and the panels fit on a phone of 320 pixels.
- Linked equations and Show numbers: pointing, tapping or focusing a part in the scene, a curve in a plot or a `\sym` / `\term` in an equation highlights its match across all three views from existing dependencies; `terms` with `sum` add live values, direction bars, unit and sum checks, and story beats can highlight a term with `look`.
- Layout: groups with `row`, `column` and `grid` that go by the real size of what is in them and can wrap on a phone, `"at": { "right": "pump" }` for a place beside another node, circuits and plants that are placed by their wires and pipes, and floating panels that find the empty part of the scene. Curves of a chart end exactly at the edge of its range.
- Named moments: an event or a `time.moments` entry with a `label` gets a mark on the time bar and a button to jump to it. `time.slow` slows the play around it.
- `time.tol` sets how accurately the motion is solved. A block with many moving points can start several times sooner with a looser one.
- `@stemblocks/data`, `stemblocks data` and `stem_data` look up 490 materials, fluids, elements, constants and units, with conditions and sources. `data "g, R, k_B"` gives constants as parameters, and `data 100 psi in kPa` converts. `--curve T` writes a property as a function of temperature.
- Charts: log axes, stems, bars and dots, charts below each other (`under`), names that keep off the curves, and no look at the future while a question lies ahead. `lists` hold numbers worked out once per setting, `time.duration` may be a formula, names of arrows step aside, and `{name}` works in maths.
- Charts for data and statistics: regions between two curves or limits (`to`, `between`), error bars and confidence bands (`err`), residual lines, box plots from raw values (`boxes` with `sample`), names under an axis, a second axis on the right, and round charts for directivity, Nyquist and polar curves (`polar`).
- The document format: one JSON file with a model, a scene, plots and a story, and no code.
- Stories that ask before they show. The scene waits, the reader predicts, and then it runs (`ask`). `show` names what stands beside the scene in a beat.
- Questions that the reader answers by hand: `sketch` leaves the rest of a chart over time, or all of one over a place, blank for a drawn line, and `place` gives a mark to drag into the scene. Then the real run goes over it. `replies` answer by the shape of the drawing, with formulas such as `my_end < 0.25*my_start`. Both work by touch and keyboard, and assistants can use them.
- Repairs after a look at every page in a browser: lines in front of water and glass keep their colour, a liquid on a solid no longer flickers, and flat circuits have no floor shadow. A curve over a parameter solves the motion again only when it shows it, colours change with the theme in one step, and on a phone the page scrolls from a slider and block pages keep their width.
- Compare and pin: a reader holds a setting fast and sees beside it what another one changes, pale in the scene, dashed in the charts and as a difference beside each value. It works in every block. A document or a beat can set it with `pin`, an address with `pin=`, and an assistant with `stem_control`. Where the live scene covers a pinned part, a dashed outline shows it, and small dots that wander are drawn once.
- Everyday parts in one node: a `bucket` that fills, a `jet` that falls and gets thinner, a `wheel`, a `piston` with its crank, `particles` for flows, bubbles and gas, `bars` beside the thing they measure, a `bulb` that shines with its power, and a `person` or a `vehicle` for scale. `tone` may be a formula, and `pick` chooses by number.
- Looks from the front, the top and the side: in every 3D scene three quiet buttons send the camera there and back, and an address keeps it with `from=`. `view.mini` adds a small second picture of the same moment, with an eye that shows from where the large one looks. A press swaps the two.
- Pull a cut: `"drag": true` in a `cut` puts a tab on its rim. A hand or the arrow keys move the plane along its normal, and the parameter behind `amount` follows. Used in the heat exchanger and the slider-crank.
- Zoom lens: a group with `magnify` is a small world in a round picture beside the object, with a ring on the spot that it shows. Its parts follow from the model there. A reader drags the ring along the object or moves it with the arrow keys. On a phone the round picture stands below the scene. It works in 2D, 3D, SVG and PNG, and the checker finds a lens that is out of the frame, hides what it explains or never changes. Used in the beam (fibres that stretch and shrink) and the galvanic cell (atoms that leave the plate).
- Ensembles: `ensemble` runs the same model up to 24 more times with other values of a few parameters, all at the same time t. The runs are thin and pale in the charts over time, and in the scene for the nodes that are named. A document or one beat can have it. Used for the queue (ten other afternoons) and the pills (12 more patients). The checker finds runs that look the same, that nobody sees, or whose settings are not allowed.
- Small words in the scene have a thinner casing. It was as thick as the strokes of the letters, so the charge on an ion looked printed twice in the dark theme.
- Drag an arrow: `"drag": { "tip": true }` lets a reader take a force or a velocity by its end, with a pointer, a finger or the arrow keys. The one or two parameters behind it follow, with their limits and steps, and the way the end can go is drawn while it is held. The checker says when an arrow cannot be dragged.
- `@stemblocks/core`: formulas with units, a solver with events, fields along a line, WebGL2, SVG and pixel painters, a checker, tools for assistants and the command line.
- Circuits: eight parts that are solid in 3D and IEC symbols in 2D, and `flow` for moving charge.
- Plants: pumps, compressors, turbines, boilers, evaporators, condensers, valves and tanks with ports, a `loop` that places them, pipes that find their way, and a `tracer` that moves in the scene and on a chart at once.
- Structures: joints, supports, members, loads, cables, pulleys, a block on a slope, and diagrams of shear and moment.
- Graphs and memory: vertices, edges, tokens, arrays and grids, with runs of Dijkstra, sorting and other algorithms that formulas can read.
- Queues and schedules: a `queue` with random arrivals, servers, priorities, turns and a full waiting room, worked out from event to event with the same luck each time and read by formulas, and a `schedule` of bars along time.
- Blocks on a hypothesis test with its two kinds of mistake, and on a service desk whose wait explodes near full use.
- Compartments and body: pools, exchange rates, membranes, vessels, a heart and a stirred reactor.
- Process units and laboratory: tubular and packed reactors, distillation, absorber, flash drum, mixer, divider, membrane, crystalliser and filter with ports, dots for the share of each species, kinds of valves and tanks, thin stream lines, glassware whose level follows from the volume, burette, pipette, burner, balances, condenser, gas syringe and electrochemical cells.
- Living cells: a `livingCell` (animal, plant or bacterium) cut open with named organelles and a volume that water changes, `ions` that can be counted on both sides of a membrane, a `neuron` whose spike travels, jumps along myelin and is read by formulas, and a `blood` vessel in which cells hurry through a narrow place.
- Electronics, logic and signals: diodes, transistors, op-amps, meters, transformers, gates and control blocks, wires that find their way, and `layout: "flow"`.
- Earth and sea: strata, wells with a water level, piezometers, pressure levels, slices of a slope, waves, hulls, wave orbits and seepage. Formulas know `expint`, `erf`, `erfc`, `gamma_fn`, `bessel_J0` and `bessel_J1`.
- Matter: atoms, bonds, molecules, electron shells and crystals.
- Optics: thin and thick lenses, plane and curved mirrors, prisms, slabs, apertures, slits, gratings, screens, beam splitters, polarizers, wave plates, optical fibres, eye, camera, traced rays with Snell refraction, TIR, dispersion, Fresnel power and principal image construction, wavefronts and turning polarization waves.
- Marks of motion and forces: trails with age fade and dashed future paths, stroboscopic `ghosts`, diagram `mark` symbols (including auto-computed centre of mass), vector `projection`, and free-body diagram (`fbd`) mode.
- Maps of fields: colours and contour lines over a region, arrows, streamlines, and `layout: "table"`.
- Probes and cutaways: a `probe` reads a place, a node or a map as a mark, thermometer, gauge, meter, spring balance or scope, a reader can drag it, and formulas use its reading. `cut` opens any solid with a plane or a wedge, as far as a formula says, and hatches the face.
- Axes and phasors: cartesian, polar, cylindrical and spherical axes, points with projections, angles and unit vectors, the plane of complex numbers, and phasors that turn and draw their waves.
- Parts, styles and colours of your own, as data: `parts` with inputs, formulas, ports and a legend row, `styles` for a whole document, a type or a node, `tones` for light and dark pages and colour `maps`. New are `finish`, `tip`, `labelSize`, longer dashes and the map `incandescent`. The tones `force` (now red) and `hot` (now orange) no longer look like `accent`.
- One interface for all of these vocabularies. A new field of study is one file and one line.
- A frame of its own for phones, so that words fit in the picture. `stemblocks render --phone` draws it.
- A legend under the picture with the name and the value of each force, load, velocity, heat and exchange rate. It makes itself, with six rows at most.
- Controls and legend in the box of the picture, each with a button that folds it. Sliders have a field to type in.
- `ui` places every part of the interface: on the scene, in its box, beside it, above or below, at any size. Readers can drag what floats.
- More units in formulas: inch and pound, chemistry, medicine, light, radiation and astronomy. `convert` turns one into another.
- Functions from a table of points: `table` in `fns`.
- `svd_size`, `svd_left` and `svd_right` take a table in a list apart into its strongest patterns.
- Properties of water, steam and R134a in formulas, such as `water_h(P, T)`.
- Charts with a closed loop, an own `x` for each curve, and named points.
- Sand and soil as `grains`: a few hundred grains with calculated physics that press, rub, roll, slide and come to rest, with pore water, force chains and walls that move. A page solves such a run ahead in small steps. The slope block now starts with grains, and a new block asks whether a higher heap is steeper.
- `@stemblocks/react`: components for React 19, with controls from UI SDK.
- `@stemblocks/mcp`: a server with which an assistant writes, checks, looks at and edits blocks.
- `@stemblocks/blocks`: one hundred and eight blocks about civil engineering, geomatics, ocean engineering, mechanics, fluids, heat, circuits, electronics, electric machines, informatics, biomedical engineering, signals, mathematics, statistics, chemistry, optics and quantum physics. Each asks the reader to predict.
- Limits on the size of a document and on the work it can ask for. [SECURITY.md](SECURITY.md) describes them.
- Documentation for every subject, with a live example on each page, and for the data package. A test tells when a package, a command, a tool or an element is missing there.
- A site with documentation, all blocks and elements, and a Studio. A skill for coding agents.
