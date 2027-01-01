# Conditions

## Parts that may or may not be there

`if name (condition) { }` adds its content only when the condition is true. It needs a name, like a group. `else` is optional.

```solidtext
solidtext 0.6;
scene Cabinet {
  param width = 600mm;
  param door = true;

  part body = box(width, 720mm, 540mm) color #e9e4da at(0mm, 360mm, 0mm);
  if front (door) {
    part panel = box(width - 6mm, 714mm, 20mm) color #5f7d6c at(0mm, 360mm, 282mm);
    part handle = box(140mm, 12mm, 24mm) color #33414a at(0mm, 640mm, 304mm);
  } else {
    part shelf = box(width - 40mm, 18mm, 20mm) color #b08d5b at(0mm, 360mm, 280mm);
  }
}
```

A parameter that is `true` or `false` becomes a checkbox in the editor.

## Choosing a value

`if(condition, a, b)` gives `a` when the condition is true and `b` when it is not. Here a long table gets a middle pair of legs, and the legs get thicker:

```solidtext
solidtext 0.6;
scene Table {
  param length = 2400mm;
  let long = length > 1800mm;
  let pairs = if(long, 3, 2);
  let leg = if(long, 80mm, 60mm);

  part top = box(length, 30mm, 800mm) color #c19468 at(0mm, 735mm, 0mm);
  repeat pair(i, pairs) {
    let x = (i / (pairs - 1) - 0.5) * (length - 200mm);
    part front = box(leg, 720mm, leg) color #4a2f1c at(x, 360mm, 320mm);
    part back = box(leg, 720mm, leg) color #4a2f1c at(x, 360mm, -320mm);
  }
}
```

## Comparing

| Write | Meaning |
|---|---|
| `a == b`, `a != b` | Equal, not equal |
| `a < b`, `a <= b`, `a > b`, `a >= b` | Smaller, greater |
| `and`, `or`, `not` | Combine conditions |

Both sides must be the same kind: compare a length with a length.

## Useful math

| Function | Gives |
|---|---|
| `min(a, b)`, `max(a, b)` | The smaller or the greater |
| `floor(n)`, `ceil(n)`, `round(n)` | A whole number |
| `mod(a, b)` | What remains after division |
| `abs(a)` | The value without its sign |
| `sin(angle)`, `cos(angle)`, `tan(angle)` | A plain number |
| `atan2(y, x)` | The angle of a direction |
| `sqrt(n)`, `pi` | Square root, 3.14159… |

To fit as many copies as the space allows, divide and round down: `let count = floor(width / 110mm);`
