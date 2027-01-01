# Contributing

Bug reports are the most useful contribution. Open an issue with the smallest `.solid` program that shows the problem, what you expected, and the output of `check --json`.

You do not need to write Rust to help: a model you could not make, or a new example, is just as useful.

## Good first tasks

| Task | Where | You need |
|---|---|---|
| A new example: a bracket, a bench, a machine guard | `docs/examples/`, `docs/examples.md` | Solidtext only |
| The quick guide in your language | copy `docs/guide.md` | Solidtext only |
| Syntax colors for VS Code or another editor | a new folder, from the words in `reserved()` | JSON |
| More repairs for words people bring from other tools, as `cube` and `translate` have now | `rust/src/hints.rs` | a little Rust |
| An exporter for OBJ or 3MF | next to `rust/src/stl.rs` | Rust |
| A box that runs into the bore of a tube and cannot be rounded, and other ideas from [four agents' notes](docs/agent-review.md#what-to-improve-first) | `rust/src/solid.rs`, `rust/src/blend.rs` | Rust |

Open an issue first if the task takes more than an evening, so that two people do not do the same.

## Code

Start with [how the code works](docs/architecture.md): the path from text to file, and the steps for adding a shape.


- The core is Rust 1.80 or newer, in `rust/`: `cargo test` and `cargo clippy` there. It has two small dependencies and should not get more without a strong reason.
- After a change in `rust/`, run `rust/build-wasm.sh`. It updates `lib/solidtext.wasm`, which Node and the editor use.
- Run `npm test` (Node 22 or newer) before a pull request. Every fix needs a test that fails without it.
- A change to the language needs: a reason from a real model, the new words reserved only in a new dialect, every older program unchanged, and an update of [docs/language.md](docs/language.md).
- Error messages say where the mistake is and, when possible, give a repair in `hint`.

| Folder | Content |
|---|---|
| `rust/` | the core: language, geometry, files and the native program |
| `lib/`, `bin/` | JavaScript library and command line on top of the core |
| `reference/` | the older JavaScript version, used only to check the core |
| `renderer/`, `web/` | WebGL view and the editor; build with `npm install && npm run build` in `web/` |
| `site/` | the public site, made from `docs/`; build with `npm install && npm run build` in `web/` and then here |
| `demo/` | side-by-side demo with Three.js |
| `bench/` | tasks and grader for models written by language models |

By contributing you agree that your work is published under the [MIT license](LICENSE).
