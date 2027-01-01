# Solidtext errors and how to repair them

The compiler stops at the first mistake and reports `file:line:column CODE message`, usually with a hint. Fix that one place, check again, and repeat until `ok` is true. Do not rewrite the whole program.

| Code | Meaning | Usual repair |
|---|---|---|
| `SYNTAX` | A word or sign is missing or out of order | Follow the clause order: shape, holes or edge, color, material, glow, density, at, rotate, spin |
| `TOKEN`, `NUMBER`, `COLOR` | A character, number or color cannot be read | `0.5` not `.5`; `#rrggbb` with six digits |
| `TYPE` | Wrong kind of value | Add the unit: `10mm`, `90deg`. Remove it where a plain number is expected |
| `NAME`, `SCOPE` | Unknown, repeated or reserved name | Define it earlier, or choose another name |
| `ARITY` | Wrong number of arguments | The hint shows the full form |
| `COUNT` | A count is not a whole number in range | `repeat` 1 to 256, `holes` 1 to 64 |
| `RANGE` | A value is outside its limits | See the limits in [language.md](language.md) |
| `SHAPE` | The clause does not apply to this shape | Holes work on box, cylinder and extrude; edges on box and cylinder |
| `ZERO` | Division by zero | Check the parameter values |
| `EMPTY` | The scene has no part | Add one, or check the conditions |
| `SOLID` | A `cut`, `union` or `intersect` block is not complete | Give it at least two solids, the first one always present, and no `spin` inside |
| `LIMIT` | Too much work or too many parts | Use `solidtext 0.6;`, fewer segments or fewer repeats |
| `SOURCE` | The text is too long or not valid | At most 32 KB |
| `PARAM` | An override is unknown or has the wrong unit | Use the declared name and a value such as `1600mm` |
| `ERROR` | Anything without its own code | Read the message |
| codes starting with `G_` | The shape cannot be made | Read the hint; for a hole it gives the largest radius that fits, for a rounded joint a smaller one that works |

When solids in a `cut`, `union` or `intersect` block fail, the message names the two statements that meet there and the place, in the coordinates used inside the block. With `--json` these are `solids` and `near`, for example `"near":[-22.27,14,-22],"solids":["base","barrel"]`.

## Example

```
plate.solid:2:11 G_PROFILE Hole 0 crosses or touches the outer contour.
  Hint: Hole 0 fits with a radius of at most 49.99mm, or move it away.
```

Repair: give that hole a smaller radius, or move its x and z.

A program that passes can still be the wrong model. Compare `bounds` in the `check` output with the sizes you wanted, and look at it with `render`.
