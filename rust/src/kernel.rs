//! Shapes: checks arguments, builds the mesh and proves it closed.
use crate::error::Result;
use crate::mesh::{check_budget, fail, inspect, Mesh, Stats, COORDINATE_LIMIT as LIMIT};
use crate::num::{hypot, single, text, V3};
use crate::perforated::{prism, MAX_HOLES, MAX_POINTS};
use crate::pipe::{self, Pipe};
use crate::predicates::P2;
use crate::profile::triangulate;
use crate::rounded::{quarter, rounded_box};
use crate::turned;
use std::f64::consts::PI;

fn check_arguments(args: &[f64], min: usize, max: usize) -> Result<()> {
    if args.len() < min || args.len() > max || (args.len() - min) % 2 != 0 {
        return fail("G_ARGUMENT", "Unexpected geometry argument count.");
    }
    if args.iter().any(|a| !a.is_finite()) {
        return fail("G_ARGUMENT", "Geometry arguments must be finite numbers.");
    }
    Ok(())
}

fn count(n: f64, min: u32, max: u32, label: &str) -> Result<usize> {
    if n.fract() != 0.0 || n < f64::from(min) || n > f64::from(max) {
        return fail("G_RANGE", format!("{label} must be an integer from {min} to {max}."));
    }
    Ok(n as usize)
}

fn length_to(value: f64, label: &str, maximum: f64) -> Result<()> {
    if value <= 0.0 || value > maximum {
        return fail("G_RANGE", format!("{label} must be positive and at most {} mm.", text(maximum)));
    }
    Ok(())
}
fn length(value: f64, label: &str) -> Result<()> {
    length_to(value, label, 2.0 * LIMIT)
}
fn radius(value: f64, label: &str) -> Result<()> {
    length_to(value, label, LIMIT)
}

impl Mesh {
    fn triangles(&mut self, list: &[usize]) {
        self.indices.extend(list.iter().map(|i| *i as u32));
    }
    fn quad(&mut self, a: usize, b: usize, c: usize, d: usize, alternate: bool) {
        self.triangles(&if alternate { [a, b, d, b, c, d] } else { [a, b, c, a, c, d] });
    }
    fn band(&mut self, sides: usize, start: usize, end: usize, alternate: bool) {
        for i in 0..sides {
            let j = (i + 1) % sides;
            self.quad(start + i, end + i, end + j, start + j, alternate);
        }
    }
}

fn extrusion(height: f64, points: &[P2]) -> Result<Mesh> {
    let n = points.len();
    check_budget(2 * n, 4 * n - 4)?;
    let (ring, triangles) = triangulate(points)?;
    let mut mesh = Mesh::default();
    for y in [-height / 2.0, height / 2.0] {
        mesh.positions.extend(points.iter().map(|[x, z]| [*x, y, *z]));
    }
    // Counterclockwise in the X,Z plane points down the Y axis.
    for [a, b, c] in triangles {
        mesh.triangles(&[a, b, c, c + n, b + n, a + n]);
    }
    for i in 0..n {
        let (a, b) = (ring[i], ring[(i + 1) % n]);
        mesh.quad(a, a + n, b + n, b, false);
    }
    Ok(mesh)
}

fn rectangle(width: f64, depth: f64) -> Vec<P2> {
    let (x, z) = (width / 2.0, depth / 2.0);
    vec![[-x, -z], [x, -z], [x, z], [-x, z]]
}

fn cuboid(args: &[f64]) -> Result<Mesh> {
    check_arguments(args, 3, 3)?;
    length(args[0], "Width")?;
    length(args[1], "Height")?;
    length(args[2], "Depth")?;
    extrusion(args[1], &rectangle(args[0], args[2]))
}

fn pairs(args: &[f64]) -> Vec<P2> {
    args[1..].chunks_exact(2).map(|p| [p[0], p[1]]).collect()
}

fn extrude(args: &[f64]) -> Result<Mesh> {
    check_arguments(args, 7, 1025)?;
    length(args[0], "Height")?;
    if args[1..].iter().any(|v| v.abs() > LIMIT) {
        return fail("G_RANGE", "The X,Z profile must be within ±100000 mm.");
    }
    extrusion(args[0], &pairs(args))
}

fn ring(positions: &mut Vec<V3>, sides: usize, radius: f64, y: f64, rotation: f64) {
    for i in 0..sides {
        // Rings advance in X,Z. Positive Y rotation takes +X toward -Z.
        let degrees = (360.0 * i as f64 / sides as f64 - rotation) % 360.0;
        positions.push(if degrees == 0.0 {
            [radius, y, 0.0]
        } else if degrees == 90.0 || degrees == -270.0 {
            [0.0, y, radius]
        } else if degrees == 180.0 || degrees == -180.0 {
            [-radius, y, 0.0]
        } else if degrees == 270.0 || degrees == -90.0 {
            [0.0, y, -radius]
        } else {
            let angle = degrees * PI / 180.0;
            [radius * libm::cos(angle), y, radius * libm::sin(angle)]
        });
    }
}

/// A ring of points at each (radius, y, rotation), joined into one surface.
fn swept(sides: usize, sections: &[V3], hollow: bool) -> Result<Mesh> {
    let vertices = sides * sections.len();
    check_budget(vertices + if hollow { 0 } else { 2 }, 2 * vertices)?;
    if !hollow && sections.windows(2).any(|s| single(s[1][1]) <= single(s[0][1])) {
        return fail("G_PRECISION", "Ring heights must remain distinct at binary32 precision.");
    }
    let mut mesh = Mesh::default();
    let mut before = 0.0;
    for [radius, y, rotation] in sections {
        let offset = mesh.positions.len();
        ring(&mut mesh.positions, sides, *radius, *y, *rotation);
        // Take the shorter angular diagonal on a twisted band.
        if offset > 0 {
            mesh.band(sides, offset - sides, offset, *rotation < before);
        }
        before = *rotation;
    }
    let last = vertices - sides;
    if hollow {
        mesh.band(sides, last, 0, false);
    } else {
        mesh.positions.extend([[0.0, sections[0][1], 0.0], [0.0, sections[sections.len() - 1][1], 0.0]]);
        caps(&mut mesh, sides, last, vertices);
    }
    Ok(mesh)
}

fn caps(mesh: &mut Mesh, sides: usize, last: usize, center: usize) {
    for i in 0..sides {
        let j = (i + 1) % sides;
        mesh.triangles(&[center, i, j, center + 1, last + j, last + i]);
    }
}

fn cylinder(args: &[f64]) -> Result<Mesh> {
    check_arguments(args, 3, 3)?;
    let sides = count(args[2], 3, 256, "Segments")?;
    radius(args[0], "Radius")?;
    length(args[1], "Height")?;
    swept(sides, &[[args[0], -args[1] / 2.0, 0.0], [args[0], args[1] / 2.0, 0.0]], false)
}

fn tube(args: &[f64]) -> Result<Mesh> {
    check_arguments(args, 4, 4)?;
    let [outer, inner, height, sides] = [args[0], args[1], args[2], args[3]];
    let sides = count(sides, 3, 256, "Segments")?;
    radius(outer, "Outer radius")?;
    radius(inner, "Inner radius")?;
    if inner >= outer {
        return fail("G_RANGE", "Inner radius must be smaller than outer radius.");
    }
    length(height, "Height")?;
    let y = height / 2.0;
    swept(sides, &[[outer, -y, 0.0], [outer, y, 0.0], [inner, y, 0.0], [inner, -y, 0.0]], true)
}

fn lathe(args: &[f64]) -> Result<Mesh> {
    check_arguments(args, 5, 129)?;
    let sides = count(args[0], 3, 256, "Segments")?;
    let mut sections: Vec<V3> = Vec::new();
    for [r, y] in pairs(args) {
        radius(r, "Radius")?;
        if y.abs() > LIMIT || sections.last().is_some_and(|s| y <= s[1]) {
            return fail("G_RANGE", "Lathe Y positions must increase strictly within ±100000 mm.");
        }
        sections.push([r, y, 0.0]);
    }
    swept(sides, &sections, false)
}

fn loft(args: &[f64]) -> Result<Mesh> {
    check_arguments(args, 6, 6)?;
    let [sides, height, bottom, top, twist, layers] = [args[0], args[1], args[2], args[3], args[4], args[5]];
    let n = count(sides, 3, 256, "Sides")?;
    let steps = count(layers, 1, 128, "Layers")?;
    length(height, "Height")?;
    radius(bottom, "Bottom radius")?;
    radius(top, "Top radius")?;
    if twist.abs() / layers >= 180.0 / sides {
        return fail("G_RANGE", "Loft requires |twist| / layers < 180 degrees / sides.");
    }
    let section = |i: usize| {
        let t = i as f64 / layers;
        // Anchor at the nearer endpoint, including when both radii are at the limit.
        let r = if t < 0.5 { bottom + t * (top - bottom) } else { top + (1.0 - t) * (bottom - top) };
        [r, (t - 0.5) * height, t * twist]
    };
    swept(n, &(0..=steps).map(section).collect::<Vec<_>>(), false)
}

fn sphere(args: &[f64]) -> Result<Mesh> {
    check_arguments(args, 2, 2)?;
    let sides = count(args[1], 8, 128, "Segments")?;
    if sides % 2 == 1 {
        return fail("G_RANGE", "Sphere segments must be even.");
    }
    radius(args[0], "Radius")?;
    let bands = sides / 2;
    let vertices = sides * (bands - 1) + 2;
    check_budget(vertices, 2 * vertices - 4)?;
    let mut meridian = Vec::new();
    ring(&mut meridian, sides, args[0], 0.0, 0.0);
    let mut mesh = Mesh::default();
    for i in 1..bands {
        // Mirror the southern latitudes so both hemispheres match exactly.
        let [cos, _, sin] = meridian[i.min(bands - i)];
        let offset = mesh.positions.len();
        let y = if 2 * i == bands {
            0.0
        } else if 2 * i < bands {
            -cos
        } else {
            cos
        };
        ring(&mut mesh.positions, sides, sin, y, 0.0);
        if offset > 0 {
            mesh.band(sides, offset - sides, offset, false);
        }
    }
    let south = mesh.positions.len();
    mesh.positions.extend([[0.0, -args[0], 0.0], [0.0, args[0], 0.0]]);
    caps(&mut mesh, sides, south - sides, south);
    Ok(mesh)
}

fn cone(args: &[f64]) -> Result<Mesh> {
    check_arguments(args, 4, 4)?;
    let [bottom, top, height, sides] = [args[0], args[1], args[2], args[3]];
    let sides = count(sides, 3, 256, "Segments")?;
    if [bottom, top].iter().any(|r| !(0.0..=LIMIT).contains(r)) {
        return fail("G_RANGE", format!("Cone radii must be from 0 to {} mm.", text(LIMIT)));
    }
    if bottom == 0.0 && top == 0.0 {
        return fail("G_RANGE", "At least one cone radius must be positive.");
    }
    length(height, "Height")?;
    let y = height / 2.0;
    if bottom > 0.0 && top > 0.0 {
        return swept(sides, &[[bottom, -y, 0.0], [top, y, 0.0]], false);
    }
    check_budget(sides + 2, 2 * sides)?;
    let pointed = top == 0.0;
    let mut mesh = Mesh::default();
    let (r, base) = if pointed { (bottom, -y) } else { (top, y) };
    ring(&mut mesh.positions, sides, r, base, 0.0);
    mesh.positions.extend([[0.0, base, 0.0], [0.0, -base, 0.0]]);
    let (center, apex) = (sides, sides + 1);
    for i in 0..sides {
        let j = (i + 1) % sides;
        mesh.triangles(&if pointed { [center, i, j, i, apex, j] } else { [center, j, i, apex, i, j] });
    }
    Ok(mesh)
}

fn sweep(args: &[f64]) -> Result<Mesh> {
    if args.iter().any(|a| !a.is_finite()) {
        return fail("G_ARGUMENT", "Geometry arguments must be finite numbers.");
    }
    let pipe = Pipe::read(args)?;
    count(pipe.sides, 3, 128, "Segments")?;
    radius(pipe.outer, "Outer radius")?;
    if pipe.inner < 0.0 || pipe.inner >= pipe.outer {
        return fail("G_RANGE", "Inner radius must be 0 for a solid bar, or smaller than the outer radius.");
    }
    if pipe.bend < 0.0 || pipe.bend > LIMIT {
        return fail("G_RANGE", "Bend radius must be 0 or positive.");
    }
    pipe::mesh(&pipe)
}

fn turned_profile(args: &[f64]) -> Result<Mesh> {
    check_arguments(args, 8, 1026)?;
    if args[2..].iter().any(|v| v.abs() > LIMIT) {
        return fail("G_RANGE", "The profile must be within ±100000 mm.");
    }
    let points: Vec<P2> = args[2..].chunks_exact(2).map(|p| [p[0], p[1]]).collect();
    turned::revolve(count(args[0], 3, 256, "Segments")?, args[1], &points)
}

fn threaded(args: &[f64]) -> Result<Mesh> {
    check_arguments(args, 4, 4)?;
    radius(args[0], "Radius")?;
    length(args[1], "Pitch")?;
    length(args[2], "Length")?;
    turned::thread(args[0], args[1], args[2], count(args[3], 16, 128, "Segments")?)
}

fn wound(args: &[f64]) -> Result<Mesh> {
    check_arguments(args, 5, 5)?;
    radius(args[0], "Radius")?;
    radius(args[1], "Wire radius")?;
    length(args[2], "Pitch")?;
    turned::spring(args[0], args[1], args[2], args[3], count(args[4], 8, 128, "Segments")?)
}

fn knurled(args: &[f64]) -> Result<Mesh> {
    check_arguments(args, 3, 3)?;
    radius(args[0], "Radius")?;
    length(args[1], "Height")?;
    length(args[2], "Pitch")?;
    turned::knurl(args[0], args[1], args[2])
}

/// How finely a rounded corner is divided when the program does not say.
const ARC_STEP: f64 = 7.5;

/// A corner of a profile, by number: its size, and steps for an arc or 0 for a straight cut.
pub type Corner = (usize, f64, Option<f64>, bool);

/// Replace corners of a closed profile by arcs or straight cuts.
pub fn shape_corners(points: &[P2], corners: &[Corner]) -> Result<Vec<P2>> {
    let n = points.len();
    let mut size = vec![0.0; n];
    let plan: Vec<(f64, f64)> = corners
        .iter()
        .map(|(i, amount, _, arc)| {
            let (a, p, b) = (points[(i + n - 1) % n], points[*i], points[(i + 1) % n]);
            let (u, v) = ([a[0] - p[0], a[1] - p[1]], [b[0] - p[0], b[1] - p[1]]);
            // The angle between the two sides.
            let between = libm::atan2((u[0] * v[1] - u[1] * v[0]).abs(), u[0] * v[0] + u[1] * v[1]);
            if *amount <= 0.0 {
                return fail("G_RANGE", "The size of a rounded or cut corner must be positive.");
            }
            if between < 1e-6 || between > PI - 1e-6 {
                return fail("G_RANGE", "A straight line has no corner to round or cut here.");
            }
            let back = if *arc { amount / libm::tan(between / 2.0) } else { *amount };
            size[*i] = back;
            Ok((back, between))
        })
        .collect::<Result<_>>()?;
    for i in 0..n {
        let j = (i + 1) % n;
        let side = hypot(&[points[j][0] - points[i][0], points[j][1] - points[i][1]]);
        if size[i] + size[j] > side * (1.0 + 1e-9) {
            let message = format!(
                "A rounded or cut corner does not fit: the side from point {} to point {} is {} mm long and needs {} mm.",
                i + 1,
                j + 1,
                crate::num::trimmed(side, 3),
                crate::num::trimmed(size[i] + size[j], 3)
            );
            return fail("G_RANGE", message);
        }
    }
    let mut result: Vec<P2> = Vec::new();
    let mut add = |p: P2| {
        if result.last().map_or(true, |q| hypot(&[q[0] - p[0], q[1] - p[1]]) > 1e-9) {
            result.push(p);
        }
    };
    for (i, p) in points.iter().enumerate() {
        let Some(k) = corners.iter().position(|c| c.0 == i) else {
            add(*p);
            continue;
        };
        let ((back, between), (_, radius, steps, arc)) = (plan[k], corners[k]);
        let toward = |q: P2| {
            let d = hypot(&[q[0] - p[0], q[1] - p[1]]);
            [(q[0] - p[0]) / d, (q[1] - p[1]) / d]
        };
        let (u, v) = (toward(points[(i + n - 1) % n]), toward(points[(i + 1) % n]));
        let (from, to) = ([p[0] + back * u[0], p[1] + back * u[1]], [p[0] + back * v[0], p[1] + back * v[1]]);
        add(from);
        if arc {
            let turn = PI - between;
            let steps = match steps {
                Some(n) => count(n, 1, 128, "Corner steps")?,
                None => (turn * 180.0 / PI / ARC_STEP - 1e-9).ceil().max(1.0) as usize,
            };
            // The middle of the arc lies on the line that halves the corner.
            let half = [u[0] + v[0], u[1] + v[1]];
            let far = radius / libm::sin(between / 2.0) / hypot(&half);
            let middle = [p[0] + half[0] * far, p[1] + half[1] * far];
            let (a, b) = ([from[0] - middle[0], from[1] - middle[1]], [to[0] - middle[0], to[1] - middle[1]]);
            for s in 1..steps {
                let t = turn * s as f64 / steps as f64;
                let (x, y) = (libm::sin(turn - t) / libm::sin(turn), libm::sin(t) / libm::sin(turn));
                add([middle[0] + x * a[0] + y * b[0], middle[1] + x * a[1] + y * b[1]]);
            }
        }
        add(to);
    }
    if result.len() > 1 && hypot(&[result[0][0] - result[result.len() - 1][0], result[0][1] - result[result.len() - 1][1]]) <= 1e-9 {
        result.pop();
    }
    if result.len() > 512 {
        return fail("G_LIMIT", "A profile may contain at most 512 points, with rounded corners included.");
    }
    Ok(result)
}

fn construct(op: &str, args: &[f64]) -> Result<Mesh> {
    match op {
        "pipe" => sweep(args),
        "revolve" => turned_profile(args),
        "thread" => threaded(args),
        "spring" => wound(args),
        "knurl" => knurled(args),
        "box" => cuboid(args),
        "cylinder" => cylinder(args),
        "tube" => tube(args),
        "extrude" => extrude(args),
        "lathe" => lathe(args),
        "loft" => loft(args),
        "sphere" => sphere(args),
        "cone" => cone(args),
        _ => fail("G_ARGUMENT", "Unknown kernel operation."),
    }
}

fn circle(sides: usize, radius: f64, x: f64, z: f64) -> Vec<P2> {
    let mut points = Vec::new();
    ring(&mut points, sides, radius, 0.0, 0.0);
    points.iter().map(|[px, _, pz]| [x + px, z + pz]).collect()
}

fn perforate(op: &str, args: &[f64], holes: &[[f64; 4]]) -> Result<Mesh> {
    if holes.is_empty() || holes.len() > MAX_HOLES {
        return fail("G_ARGUMENT", format!("Expected 1 to {MAX_HOLES} holes."));
    }
    let mut points = 0;
    for hole in holes {
        check_arguments(hole, 4, 4)?;
        radius(hole[0], "Hole radius")?;
        if hole[1].abs() > LIMIT || hole[2].abs() > LIMIT {
            return fail("G_RANGE", "Hole centers must be within ±100000 mm.");
        }
        points += count(hole[3], 3, 256, "Hole segments")?;
        if points > MAX_POINTS {
            return fail("G_LIMIT", format!("A perforated profile may contain at most {MAX_POINTS} points."));
        }
    }
    // Validate the solid by its own rules first, then take its outline in X,Z.
    if !["box", "cylinder", "extrude"].contains(&op) {
        return fail("G_ARGUMENT", "This operation does not support holes.");
    }
    construct(op, args)?;
    let (height, outer) = match op {
        "box" => (args[1], rectangle(args[0], args[2])),
        "cylinder" => (args[1], circle(args[2] as usize, args[0], 0.0, 0.0)),
        _ => (args[0], pairs(args)),
    };
    let mut contours = vec![outer];
    contours.extend(holes.iter().map(|[r, x, z, sides]| circle(*sides as usize, *r, *x, *z)));
    prism(height, &contours).map_err(|mut error| {
        if error.code == "G_PROFILE" {
            if let Some((hint, hole, radius)) = advice(&contours[0], holes) {
                error.hint = Some(hint);
                error.fit = Some((hole, radius));
            }
        }
        error
    })
}

/// Largest radius that keeps the first offending hole clear of the outline and
/// of every other hole, measured on the ideal circles and rounded down.
fn advice(outer: &[P2], holes: &[[f64; 4]]) -> Option<(String, usize, f64)> {
    let sides = || outer.iter().enumerate().map(|(i, a)| (*a, outer[(i + 1) % outer.len()]));
    for (i, [r, x, z, _]) in holes.iter().copied().enumerate() {
        let inside = sides().filter(|(a, b)| (a[1] > z) != (b[1] > z) && x < a[0] + (z - a[1]) * (b[0] - a[0]) / (b[1] - a[1])).count() % 2 == 1;
        if !inside {
            return Some((format!("Move the center of hole {i} inside the outline."), i, 0.0));
        }
        let edge = sides().fold(f64::INFINITY, |least, (a, b)| {
            let (ux, uz) = (b[0] - a[0], b[1] - a[1]);
            let t = (((x - a[0]) * ux + (z - a[1]) * uz) / (ux * ux + uz * uz)).clamp(0.0, 1.0);
            least.min(hypot(&[x - a[0] - t * ux, z - a[1] - t * uz]))
        });
        let others = holes.iter().enumerate().filter(|(j, _)| *j != i);
        let room = others.fold(edge, |least, (_, h)| least.min(hypot(&[h[1] - x, h[2] - z]) - h[0]));
        if r < room {
            continue;
        }
        let largest = ((room - 0.005) * 100.0).floor() / 100.0;
        return Some(if largest > 0.0 {
            (format!("Hole {i} fits with a radius of at most {}mm, or move it away.", text(largest)), i, largest)
        } else {
            (format!("Hole {i} has no room here. Move it away from the edge or the other hole."), i, 0.0)
        });
    }
    None
}

fn treat_edges(op: &str, args: &[f64], edge: [f64; 2]) -> Result<Mesh> {
    if op != "box" && op != "cylinder" {
        return fail("G_ARGUMENT", "This operation does not support edge treatment.");
    }
    check_arguments(&edge, 2, 2)?;
    // Validate the sharp solid by its own rules first.
    construct(op, args)?;
    let size = edge[0];
    let steps = count(edge[1], 1, 16, "Edge steps")?;
    if size <= 0.0 {
        return fail("G_RANGE", "Edge size must be positive.");
    }
    if op == "box" {
        if args.iter().any(|d| 2.0 * size >= *d) {
            return fail("G_RANGE", "Twice the edge size must be smaller than width, height and depth.");
        }
        return rounded_box(args, size, steps);
    }
    let (r, height) = (args[0], args[1]);
    if 2.0 * size >= height || size >= r {
        return fail("G_RANGE", "Edge size must be smaller than the radius and half the height.");
    }
    // Insets are measured from the outer surface, so the outer dimensions stay exact.
    let (arc, y) = (quarter(steps), height / 2.0);
    let bottom = (0..=steps).map(|t| [r - size * (1.0 - arc[t]), -y + size * (1.0 - arc[steps - t]), 0.0]);
    let top = (0..=steps).map(|t| [r - size * (1.0 - arc[steps - t]), y - size * (1.0 - arc[t]), 0.0]);
    swept(args[2] as usize, &bottom.chain(top).collect::<Vec<_>>(), false)
}

/// Build one shape, with holes or an edge treatment, and prove that it is a closed solid.
pub fn make(op: &str, args: &[f64], holes: Option<&[[f64; 4]]>, edge: Option<[f64; 2]>) -> Result<(Mesh, Stats)> {
    let mesh = match (holes, edge) {
        (Some(_), Some(_)) => return fail("G_ARGUMENT", "Holes and an edge treatment cannot be combined."),
        (Some(holes), None) => perforate(op, args, holes)?,
        (None, Some(edge)) => treat_edges(op, args, edge)?,
        (None, None) => construct(op, args)?,
    };
    let stats = inspect(&mesh)?;
    Ok((mesh, stats))
}
