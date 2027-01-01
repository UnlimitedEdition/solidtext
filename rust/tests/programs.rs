//! Every example in the repository builds, and its files are well formed.
use solidtext::{bom, glb, open, png, stl};
use std::fs;
use std::path::Path;

fn programs() -> Vec<(String, String)> {
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("..");
    let files = ["examples", "docs/examples"].iter().flat_map(|d| fs::read_dir(root.join(d)).expect("folder"));
    files.map(|f| f.expect("file").path()).map(|p| (p.display().to_string(), fs::read_to_string(&p).expect("text"))).collect()
}

#[test]
fn examples_build_and_export() {
    let list = programs();
    assert!(list.len() > 15);
    for (name, source) in list {
        let scene = open(&source, &[]).unwrap_or_else(|e| panic!("{name}: {e}"));
        assert!(scene.volume() > 0.0, "{name}");
        let file = glb::encode(&scene, 0.0).expect("glb");
        assert_eq!(&file[..4], b"glTF");
        assert_eq!(u32::from_le_bytes(file[8..12].try_into().unwrap()) as usize, file.len(), "{name}");
        assert_eq!(stl::encode(&scene, 0.0).expect("stl").len(), 84 + 50 * scene.triangles, "{name}");
        let count: usize = bom::parts(&scene).iter().map(|r| r.quantity).sum();
        assert_eq!(count, scene.plan.parts.len(), "{name}");
    }
}

#[test]
fn a_hole_that_does_not_fit_is_refused_with_a_repair() {
    let source = "solidtext 0.6;\nscene A { part p = box(100mm,10mm,100mm) hole(60mm,0mm,0mm,24) color #ffffff; }";
    let error = open(source, &[]).unwrap_err();
    assert_eq!((error.code, error.line, error.column), ("G_PROFILE", 2, 11));
    assert_eq!(error.fit, Some((0, 49.99)));
}

#[test]
fn preview_has_the_requested_size() {
    let scene = open("solidtext 0.6; scene A { part p = box(1mm,1mm,1mm) color #ffffff; }", &[]).unwrap();
    let file = png::encode(&scene, png::Options { width: 64, height: 48, ..Default::default() }).unwrap();
    assert_eq!(&file[16..24], [0, 0, 0, 64, 0, 0, 0, 48]);
}
