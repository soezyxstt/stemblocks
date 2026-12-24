## What changes, and why

<!-- One or two sentences. Link the issue: Closes #123 -->

## How you checked it

<!-- Commands you ran, what you looked at, a picture before and after -->

## Checklist

Delete the lines that do not apply.

- [ ] `pnpm lint`, `pnpm typecheck` and `pnpm test` pass
- [ ] Every new behaviour has a test
- [ ] After a change in `spec.ts`: `packages/core/schema.json` is written again
- [ ] `pnpm changeset` for a change that users of a package can notice

For a block:

- [ ] `pnpm check` passes, and `checks` would fail if the physics were wrong
- [ ] I looked at every beat with `pnpm stem render <file> --beats`, in the 2D view as well
- [ ] There is a change worth trying in `apps/site/src/blocks.ts`, and a row in the README
- [ ] The words follow [DESIGN.md](https://github.com/soezyxstt/stemblocks/blob/main/DESIGN.md#words)
