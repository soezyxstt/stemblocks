# StemBlocks Studio, the desktop app

The window shows `packages/studio`, the same Studio as on the site. This folder only adds what a computer has:

| Where | What |
| --- | --- |
| `src/host.ts`, `src/native.ts` | What the Studio gets from the app: blocks, files, agents, the whole screen |
| `src/voice.ts`, `src/voice.worker.ts` | Speech to text on the computer: Whisper base through `transformers.js`. The program is in the app, the weights are loaded once from Hugging Face at a pinned revision |
| `src-tauri/src/main.rs` | The window, files on the disk, links |
| `src-tauri/crates/agents` | The MCP server (`rmcp`) and one runner for each agent. No Tauri in it, so it can be tested alone |

```sh
pnpm --filter @stemblocks/desktop stills    # pictures of the blocks, once
pnpm --filter @stemblocks/desktop dev       # the app
pnpm --filter @stemblocks/desktop dev:web   # only the page, in a browser, without files and agents
pnpm --filter @stemblocks/desktop build     # installers
```

You need [Rust and the libraries of Tauri](https://tauri.app/start/prerequisites/).

## How an assistant works here

1. The page tells the MCP server which tools there are. They are in `packages/studio/src/ai/tools.ts`, and the assistant with a key uses the same ones.
2. A question starts the program of the agent, with the sign-in the person has in it. The app never reads that sign-in.
3. The agent calls a tool. The server hands the call to the page, and the page changes the open block.

Settings installs the programs and signs in to them, so a teacher needs no terminal. `runner/connect.rs` runs the installer of each maker, and passes on the sign-in page and the code that a person types. OpenCode asks its questions only in a terminal, so there the app starts its local server for a moment and uses that. Keys of providers are in the password store of the computer (`keyring`).

The server listens on `127.0.0.1` only, and each answer has a token of its own that ends with it. The agent gets no shell, no files, no web and none of the person's other MCP servers.

To try an agent without a window: `cargo run -p agents --example probe -- list`, or `probe -- claude haiku`. `probe -- setup '{"agent":"codex","act":"signIn"}' 20` signs in, and gives up after 20 seconds. With `PROBE_PICTURE=sketch.jpg` it asks what is in that picture, and `PROBE_EFFORT=low` sets the thinking level.
