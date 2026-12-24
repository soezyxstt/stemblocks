---
name: stemblocks
description: Write, check, look at and edit StemBlocks documents, the JSON behind interactive 2D and 3D physics models. Use it to explain a physical phenomenon with a model that can be played, to change a block, or to answer a question about one with numbers from its own equations.
---

# StemBlocks

A block is one JSON document with a model and a scene. The library solves, draws, animates and checks it. Run the tools from the repository with `pnpm stem <command>`.

## Before you write

Answer these in one line each.

1. What does the student get wrong today? The title states what they will understand: "The deepest sag is not under the load", not "Beam deflection".
2. Which real object shows it? Build the machine, not a diagram of it.
3. Which quantity must be visible, and where does it sit on the object?
4. Which law would fail if the model were wrong? That becomes a check.

## Work in this order

1. `pnpm stem format` lists the sections and node types. `format <section>`, `format <node type>`, `format nodes` and `format formulas` give the details. Do not guess a field.
2. Write `params`, `states`, `vars` and `checks` first. Run `pnpm stem check file.json` until the physics holds.
3. Add `nodes`. Look at them: `pnpm stem render file.json -o out.png --t 1.2`. It draws what a reader sees, and lists words that overlap or leave the picture. `--marks` puts numbers on the parts, so you can tell which node is which. `--times 0,0.5,2` draws several moments on one sheet. Look at every view in `view.modes`, and at the first, a middle and the last moment.
4. Add `story`, `plots`, `readouts` and `equations`. Render the whole story with `--beats`, or one beat with `--beat <id>`.
5. Run `check` again. Fix every error, and every warning that a reader would see.

A close example saves time. `blocks/json` has machines (`slider-crank`, `heat-exchanger`), motion over time (`coupled-carts`, `gyroscope`), events (`collision`), diagrams (`mohr-circle`), calculus (`double-integral`) fields (`tunnelling`) and circuits (`rc-circuit`).

## The model

- `states` follow a differential equation: `init` and `rate`. `events` change them at a crossing of zero, for impacts and switches.
- `vars` are formulas. Order does not matter. `fns` are functions, for shapes and curves.
- `fields` are values along a line that change with time: `heat`, `wave` or `quantum`. A field `T` is read as `T(x)`.
- Give every quantity a `unit`. The checker walks through each formula with them.
- Angles are in radians. For a parameter in degrees write `a*pi/180`.
- A product needs its `*`. A name cannot be `t`, `pi`, `tau`, `none`, `px`, `py` or `pz`.
- `none` leaves a value out: a readout shows nothing, a curve has a gap.
- `sum(i, 0, n - 1, f(i))` and `integral(s, a, b, f(s))` work anywhere. `quantile(x, a, b, density(x), rand(i))` draws at random from a density.
- A parameter can count things: `"repeat": { "i": "n" }`.
- `hidden: true` keeps a constant out of the controls. A story can still set it, which is useful to switch a drawing on.

## The scene

- x is right, y is up, z points at the reader.
- Leave out `view.center` and `view.width`. The whole run is measured and framed.
- Put moving parts in a `group` with `at` and `rot`, and place the rest `in` it.
- `material` says what a part is made of. `tone` says what an arrow or a mark means: `force`, `velocity`, `moment`, `field`, `hot` and so on. Copper and `accent` mark what matters, nothing else.
- `color` with `map` and `range` shows a value on a part. Add `key` to say what the ends mean.
- `cut` opens a part, `explode` says how far it moves when the reader takes the model apart, `drag` lets a hand change a parameter.
- Build circuits from `wire`, `resistor`, `capacitor`, `inductor`, `source`, `switch`, `lamp` and `ground`. They are solid parts in 3D and IEC symbols in 2D. `flow` moves charge by the distance `moved`: give it the integral of the current, and it reverses by itself. End its path at the plates of a capacitor.
- `"only": "2d"` or `"only": "3d"` keeps a node to one of the two looks, such as a board that a drawing does not need.
- An outline carried along a path is a `sweep`: beams that bend, ducts, rails.
- A label that names a part belongs beside it, with a thin `line` to it. Words that cover each other are reported.
- Say in `about` what a part is and what it does here. Readers see it when they click the part, and assistants read it.

## The story

- Four to six beats. Each has one idea: what to look at, what happens, why.
- `{name}` is a live value and `{name:4}` has four digits. A formula works too: `{60*f:4|rpm}`.
- `[words](node)` points at a part. A value inside those square brackets is not filled in, so keep it outside.
- `set` moves parameters, `at` and `until` play a stretch of time, `view` turns the scene or comes closer (`"at": "node", "zoom": 1.8`), and `focus` lets the rest fade.
- `show` names the plots, equations, parameters and readouts that stand beside the scene in this beat. A readout goes by its formula. Name only what the text sends the reader to, mostly one thing. Without `show` the reader gets the controls of the parameters that the beat changes; `[]` shows nothing.
- Set every parameter that the text relies on. The reader may have changed it.
- Write for someone who reads English as a second language. Short sentences, common words, and the name of the thing instead of "it". DESIGN.md has the rules.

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
- The scene waits at `at`, or at 0, and then plays to `until`. If the answer is a change of a setting, or the block has no time, put the values from before the choice in `ask.set`. The `set` of the beat comes after it.
- A `reply` explains. For a wrong option say which idea it comes from and what the scene shows instead. Do not scold, and do not write "Right" or "Wrong": the block does that.
- Nothing may give the answer away before the choice. The title, `say` and what `show` names stay hidden until then. You look after the rest: a live value in the question, a label or an arrow in the scene, and the `title` and `about` of the block. Keep parts that tell too much out of `focus`, or hide them with a parameter in `ask.set`.
- Exactly one option has `"right": true`. The question names all of its options or none.
- `pnpm stem render file.json --beat <id>` draws the end of the beat. For the moment of the question use `--t` with the value of `at`, and `--set` with the values of `ask.set`.
- An assistant sees the question and the choice in `stem_read`. While it waits, give a hint and not the answer.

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
- "What happens if" is a change of a parameter. Show it with `stem_control`, and do not only describe it.
