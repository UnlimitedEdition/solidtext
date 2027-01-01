# Changelog

## Not released yet

- Words from other tools now lead to the right word here: `cube` to `box`, `translate` to `at`, `color red` to `#ff0000`, inches to millimetres. Before, `cube` suggested `tube`.
- For contributors: how the code works, good first tasks, and forms for issues.

## 0.6.0-alpha.2

- The core is now written in Rust. It runs as a native program without Node, and as WebAssembly in Node and in the editor. Programs, results and error messages are the same: thousands of damaged programs are compared with the older version in every test run.
- JavaScript: `partsCSV(rows)` is replaced by `toCSV(source)`, and there is a new function `patch(source, params)`.

## 0.6.0-alpha.1

First public version.

- The language is called Solidtext and its files end in `.solid`. It was developed as Geo64; programs that start with `geo64` instead of `solidtext` still work.
- Dialect 0.6: up to 20,000 parts, `pipe` with real bends, glass, `glow`, and `density` for weights in the parts list.
- Dialect 0.5: conditions, comparisons, more math, `sphere`, `cone`, `chamfer`, `fillet`.
- Dialect 0.4: through holes and `material`.
- Command line: `check`, `build` (GLB, STL), `render` (PNG), `parts` (CSV).
- Editor that runs from one offline HTML file.
