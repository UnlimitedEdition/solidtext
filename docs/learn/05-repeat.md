# Repeat

`repeat` builds its content many times. `repeat row(i, 6)` runs six times, and `i` is 0, 1, 2, 3, 4, 5. Use `i` to place each copy.

```solidtext
solidtext 0.6;
scene Steps {
  param count = 6;
  param rise = 170mm;
  param run = 280mm;

  repeat step(i, count) {
    part tread = box(900mm, 40mm, run) color #c19468
      at(0mm, (i + 1) * rise, -i * run);
  }
}
```

## Centered on the origin

Copies start at the first place and grow to one side. To center a row, take away half of its length. The pattern is `(i - (count - 1) / 2) * gap`:

```solidtext
solidtext 0.6;
scene Fence {
  param count = 9;
  param gap = 110mm;

  repeat row(i, count) {
    part picket = box(80mm, 900mm, 18mm) color #c8b294
      at((i - (count - 1) / 2) * gap, 450mm, 0mm);
  }
  part rail = box(count * gap, 60mm, 30mm) color #a8916f at(0mm, 650mm, -24mm);
}
```

## Around a circle

Divide the full circle by the count, then use `cos` and `sin` for the position. Turning each copy by `-angle` around Y makes it face outwards:

```solidtext
solidtext 0.6;
scene Chairs {
  param count = 8;
  param circle = 900mm;

  part table = cylinder(600mm, 40mm, 96) color #c19468 at(0mm, 740mm, 0mm);
  repeat seat(i, count) {
    let angle = i * 360deg / count;
    part stool = cylinder(170mm, 450mm, 48) color #5f7d6c
      at(circle * cos(angle), 225mm, circle * sin(angle));
    part back = box(30mm, 300mm, 260mm) color #33414a
      at((circle + 160mm) * cos(angle), 600mm, (circle + 160mm) * sin(angle))
      rotate(0deg, -angle, 0deg);
  }
}
```

## Rows and columns

Put one `repeat` inside another, and give each its own counter name:

```solidtext
solidtext 0.6;
scene Tiles {
  param columns = 6;
  param rows = 4;
  repeat x(i, columns) {
    repeat z(k, rows) {
      part tile = box(96mm, 10mm, 96mm)
        color if(mod(i + k, 2) == 0, #33414a, #e6e0d4)
        at(i * 100mm, 5mm, k * 100mm);
    }
  }
}
```

`mod(a, b)` is what remains after division, so this colors every second tile.

## Limits

One `repeat` makes at most 256 copies. Put one inside another for more. A whole scene holds up to 20,000 parts.
