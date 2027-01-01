//! Rounded joints of a union. Expected volumes are worked out by hand.
use solidtext::error::Error;
use solidtext::open;
use solidtext::scene::Scene;
use std::f64::consts::{PI, TAU};

fn build(body: &str) -> Result<Scene, Error> {
    open(&format!("solidtext 0.8; scene S {{ part p = {body} color #ffffff; }}"), &[])
}
fn good(body: &str) -> Scene {
    let scene = build(body).unwrap_or_else(|e| panic!("{body}\n{e}"));
    assert_eq!(scene.shapes[0].stats.bodies, 1, "{body}");
    scene
}
fn within(a: f64, b: f64, slack: f64) {
    assert!((a - b).abs() <= slack, "{a} is not {b}");
}
/// The area between two walls and an arc that is divided into steps.
fn corner(r: f64, steps: f64) -> f64 {
    r * r * (1.0 - steps / 2.0 * (PI / 2.0 / steps).sin())
}

#[test]
fn a_straight_joint_ends_flush_with_the_faces_at_its_ends() {
    let s = good("union { part a = box(80mm,10mm,80mm); part b = box(80mm,50mm,10mm) at(0mm,20mm,-35mm); } fillet(4mm, 8)");
    within(s.volume(), 64000.0 + 80.0 * 40.0 * 10.0 + 80.0 * corner(4.0, 8.0), 1.5);
    within(s.bounds[1][0], 40.0, 1e-5);
    within(s.bounds[0][0], -40.0, 1e-5);
}

#[test]
fn the_ball_turns_around_outer_corners() {
    let s = good("union { part a = box(80mm,10mm,80mm); part b = box(30mm,40mm,30mm) at(0mm,20mm,0mm); } fillet(5mm, 8)");
    // Four straight pieces, and around the corners one full turn of the same section.
    let turn = TAU * 0.2234 * 5.0 * corner(5.0, 8.0);
    within(s.volume(), 64000.0 + 900.0 * 35.0 + 120.0 * corner(5.0, 8.0) + turn, 2.0);
}

#[test]
fn a_post_on_a_plate_gets_a_ring() {
    let s = good("union { part a = box(80mm,10mm,80mm); part b = cylinder(15mm,40mm,128) at(0mm,20mm,0mm); } fillet(5mm, 8)");
    let ring = TAU * (15.0 + 0.2234 * 5.0) * corner(5.0, 8.0);
    within(s.volume(), 64000.0 + 35.0 * 225.0 * 64.0 * (TAU / 128.0).sin() + ring, 6.0);
}

#[test]
fn corners_of_three_walls_are_filled_without_a_tunnel() {
    // A frame of 80 with an opening of 50, and a floor in it that is 9 high.
    let s = good("union { part a = cut { part f = box(80mm,30mm,80mm); part o = box(50mm,40mm,50mm); }; part b = box(60mm,6mm,60mm) at(0mm,-12mm,0mm); } fillet(5mm, 8)");
    let sharp = (6400.0 - 2500.0) * 30.0 + 2500.0 * 6.0;
    // Straight pieces of 40, and in each corner a cube of 5 less an eighth of a ball.
    let ball = 125.0 * (1.0 - PI / 6.0);
    within(s.volume(), sharp + 160.0 * corner(5.0, 8.0) + 4.0 * ball, 8.0);
    assert_eq!(s.shapes[0].stats.chi, 2, "no tunnel and no hidden hollow");
}

#[test]
fn pipes_cross_at_any_angle() {
    for (r, angle, fillet) in [(14, 90, 4), (10, 90, 3), (14, 60, 4), (8, 45, 2)] {
        let sharp = format!(
            "union {{ part a = cylinder(20mm,120mm,64) rotate(0deg,0deg,90deg); group g rotate(0deg,0deg,{}deg) {{ part b = cylinder({r}mm,60mm,64) at(0mm,30mm,0mm); }} }}",
            90 - angle
        );
        let (a, b) = (good(&sharp).volume(), good(&format!("{sharp} fillet({fillet}mm, 6)")).volume());
        assert!(b > a + 10.0 && b < 1.1 * a, "{r} {angle}: {a} {b}");
    }
}

#[test]
fn equal_pipes_that_cross_fully_and_spheres() {
    good(
        "union { part a = cylinder(10mm,80mm,64) rotate(0deg,0deg,90deg); part b = cylinder(10mm,80mm,64) rotate(90deg,0deg,0deg); } fillet(3mm, 8)",
    );
    good("union { part a = sphere(20mm,48); part b = sphere(14mm,48) at(24mm,3mm,0mm); } fillet(6mm, 8)");
}

#[test]
fn a_rounded_solid_can_be_joined_and_rounded_again() {
    let s = good(
        "union { part a = union { part d = cylinder(54mm,8mm,180) at(0mm,4mm,0mm); part n = cylinder(21mm,50mm,96) at(0mm,26mm,0mm); } fillet(1mm, 6); part f = box(41mm,24mm,12mm) at(20.5mm,16mm,0mm); } fillet(2mm, 6)",
    );
    assert_eq!(s.shapes[0].stats.chi, 2);
}

#[test]
fn clear_answers_when_it_cannot_be_done() {
    let apart = "union { part a = box(10mm,10mm,10mm); part b = box(10mm,10mm,10mm) at(30mm,0mm,0mm); }";
    assert!(build(&format!("{apart} fillet(1mm, 4)")).unwrap_err().message.contains("no joint"));
    let plain = "union { part a = box(80mm,10mm,80mm); part b = box(30mm,40mm,30mm) at(0mm,20mm,0mm); }";
    for wrong in ["fillet(0mm, 4)", "fillet(2mm, 0)", "fillet(2mm, 2.5)", "fillet(2mm, 17)"] {
        assert_eq!(build(&format!("{plain} {wrong}")).unwrap_err().code, "G_RANGE", "{wrong}");
    }
    assert_eq!(build(&format!("{plain} chamfer(2mm)")).unwrap_err().code, "SHAPE");
    let old = open(&format!("solidtext 0.7; scene S {{ part p = {plain} fillet(2mm, 4) color #ffffff; }}"), &[]).unwrap_err();
    assert!(old.to_string().contains("solidtext 0.8"), "{old}");
}

#[test]
fn a_joint_does_not_depend_on_a_lucky_radius() {
    // 1.5 was refused while 1.4 and 1.6 were not: the rim ran exactly along an edge.
    let rib = "union { part wall = box(91.8mm,82mm,80mm) at(0mm,41mm,0mm); part rib = extrude(8mm,0mm,0mm,38mm,0mm,38mm,2mm,0mm,70mm) at(43.2mm,14mm,0mm) rotate(-90deg,0deg,0deg); }";
    let block = "union { part base = box(258mm,14mm,88mm) at(0mm,7mm,0mm); part neck = box(91.8mm,82mm,80mm) at(0mm,41mm,0mm); part barrel = cylinder(54mm,94mm,96) at(0mm,84mm,0mm) rotate(90deg,0deg,0deg); }";
    for (body, radii) in [(rib, [1.25, 1.4, 1.5, 1.6, 2.0]), (block, [1.75, 1.9, 2.0, 2.1, 2.25])] {
        let sharp = good(body).volume();
        // What is added grows with the square of the radius.
        let share = radii.map(|r| (good(&format!("{body} fillet({r}mm, 6)")).volume() - sharp) / (r * r));
        for s in share {
            within(s, share[0], 0.01 * share[0]);
        }
    }
}

#[test]
fn an_error_names_the_two_solids_and_the_place() {
    // The barrel dips 2 mm into the base, so its side meets the base almost flat.
    let dip = "union { part post = box(10mm,30mm,10mm) at(70mm,15mm,0mm); part base = box(158mm,14mm,44mm) at(0mm,7mm,0mm); part barrel = cylinder(34mm,50mm,96) at(0mm,46mm,0mm) rotate(90deg,0deg,0deg); } fillet(1mm, 6)";
    let e = build(dip).unwrap_err();
    assert!(e.message.contains("between base and barrel"), "{e}");
    assert!(!e.hint.as_ref().unwrap().contains("works"), "a smaller radius does not help: {e}");
    let place = e.place.unwrap();
    within(place.at[1], 14.0, 1.0);
    within(place.at[0].abs(), (34f64.powi(2) - 32f64.powi(2)).sqrt(), 1.5);

    // The same with a neck that is nearer to the place than the barrel is.
    let neck = "union { part base = box(158mm,14mm,44mm) at(0mm,7mm,0mm); part neck = box(57.8mm,44mm,36mm) at(0mm,22mm,0mm); part barrel = cylinder(34mm,50mm,96) at(0mm,46mm,0mm) rotate(90deg,0deg,0deg); } fillet(3mm, 6)";
    let e = build(neck).unwrap_err();
    assert_eq!(e.place.as_ref().unwrap().solids, ["base", "barrel"], "{e}");

    // Two blocks that share only an edge, also when one comes from a repeat and the block is turned.
    let edge = "union { part a = box(20mm,20mm,20mm); repeat leg(i, 2) { part b = box(20mm,20mm,20mm) at(20mm * (i * 2 - 1),20mm,0mm); } }";
    let e = open(&format!("solidtext 0.8; scene S {{ part p = {edge} color #ffffff at(500mm,0mm,0mm); }}"), &[]).unwrap_err();
    let place = e.place.clone().unwrap();
    assert_eq!(place.solids, ["a", "leg"], "{e}");
    within(place.at[0].abs(), 10.0, 1e-6);
    within(place.at[1], 10.0, 1e-6);
}

#[test]
fn a_radius_in_the_hint_works() {
    let rib = |r: f64| {
        format!("union {{ part wall = box(117.3mm,97mm,113mm) at(0mm,48.5mm,0mm); part rib = extrude(8mm,0mm,0mm,38mm,0mm,38mm,2mm,0mm,85mm) at(55.2mm,14mm,0mm) rotate(-90deg,0deg,0deg); }} fillet({r}mm, 6)")
    };
    let hint = build(&rib(5.0)).unwrap_err().hint.unwrap();
    let r: f64 = hint.strip_prefix("fillet(").and_then(|h| h.split("mm").next()).expect(&hint).parse().unwrap();
    assert!(r < 5.0);
    good(&rib(r));
}
