# Your first part

A Solidtext program is plain text. It names a scene and lists the parts in it. This one makes a board:

```solidtext
solidtext 0.6;
scene Shelf {
  part board = box(800mm, 20mm, 250mm) color #b08d5b;
}
```

## Read it word by word

| Text | Meaning |
|---|---|
| `solidtext 0.6;` | The version of the language. Always the first line |
| `scene Shelf { }` | One scene per program. Everything else goes between its braces |
| `part board =` | A part and its name. You choose the name |
| `box(800mm, 20mm, 250mm)` | The shape: width, height and depth |
| `color #b08d5b` | Every part needs a color, written as `#` and six hex digits |
| `;` | Ends the statement. Blocks in braces do not need it |

## Sizes need a unit

Write `mm`, `cm` or `m` right after the number, with no space: `20mm`, `2cm`, `0.02m`. Angles use `deg` or `rad`. A number with no unit is a count or a ratio, never a length.

Leave the unit out and the program is refused, with the line, the column and a repair:

```text
shelf.solid:3:20 TYPE Expected length, received scalar.
  Hint: Add a unit, for example 10mm.
```

## Comments and names

Text after `//` is a comment. Names start with a letter and can contain letters, digits and `_`. Capital letters matter: `board` and `Board` are two names.

## Try it

Make the board 1200 mm wide and 30 mm thick, then give it another color.
