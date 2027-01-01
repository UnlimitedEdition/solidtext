# Solidtext

A small text language for parametric 3D models. Short text in, closed solids out: GLB for the web and Blender, STL for 3D printing, and a parts list with weights.

![Pumping skid with pipe bends, flanges and a valve, made from one short Solidtext program](docs/images/pipework.png)

```solidtext
solidtext 0.6;
scene Table {
  param width = 1400mm;
  part top = box(width, 30mm, 800mm) chamfer(4mm) color #c19468 at(0mm, 735mm, 0mm);
  repeat legs(i, 4) {
    part leg = box(60mm, 720mm, 60mm) color #4a2f1c
      at((mod(i, 2) * 2 - 1) * (width / 2 - 60mm), 360mm, (floor(i / 2) * 2 - 1) * 340mm);
  }
}
```

- **Mistakes are caught before drawing.** A hole past an edge, a missing unit or a bend that does not fit is refused with the line and a suggested repair.
- **Parameters are part of the language**, so sliders and product configurators come for free.
- **Safe to run code from others.** A program can only describe shapes. It cannot run scripts or reach files or the network, and its work is limited.

**[Learn it in ten lessons](https://unlimitededition.github.io/solidtext/learn/)** · **[Open the editor](https://unlimitededition.github.io/solidtext/editor/)** · [Examples with pictures](https://unlimitededition.github.io/solidtext/examples/)

## Use

The editor runs in the browser at the link above. To work offline, download this repository and open `web/dist/index.html`: it is one file and sends nothing. Or use the command line (Node 22 or newer, no npm dependencies):

```
node bin/solidtext.mjs check  model.solid
node bin/solidtext.mjs build  model.solid -o model.glb --set width=1600mm
node bin/solidtext.mjs render model.solid -o model.png
node bin/solidtext.mjs parts  model.solid -o parts.csv
```

The core is written in Rust. Build it as a native program that needs no Node:

```
cargo install --git https://github.com/UnlimitedEdition/solidtext solidtext
```

From JavaScript:

```js
import { check, toGLB, toSTL, toParts } from './lib/index.mjs';
const result = check(source);            // { ok, errors: [{ line, column, message, hint }], stats }
const glb = toGLB(source, { params: { width: '1600mm' } });
```

## Documentation

| Page | Content |
|---|---|
| [Ten lessons](docs/learn/01-first-part.md), also [as pages](https://unlimitededition.github.io/solidtext/learn/) | Learn the syntax from nothing, with a picture of every program |
| [Quick guide](docs/guide.md) ([Serbian](docs/uputstvo.md)) | Six steps from a board to a pipe run |
| [Language](docs/language.md) | Every shape, rule and limit on one page |
| [Examples](docs/examples.md) | Complete programs to start from |
| [Command line](docs/cli.md), [JavaScript API](docs/api.md) | Check, build, render, parts list |
| [Errors](docs/errors.md) | Codes and repairs |
| [How the code works](docs/architecture.md) | For people who want to change or extend Solidtext |
| [Notes from four AI agents](docs/agent-review.md) | What was easy, what was hard, and what to improve first |

## Use with a language model

The [language page](docs/language.md) is short enough to paste into any assistant, followed by your request. Coding agents find their way from [AGENTS.md](AGENTS.md), and [llms.txt](llms.txt) is a short index with direct links. `check --json` returns the line, the reason and a repair hint, so a model can correct its own mistakes.

In a first small test a model that had never seen the language wrote 10 of 10 harder tasks correctly from that one page. The same model also solved all 10 in Three.js, with about 2.6 times as much code. Details and limits: [bench/RESULTS.md](bench/RESULTS.md).

## Status

Alpha. The language can still change. There are no textures, and GLB files cannot be imported yet. This is not a replacement for CAD in certified engineering work. What comes next is in the [roadmap](ROADMAP.md).

Questions and bugs: [issues](https://github.com/UnlimitedEdition/solidtext/issues) or kontakt@toske.gradovi.rs. See [CONTRIBUTING.md](CONTRIBUTING.md) and [SECURITY.md](SECURITY.md).

## Open call: help build it

The goal is a language in which a 3D part is simpler to write than in Three.js: you say what the part is, and the language takes care of the mesh, the units and the mistakes. There is still much to do, and everyone who wants to get there is welcome.

- **You make things:** [tell us what you could not make](https://github.com/UnlimitedEdition/solidtext/issues/new/choose). The next steps are decided by real models.
- **You write code:** take one of the [good first tasks](CONTRIBUTING.md#good-first-tasks) or a wish from [the list of four agents](docs/agent-review.md#what-to-improve-first). Rust helps, but some tasks need none.
- **You know builds and releases:** packages for npm and crates.io, ready programs for Windows, Linux and macOS, and faster tests are all open.

## License

[MIT](LICENSE), © 2027 Milan Tošić. You may use, change and build on it, also commercially, as long as the license notice stays.
