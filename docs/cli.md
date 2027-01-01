# Solidtext command line

Two programs with the same commands. With Node 22 or newer, from a copy of the repository:

```
node bin/solidtext.mjs <command> <file.solid> [options]
```

As a native program, which needs nothing else to run and starts much faster. Build it with Rust 1.80 or newer:

```
cargo install --git https://github.com/UnlimitedEdition/solidtext solidtext
solidtext <command> <file.solid> [options]
```

Use `-` as the file to read the program from standard input.

| Command | Result |
|---|---|
| `check model.solid` | Parts, triangles, bounds, volume and parameters, or the first error with a hint |
| `check model.solid --json` | The same as one line of JSON |
| `build model.solid -o model.glb` | GLB for the web, Blender and AR; metres |
| `build model.solid -o model.stl` | Binary STL for 3D printing; millimetres, Y up, whole scene in one file |
| `render model.solid -o model.png` | Preview picture, no graphics card needed |
| `parts model.solid -o parts.csv` | Parts list with quantity, dimensions, pipe length and weight |

## Options

| Option | For | Meaning |
|---|---|---|
| `--set name=value` | all | Change a `param`; repeat for more. Lengths need a unit: `--set width=1600mm` |
| `--force` | build, render, parts | Replace an existing file |
| `--time 2` | build | Pose of `spin` parts at that time. Negative: `--time=-1` |
| `--size 900x600` | render | Picture size |
| `--view iso` | render | `iso`, `front`, `side` or `top` |
| `--comma` | parts | Decimal commas and semicolons, for spreadsheets that expect them |

Exit code 0 is success, 1 an error in the program or a file, 2 wrong usage.

## Check as JSON

A correct program:

```json
{"file":"flange.solid","ok":true,"errors":[],"stats":{"scene":"Flange","parts":1,"triangles":1440,"bounds":[[-110,-9,-110],[110,9,110]],"volume":506379.4,"parameters":[{"name":"bolts","kind":"scalar","value":8,"raw":"8"}]}}
```

A mistake:

```json
{"file":"plate.solid","ok":false,"errors":[{"code":"G_PROFILE","line":2,"column":11,"message":"Hole 0 crosses or touches the outer contour.","hint":"Hole 0 fits with a radius of at most 49.99mm, or move it away."}],"stats":null}
```

Lengths are millimetres. `volume` adds up the parts, so overlapping material counts more than once. Error codes are explained in [errors.md](errors.md).
