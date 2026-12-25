# Security

## Report a problem

Please report it in private: [open a security advisory](https://github.com/soezyxstt/stemblocks/security/advisories/new). Do not open an issue.

Say what an attacker can do, and add the smallest document or page that shows it. One person maintains this project. You should get a first answer within a week. We agree with you on when to publish, and name you if you like.

The newest version and `main` get fixes. Older versions do not.

## Documents are untrusted data

A StemBlocks document can come from a stranger or from an AI model. The library treats it as data:

- A document has no place for code, HTML or a URL that is loaded. Unknown fields are errors.
- Formulas have a small language of their own. They are parsed and turned into closures. There is no `eval`, and a formula cannot reach the page, the network or any JavaScript object.
- Words are shown as text, not as HTML.

### Limits

A document that asks for too much is refused, or its run stops with a message. These limits exist so that a page does not hang:

| What | Limit |
| --- | --- |
| Text in a document | about 512,000 characters |
| Entries | 32,000, at most 40 levels deep |
| Nodes | 512, and 12,000 copies through `repeat` |
| Parameters, formulas, functions, events, checks, beats | 256 of each |
| Values with a differential equation | 1,200 |
| Lists | 32, with 2,000 values each and 4,000 together |
| Fields | 8 |
| Sand and soil as `grains` | 3 nodes, 1,200 grains each, and 24 million steps of a grain in a run |
| Own parts | 64, with 32 inputs, 64 formulas and 32 ports each. Written out, the document keeps all limits of this table |
| Own styles, colours, colour maps | 64, 32 and 16 |
| Work of a formula, a run and a drawing | counted, and stopped at a fixed amount |

The tests are in [limits.test.ts](packages/core/test/limits.test.ts).

### What the limits do not promise

- **They are not a time limit.** A document inside them can still make a slow phone stutter. The check of a hard document can take seconds. If you check documents from strangers on a server, use a separate process with a time limit and a memory limit.
- **They do not cover many documents.** Limit how many your page or server accepts.
- **A passed check is not a proof.** `check` tests units and the laws that the author wrote. A document can pass and still teach something wrong.
- **Words are not reviewed.** A document can hold false or rude text. Links that you render with `StemLink` can lead anywhere. Decide which links from strangers and assistants you show.

## Assistants

- The tools for a page (`stemTools`) can read and change the block on that page. They cannot reach anything else.
- The MCP server is meant to read files only below the folders given with `--root`, and to write only with `--write`. Give it a folder that holds nothing private.
- The text of a document reaches the assistant. A stranger can write instructions into it. Give an assistant that reads such documents no tool that could do harm.

## In scope

- A document that runs code, puts HTML into the page or loads a URL
- A document inside the limits that blocks a page for a long time, or one that gets around a limit
- A tool that reaches beyond its block
- A way for a pull request to reach a secret, a write token or the publishing job

## How the repository is protected

- Pull requests run with a read-only token and no secret. The one workflow that can write labels never runs their code.
- Actions are pinned to a commit. Dependabot proposes updates.
- npm packages are published without a stored token, and with provenance. [RELEASING.md](RELEASING.md) describes it.
