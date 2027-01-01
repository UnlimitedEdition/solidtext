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

## Cut, join and keep what is common

For anything that is not a round hole, cut one solid with another. Write a block where the shape would be. The first solid stays, and all others are removed from it. Solids inside the block need no color.

```solidtext
solidtext 0.7;
scene Cuts {
  part notched = cut {
    part body = box(80mm, 60mm, 60mm);
    part slot = box(30mm, 40mm, 60mm) at(0mm, 10mm, 0mm);
  } holeX(8mm, -15mm, 0mm, 32) color #9aa4a9 at(-100mm, 30mm, 0mm);

  part joined = union {
    part foot = box(80mm, 15mm, 60mm) at(0mm, 7.5mm, 0mm);
    part post = cylinder(20mm, 60mm, 48) at(0mm, 30mm, 0mm);
  } color #c19468;

  part common = intersect {
    part cube = box(60mm, 60mm, 60mm);
    part ball = sphere(38mm, 64);
  } color #2f7f9e at(100mm, 30mm, 0mm);
}
```

- `cut` needs `solidtext 0.7;` in the first line, like `union` and `intersect`.
- `holeX(radius, y, z, segments)` and `holeZ(radius, x, y, segments)` drill along the other two axes, on every shape.
- A tool may end exactly at a face. It leaves no skin there.
- `union` makes one piece for 3D printing. Solids must overlap or share a face. If they only touch along a line, you get an error.
