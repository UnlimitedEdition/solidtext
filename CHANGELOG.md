# Changelog

## Not released yet

- Dialect 0.8: `fillet(radius, steps)` after a `union` block rounds the joints between its solids, also where pipes cross at any angle, in corners of three walls, and where a joint ends at a face.
- Errors in `cut`, `union`, `intersect` and rounded joints name the two solids and the place where they fail. For a joint the hint gives a smaller radius that was tried and works, or says that a smaller one does not help. `check --json` has the same in `solids` and `near`.
- Rounded joints rarely fail now at a single radius while slightly smaller and larger ones work: 5 of 1098 in our test, 61 before.
- Dialect 0.7: `cut`, `union` and `intersect` for any shapes, also inside each other, in groups and in repeats. The result is one closed solid, proven like every other shape. Faces in one plane join without a seam, and a tool that ends at a face leaves no skin.
- Dialect 0.7: holes along X and Z on every shape, with `holeX`, `holeZ`, `holesX` and `holesZ`.
- Dialect 0.7: `revolve` for hollow turned parts and slices, `thread` with the ISO metric profile, `spring` and `knurl`. Corners of `extrude` and `revolve` profiles can be rounded or cut with `fillet` and `chamfer`.
- `check --json` reports `pieces` for scenes with such parts. Programs in dialects 0.2 to 0.6 give the same results as before.
- Cutting and joining is about twice as fast, with exactly the same results. In the editor, solids that did not change since the last edit are not calculated again.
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
