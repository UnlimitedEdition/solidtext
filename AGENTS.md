# Instructions for coding agents

Solidtext is a text language for 3D models. Programs end in `.solid`.

## When asked to make or change a model

1. Read [docs/language.md](docs/language.md). It is one page and complete. Do not guess syntax from other languages.
2. Start from the closest program in [docs/examples.md](docs/examples.md).
3. Use `param` for every size or count the user may want to change.
4. Run `node bin/solidtext.mjs check model.solid --json`. On an error, repair only the reported place, using `hint`, and check again. See [docs/errors.md](docs/errors.md).
5. Compare `stats.bounds` with the requested size in millimetres, then look at `node bin/solidtext.mjs render model.solid -o model.png`.
6. Deliver with `build model.solid -o model.glb` or `.stl`.

Separate parts that overlap are not merged. For one solid, as 3D printing needs, put them in `part name = union { ... } color #rrggbb;`, and check that `stats.pieces` is what you expect.

## When asked to change this repository

- The core is in `rust/`. Run `cargo test` there, then `rust/build-wasm.sh`, then `npm test`. Keep dependencies to the two small ones in `Cargo.toml`.
- `reference/` is the older JavaScript version. It is used only to check the Rust core, and does not get new features.
- Never change what an older dialect accepts or produces. See [CONTRIBUTING.md](CONTRIBUTING.md).
- After editing `rust/`, `renderer/`, `docs/` or `web/`, rebuild the editor: `npm install && npm run build` in `web/`.
