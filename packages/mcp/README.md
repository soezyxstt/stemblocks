# @stemblocks/mcp

An MCP server for [StemBlocks](https://github.com/soezyxstt/stemblocks). With it, an assistant can write a physics model as a JSON document, check its physics, look at it, and change it. The assistant does not need the StemBlocks repository.

**This package is not on npm yet.** `npx @stemblocks/mcp` will work after the first release. Until then, run it from a clone.

## Run it from a clone

You need Node 22.18 or later, and pnpm.

```sh
git clone https://github.com/soezyxstt/stemblocks.git
cd stemblocks
pnpm install
node packages/mcp/src/cli.ts --help
```

There is nothing to build. In the examples below, replace `/path/to/stemblocks` with the folder of your clone, and `/path/to/documents` with the folder that holds your documents. Use absolute paths.

After the release, write `"command": "npx"` and `"args": ["-y", "@stemblocks/mcp", ...]` instead.

## Set it up

### Claude Code

```sh
claude mcp add stemblocks -- node /path/to/stemblocks/packages/mcp/src/cli.ts --root /path/to/documents
```

### Codex

```sh
codex mcp add stemblocks -- node /path/to/stemblocks/packages/mcp/src/cli.ts --root /path/to/documents
```

Or write it in `~/.codex/config.toml`:

```toml
[mcp_servers.stemblocks]
command = "node"
args = ["/path/to/stemblocks/packages/mcp/src/cli.ts", "--root", "/path/to/documents"]
```

### Cursor

In `.cursor/mcp.json` of your project, or in `~/.cursor/mcp.json` for all projects:

```json
{
  "mcpServers": {
    "stemblocks": {
      "type": "stdio",
      "command": "node",
      "args": ["/path/to/stemblocks/packages/mcp/src/cli.ts", "--root", "${workspaceFolder}"]
    }
  }
}
```

### VS Code

In `.mcp.json` at the top of your workspace:

```json
{
  "mcpServers": {
    "stemblocks": {
      "type": "stdio",
      "command": "node",
      "args": ["/path/to/stemblocks/packages/mcp/src/cli.ts", "--root", "/path/to/documents"],
      "tools": ["*"]
    }
  }
}
```

An older set-up with `.vscode/mcp.json` has the same entry, but under `servers` instead of `mcpServers`.

### Claude Desktop

Open the file `claude_desktop_config.json`. On macOS it is in `~/Library/Application Support/Claude/`, on Windows in `%APPDATA%\Claude\`, and on Linux in `~/.config/Claude/`. Then start Claude Desktop again.

```json
{
  "mcpServers": {
    "stemblocks": {
      "command": "node",
      "args": ["/path/to/stemblocks/packages/mcp/src/cli.ts", "--root", "/path/to/documents", "--write"]
    }
  }
}
```

`--write` helps here, because the app has no file tools of its own.

### HTTP

```sh
node packages/mcp/src/cli.ts --http 3900 --root /path/to/documents
```

The server then speaks Streamable HTTP at `http://127.0.0.1:3900/mcp`.

## Options

| Option | What it does |
| --- | --- |
| `--root <folder>` | Documents may be read below this folder. You can give it more than once. Without it, that is the folder the server is started in |
| `--write` | Lets `stem_patch` write files below these folders, when it is asked to |
| `--http <port>` | HTTP on this machine instead of stdio |
| `--timeout <seconds>` | The longest time for one document, 20 by default |

## What it offers

| Tool | What it does |
| --- | --- |
| `stem_guide` | Explains the format: how to write a block, each section, each node type, formulas |
| `stem_blocks` | Finds a bundled block by topic, and reads one |
| `stem_check` | Checks names, units, numbers, physics and layout |
| `stem_render` | Draws a moment, a story beat, the whole story or several moments, as an image |
| `stem_describe` | Tells in words what a document holds |
| `stem_compute` | Works out formulas of the model, for any time and any parameters |
| `stem_patch` | Changes a document with a JSON Merge Patch, if the result passes the check |

A tool takes the document as `path`, as `document` (the JSON itself), or as `block` (the id of a bundled block).

Resources: `stemblocks://skill`, `stemblocks://schema`, and `stemblocks://blocks/<id>` for each block. Prompts: `explain_phenomenon` and `review_block`.

`stem_render` has no output schema. Some clients show the model only the structured part of an answer, and the image could then be lost.

## What it may do on your machine

- It reads only `.json` files below the folders you allow. Links are followed first, so a link cannot lead outside.
- Without `--root`, it uses the folder it is started in. If that is your whole home folder or the whole disk, it uses no files at all.
- It writes only with `--write`, and only when a call has `save_to`. It makes a new file, or replaces the file that was read. It never replaces another file.
- It opens no network connection. With `--http` it listens on 127.0.0.1 only, and refuses requests with a foreign `Host` or `Origin`, so a web page cannot reach it. There is no password: other programs on your machine can use it while it runs.
- A document is data and holds no code. Each one is worked on in a separate thread, which is stopped when the time is over. Two documents are worked on at once, and the server answers other questions in the meantime.

## Work on it

```sh
node --test "packages/mcp/test/*.test.ts"
```

To test a packed and installed package, set `STEMBLOCKS_MCP` to its `dist/cli.mjs`. Licence: MIT.
