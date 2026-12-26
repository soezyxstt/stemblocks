# Releasing

For maintainers. All packages have the same version. [Changesets](https://changesets.dev) keeps the versions and the changelogs. The workflow [release.yml](.github/workflows/release.yml) does the work.

## A normal release

1. Pull requests with changesets reach `main`.
2. The workflow opens or updates the pull request **Version packages**. It has the new versions and changelogs.
3. In that pull request, move the entries under "Unreleased" in [CHANGELOG.md](CHANGELOG.md) to a heading with the version and the date.
4. Start the checks. GitHub does not run them on a pull request that a workflow made. Close it and open it again, and they run.
5. Merge. The workflow tests, builds and packs. If the environment `npm` has a reviewer, approve the job.
6. It publishes to npm with provenance, adds a tag for each package, and makes the GitHub releases.
7. Look at the packages on npm, and install one in an empty project.

The job that may publish does not build anything. It only takes the packed files from the job before. There is no npm token in this repository.

## The desktop app

The app has a version of its own, in `apps/desktop/src-tauri/Cargo.toml` and `apps/desktop/package.json`. Raise both, merge, and push the tag `desktop-v` with that version. The workflow [desktop.yml](.github/workflows/desktop.yml) builds the installers for Windows, macOS and Linux and puts them in a draft release with their checksums. Try them, then publish the draft.

The installers are not signed yet, so Windows and macOS warn before the first start. Signing needs a certificate for Windows and an Apple developer account.

## Set up once

A package must exist on npm before it can have a trusted publisher. So the first version goes out by hand.

1. Make the organisation `stemblocks` on [npmjs.com](https://www.npmjs.com/org/create), and switch on two-factor authentication.
2. Leave the version at 0.1.0, and add no changesets before this release. A changeset would raise the version. Nothing is published by the workflow, because the variable `NPM_PUBLISH` is not set.
3. On your own computer, from a clean `main`:

   ```sh
   pnpm install --frozen-lockfile
   pnpm typecheck && pnpm test && pnpm check && pnpm build
   npm login
   pnpm changeset publish
   git push --follow-tags
   ```

   Always publish through pnpm. The npm command does not apply `publishConfig`, and the package would point to files that are not in it.

4. On the same day, change the words that say "not on npm yet":

   - `ON_NPM` in `apps/site/src/release.ts` to `true`. The site, its docs and the Studio then show the npm commands.
   - The note and "In your own React project" in the README, and its section about the MCP server.
   - The first line under 0.1.0 in the changelog, and "nothing is on npm yet" in the roadmap.

   The READMEs inside the packages already speak as if they were on npm, because a published version cannot be changed. The command `npx stemblocks` belongs to `@stemblocks/core`. The bare name `stemblocks` on npm is not ours unless you reserve it, so the docs always say to install the package first.

5. On npm, open **Settings, Trusted publishing** of every package and add GitHub Actions:

   | Field | Value |
   | --- | --- |
   | Organization or user | `soezyxstt` |
   | Repository | `stemblocks` |
   | Workflow filename | `release.yml` |
   | Environment name | `npm` |
   | Allowed actions | also allow `npm publish` |

   npm deletes a new trusted publisher that is not used within two days. So do this when the next release is ready.

6. On GitHub, add the environment `npm` with yourself as reviewer, and limit it to `main`. Set the repository variable `NPM_PUBLISH` to `true`.
7. After the first release from the workflow, set **Publishing access** of each package to "Require two-factor authentication and disallow tokens".

A new package later needs steps 3 and 5 again.

## When something goes wrong

- **Publishing stopped in the middle.** Run the failed jobs again. Packages that are already on npm are left out.
- **A version is broken.** Do not remove it. Release a patch, and warn on the old one: `npm deprecate @stemblocks/core@0.1.0 "Use 0.1.1"`.
- **npm says that authentication failed.** Compare the names in step 5, letter by letter.

## Packages from a pull request

[pkg.pr.new](https://pkg.pr.new) can host the packages of each pull request, so people can try them before a release. Install its [GitHub app](https://github.com/apps/pkg-pr-new) for this repository, and set the repository variable `PREVIEW_PACKAGES` to `true`. It needs no secret.
