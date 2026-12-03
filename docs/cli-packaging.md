# CLI packaging

The CLI ships from `dist/tl.mjs`, built once with `npm run bundle:cli`. Run it with Node.js 22 or later. `npm run sea:cli` embeds that bundle in the current platform's Node single-executable application. Release builds run on native Node 22 runners for each supported OS and architecture.

The CLI entry loads the terminal client, Ink, and Yoga through static imports. Keeping those imports in one ESM graph avoids an esbuild initialization cycle around Yoga's inlined WASM. Release bundles disable Ink's development tooling and use the bundled ws implementation without native add-ons.

Node 22 runs the injected SEA entry point as CommonJS with built-in-only `require()`. The bootstrap reads `tl.mjs` from the SEA asset store, imports it from a `data:` URL, then calls the bundle's exported `main(process.argv.slice(2))`. It disables code caching because the bootstrap uses dynamic import, and disables snapshots so startup runs when the executable is invoked. The account worker uses its own embedded ESM `data:` URL. Both modules load only Node built-ins at runtime.

`scripts/sea-cli.mjs` creates the preparation blob with the same Node binary it copies and injects `NODE_SEA_BLOB` with `postject`. It writes one platform-specific executable under `dist/` with the name `tl-win32-x64.exe`, `tl-linux-x64`, `tl-linux-arm64`, `tl-darwin-arm64`, or `tl-darwin-x64`. macOS builds remove the copied Node signature before injection and apply an ad hoc signature afterward. Windows signature removal is attempted when `signtool.exe` is available. Node documents this Windows step as optional.

The repository's local `test/` directory is gitignored. If supplied `.js` tests are present and use CommonJS, a local `test/package.json` containing `{"type":"commonjs"}` restores their package scope under the root ESM package.
