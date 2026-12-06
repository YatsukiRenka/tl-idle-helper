# CLI packaging

The CLI ships from `dist/tl.mjs`, built once with `npm run bundle:cli`. Run it with Node.js 22 or later. `npm run sea:cli` embeds that bundle in the current platform's Node single-executable application. Release builds run on native Node 22 runners for each supported OS and architecture.

The CLI entry loads the terminal client, Ink, and Yoga through static imports. Keeping those imports in one ESM graph avoids an esbuild initialization cycle around Yoga's inlined WASM. Release bundles disable Ink's development tooling and use the bundled ws implementation without native add-ons.

Node 22 runs the injected SEA entry point as CommonJS with built-in-only `require()`. The bootstrap reads `tl.mjs` from the SEA asset store, imports it from a `data:` URL, then calls the bundle's exported `main(process.argv.slice(2))`. It disables code caching because the bootstrap uses dynamic import, and disables snapshots so startup runs when the executable is invoked. The account worker uses its own embedded ESM `data:` URL. Both modules load only Node built-ins at runtime.

`scripts/sea-cli.mjs` creates the preparation blob with the same Node binary it copies and injects `NODE_SEA_BLOB` with `postject`. It writes one platform-specific executable under `dist/` with the name `tl-win32-x64.exe`, `tl-linux-x64`, `tl-linux-arm64`, `tl-darwin-arm64`, or `tl-darwin-x64`. macOS builds remove the copied Node signature before injection and apply an ad hoc signature afterward. Windows signature removal is attempted when `signtool.exe` is available. Node documents this Windows step as optional.

The repository's local `test/` directory is gitignored. If supplied `.js` tests are present and use CommonJS, a local `test/package.json` containing `{"type":"commonjs"}` restores their package scope under the root ESM package.

## Updates

All three install forms run the same `tl.mjs`, so an update is only that file. The TUI looks for the newest `cli-v*` release at start and every six hours; `tl update` does the same on demand. A download is checked against the release's `SHA256SUMS`, imported once to confirm that it exports `main` and the expected `version`, and kept as `<home>/updates/tl-<version>.mjs`. Every start imports the newest kept bundle above its own version from a file URL and hands its arguments over; a bundle that fails to import is renamed to `*.bad` and the running version carries on. After a confirmed download the TUI stops its workers, unmounts, and hands over in the same process. Update requests go through `node:https` with an agent that reads `HTTPS_PROXY` and `NO_PROXY` (Node 22.21 and later), try network failures three times, and leave the game connection direct. `TL_NO_UPDATE=1` turns all of this off. The smoke test sets it and checks the hand-over separately.

## Releasing

1. Set the version with `npm version <x.y.z> --no-git-tag-version` and write the notes to `docs/cli-release-notes/<x.y.z>.md`.
2. On `main`, push the tag `cli-v<x.y.z>`. The workflow `.github/workflows/cli-release.yml` builds `tl.mjs` and the five executables, runs the smoke tests, and creates the GitHub release with `SHA256SUMS`. The release is never marked latest: the userscript's update check reads `releases/latest`, which must stay a userscript release (`v<x.y.z>`).
3. The same workflow publishes `tl-idle-helper` to npm through trusted publishing (OIDC): the package trusts this repository's `cli-release.yml` on npmjs.com, so the job needs no token and no 2FA prompt, and npm attaches provenance. A new version can take a few minutes to show up in the registry. The job copies `docs/npm-readme.md` over `README.md` before publishing, so the npm page shows the CLI readme; the repository README leads with the userscript. npm takes the readme only from a published version, so a readme change shows up there with the next release.

