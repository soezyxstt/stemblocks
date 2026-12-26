# Design

How StemBlocks looks, and why. Read this before you change the site, the block UI or the look of a model.

## The idea

A block is a machine on a workbench with its drawing beside it. The model is the only bright thing on the screen. Everything around it is grey, quiet and exact, like the panel of an instrument.

## Rules

1. **The model carries the colour.** The page is neutral grey without a tint, in clear steps: ground, raised, filled box, hairline. The one main action is a copper button, and all other controls use the ground and ink. No tinted cards, no gradients, no glow, no soft shadows.
2. **A copper underline moves the figure.** Words with it take the model to a moment, a setting or a part. No ordinary link has it. The only other copper on the page is the main button.
3. **Colour in a model has a meaning.** Copper marks what matters and what is cut. Hot, cold, force, velocity, acceleration, moment, field and current each have a tone of their own (`tone` in the document). Do not use a tone as decoration.
4. **Size makes the order, not weight.** Headings are regular weight. Bold is for measured values, names in the scene and the short titles above a paragraph.
5. **Names and measuring lines are cased.** A crisp outline in the colour of the page keeps them readable on metal, as on a map.
6. **Motion shows a change.** The model moves because time runs, a setting changed or a part came off. Around a block nothing else moves. The site has more freedom: see [Motion on the site](#motion-on-the-site).
7. **No cards.** Space and a hairline separate things. A filled box holds something to operate or code, nothing else.

## One thing at a time

The reader has weak basics and finds pictures in space hard. So the screen holds what is needed now, and the rest is one click away.

- **At rest** a block shows the scene, the player, what it is about and the controls. Values, plots and equations are behind one line of text below them.
- **In the story** the words are on the left, and on the right stands only what the beat names in `show`. On a phone it comes below the words. The steps (Back, Next, Close) are above the words, so they stay in place whatever the length of a text.
- **On a phone** the way into the story stands right below the scene, then what the block is about, then the controls. The scene stays in sight and takes at most half of the window. After a tap the page moves just enough to have the new words clear of it. A question that does not fit below the scene gets the window, because the scene stands still then, and it starts right below the scene, with no half of a button above it. The page follows while the words and the scene still change their height, until the reader touches it. After a drawing the chart comes first, with the real curve running over the line, and the reply below it comes along where there is room for both. The scene stays above them, as low as it has to be and without its key, because it moves with the curve. Only where less than 130 px would be left it goes. A story that plays on by itself takes the page along, until the reader has scrolled its words away. After a choice the option and its reply stand there together. Where they do not fit, the reply comes and says what was chosen. Below the answer Next stands a second time. Names of moments under the time bar stand there whole or not at all.
- **A question comes first** where a beat has an `ask`. The scene stands still, and the title and all that could answer it are out of sight. The options are plain filled boxes, all alike. Next is always open, but it is quiet while a question waits.
- **After the choice** the scene runs. The chosen option gets an outline in ink and the words "Your choice", the reply begins with "Right." or "Not this one.", and the text of the beat follows. No green, no red, no score: a wrong guess is a good start.
- **A pinned setting** is the same drawing, paler, and only where it differs. It has no colour, no names and no box of its own: dashes in a chart, a Δ in the second text colour beside a value, and one line of words below the scene. Where it would only cover the model, it stays out of the scene. Pin is a quiet button beside Reset.
- **A drawing is an answer too.** The chart stands in the question, with its future blank and "Draw here" in it, and stays in the same place afterwards. The reader's line is ink. After Check it turns to quiet ink, and the real curve runs over it in its own colour. The reply gives no "Not this one.", because a line is rarely all wrong.
- **The picture has three seats:** in the page, over the whole window, and in a small box in a corner. It is always the same picture, and only a reader moves it. The place it leaves in the page stays open, says where the picture went and has the way back. The box is the ground with a line in quiet ink, without a shadow.
- New things appear below or beside what is there. Nothing that the reader is using moves.

## Values

| | Light | Dark |
| --- | --- | --- |
| Ground | `#f6f6f6` | `#1b1b1c` |
| Ink | `#1c1c1e` | `#f1f1f1` |
| Second text | `#5a5a5e` | `#b0b0b4` |
| Hairline | `#d2d2d4` | `#464649` |
| Filled box | `#e8e8e9` | `#2d2d2f` |
| Main button | `#b93f17` | `#ff9361` |
| Copper underline | `#c4491b` | `#ff9361` |

- Type: B612, drawn for the screens of a cockpit. Code is in IBM Plex Mono (latin, weight 400, ligatures off), because B612 Mono draws round and square brackets almost alike. Formulas are in STIX Two or the nearest serif.
- Space: steps of 4 px, and 2 px inside a control. Corners: 6 px, less inside.
- Text on its ground has a contrast of at least 4.5 to 1.

The block takes its colours from the names shadcn/ui uses (`--background`, `--foreground`, `--primary` and so on), so in your project it looks like your project. The values above are those of this site.

## Motion on the site

What moves on the site is the subject itself: a machine, its text, or the place of a picture. Nothing fades in only because it was scrolled to.

- **The drawing comes from the model.** Trace the separated engine at build time. On first visit the pen works up from shaft to head, then marks the centre line. The first painted frame brings the metal up in the same order within 220 ms. Without scripts or with reduced motion show the complete drawing. Elsewhere show the starting instant, even when the gallery uses a later one.
- **Scrolling takes over from assembly.** Keep the displayed camera, turn by the shortest angle and stop automatic playback while the parts are open. Only a deliberate pointer move or a pause in scrolling chooses a detail. Respect the reader's player controls.
- **One great moment on each page.** On the first page the engine comes together on load, scrolling takes it apart, and an edit types itself and changes it. In the gallery a picture wakes when it is pointed at. From the gallery to a block the picture travels to its new place.
- **One live scene at a time** where there are many pictures. The others are stills that `apps/site/scripts/stills.ts` draws.
- **What can be taken says so, quietly.** The end of an arrow that a hand can move has a thin ring, with nothing to hover for. The ways it can go appear only while it is held.
- **The reader has priority.** Scrolling, dragging and clicking always win over a motion that runs by itself, and a scene that plays has its pause button beside it.
- **Two speeds.** `--quick` (0.14 s) answers a hand: hover, press, focus. `--step` (0.26 s) moves something to a new place. `--out` is for things that arrive, `--both` for things that go from one place to another. Longer motion belongs to the models only.
- Animate `transform`, `translate`, `scale` and `opacity`. Keep the room for what comes later, so nothing jumps.
- With `prefers-reduced-motion` there are no journeys: the engine is whole from the start, edits appear at once, and pictures stay still until somebody presses play.
- The theme changes behind an edge in the shape of the wave in the logo.

## Code on the site

Colours of code come from metals, not from an editor: steel for names of fields, patina for texts, brass for numbers, a quiet violet for words of the language. All of them are at least 4.5 to 1 on a filled box. They are the `--code-*` names in `packages/studio/src/styles/base.css`. A line that belongs to a part on the screen gets a bar in ink and one step of grey, never copper. Shiki colours code when the site is built. JSON that changes while the page runs uses the same classes (`apps/site/src/ui/json.ts`).

The largest type of the site is the first line of a page, up to 160 px. It is regular weight, like every heading.

## Logo

A block with rounded edges, cut in two by one sine wave, with the upper half lifted off. The wave crosses the whole block, and the gap reads as an S on its side. The cut face is copper, as in every model.

- `docs/logo-light.svg` and `docs/logo-dark.svg` hold the mark and the name, in B612 Bold.
- `apps/site/public/favicon.svg` has a wider gap and a higher wave. Use it at 32 px and below.
- On the page of the site the mark is grey (`apps/site/src/mark.tsx`), because copper has another meaning there.
- Do not turn it, close the gap, or put it in a box.

## Words

- Write for a student who reads English as a second language. Short sentences, common words, one idea in each.
- Name the thing, not "it". Say what a control sets: "Load position", not "Where it sits".
- A title says what the reader will understand: "The deepest sag is not under the load".
- Numbers in a text come from the model (`{name}`), never typed by hand.
- An error says what is wrong and what to do.
- British spelling. No em dashes.
