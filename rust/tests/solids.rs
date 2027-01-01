//! cut, union, intersect and holes along X and Z. Expected sizes are worked out by hand.
use solidtext::error::Error;
use solidtext::scene::Scene;
use solidtext::{bom, glb, open, stl};

fn build(body: &str) -> Result<Scene, Error> {
    open(&format!("solidtext 0.7; scene S {{ {body} }}"), &[])
}
fn good(body: &str) -> Scene {
    let scene = build(body).unwrap_or_else(|e| panic!("{body}\n{e}"));
    glb::encode(&scene, 0.0).unwrap_or_else(|e| panic!("{body}\n{e}"));
    stl::encode(&scene, 0.0).expect("stl");
    scene
}
fn bad(body: &str) -> Error {
    match build(body) {
        Err(e) => e,
        Ok(_) => panic!("accepted: {body}"),
    }
}
fn near(a: f64, b: f64) {
    assert!((a - b).abs() <= 1e-6 * b.abs().max(1.0), "{a} is not {b}");
}
/// Area of a regular polygon inside a circle.
fn polygon(r: f64, n: f64) -> f64 {
    n / 2.0 * r * r * (std::f64::consts::TAU / n).sin()
}

#[test]
fn a_notch_flush_with_three_faces_leaves_no_skin() {
    let s = good("part p = cut { part body = box(100mm,20mm,50mm); part tool = box(40mm,10mm,50mm) at(30mm,5mm,0mm); } color #ffffff;");
    near(s.volume(), 100.0 * 20.0 * 50.0 - 40.0 * 10.0 * 50.0);
    assert_eq!(s.bounds, [[-50.0, -10.0, -25.0], [50.0, 10.0, 25.0]]);
    assert_eq!(s.triangles, 20); // an L profile: 6 sides and two caps of 4 triangles
}

#[test]
fn a_tool_exactly_as_tall_as_the_body_goes_through() {
    let s = good("part p = cut { part body = box(100mm,20mm,50mm); part tool = cylinder(10mm,20mm,32); } color #ffffff;");
    near(s.volume(), (100.0 * 50.0 - polygon(10.0, 32.0)) * 20.0);
    assert_eq!(s.shapes[0].stats.chi, 0); // one hole
}

#[test]
fn stacked_boxes_become_one_plain_box() {
    let s = good("part p = union { part a = box(30mm,10mm,20mm); part b = box(30mm,10mm,20mm) at(0mm,10mm,0mm); } color #ffffff;");
    near(s.volume(), 30.0 * 20.0 * 20.0);
    assert_eq!(s.triangles, 12);
}

#[test]
fn union_counts_shared_material_once() {
    let s = good("part p = union { part a = box(100mm,20mm,20mm); part b = box(20mm,20mm,100mm); } color #ffffff;");
    near(s.volume(), 2.0 * 40_000.0 - 8_000.0);
}

#[test]
fn intersect_keeps_only_what_is_common_to_all() {
    let s = good("part p = intersect { part a = box(100mm,20mm,20mm); part b = box(20mm,20mm,100mm); part c = box(50mm,6mm,50mm); } color #ffffff;");
    near(s.volume(), 20.0 * 6.0 * 20.0);
    assert_eq!(s.triangles, 12);
}

#[test]
fn a_closed_cavity_and_two_separate_pieces_are_valid() {
    let s = good("part p = cut { part a = box(40mm,40mm,40mm); part b = box(20mm,20mm,20mm); } color #ffffff;");
    near(s.volume(), 64_000.0 - 8_000.0);
    assert_eq!(s.shapes[0].stats.bodies, 1);
    let s = good("part p = cut { part a = box(90mm,10mm,10mm); part b = box(10mm,20mm,20mm); } color #ffffff;");
    near(s.volume(), 8_000.0);
    assert_eq!(s.shapes[0].stats.bodies, 2);
}

#[test]
fn groups_repeats_conditions_components_and_nesting_work_inside() {
    let s = good(
        "param open = true; component Peg(r) { part pin = cylinder(r,40mm,24) color #ff0000; }
         part p = cut {
           group plate at(0mm,5mm,0mm) { part a = box(50mm,10mm,50mm) at(-25mm,0mm,0mm); part b = box(50mm,10mm,50mm) at(25mm,0mm,0mm); }
           repeat row(i, 3) { let x = (i - 1) * 30mm; instance h = Peg(4mm) at(x,0mm,0mm); }
           if extra (open) { part slot = cut { part s = box(200mm,4mm,10mm) at(0mm,10mm,20mm); part keep = box(10mm,50mm,50mm); }; }
         } color #ffffff at(0mm,100mm,0mm) rotate(0deg,0deg,90deg);",
    );
    near(s.volume(), (100.0 * 50.0 - 3.0 * polygon(4.0, 24.0)) * 10.0 - 90.0 * 2.0 * 10.0);
    assert_eq!(s.plan.parts.len(), 1);
    assert_eq!(s.plan.parts[0].id, "S/p");
}

#[test]
fn holes_along_x_and_z() {
    let area = polygon(5.0, 24.0);
    let s = good("part p = box(100mm,40mm,60mm) holeX(5mm,0mm,10mm,24) color #ffffff;");
    near(s.volume(), 240_000.0 - 100.0 * area);
    let s = good("part p = box(100mm,40mm,60mm) holeZ(5mm,-20mm,0mm,24) color #ffffff;");
    near(s.volume(), 240_000.0 - 60.0 * area);
    let s = good("part p = box(100mm,40mm,60mm) hole(5mm,40mm,0mm,24) holesZ(i, 3)(5mm,(i - 1) * 20mm,0mm,24) color #ffffff;");
    near(s.volume(), 240_000.0 - 3.0 * 60.0 * area - 40.0 * area);
    // A hole along X is found where it was asked for: y first, then z.
    let s = good("part p = box(10mm,100mm,60mm) holeX(5mm,40mm,-20mm,24) color #ffffff;");
    let on: Vec<_> = s.shapes[0].mesh.positions.iter().filter(|p| p[1].abs() < 49.0).collect();
    assert_eq!(on.len(), 48);
    assert!(on.iter().all(|p| (p[1] - 40.0).abs() <= 5.0 && (p[2] + 20.0).abs() <= 5.0));
}

#[test]
fn cross_holes_work_on_round_shapes_and_cross_each_other() {
    let s = good("part p = tube(30mm,20mm,100mm,64) holeX(8mm,0mm,0mm,32) color #ffffff;");
    assert_eq!(s.shapes[0].stats.chi, 2 - 2 * 3); // a ring with two more openings
    good("part p = box(50mm,50mm,50mm) hole(10mm,0mm,0mm,32) holeX(10mm,0mm,0mm,32) holeZ(10mm,0mm,0mm,32) color #ffffff;");
    good("part p = sphere(50mm,64) holeX(10mm,0mm,0mm,32) holeZ(10mm,0mm,0mm,32) color #ffffff;");
    good("part p = cut { part a = box(50mm,50mm,50mm); part b = box(40mm,40mm,60mm); } holeX(5mm,0mm,0mm,24) color #ffffff;");
}

#[test]
fn mistakes_are_refused_with_a_place_and_a_reason() {
    let e = bad("part p = box(100mm,40mm,60mm) holeX(5mm,18mm,0mm,24) color #ffffff;");
    assert_eq!(e.code, "G_PROFILE");
    assert!(e.message.contains("crosses or touches the outline"), "{e}");
    let e = bad("part p = cut { part a = box(10mm,10mm,10mm); part b = box(20mm,20mm,20mm); } color #ffffff;");
    assert!(e.message.contains("Nothing is left"), "{e}");
    let e = bad("part p = intersect { part a = box(10mm,10mm,10mm); part b = box(10mm,10mm,10mm) at(50mm,0mm,0mm); } color #ffffff;");
    assert!(e.message.contains("Nothing is left"), "{e}");
    let e = bad("part p = cut { part a = box(10mm,10mm,10mm); part b = box(10mm,10mm,10mm) at(50mm,0mm,0mm); } color #ffffff;");
    assert!(e.message.contains("Nothing was cut"), "{e}");
    let e = bad("part p = union { part a = box(10mm,10mm,10mm); part b = box(10mm,10mm,10mm) at(10mm,10mm,0mm); } color #ffffff;");
    assert!(e.message.contains("touch"), "{e}");
    let e = bad("part p = cut { part a = box(10mm,10mm,10mm); } color #ffffff;");
    assert_eq!(e.code, "SOLID");
    let e =
        bad("part p = cut { if x (false) { part a = box(10mm,10mm,10mm); } part b = box(1mm,1mm,1mm); part c = box(1mm,1mm,1mm); } color #ffffff;");
    assert_eq!(e.code, "SOLID");
    let e = bad("part p = cut { part a = box(10mm,10mm,10mm); part b = box(5mm,20mm,5mm) spin(0deg,9deg,0deg); } color #ffffff;");
    assert_eq!(e.code, "SOLID");
    let e = bad("part p = cut { part a = box(10mm,10mm,10mm); part b = box(5mm,20mm,0mm); } color #ffffff;");
    assert_eq!(e.code, "G_RANGE");
    assert_eq!(bad("part p = cut { part a = box(10mm,10mm,10mm); part b = box(5mm,20mm,5mm); };").code, "SYNTAX");
    assert!(bad("part hole = box(1mm,1mm,1mm) color #ffffff;").to_string().contains("hole1"));
    assert!(bad("cut p { part a = box(1mm,1mm,1mm); }").to_string().contains("part NAME = cut {"));
    assert!(bad("part p = difference { part a = box(1mm,1mm,1mm); } color #ffffff;").to_string().contains("part NAME = cut {"));
}

#[test]
fn older_dialects_keep_the_new_words_free_and_point_to_the_new_one() {
    for name in ["cut", "union", "intersect", "holeX", "holeZ", "holesX", "holesZ"] {
        let old = format!("solidtext 0.6; scene S {{ param {name} = 1mm; part p = box({name},1mm,1mm) color #ffffff; }}");
        open(&old, &[]).unwrap_or_else(|e| panic!("{name}: {e}"));
        assert_eq!(open(&old.replace("0.6", "0.7"), &[]).unwrap_err().code, "NAME", "{name}");
    }
    let e = open("solidtext 0.6; scene S { part p = union { part a = box(1mm,1mm,1mm) color #ffffff; } color #ffffff; }", &[]).unwrap_err();
    assert!(e.to_string().contains("0.7"), "{e}");
}

#[test]
fn equal_cuts_are_built_once_and_listed_together() {
    let s = good("repeat r(i, 3) { part p = cut { part a = box(10mm,10mm,10mm); part b = cylinder(2mm,20mm,16); } color #ffffff density(1000) at(i * 20mm,0mm,0mm); }
                  part q = cut { part a = box(10mm,10mm,10mm); part b = cylinder(3mm,20mm,16); } color #ffffff;");
    assert_eq!(s.shapes.len(), 2);
    let rows = bom::parts(&s);
    assert_eq!((rows.len(), rows[0].quantity), (2, 3));
    assert!(rows[0].description.contains("10 x 10 x 10"), "{}", rows[0].description);
    near(rows[0].mass.unwrap(), (1000.0 - polygon(2.0, 16.0) * 10.0) * 1e-6);
}

#[test]
fn solids_of_a_group_may_touch_when_another_solid_fills_the_gap() {
    let pair = "group g { part a = box(10mm,10mm,10mm) at(-5mm,-5mm,0mm); part b = box(10mm,10mm,10mm) at(5mm,5mm,0mm); }";
    let s = good(&format!("part p = union {{ {pair} part c = box(20mm,20mm,10mm); }} color #ffffff;"));
    near(s.volume(), 4000.0);
    let s = good(&format!("part p = cut {{ part c = box(40mm,40mm,10mm); part d = box(5mm,5mm,40mm) at(0mm,0mm,0mm); {pair} }} color #ffffff;"));
    near(s.volume(), 16_000.0 - 2000.0 - 2.0 * 2.5 * 2.5 * 10.0);
    assert!(bad(&format!("part p = union {{ {pair} }} color #ffffff;")).message.contains("touch"));
}
