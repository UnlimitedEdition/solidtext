# Solidtext

A small text language for parametric 3D models: text in, closed solids out as GLB, STL, PNG and a parts list.

```rust
let source = "solidtext 0.6; scene Plate { param w = 100mm; part p = box(w, 10mm, 60mm) color #9aa4a9; }";
let scene = solidtext::open(source, &[("w".into(), "200mm".into())])?;
std::fs::write("plate.glb", solidtext::glb::encode(&scene, 0.0)?)?;
```

The same crate installs the `solidtext` command: `check`, `build`, `render` and `parts`.

- [Learn the language](https://unlimitededition.github.io/solidtext/learn/)
- [Language reference](https://unlimitededition.github.io/solidtext/language/)

MIT license, © 2027 Milan Tošić.
