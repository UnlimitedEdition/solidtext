# Solidtext JavaScript API

ES module for Node 22 or newer, with no npm dependencies. Import from `lib/index.mjs` in a copy of the repository. The work is done by the Rust core in `lib/solidtext.wasm`. The functions take the program as text and touch no files.

```js
import { readFileSync, writeFileSync } from 'node:fs';
import { check, toGLB, toSTL, toParts, toCSV, renderPNG } from './lib/index.mjs';

const source = readFileSync('docs/examples/table.solid', 'utf8');
const result = check(source);
if (!result.ok) console.error(result.errors[0]);
else writeFileSync('table.glb', toGLB(source, { params: { length: '1600mm' } }));
```

| Function | Returns |
|---|---|
| `check(source, { params })` | `{ ok, errors, stats }`. Does not throw on a wrong program |
| `toGLB(source, { params, time })` | `Uint8Array`, glTF 2.0 binary in metres |
| `toSTL(source, { params, time })` | `Uint8Array`, binary STL in millimetres |
| `renderPNG(source, { params, width, height, view, time })` | `Buffer`; `view` is `iso`, `front`, `side` or `top` |
| `toParts(source, { params })` | `{ rows, parts, mass, unweighed, pipe }`. Each row has `name`, `shape`, `description`, `quantity`, `color`, `length`, `volume`, `density`, `mass`, `ids` |
| `toCSV(source, { params, decimalComma })` | The parts list as CSV text |
| `patch(source, params)` | The program with new parameter values, changed nowhere else |
| `compile(source, { params })` | The checked plan, before geometry |
| `build(source, { params, previous })` | The scene with a mesh for every part. Equal shapes share one mesh, also with the `previous` scene |

- `params` maps names to text values with a unit, such as `{ width: '1600mm', bolts: 6 }`. A plain number is accepted only for a parameter without a unit.
- `errors[0]` has `code`, `line`, `column`, `message` and often `hint`. When solids in a block fail, `solids` has their names and `near` the place inside the block. All functions except `check` throw an error with the same fields.
- `stats` has `scene`, `parts`, `triangles`, `bounds` (`[min, max]` in mm), `volume` (mm3) and `parameters`.

## In the browser

`lib/core.mjs` has the same functions, without `renderPNG`, which is called `toPNG` there. Load the core once:

```js
import { load, check, toGLB } from './lib/core.mjs';
load(await (await fetch('./lib/solidtext.wasm')).arrayBuffer());
```

## From Rust

The core is an ordinary crate in the `rust` folder:

```rust
let scene = solidtext::open(source, &[("width".into(), "1600mm".into())])?;
let file = solidtext::glb::encode(&scene, 0.0)?;
```
