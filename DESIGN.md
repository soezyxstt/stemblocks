# Design

How StemBlocks looks, and why. Read this before you change the site, the block UI or the look of a model.

## The idea

A block is a machine on a workbench with its drawing beside it. The model is the only bright thing on the screen. Everything around it is grey, quiet and exact, like the panel of an instrument.

## Rules

1. **The model carries the colour.** The page and the controls use the ground, ink and one step of grey between them. No coloured buttons, no tinted cards, no gradients, no glow, no soft shadows.
2. **A copper underline moves the figure.** Words with it take the model to a moment, a setting or a part. Nothing else on the page is copper, and no ordinary link has it.
3. **Colour in a model has a meaning.** Copper marks what matters and what is cut. Hot, cold, force, velocity, acceleration, moment, field and current each have a tone of their own (`tone` in the document). Do not use a tone as decoration.
4. **Size makes the order, not weight.** Headings are regular weight. Bold is for measured values, names in the scene and the short titles above a paragraph.
5. **Names and measuring lines are cased.** A crisp outline in the colour of the page keeps them readable on metal, as on a map.
6. **Motion shows a change.** The model moves because time runs, a setting changed or a part came off. The page itself does not move.
7. **No cards.** Space and a hairline separate things. A filled box holds something to operate or code, nothing else.

## Values

| | Light | Dark |
| --- | --- | --- |
| Ground | `#f2f3f1` | `#15191a` |
| Ink | `#1c2123` | `#e6eaea` |
| Second text | `#566066` | `#9ba7ab` |
| Hairline | `#d3d8d6` | `#333b3e` |
| Filled box | `#e6e9e6` | `#20272a` |
| Copper underline | `#c4491b` | `#ff8a5c` |

- Type: B612 and B612 Mono, drawn for the screens of a cockpit. Formulas are in STIX Two or the nearest serif.
- Space: steps of 4 px, and 2 px inside a control. Corners: 6 px, less inside.
- Text on its ground has a contrast of at least 4.5 to 1.

The block takes its colours from the names shadcn/ui uses (`--background`, `--foreground`, `--primary` and so on), so in your project it looks like your project. The values above are those of this site.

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
