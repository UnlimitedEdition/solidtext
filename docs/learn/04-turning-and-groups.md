# Turning parts and groups

## Turn a part

`rotate(x, y, z)` turns a part around the three axes, in degrees. It comes after `at`. The part first turns around its own origin and then moves, so `at` is always the final place.

Cylinders stand upright. Turn one by 90 degrees around Z to lay it along X:

```solidtext
solidtext 0.6;
scene Axle {
  part axle = cylinder(12mm, 300mm, 32) color #9aa4a9
    at(0mm, 60mm, 0mm) rotate(0deg, 0deg, 90deg);
  part left = cylinder(60mm, 30mm, 64) color #33414a
    at(-130mm, 60mm, 0mm) rotate(0deg, 0deg, 90deg);
  part right = cylinder(60mm, 30mm, 64) color #33414a
    at(130mm, 60mm, 0mm) rotate(0deg, 0deg, 90deg);
}
```

| To lay a cylinder along | Write |
|---|---|
| X | `rotate(0deg, 0deg, 90deg)` |
| Z | `rotate(90deg, 0deg, 0deg)` |

## Move several parts together

A `group` has its own origin. Build the thing in a simple place, then move and turn all of it at once:

```solidtext
solidtext 0.6;
scene Lamp {
  part base = cylinder(90mm, 16mm, 64) color #33414a at(0mm, 8mm, 0mm);
  part post = cylinder(8mm, 300mm, 24) color #9aa4a9 at(0mm, 166mm, 0mm);

  group arm at(0mm, 316mm, 0mm) rotate(0deg, 0deg, -25deg) {
    part rod = cylinder(7mm, 240mm, 24) color #9aa4a9
      at(120mm, 0mm, 0mm) rotate(0deg, 0deg, 90deg);
    part shade = cone(60mm, 25mm, 80mm, 48) color #c8553d at(240mm, -30mm, 0mm);
  }
}
```

Groups can stand inside groups. Each part gets a full name from its groups, here `Lamp/arm/rod`, and that is what you see in the parts list and in Blender.

## Motion

`spin(x, y, z)` comes last and says how many degrees a part turns per second. The picture and the exported file are still: they show second 0. Use `build --time 2` on the command line for the pose after two seconds.

## Try it

Change the angle of `arm` to `-45deg`. Both the rod and the shade follow.
