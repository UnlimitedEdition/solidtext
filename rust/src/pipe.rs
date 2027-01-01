//! A round section swept along a polyline. Corners are circular bends, or plain
//! mitres when the bend radius is 0. Self-crossing paths are not detected.
use crate::error::{Error, Result};
use crate::mesh::{check_budget, fail, Mesh};
use crate::num::{add, cross, dot, hypot, scale, sub, text, unit, V3};
use std::f64::consts::PI;

pub struct Pipe {
    pub outer: f64,
    pub inner: f64,
    pub bend: f64,
    pub sides: f64,
    pub points: Vec<V3>,
}

impl Pipe {
    pub fn read(args: &[f64]) -> Result<Pipe> {
        let rest = args.get(4..).unwrap_or(&[]);
        if rest.len() < 6 || rest.len() > 120 || rest.len() % 3 != 0 {
            return fail("G_ARGUMENT", "A pipe path needs 2 to 40 points.");
        }
        let points = rest.chunks_exact(3).map(|p| [p[0], p[1], p[2]]).collect();
        Ok(Pipe { outer: args[0], inner: args[1], bend: args[2], sides: args[3], points })
    }

    /// Centre-line length and corner angles in degrees, without building a mesh.
    pub fn measure(&self) -> (f64, Vec<f64>) {
        let (mut length, mut bends) = (0.0, Vec::new());
        let mut before: Option<V3> = None;
        for pair in self.points.windows(2) {
            let leg = sub(pair[1], pair[0]);
            let direction = unit(leg);
            length += hypot(&leg);
            if let Some(before) = before {
                let angle = angle(before, direction);
                if angle >= 1e-9 {
                    bends.push(angle * 180.0 / PI);
                    length += self.bend * (angle - 2.0 * libm::tan(angle / 2.0));
                }
            }
            before = Some(direction);
        }
        (length, bends)
    }
}

fn angle(a: V3, b: V3) -> f64 {
    libm::atan2(hypot(&cross(a, b)), dot(a, b))
}

fn range<T>(message: String, hint: Option<String>) -> Result<T> {
    Err(Error::new("G_RANGE", message).hint(hint))
}

/// Turn vector a by the rotation that takes one unit vector to another.
fn carry(a: V3, from: V3, to: V3) -> V3 {
    let (axis, c) = (cross(from, to), dot(from, to));
    unit(add(add(scale(a, c), cross(axis, a), 1.0), axis, dot(axis, a) / (1.0 + c)))
}

/// A center, the two axes of the cross-section, and an optional shear that puts
/// a mitred ring into the bisecting plane.
struct Section {
    center: V3,
    direction: V3,
    u: V3,
    plane: Option<V3>,
}

fn sections(pipe: &Pipe, sides: usize) -> Result<Vec<Section>> {
    let Pipe { outer, bend, points, .. } = pipe;
    let (outer, bend) = (*outer, *bend);
    let (mut legs, mut directions) = (Vec::new(), Vec::new());
    for (i, pair) in points.windows(2).enumerate() {
        let leg = sub(pair[1], pair[0]);
        let length = hypot(&leg);
        if !(length > 0.0) {
            return range(format!("Path points {i} and {} coincide.", i + 1), None);
        }
        legs.push(length);
        directions.push(leg.map(|v| v / length));
    }
    if bend > 0.0 && bend <= outer {
        let hint = format!("Use a bend radius above {}mm, or 0 for a mitred corner.", text(outer));
        return range("The bend radius must be larger than the pipe radius.".into(), Some(hint));
    }
    // Length that each corner takes from both neighbouring legs.
    let (mut angles, mut taken) = (Vec::new(), vec![0.0]);
    for i in 1..directions.len() {
        let angle = angle(directions[i - 1], directions[i]);
        if angle > PI * 170.0 / 180.0 {
            return range(format!("The path turns back on itself at point {i}."), None);
        }
        angles.push(angle);
        taken.push(if angle < 1e-9 { 0.0 } else { (if bend > 0.0 { bend } else { outer }) * libm::tan(angle / 2.0) });
    }
    taken.push(0.0);
    for (i, length) in legs.iter().enumerate() {
        let needed = taken[i] + taken[i + 1];
        if needed < *length {
            continue;
        }
        let fits = if bend > 0.0 { ((bend * length / needed - 0.005) * 100.0).floor() / 100.0 } else { 0.0 };
        let hint = if fits > outer {
            format!("A bend radius of at most {}mm fits here, or make the leg longer.", text(fits))
        } else {
            format!("Make this leg longer than {}mm.", text(needed.ceil()))
        };
        return range(format!("The leg from point {i} to point {} is too short for its corners.", i + 1), Some(hint));
    }

    let first = directions[0];
    let size = first.map(f64::abs);
    let axis = (0..3).find(|i| size[*i] == size[0].min(size[1]).min(size[2])).unwrap_or(0);
    let mut u = unit(add(std::array::from_fn(|i| if i == axis { 1.0 } else { 0.0 }), first, -first[axis]));
    let mut result = vec![Section { center: points[0], direction: first, u, plane: None }];
    for i in 1..directions.len() {
        let (a, b, angle) = (directions[i - 1], directions[i], angles[i - 1]);
        if angle < 1e-9 {
            continue;
        }
        if bend == 0.0 {
            result.push(Section { center: points[i], direction: a, u, plane: Some(unit(add(a, b, 1.0))) });
            u = carry(u, a, b);
            continue;
        }
        let side = unit(add(b, a, -dot(a, b)));
        let start = add(points[i], a, -taken[i]);
        let pivot = add(start, side, bend);
        let base = u;
        let steps = (sides as f64 * angle / (2.0 * PI)).ceil().max(2.0) as usize;
        for k in 0..=steps {
            let t = angle * k as f64 / steps as f64;
            let (s, c) = (libm::sin(t), libm::cos(t));
            let direction = if k == steps { b } else { unit(add(scale(a, c), side, s)) };
            u = if k > 0 { carry(base, a, direction) } else { base };
            result.push(Section { center: add(add(pivot, side, -bend * c), a, bend * s), direction, u, plane: None });
        }
    }
    result.push(Section { center: points[points.len() - 1], direction: directions[directions.len() - 1], u, plane: None });
    Ok(result)
}

pub fn mesh(pipe: &Pipe) -> Result<Mesh> {
    let sides = pipe.sides as usize;
    let sections = sections(pipe, sides)?;
    let hollow = pipe.inner > 0.0;
    let rings = sections.len() * if hollow { 2 } else { 1 };
    check_budget(rings * sides + if hollow { 0 } else { 2 }, 2 * rings * sides)?;
    let mut mesh = Mesh::default();
    let Mesh { positions, indices } = &mut mesh;
    let mut ring = |s: &Section, radius: f64| {
        let y = cross(s.u, s.direction);
        for i in 0..sides {
            let t = 2.0 * PI * i as f64 / sides as f64;
            let cos = libm::cos(t);
            let mut offset = add(s.u.map(|v| v * radius * cos), y, radius * libm::sin(t));
            if let Some(plane) = s.plane {
                offset = add(offset, s.direction, -dot(offset, plane) / dot(s.direction, plane));
            }
            positions.push(add(s.center, offset, 1.0));
        }
    };
    sections.iter().for_each(|s| ring(s, pipe.outer));
    if hollow {
        sections.iter().rev().for_each(|s| ring(s, pipe.inner));
    }
    let mut push = |list: [usize; 6]| indices.extend(list.map(|i| i as u32));
    let mut band = |a: usize, b: usize| {
        for i in 0..sides {
            let j = (i + 1) % sides;
            push([a + i, b + i, b + j, a + i, b + j, a + j]);
        }
    };
    (1..rings).for_each(|i| band((i - 1) * sides, i * sides));
    if hollow {
        band((rings - 1) * sides, 0);
    } else {
        let (last, a) = ((rings - 1) * sides, rings * sides);
        positions.extend([pipe.points[0], pipe.points[pipe.points.len() - 1]]);
        for i in 0..sides {
            let j = (i + 1) % sides;
            push([a, i, j, a + 1, last + j, last + i]);
        }
    }
    Ok(mesh)
}
