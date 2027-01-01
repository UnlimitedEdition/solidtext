//! Solidtext: a small text language for parametric 3D models.
//!
//! ```
//! let source = "solidtext 0.6; scene Plate { param w = 100mm; part p = box(w, 10mm, 60mm) color #9aa4a9; }";
//! let scene = solidtext::open(source, &[("w".into(), "200mm".into())])?;
//! assert_eq!(scene.bounds, [[-100.0, -5.0, -30.0], [100.0, 5.0, 30.0]]);
//! let file = solidtext::glb::encode(&scene, 0.0)?;
//! # assert_eq!(&file[..4], b"glTF");
//! # Ok::<(), solidtext::error::Error>(())
//! ```
//!
//! Lengths are millimetres, angles are degrees and Y is up. A program can only
//! describe shapes: it cannot reach files or the network, and its work is limited.
mod blend;
pub mod bom;
mod boolean;
pub mod compiler;
pub mod error;
mod faces;
pub mod glb;
mod hints;
pub mod json;
pub mod kernel;
pub mod mesh;
pub mod normals;
mod num;
pub mod params;
mod perforated;
pub mod pipe;
pub mod png;
pub mod predicates;
mod profile;
mod rounded;
pub mod scene;
mod solid;
pub mod stl;
mod turned;
#[cfg(target_arch = "wasm32")]
mod wasm;

/// Check a program, apply parameter values such as `("width", "1600mm")` and build its shapes.
pub fn open(source: &str, params: &[(String, String)]) -> error::Result<scene::Scene> {
    scene::build(params::patch(source, params)?.1)
}
