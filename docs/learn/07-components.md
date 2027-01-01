# Your own building blocks

A `component` is a shape you define once and use many times, with different inputs. `instance` puts one in the scene.

```solidtext
solidtext 0.6;
scene Stools {
  component stool(height, finish) {
    part seat = cylinder(170mm, 36mm, 64) color finish at(0mm, height - 18mm, 0mm);
    repeat legs(i, 4) {
      let angle = 45deg + i * 90deg;
      part leg = cylinder(16mm, height - 36mm, 24) color #4a2f1c
        at(120mm * cos(angle), (height - 36mm) / 2, 120mm * sin(angle));
    }
  }

  instance low = stool(450mm, #c19468) at(-450mm, 0mm, 0mm);
  instance mid = stool(600mm, #5f7d6c);
  instance tall = stool(750mm, #c8553d) at(450mm, 0mm, 0mm);
}
```

- Inputs can be lengths, angles, numbers, colors or true and false.
- A component is defined directly inside the scene, before the first `instance` that uses it.
- An instance can be moved and turned like a part, and can stand inside `repeat`.
- Components can use components that were defined earlier.

## Your own formulas

`fn` names a calculation. It gives back one value:

```solidtext
solidtext 0.6;
scene Wave {
  param count = 24;
  fn height(t) = 120mm + 60mm * sin(t * 360deg);

  repeat row(i, count) {
    let h = height(i / count);
    part post = box(24mm, h, 24mm) color #2f7f9e at(i * 32mm, h / 2, 0mm);
  }
}
```

## Try it

Add a fourth stool that is 900 mm tall.
