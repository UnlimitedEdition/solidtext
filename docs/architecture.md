# How the code works

For people who want to change Solidtext. To only use it, read the [lessons](learn/01-first-part.md).

## From text to file

```
source text
  params.rs     puts new parameter values into the text
  compiler.rs   words, syntax, kinds and work limits, then expansion into a flat list of parts
  scene.rs      builds each distinct shape once, gives every part a position
  kernel.rs     checks the arguments and makes the triangles of one shape
  mesh.rs       proves that the mesh is closed and measures it
  glb.rs, stl.rs, png.rs, bom.rs, json.rs   write the result
```

`open()` in `rust/src/lib.rs` runs the steps from text to scene. Both front ends call it: `main.rs` is the native command, `wasm.rs` is the WebAssembly used by Node (`lib/`) and by the editor (`web/`).

## The geometry files

| File | Content |
|---|---|
| `kernel.rs` | every shape, and the choice between plain, perforated and edge-treated |
| `perforated.rs` | plates and profiles with through holes along Y |
| `rounded.rs` | chamfers and fillets |
| `solid.rs` | cut, union, intersect and holes along X and Z: the order of the steps, and the checks after each one |
| `boolean.rs` | where two solids pass through each other, and what stays |
| `blend.rs` | the path of a ball along the joint of two solids, and the solid that rounds it |
| `faces.rs` | clean flat faces from the result |
| `turned.rs` | `revolve`, `thread`, `spring`, `knurl` |
| `pipe.rs` | a round section along a path, with bends |
| `profile.rs` | triangles for one simple outline |
| `predicates.rs` | exact answers to "left or right of this line?", so rounding cannot break a shape |
| `normals.rs` | shading only; never changes the shape |

## Rules that hold everywhere

- **Every shape is checked.** `make()` in `kernel.rs` passes every mesh through `inspect()` in `mesh.rs`. A shape that is not closed is an error, never a warning.
- **Old programs do not change.** The first line of a program names its dialect. A new word is reserved only from the dialect that adds it: see `reserved()` in `compiler.rs`.
- **Work is limited before it is done.** The compiler counts parts and steps, so a program from a stranger cannot hang the computer.
- **The same file on every system.** Math goes through `libm`, not the operating system.
- **Errors help.** An error has a code, a place and, when possible, a repair. Repairs are in `hints.rs`; a hint never changes what is accepted.

## Adding a shape

1. `compiler.rs`: its argument kinds in `signature()`, and its name in a list that belongs to the new dialect, used by `reserved()` and by the shape check in the parser.
2. `kernel.rs`: a function that returns a `Mesh`, and a line in `construct()`.
3. `hints.rs`: how it is written, in `usage()`. `bom.rs`: how the parts list describes it, in `describe()`.
4. `docs/language.md`: one row in the table of shapes.
5. Tests: the right size and volume, each refused argument, and an older dialect where the name is still free.

`box` is the smallest example to copy; `pipe` is the newest.

## Tests

| Command | Checks |
|---|---|
| `cargo test` in `rust/` | the core alone; `solids_random.rs` compares random cuts with a separate calculation, and more with `ROUNDS=20000` |
| `npm test` | language, shapes, files, documentation, and the Rust core against the older version in `reference/` |

`npm test` uses `lib/solidtext.wasm`. Run `rust/build-wasm.sh` first, or you are testing the old core.
