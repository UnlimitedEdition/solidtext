# Solidtext JavaScript API

ES module, Node 22 or newer, no dependencies. Import from `lib/index.mjs` in a copy of the repository. The functions take the program as text and touch no files.

```js
import { readFileSync, writeFileSync } from 'node:fs';
import { check, toGLB, toSTL, toParts, partsCSV, renderPNG } from './lib/index.mjs';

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
| `renderPNG(source, { params, width, height, view, time })` | `Uint8Array`; `view` is `iso`, `front`, `side` or `top` |
| `toParts(source, { params })` | Array of rows: `name`, `shape`, `description`, `quantity`, `color`, `length`, `volume`, `density`, `mass`, `ids` |
| `partsCSV(rows, { decimalComma })` | The rows as CSV text |
| `compile(source, { params })` | The checked plan, before geometry |
| `build(source, { params })` | The scene with meshes |

- `params` maps names to text values with a unit, such as `{ width: '1600mm', bolts: 6 }`. A plain number is accepted only for a parameter without a unit.
- `errors[0]` has `code`, `line`, `column`, `message` and often `hint`. All functions except `check` throw an error with the same fields.
- `stats` has `scene`, `parts`, `triangles`, `bounds` (`[min, max]` in mm), `volume` (mm3) and `parameters`.
