# Solidtext guide for writing programs (dialect 0.8)

Solidtext is declarative: one `scene` produces parts. Use the header `solidtext 0.8;`. Items marked 0.5, 0.6, 0.7 or 0.8 need at least that header; older programs stay valid. Comments `//`. Case-sensitive. Y is up; floor is y = 0.

## Minimal complete program
```solidtext
solidtext 0.8;
scene Crate {
  param width = 300mm;
  let half = width / 2;
  part body = box(width, 200mm, 150mm) color #8a6a4a at(half, 100mm, 0mm);
}
```
Only the header and comments may stand before `scene Name {`. Everything else, `param`, `let` and `fn` included, goes inside its braces, and nothing follows the closing brace.

## Units and kinds
- length: `mm`, `cm` (10 mm), `m` (1000 mm); stored in mm. angle: `deg`, `rad`. scalar: bare number. color: `#rrggbb`, six hex digits. bool (0.5): `true`, `false`.
- Literals: `20mm`, `1.5cm`, `90deg`, `3`; unit glued to digits; no leading dot or exponent.
- Kinds never convert: bare `10` is not a length. `+ -` need equal kinds; `*` needs one scalar factor; `length / length` is scalar; `length * length` and division by zero are errors.

## Clause order inside a part (fixed)
`part NAME = SHAPE(args) [hole clauses] [chamfer or fillet] color C [material(metal, rough)] [glow(strength)] [density(kg_m3)] [at(x,y,z)] [rotate(x,y,z)] [spin(x,y,z)];`
`color` is required. `at`, `rotate`, `spin` are optional, 3 arguments each, in that order. Groups and instances use the same transform order.

## Shapes
Box, cylinder, tube, loft, sphere and cone are centered on the origin. Extrude height is centered; lathe is not.

| Shape | Arguments | Rules |
|---|---|---|
| box | width L, height L, depth L | X, Y, Z |
| cylinder | radius L, height L, segments S (3-256) | axis Y |
| tube | outerR L, innerR L (< outer), height L, segments S (3-256) | axis Y, closed ring |
| loft | segments S (3-256), height L, bottomR L, topR L (> 0), twist A, layers S (1-128) | axis Y; abs(twist)/layers < 180deg/segments |
| extrude | height L, then 3-128 pairs x L, z L | profile in X,Z, absolute; extruded along Y; simple polygon |
| lathe | segments S (3-256), then 2-64 pairs radius L (> 0), y L | revolved about Y; y absolute, strictly increasing; flat caps |
| sphere (0.5) | radius L, segments S (even, 8-128) | centered; use a multiple of 4, otherwise X and Z come out below the radius |
| cone (0.5) | bottomR L, topR L (one may be 0), height L, segments S (3-256) | axis Y; bottomR at y = -h/2 |
| pipe (0.6) | outerR L, innerR L (0 = solid bar), bendR L (> outerR, or 0 = mitred corners), segments S (3-128), then 2-40 points x L, y L, z L | follows the path; absolute coordinates; bends need room on both legs |
| revolve (0.7) | segments S (3-256, over the whole angle), angle A (up to 360deg), then 3-128 points radius L (>= 0), y L | closed profile turned about Y, hollow or solid; a slice runs from +X toward +Z |
| thread (0.7) | radius L (outer), pitch L, length L, segments S (16, 32, 48 ... 128) | right-hand ISO metric thread, axis Y; 32 segments are enough |
| spring (0.7) | radius L (to the middle of the wire), wireRadius L, pitch L, turns S, segments S (8-128) | axis Y |
| knurl (0.7) | radius L (over the tips), height L, pitch L | diamond grip surface, axis Y |
| asset, assetPart | app-loaded mesh | fails in text export |

## Holes, edge, material
- `hole(r, x, z, segments)`: box, cylinder, extrude only; x, z in the X,Z plane (origin-centered; absolute for extrude); through all of Y; right after the shape.
- `holes(i, n)(r, x, z, segments)`: i runs 0 to n-1 (scalar); n integer 1-64.
- Arguments may use i. Grid of 3 columns and 2 rows in one clause: `part p = box(200mm, 5mm, 120mm) holes(i, 3 * 2)(8mm, 60mm * (mod(i, 3) - 1), 50mm * floor(i / 3) - 25mm, 32) color #ffffff;`
- 0.7 `holeX(r, y, z, segments)` and `holeZ(r, x, y, segments)`, with `holesX(i, n)(...)` and `holesZ(i, n)(...)`: on every shape and after a `cut`, `union` or `intersect` block; through the whole part, both walls of a tube included. They may cross other holes, but not the outline. Example: `part p = tube(30mm, 26mm, 200mm, 64) holesX(i, 3)(5mm, 60mm * (i - 1), 0mm, 24) color #9aa4a9;`
- Limits: 64 holes per part, 2048 profile points. Holes need clearance: touching or crossing the outline or another hole is an error.
- 0.5 `chamfer(size)` or `fillet(size, steps)`: at most one, after holes, before color; box and cylinder only; not with holes; 2*size less than each affected dimension. Box: steps 1 flat chamfer, 2-16 rounded. Cylinder: steps 1-16 on both rims.
- 0.7 corners of a profile: after a point of `extrude` or `revolve` write `fillet(radius)` or `chamfer(size)`, before the comma: `part ring = revolve(96, 360deg, 20mm,0mm, 30mm,0mm chamfer(1mm), 30mm,15mm fillet(3mm), 20mm,15mm) color #9aa4a9;` An arc is divided every 7.5 degrees; `fillet(radius, steps)` sets it. Both neighbours must be long enough.
- `material(metal, rough)`: scalars 0-1; display and GLB only.

- Pipe with two bends: `part run = pipe(30mm, 27mm, 90mm, 48, 0mm,0mm,0mm, 1m,0mm,0mm, 1m,1m,0mm, 2m,1m,0mm) color #2f7f9e;` A bend needs about bendR * tan(half the turn) of straight length on each side.
- 0.6 only (header `solidtext 0.6;`, everything from 0.5 still works): `material(metal, rough, opacity)` with opacity 0-1 for glass, and `glow(strength)` 0-1 after material for lit screens, lamps and signs. Glow does not light other parts. `density(7850)` after glow gives kg/m3 for the parts list (steel 7850, aluminium 2700, oak 700).

## Cut and join (0.7)
A block takes the place of the shape; everything after it stays the same: `part NAME = cut { ... } [hole clauses] color C [...];`
- `cut`: the first solid stays, all others are removed from it. `union`: one solid from all. `intersect`: only what is common to all.
- Inside are ordinary statements: `part` (no color needed), `let`, `group`, `repeat`, `if`, `instance`, and further blocks. Each statement counts as one solid: a group or repeat is joined first. No `spin` inside.
- `part bracket = cut { part body = box(80mm, 40mm, 60mm); part pocket = box(60mm, 40mm, 50mm) at(0mm, 8mm, 10mm); repeat bolt(i, 2) { part bore = cylinder(4mm, 60mm, 32) at(50mm * (i - 0.5), 0mm, 10mm); } } color #9aa4a9;`
- A tool may end exactly at a face or stick out of it; both cut cleanly. Solids that should join must share a face or overlap. A result that only touches itself along a line or at a point is an error.
- Screw and nut: `part nut = cut { part body = cylinder(14mm, 12mm, 6); part inside = thread(8.1mm, 1.5mm, 14mm, 32); } color #9aa4a9;` Make an inner thread 0.1mm larger. A thread starts at its lower end with the crest at +X. Two threads fit when their lower ends are a whole number of pitches apart; otherwise turn one by `rotate(0deg, -360deg * (lower end of nut - lower end of screw) / pitch, 0deg)`.
- 0.8 `fillet(radius, steps)` after a `union` block rounds every inner corner where its statements meet, as if a ball rolled along the joint: `part tee = union { part run = cylinder(20mm, 90mm, 64) rotate(0deg, 0deg, 90deg); part branch = cylinder(14mm, 50mm, 64) at(0mm, 25mm, 0mm); } fillet(4mm, 8) color #9aa4a9;` Steps 1-16 divide the arc. Joints inside one statement stay sharp, so nest blocks for different radii: `union { part base = union { ... } fillet(1mm, 6); part rib = ...; } fillet(2mm, 6)`. Order matters: a solid is rounded against all before it. The ball must fit everywhere along the joint; otherwise the error names the two solids and the place, and gives a radius that works if there is one. For holes, put the union in a `cut`.
- At least two solids. It is an error when nothing is cut or nothing is left. `check` gives `pieces`: more than expected means that something is loose.

## Statements
- `param NAME = literal;` directly inside the scene braces, not in a nested block; signed literal only (`-5mm`); shown in the app panel. 0.5 also `param NAME = true;`.
- `let NAME = expr;` any level; uses earlier names.
- `fn NAME(a, b) = expr;` directly inside the scene braces, not in a nested block; expression body; by-value arguments; no recursion; uses only earlier names.
- `group NAME [transforms] { ... }`: transforms apply to everything inside.
- `repeat NAME(i, n) { ... }`: n integer 1-256; i scalar 0 to n-1; part ids gain `[i]`.
- `component NAME(a, b) { ... }`: directly inside the scene braces, 32 parameters max, defined before use, no recursion. `instance NAME = NAME(args) [transforms];` with matching count.
- 0.5 `if NAME (cond) { ... } else { ... }`: else optional; allowed wherever group is; the unchosen branch is not expanded.
- Scope: a name cannot repeat an enclosing name (no nested `i`; no part named like a param); siblings may reuse names. Names start with a letter, at most 40 characters.
- Reserved, never a name: solidtext scene param let fn part group repeat at rotate spin color pi mm cm m deg rad box cylinder tube extrude lathe loft asset assetPart component instance hole holes material sin cos sqrt. 0.5 adds: true false if else not and or min max mod abs floor ceil round atan2 tan sphere cone chamfer fillet. 0.6 adds: glow pipe density. 0.7 adds: cut union intersect holeX holeZ holesX holesZ revolve thread spring knurl. Exception: parts, groups, repeats and instances may be named like the 0.5 math functions, for example `part floor`.

## Math
- `sin(angle)`, `cos(angle)`, `sqrt(scalar)` return scalar; `pi` is a scalar constant.
- 0.5: `tan(angle)`; `atan2(y, x)` (two scalars or two lengths) returns angle; `min`, `max` on equal kinds; `mod(a, b)` floored; b = 0 is an error; `abs`; `floor`, `ceil`, `round` on scalar (halves toward +infinity); `if(cond, a, b)`: any kind, lazy.
- 0.5 bool: `< <= > >=` on scalars, lengths or angles; `== !=` on equal kinds; no chaining. `not`, `and`, `or` take bool, short-circuit. Precedence: or < and < not < comparison < `+ -` < `* /` < unary `-`.

## Rotation and placement
With `rotate(a, b, c)` in degrees, R = Rz(c) * Ry(b) * Rx(a): the point turns about X by a, then Y by b, then Z by c, about fixed world axes. Then `at` is added: p' = R*p + at. `at` is applied after rotation (as in `rigid()`, runtime/scene.mjs): a part turns about its origin, then moves.
Nested transforms apply innermost first. Example: `group g at(0mm,0mm,1000mm) rotate(0deg,90deg,0deg) { part p = box(10mm,10mm,10mm) color #ffffff at(100mm,0mm,0mm); }` puts p's origin at (0,0,900) mm.
`spin(a, b, c)` adds degrees per time unit; export uses time 0.

## Ten likely mistakes
1. Bare number as length. Wrong: `part a = box(100, 20, 20) color #ffffff;` Fix: `part a = box(100mm, 20mm, 20mm) color #ffffff;`
2. Missing color. Wrong: `part a = box(1mm, 1mm, 1mm);` Fix: `part a = box(1mm, 1mm, 1mm) color #ffffff;`
3. Clauses out of order. Wrong: `part a = box(1mm, 1mm, 1mm) color #ffffff rotate(0deg, 0deg, 90deg) at(5mm, 0mm, 0mm);` Fix: `part a = box(1mm, 1mm, 1mm) color #ffffff at(5mm, 0mm, 0mm) rotate(0deg, 0deg, 90deg);`
4. Hole on a tube. Wrong: `part a = tube(10mm, 5mm, 10mm, 24) hole(2mm, 0mm, 0mm, 12) color #ffffff;` Fix: `part a = cylinder(10mm, 10mm, 24) hole(2mm, 0mm, 0mm, 12) color #ffffff;`
5. Angle without unit. Wrong: `part a = box(1mm, 1mm, 1mm) color #ffffff rotate(0, 0, 90);` Fix: `part a = box(1mm, 1mm, 1mm) color #ffffff rotate(0deg, 0deg, 90deg);`
6. Expression in param. Wrong: `param w = 2 * 10mm;` Fix: `param w = 20mm;`
7. Shadowed name. Wrong: `repeat a(i, 2) { repeat b(i, 2) { part p = box(1mm, 1mm, 1mm) color #ffffff; } }` Fix: `repeat b(j, 2) { part p = box(1mm, 1mm, 1mm) color #ffffff at(j * 2mm, 0mm, 0mm); }`
8. Reserved word as name. Wrong: `param m = 2mm;` (m is a unit) Fix: `param wall = 2mm;`
9. Forward reference. Wrong: `fn f(a) = a * w; param w = 1mm;` Fix: `param w = 1mm; fn f(a) = a * w;`
10. Hole touching the outline. Wrong: `part a = box(100mm, 20mm, 100mm) hole(50mm, 0mm, 0mm, 24) color #ffffff;` Fix: `part a = box(100mm, 20mm, 100mm) hole(20mm, 0mm, 0mm, 24) color #ffffff;`

## Limits
Source at most 32 KB (UTF-8). At most 512 parts after expansion; 20000 in 0.6, where repeated identical shapes are cheap. Use 0.6 or newer for more than 512 parts, glass or glow. Solids inside a block count as parts. Repeat count 1 to 256. 64 holes per part. Nested blocks at most 32. Translation +-100000 mm; lengths at most 200000 mm; radii 100000 mm. Per part: 40000 vertices, 70000 triangles.
