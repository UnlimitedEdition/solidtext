# All the shapes

There are ten shapes. Round ones take a number of segments: 24 is enough for a small part, 64 or 96 looks smooth on a large one.

## Box, cylinder, tube

`box(width, height, depth)`, `cylinder(radius, height, segments)` and `tube(outerRadius, innerRadius, height, segments)`. Round shapes stand upright along Y.

```solidtext
solidtext 0.6;
scene Basic {
  part a = box(80mm, 80mm, 80mm) color #c19468 at(-120mm, 40mm, 0mm);
  part b = cylinder(40mm, 80mm, 48) color #5f7d6c at(0mm, 40mm, 0mm);
  part c = tube(40mm, 30mm, 80mm, 48) color #2f7f9e at(120mm, 40mm, 0mm);
}
```

## Sphere and cone

`sphere(radius, segments)` and `cone(bottomRadius, topRadius, height, segments)`. One of the two radii of a cone may be 0.

```solidtext
solidtext 0.6;
scene Round {
  part ball = sphere(40mm, 48) color #c8553d at(-100mm, 40mm, 0mm);
  part point = cone(40mm, 0mm, 80mm, 48) color #e0a93b at(0mm, 40mm, 0mm);
  part cup = cone(25mm, 40mm, 80mm, 48) color #5f7d6c at(100mm, 40mm, 0mm);
}
```

## Extrude: a flat outline with height

`extrude(height, x1, z1, x2, z2, x3, z3, ...)`. Walk around the outline seen from above and write its corners. The last corner connects to the first. Lines must not cross.

```solidtext
solidtext 0.6;
scene Angle {
  part profile = extrude(30mm,
    0mm, 0mm,
    120mm, 0mm,
    120mm, 20mm,
    20mm, 20mm,
    20mm, 90mm,
    0mm, 90mm) color #9aa4a9 at(0mm, 15mm, 0mm);
}
```

## Lathe: a turned part

`lathe(segments, radius1, y1, radius2, y2, ...)`. Write the radius at each height, from the bottom up. Each height must be greater than the one before, and the radius can never be 0.

```solidtext
solidtext 0.6;
scene Vase {
  part vase = lathe(64,
    30mm, 0mm,
    46mm, 30mm,
    50mm, 70mm,
    26mm, 130mm,
    22mm, 150mm,
    34mm, 180mm) color #5f7d6c;
}
```

## Loft: a tapered or twisted column

`loft(segments, height, bottomRadius, topRadius, twist, layers)`. With few segments it has flat sides. More layers make the twist smoother.

```solidtext
solidtext 0.6;
scene Twist {
  part column = loft(4, 300mm, 70mm, 40mm, 90deg, 24) color #c19468 at(0mm, 150mm, 0mm);
}
```

## Pipe

`pipe(outerRadius, innerRadius, bendRadius, segments, x1, y1, z1, ...)` follows points in space and makes the bends. It has its own [lesson](09-pipes.md).

## Which one to use

| You need | Use |
|---|---|
| A board, a wall, a block | `box` |
| A bar, a disc, a wheel | `cylinder` |
| A ring, a bushing, a straight pipe | `tube` |
| A flat part with an outline | `extrude` |
| A vase, a knob, anything turned | `lathe` |
| A pyramid, a hexagonal or twisted column | `loft` |
| A handle, a frame, pipework | `pipe` |
