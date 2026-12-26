# The StemBlocks site

Static pages, made with React Router in framework mode, Vite and MDX. Every address becomes an HTML file at build time, and the browser then takes over.

| Command | What it does |
| --- | --- |
| `pnpm dev` | The site, with pictures of all blocks drawn first where they are missing |
| `pnpm build` | Pictures, then the pages, then `dist` with the sitemap, `404.html` and `llms.txt` |
| `pnpm preview` | Serves `dist` |

`SITE_BASE` is the path below the domain (`/` by default, `/stemblocks/` for GitHub Pages). `SITE_ORIGIN` is the domain, for full links (`https://soezyxstt.github.io` by default). Both are read during the build.

## Routes

| Address | File |
| --- | --- |
| `/` | `src/routes/home.tsx` |
| `/docs`, `/docs/*` | `src/routes/docs.tsx`, with the pages from `content/docs/**/*.mdx` |
| `/blocks`, `/blocks/:id` | `src/routes/blocks.tsx`, `block.tsx`, with the documents from `/blocks/json` |
| `/elements`, `/elements/:type` | `src/routes/elements.tsx`, `element.tsx`, from `packages/core/src/spec.ts` |
| `/studio` | `src/routes/studio.tsx` loads `src/studio.tsx`, only in the browser. That file gives `@stemblocks/studio` what the site has |
| `/changelog` | `CHANGELOG.md` in the root, or those of the packages |
| `/skills` | `skills/stemblocks/SKILL.md` |

`/?b=id`, the old address of a block, leads to `/blocks/id`.

## Add a page to the docs

Make `content/docs/<folder>/<name>.mdx`. Its address is `/docs/<folder>/<name>`, and `index.mdx` is the folder itself. Nothing else has to be registered: the side navigation, the search, the sitemap and `llms.txt` follow.

```mdx
---
title: Units
description: One sentence. It stands below the title and in search results.
order: 20
group: Write a block
---
```

`group` is the heading in the side navigation. Pages are sorted by `order`, and a group stands where its first page stands. So give each group its own range of numbers. The title is the `h1`: start the text with `##`. `##` and `###` are listed under "On this page".

Links inside the site start with `/` and do not contain the base path: `[Elements](/elements)`.

### Code

A fence takes these words after its language, in any order:

| Word | What it does |
| --- | --- |
| `title="page.tsx"` or `file="page.tsx"` | Name of the file above the code |
| `{2,4-6}` | Marks lines |
| `diff` | Lines that start with `+` or `-` are marked, and the sign is taken off. Copying leaves out the old lines |
| `wrap` | Breaks long lines. Without it the code scrolls |
| `pm` | Tabs for pnpm, npm, yarn and bun. Write the command for pnpm: `add`, `add -D`, `dlx`, `install` and scripts are translated |
| `live` | Only for a whole document in `json`: runs it above its code |

### Components

They need no import.

| Component | What it does |
| --- | --- |
| `<Block id="gyroscope" hide={["story", "plots"]} />` | A live block of the library. `<Live>` is the same. `hide` takes the parts of `StemBlock`: title, views, keys, player, story, controls, readouts, plots, equations |
| `<Element type="spring" />` | The demo of an element, with controls and a snippet that follows them |
| `<Fields element="spring" />`, `<Fields section="params" />`, `<Fields common />` | A table of fields, made from `spec.ts`. Do not write such a table by hand |
| `<Note title="...">`, `<Note kind="care" title="...">` | Something to know, or something that can go wrong |
| `<Steps><Step title="...">...</Step></Steps>` | Steps in an order |
| `<TabGroup label="Framework"><Tab name="Next.js">...</Tab></TabGroup>` | The same thing in several ways |
| `<CodeBlock ...>` | See below |

Components that only the docs need go into `src/docs/components.tsx`. Every export of it can be used in MDX without an import, also in place of one of the table. If it runs a model, load it with `lazy()`, so that the other pages stay small.

## CodeBlock in a component

```tsx
import { CodeBlock, packages, snippet } from "../ui/code.tsx";

<CodeBlock file="page.tsx" code={snippet("tsx", `const a = 1;`, "{1}")} />
<CodeBlock code={packages(`pnpm add @stemblocks/react`)} />
<CodeBlock file="block.json" code={doc} lines={24} />
```

`snippet()` and `packages()` are coloured during the build, so their template must be plain: no `${}`. JSON may change while the page runs: give an object, or a text with `lang="json"`.

| Prop | What it does |
| --- | --- |
| `code` | A snippet, an object, or a text with `lang` |
| `file` | What stands above the code |
| `wrap` | Breaks long lines |
| `lines` | Shows so many lines first, with a button for the rest |
| `lit` | Lines to mark now, from 1 |
| `onLine` | Called with the line below the pointer, or null |
| `tools` | More buttons beside the copy button |

`Copy` from the same file is the copy button alone.

## For the studio

The Studio is the package `packages/studio`, and the desktop app uses it too. `src/studio.tsx` gives it a `Host`: the blocks, their pictures and the address for links. The header stays (3.5rem, `--bar`), the footer goes away on `/studio`. `/studio?block=id` asks for a block: `docOf(id)` in `src/blocks.ts` gives its document. `useTheme()` in `@stemblocks/studio/ui/theme` tells the theme. The colours are the variables in `packages/studio/src/styles/base.css`, and `.button`, `.tool`, `.menu`, `.sheet` and `.shade` are ready to use.

## Pictures

`scripts/stills.ts` draws every block and element in both themes with the painter of the library, into `public/stills` (not in git). `src/stills.ts` says which moment a card shows. The page of a block opens at its start, also while it loads, so the best moment may show the answer to its first question. An element gets its page from `spec.ts` by itself. Its demo is in `src/elements/demos.ts`: a new type without a demo shows its fields only.

## The pages

| Page | File | What it reuses |
| --- | --- | --- |
| Home | `src/home`: `machine.tsx` (the engine), `rig.ts` (how it comes apart), `agent.tsx`, `list.tsx`, `edit.tsx` | One engine for three chapters. Agent and edits call the real tools of `@stemblocks/core/agent` |
| Blocks | `src/routes/blocks.tsx`, `block.tsx` | `Wake` (`src/ui/wake.tsx`): a still that runs when it is pointed at. One at a time |
| Elements | `src/routes/elements.tsx`, `element.tsx` | Fields come from `spec.ts`. The demo of a new type goes in `src/elements/demos.ts`. Without one, its page shows the fields only |
| Changelog | `src/routes/changelog.tsx` | The `CHANGELOG.md` of each package, or the one in the root |
| Skill | `src/routes/skills.tsx` | `skills/stemblocks/SKILL.md` |

A new block needs nothing here: it gets a page, a still and a place in the search. Give it a moment for its still in `src/stills.ts`, and an edit worth trying in `src/blocks.ts`.
