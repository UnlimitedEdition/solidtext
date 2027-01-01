//! Shapes for turned and threaded parts. Expected sizes are worked out by hand.
use solidtext::error::Error;
use solidtext::scene::Scene;
use solidtext::{glb, open};
use std::f64::consts::{PI, TAU};

fn build(body: &str) -> Result<Scene, Error> {
    open(&format!("solidtext 0.7; scene S {{ {body} }}"), &[])
}
fn good(body: &str) -> Scene {
    let scene = build(body).unwrap_or_else(|e| panic!("{body}\n{e}"));
    glb::encode(&scene, 0.0).unwrap_or_else(|e| panic!("{body}\n{e}"));
    scene
}
fn bad(body: &str) -> Error {
    match build(body) {
        Err(e) => e,
        Ok(_) => panic!("accepted: {body}"),
    }
}
fn near(a: f64, b: f64, share: f64) {
    assert!((a - b).abs() <= share * b.abs(), "{a} is not {b}");
}
/// Area of a polygon with n corners on a circle, compared with the circle.
fn share(n: f64) -> f64 {
    n / TAU * (TAU / n).sin()
}

#[test]
fn revolve_makes_rings_solids_and_slices() {
    let ring = "20mm,0mm, 30mm,0mm, 30mm,10mm, 20mm,10mm";
    let s = good(&format!("part p = revolve(64, 360deg, {ring}) color #ffffff;"));
    near(s.volume(), PI * (900.0 - 400.0) * 10.0 * share(64.0), 1e-9);
    assert_eq!(s.shapes[0].stats.chi, 0);
    let s = good("part p = revolve(64, 360deg, 0mm,0mm, 10mm,0mm, 0mm,30mm) color #ffffff;");
    near(s.volume(), PI * 100.0 * 10.0 * share(64.0), 1e-9);
    // A third of a turn with 16 steps is the same as a third of 48.
    let s = good(&format!("part p = revolve(16, 120deg, {ring}) color #ffffff;"));
    near(s.volume(), PI * 500.0 * 10.0 * share(48.0) / 3.0, 1e-9);
    let s = good("part p = revolve(16, 120deg, 0mm,0mm, 10mm,0mm, 10mm,5mm, 0mm,5mm) color #ffffff;");
    near(s.volume(), PI * 500.0 * share(48.0) / 3.0, 1e-9);
    // The slice starts at +X and turns toward +Z. The order of the points does not matter.
    assert!((s.bounds[0][2]).abs() < 1e-9 && (s.bounds[1][0] - 10.0).abs() < 1e-9 && (s.bounds[0][0] + 5.0).abs() < 1e-9, "{:?}", s.bounds);
    let back = good("part p = revolve(16, 120deg, 0mm,5mm, 10mm,5mm, 10mm,0mm, 0mm,0mm) color #ffffff;");
    near(back.volume(), s.volume(), 1e-12);
}

#[test]
fn corners_of_a_profile_can_be_rounded_and_cut() {
    let s = good("part p = extrude(10mm, 0mm,0mm, 40mm,0mm chamfer(4mm), 40mm,30mm, 0mm,30mm) color #ffffff;");
    near(s.volume(), (1200.0 - 8.0) * 10.0, 1e-9);
    // A rounded square corner loses r² - r²·π/4; the steps lie on the arc.
    let s = good("part p = extrude(10mm, 0mm,0mm, 40mm,0mm fillet(10mm, 64), 40mm,30mm, 0mm,30mm) color #ffffff;");
    near(s.volume(), (1200.0 - 100.0 * (1.0 - PI / 4.0)) * 10.0, 1e-5);
    // An inner corner gains the same amount.
    let s = good("part p = extrude(10mm, 0mm,0mm, 40mm,0mm, 40mm,40mm, 20mm,40mm, 20mm,20mm fillet(10mm, 64), 0mm,20mm) color #ffffff;");
    near(s.volume(), (1200.0 + 100.0 * (1.0 - PI / 4.0)) * 10.0, 1e-5);
    let s = good("part p = revolve(128, 360deg, 0mm,0mm, 10mm,0mm chamfer(1mm), 10mm,20mm fillet(2mm), 0mm,20mm) color #ffffff;");
    assert_eq!(s.bounds, [[-10.0, 0.0, -10.0], [10.0, 20.0, 10.0]]);
    let e = bad("part p = extrude(10mm, 0mm,0mm, 40mm,0mm fillet(25mm), 40mm,30mm fillet(10mm), 0mm,30mm) color #ffffff;");
    assert_eq!(e.code, "G_RANGE");
    assert!(e.message.contains("does not fit"), "{e}");
    assert_eq!(bad("part p = extrude(10mm, 0mm fillet(1mm),0mm, 40mm,0mm, 40mm,30mm) color #ffffff;").code, "SYNTAX");
    assert_eq!(bad("part p = box(10mm, 20mm fillet(1mm), 5mm) color #ffffff;").code, "SYNTAX");
}

#[test]
fn a_thread_has_its_size_and_turns_to_the_right() {
    // ISO metric: depth 0.6134 of the pitch, crest 1/8 and root 1/4 of it.
    let s = good("part p = thread(8mm, 1.5mm, 12mm, 64) color #ffffff;");
    assert_eq!(s.bounds.map(|b| b[1]), [-6.0, 6.0]);
    near(s.bounds[1][0], 8.0, 1e-9);
    let mesh = &s.shapes[0].mesh;
    let least = mesh.positions.iter().filter(|p| p[0].hypot(p[2]) > 1.0).map(|p| p[0].hypot(p[2])).fold(f64::MAX, f64::min);
    near(least, 8.0 - 0.6134 * 1.5, 1e-9);
    let (r, d) = (8.0, 0.6134 * 1.5);
    // Mean of the squared radius over one pitch: crest, two straight flanks, root.
    let mean = r * r / 8.0 + 0.625 * (r * r + r * (r - d) + (r - d) * (r - d)) / 3.0 + (r - d) * (r - d) / 4.0;
    near(s.volume(), PI * mean * 12.0, 4e-3);
    // Going up, the crest turns from +Z to +X: a right-hand thread with Y up.
    let crest = |y: f64| {
        let on: Vec<_> = mesh.positions.iter().filter(|p| (p[1] - y).abs() < 1e-6 && p[0].hypot(p[2]) > 8.0 - 1e-6).collect();
        let (x, z) = on.iter().fold((0.0, 0.0), |(x, z), p| (x + p[0], z + p[2]));
        z.atan2(x).to_degrees()
    };
    let turn = (crest(-6.0 + 1.5 / 8.0) - crest(-6.0)).rem_euclid(360.0);
    near(turn, 315.0, 1e-6);
}

#[test]
fn a_screw_fits_its_nut() {
    let s = good(
        "part nut = cut { part body = cylinder(14mm, 10mm, 6); part inside = thread(8.1mm, 1.5mm, 10mm, 32); } color #ffffff;
         part common = intersect { part screw = thread(8mm, 1.5mm, 10mm, 32); part nut1 = box(40mm,10mm,40mm); } color #ffffff;",
    );
    assert_eq!(s.plan.parts.len(), 2);
    // The screw does not reach into the nut.
    let e = bad("part p = intersect { part screw = thread(8mm, 1.5mm, 10mm, 32); part nut = cut { part body = cylinder(14mm, 10mm, 6); part inside = thread(8.1mm, 1.5mm, 10mm, 32); }; } color #ffffff;");
    assert!(e.message.contains("Nothing is left"), "{e}");
}

#[test]
fn springs_and_knurls() {
    let s = good("part p = spring(10mm, 1mm, 5mm, 4, 48) color #ffffff;");
    let length = 4.0 * (TAU * 10.0).hypot(5.0);
    near(s.volume(), PI * length, 0.06);
    near(s.bounds[1][1] - s.bounds[0][1], 22.0, 0.01);
    near(s.bounds[1][0], 11.0, 1e-9);
    assert_eq!(bad("part p = spring(10mm, 3mm, 5mm, 4, 48) color #ffffff;").code, "G_RANGE"); // the turns would touch
    assert_eq!(bad("part p = spring(1mm, 1mm, 5mm, 4, 48) color #ffffff;").code, "G_RANGE");

    let s = good("part p = knurl(20mm, 28mm, 1mm) color #ffffff;");
    assert_eq!(s.bounds.map(|b| b[1]), [-14.0, 14.0]);
    let radii: Vec<f64> = s.shapes[0].mesh.positions.iter().map(|p| p[0].hypot(p[2])).filter(|r| *r > 1.0).collect();
    near(radii.iter().copied().fold(0.0, f64::max), 20.0, 1e-9);
    near(radii.iter().copied().fold(f64::MAX, f64::min), 19.5, 1e-9);
    assert!(radii.len() > 4000);
    good("part p = intersect { part k = knurl(20mm, 28mm, 1mm); part c = cylinder(20.2mm, 28mm, 128) chamfer(1mm); } color #ffffff;");
}

#[test]
fn the_new_words_are_free_in_older_dialects() {
    for name in ["revolve", "thread", "spring", "knurl"] {
        let old = format!("solidtext 0.6; scene S {{ param {name} = 1mm; part p = box({name},1mm,1mm) color #ffffff; }}");
        open(&old, &[]).unwrap_or_else(|e| panic!("{name}: {e}"));
        assert_eq!(open(&old.replace("0.6", "0.7"), &[]).unwrap_err().code, "NAME", "{name}");
    }
}
