# Contributing

Bug reports are the most useful contribution. Open an issue with the smallest `.solid` program that shows the problem, what you expected, and the output of `check --json`.

## Code

- Node 22 or newer. The language, command line and library have no runtime dependencies, and should stay that way.
- Run `npm test` before a pull request. Every fix needs a test that fails without it.
- A change to the language needs: a reason from a real model, the new words reserved only in a new dialect, every older program unchanged, and an update of [docs/language.md](docs/language.md).
- Error messages say where the mistake is and, when possible, give a repair in `hint`.

| Folder | Content |
|---|---|
| `compiler/` | text to plan: syntax, kinds, limits, hints |
| `runtime/` | plan to scene |
| `geometry/`, `standard-library/` | closed meshes, holes, pipes, math |
| `interchange/` | GLB export and parameter editing |
| `lib/`, `bin/` | library and command line |
| `renderer/`, `web/` | WebGL view and the editor; build with `npm install && npm run build` in `web/` |
| `site/` | the public site, made from `docs/`; build with `npm install && npm run build` in `web/` and then here |
| `demo/` | side-by-side demo with Three.js |
| `bench/` | tasks and grader for models written by language models |

By contributing you agree that your work is published under the [MIT license](LICENSE).
