# Pipes and bent bars

`pipe(outerRadius, innerRadius, bendRadius, segments, x1, y1, z1, x2, y2, z2, ...)` goes from point to point. At every point in between it makes a real bend.

```solidtext
solidtext 0.6;
scene Line {
  param radius = 30mm;
  param rise = 800mm;

  part run = pipe(radius, radius - 3mm, radius * 3, 48,
    0mm, 0mm, 0mm,
    0mm, rise, 0mm,
    1200mm, rise, 0mm,
    1200mm, rise, 900mm) color #2f7f9e;
}
```

- The points are the corners of the center line, as if there were no bends.
- `bendRadius` is measured to the center line and must be greater than the outer radius.
- Each bend needs straight length on both sides. A 90 degree bend needs as much as its bend radius.
- With `bendRadius` 0 the corners are mitred, cut and joined at an angle.

## Solid bars

Set the inner radius to 0 for a solid bar. This is a handle:

```solidtext
solidtext 0.6;
scene Handle {
  param length = 160mm;
  part bar = pipe(6mm, 0mm, 15mm, 32,
    -length / 2, 0mm, 0mm,
    -length / 2, 40mm, 0mm,
    length / 2, 40mm, 0mm,
    length / 2, 0mm, 0mm) color #9aa4a9 material(1, 0.3);
}
```

## Length and weight

Add `density(7850)` for steel. The parts list then shows the length of the center line, the bends and the mass:

```text
Part,Quantity,Shape,Dimensions (mm),Pipe length each (mm)
discharge,1,pipe,"D114 x 4, bends R171: 3 x 90 deg",3669.8
```

Pipes that meet, such as a T joint, overlap. They are not welded into one solid.
