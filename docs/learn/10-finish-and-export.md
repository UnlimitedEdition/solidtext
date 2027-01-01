# Look, weight and export

## Material

These clauses come after `color`, in this order. All of them are optional.

| Clause | Meaning |
|---|---|
| `material(metal, rough)` | Both from 0 to 1. Metal 1 and rough 0.3 is polished steel |
| `material(metal, rough, opacity)` | The third value makes glass: 0.3 is clear, 1 is solid |
| `glow(strength)` | From 0 to 1, for screens and lamps |
| `density(7850)` | Kilograms per cubic metre, for the weight in the parts list |

```solidtext
solidtext 0.6;
scene Display {
  part base = box(400mm, 60mm, 400mm) color #33414a at(0mm, 30mm, 0mm);
  part steel = cylinder(60mm, 120mm, 64) color #c5ccd0 material(1, 0.25) density(7850)
    at(-80mm, 120mm, 40mm);
  part light = sphere(50mm, 48) color #ffd27a glow(0.9) at(90mm, 110mm, 40mm);
  part glass = box(380mm, 300mm, 380mm) color #a9cfdb material(0, 0.1, 0.25)
    at(0mm, 211mm, 0mm);
}
```

## The full order inside a part

shape, holes or edge, color, material, glow, density, at, rotate, spin. Only the shape and the color are required.

## Get the file

In the editor, press **Download GLB** or **Download STL**. From the command line:

```text
node bin/solidtext.mjs build display.solid -o display.glb
node bin/solidtext.mjs build display.solid -o display.stl
node bin/solidtext.mjs parts display.solid -o parts.csv
node bin/solidtext.mjs render display.solid -o display.png
```

| Use | File |
|---|---|
| Website, Blender, game engine | GLB, in metres, with color and material |
| 3D printing | STL, in millimetres, Y up, shape only |
| Ordering and cutting | CSV parts list |

For printing, turn the model in the slicer so that Y points up. Separate parts that overlap are not merged. To print one piece, put them in a `union` block, as in [lesson 6](06-holes-and-edges.md).

## Where next

- [Language reference](../language.md): every rule and limit
- [Examples](../examples.md): complete programs to change
- [Errors](../errors.md): what each message means
- [Command line](../cli.md) and [JavaScript API](../api.md)
