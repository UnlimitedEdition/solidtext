# Solidtext guide

Six short steps from one board to a pipe run. For a slower start with more examples, take the [ten lessons](learn/01-first-part.md). Paste each program into the editor, or run `node bin/solidtext.mjs check file.solid`.

## 1. A first part

Every program starts with the version and one scene. A part needs a name, a shape and a color. Y is up, sizes carry a unit, and a box is centered on the origin.

```solidtext
solidtext 0.6;
scene Shelf {
  part board = box(800mm, 20mm, 250mm) color #b08d5b;
}
```

## 2. Parameters and position

`param` is a number the user can change; the editor turns it into a slider. `let` is a value calculated from others. `at(x, y, z)` moves the center of the part.

```solidtext
solidtext 0.6;
scene Shelf {
  param width = 800mm;
  param depth = 250mm;
  let side = width / 2 - 10mm;

  part board = box(width, 20mm, depth) color #b08d5b at(0mm, 300mm, 0mm);
  part left = box(20mm, 290mm, depth) color #8a6a4a at(-side, 145mm, 0mm);
  part right = box(20mm, 290mm, depth) color #8a6a4a at(side, 145mm, 0mm);
}
```

## 3. Repeat

`repeat row(i, pickets)` builds its content once for every i from 0 to pickets - 1. Each copy gets its own name, such as `Fence/row[3]/picket`. `chamfer` cuts the edges.

```solidtext
solidtext 0.6;
scene Fence {
  param pickets = 12;
  param gap = 110mm;

  repeat row(i, pickets) {
    part picket = box(80mm, 900mm, 18mm) chamfer(3mm) color #c8b294
      at((i - (pickets - 1) / 2) * gap, 450mm, 0mm);
  }
  part rail = box(pickets * gap, 60mm, 30mm) color #a8916f at(0mm, 650mm, -24mm);
}
```

## 4. Holes, metal and weight

Holes go through the full height and must not touch the edge or each other. `material(metalness, roughness)` sets the look and `density` gives the weight in the parts list.

```solidtext
solidtext 0.6;
scene Flange {
  param bolts = 8;
  param circle = 75mm;
  let step = 360deg / bolts;

  part disc = cylinder(100mm, 20mm, 96)
    hole(40mm, 0mm, 0mm, 96)
    holes(i, bolts)(6mm, circle * cos(i * step), circle * sin(i * step), 32)
    color #9aa4a9 material(1, 0.35) density(7850);
}
```

## 5. Components and conditions

A `component` is your own building block with inputs; `instance` places it. `if name (condition) { }` adds parts only when needed, and `if(condition, a, b)` chooses a value.

```solidtext
solidtext 0.6;
scene Cabinets {
  param count = 3;
  param doors = true;

  component cabinet(w, finish) {
    part body = box(w - 4mm, 700mm, 500mm) color #e9e4da at(0mm, 350mm, 0mm);
    if front (doors) {
      part door = box(w - 8mm, 690mm, 20mm) color finish at(0mm, 350mm, 260mm);
    }
  }
  repeat row(i, count) {
    instance unit = cabinet(600mm, if(mod(i, 2) == 0, #5f7d6c, #d9cdb8))
      at((i - (count - 1) / 2) * 600mm, 0mm, 0mm);
  }
}
```

## 6. Pipes

`pipe(outer radius, inner radius, bend radius, segments, points...)` follows the points and makes the bends. The parts list shows its length, bends and weight.

```solidtext
solidtext 0.6;
scene Line {
  param radius = 30mm;
  param rise = 800mm;

  part run = pipe(radius, radius - 3mm, radius * 3, 48,
    0mm, 0mm, 0mm,
    0mm, rise, 0mm,
    1200mm, rise, 0mm,
    1200mm, rise, 900mm) color #2f7f9e density(7850);
}
```

## Shapes

| Shape | How to write it |
|---|---|
| box | `box(width, height, depth)` |
| cylinder | `cylinder(radius, height, segments)` |
| tube | `tube(outerRadius, innerRadius, height, segments)` |
| cone | `cone(bottomRadius, topRadius, height, segments)` |
| sphere | `sphere(radius, segments)` |
| extrude | `extrude(height, x1, z1, x2, z2, x3, z3, ...)` |
| lathe | `lathe(segments, radius1, y1, radius2, y2, ...)` |
| loft | `loft(segments, height, bottomRadius, topRadius, twist, layers)` |
| pipe | `pipe(outerRadius, innerRadius, bendRadius, segments, x1, y1, z1, ...)` |

## Order inside a part

shape, holes or chamfer/fillet, color, material, glow, density, at, rotate, spin. Only the shape and the color are required.

## Common messages

| Message | Meaning |
|---|---|
| Expected length, received scalar | A unit is missing: 20mm, not 20. |
| Expected 'color' | Every part needs a color before at and rotate. |
| crosses or touches | The hole is too close to an edge. The hint gives the largest radius that fits. |
| Duplicate or shadowed name | The name is already used here or outside. Pick another. |
| Unknown or forward reference | A misspelled name, or it is defined further down. |

The complete rules and limits are in [language.md](language.md).
