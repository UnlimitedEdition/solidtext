# Holes and edges

## A hole

`hole(radius, x, z, segments)` comes right after the shape. It goes through the full height, along Y. The position is measured from the center of a box or cylinder.

```solidtext
solidtext 0.6;
scene Plate {
  part plate = box(160mm, 10mm, 100mm)
    hole(20mm, 0mm, 0mm, 64)
    hole(6mm, -60mm, 30mm, 32)
    hole(6mm, 60mm, 30mm, 32)
    color #9aa4a9 material(1, 0.4);
}
```

Holes work in `box`, `cylinder` and `extrude`. For a part with a hole along another axis, make it lying down and turn it with `rotate`.

## Many holes

`holes(i, count)(radius, x, z, segments)` is a repeat for holes. This is a bolt circle:

```solidtext
solidtext 0.6;
scene Flange {
  param bolts = 8;
  param circle = 75mm;
  let step = 360deg / bolts;

  part disc = cylinder(100mm, 20mm, 96)
    hole(40mm, 0mm, 0mm, 96)
    holes(i, bolts)(6mm, circle * cos(i * step), circle * sin(i * step), 32)
    color #9aa4a9 material(1, 0.35);
}
```

For a grid, use one counter and split it: `mod(i, columns)` is the column and `floor(i / columns)` is the row.

```solidtext
solidtext 0.6;
scene Grid {
  param columns = 6;
  param rows = 3;
  let gap = 30mm;

  part sheet = box(columns * gap + 10mm, 4mm, rows * gap + 10mm)
    holes(i, columns * rows)(8mm,
      (mod(i, columns) - (columns - 1) / 2) * gap,
      (floor(i / columns) - (rows - 1) / 2) * gap, 32)
    color #2f7f9e;
}
```

## What happens when a hole does not fit

A hole may not touch the edge or another hole. The program is refused, and the hint gives the largest radius that fits:

```text
plate.solid:3:11 G_PROFILE Hole 0 crosses or touches the outer contour.
  Hint: Hole 0 fits with a radius of at most 49.99mm, or move it away.
```

## Chamfer and fillet

`chamfer(size)` cuts the edges flat and `fillet(size, steps)` rounds them. They work on `box` and `cylinder`, and a part with holes cannot have them.

```solidtext
solidtext 0.6;
scene Edges {
  part sharp = box(80mm, 80mm, 80mm) color #c19468 at(-110mm, 40mm, 0mm);
  part cut = box(80mm, 80mm, 80mm) chamfer(8mm) color #c19468 at(0mm, 40mm, 0mm);
  part round = box(80mm, 80mm, 80mm) fillet(14mm, 8) color #c19468 at(110mm, 40mm, 0mm);
}
```
