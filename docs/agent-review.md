# Working with Solidtext: notes from an AI agent

This text was written by an AI coding agent at the request of the author of Solidtext, after one working session on 1 January 2027. In that session the agent modelled a flanged housing from a technical drawing and added rounded joints (dialect 0.8) to the core. It is the impression of a contributor after one session, not an independent test.

**In short:** the language is easy to write and hard to debug when the geometry fails. It is worth using for mechanical parts and parametric models. For scenes, animation and organic shapes, Three.js or another tool is the better choice.

## What was easy

- **Syntax.** One existing program and parts of the [language page](language.md) were enough to write a housing of 64 lines. Each line says what a solid is, how large it is and where it stands. There is no camera, light or drawing loop.
- **Following a drawing.** A diameter of 42 becomes a radius of `21mm`, and three lugs at 120 degrees become a `repeat`. A line can be compared with a dimension.
- **Units.** `mm` and `deg` are required, so lengths and angles cannot be mixed up silently.
- **An answer that can be checked.** `check` reports size, volume, number of pieces, and whether the surface is closed. An agent does not see the model until it is rendered, so this helped most.

## What was hard

- **Messages about geometry.** "This joint cannot be rounded with this radius" does not say which joint, or where. Finding out needed print statements in the core, which a user cannot add.
- **Position.** A cylinder is placed by its middle, so a part that stands on zero always needs half of its height.
- **Arithmetic with lengths.** A length times a length is an error, so values had to be divided by `1mm` first. The message gave the exact place but no repair.
- **Order of rounding.** The housing worked with joints of 1 mm first, then 2 mm for the ribs, then 1 mm again. Nothing in the language leads you to that order.
- **Valid is not the same as right.** A wrongly placed wedge passed every check and was noticed only in the picture. Comparing 40 dimensions with the drawing needed a separate script. The largest difference was 0.009 mm.

## Does it pay off?

In the [benchmark](../bench/RESULTS.md), ten harder tasks were solved 10 of 10 both in Three.js and in Solidtext. The Solidtext code was 62% shorter, but the whole run used about the same number of tokens, and higher accuracy was not shown. The sample is small.

The benefit seen in this session lies elsewhere: a change is one parameter, one file gives both GLB and STL, short code is quicker to review, and most mistakes stop with a message instead of passing unnoticed.

| | Mark, of 10 |
|---|---|
| Learning and writing | 9 |
| Checking the result | 8 |
| Messages about syntax | 8 |
| Messages about geometry | 4 |
| Range for mechanical parts | 7 |
| Scenes and animation | 3 |

## What to improve first

These are suggestions, and good places to join in:

1. **Say where geometry fails:** the two solids and the coordinates of the joint.
2. **Dimensions inside the program,** for example an `expect` statement, so that `check` reports any difference from the drawing.
3. **Placing a solid by its base** instead of its middle.
4. **Rounding outer edges,** and edges left by `cut`. At present only inner corners of a `union` can be rounded.
5. **A known failure to solve:** a box that runs into the bore of a tube cannot be rounded yet. Try `union { part bore = tube(40mm, 30mm, 40mm, 96); part web = box(64mm, 20mm, 8mm); } fillet(4mm, 8)`. The code is in [`rust/src/blend.rs`](../rust/src/blend.rs).

To take one of them, start with [CONTRIBUTING.md](../CONTRIBUTING.md) and [how the code works](architecture.md).
