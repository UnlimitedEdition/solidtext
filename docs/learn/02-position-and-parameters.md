# Position and parameters

## Where things are

The scene has three directions. **X** goes to the right, **Y** goes up and **Z** comes towards you. The floor is at Y = 0.

A box is centered on the origin, so half of it is below the floor until you move it. `at(x, y, z)` moves the center. To stand a 720 mm leg on the floor, move it up by half its height:

```solidtext
solidtext 0.6;
scene Leg {
  part floor = box(300mm, 4mm, 300mm) color #c9d2d6 at(0mm, -2mm, 0mm);
  part leg = box(60mm, 720mm, 60mm) color #8a6a4a at(0mm, 360mm, 0mm);
}
```

## Numbers the user can change

`param` gives a size a name. In the editor every parameter becomes a slider, and from the command line you can change it with `--set`.

`let` is a value calculated from others. Use it to keep parts together when a parameter changes:

```solidtext
solidtext 0.6;
scene Shelf {
  param width = 800mm;
  param height = 300mm;
  param depth = 250mm;
  let thickness = 20mm;
  let side = width / 2 - thickness / 2;

  part board = box(width, thickness, depth) color #b08d5b
    at(0mm, height + thickness / 2, 0mm);
  part left = box(thickness, height, depth) color #8a6a4a at(-side, height / 2, 0mm);
  part right = box(thickness, height, depth) color #8a6a4a at(side, height / 2, 0mm);
}
```

Change `width` and both sides follow, because their position is calculated from it.

## Rules

- A `param` holds one plain value such as `800mm` or `4`, not a calculation. Calculations go in `let`.
- `param` stands directly inside the scene, and before it is used.
- You can add and subtract values of the same kind. `800mm + 2` is an error, `800mm + 2mm` is not.
- Length divided by length gives a plain number. Length times length is not allowed.

## Try it

Add a `param back = 6mm;` and a thin back panel behind the shelf.
