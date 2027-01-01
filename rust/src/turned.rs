//! Shapes of the workshop: closed profiles turned about Y, threads, springs and knurls.
use crate::error::Result;
use crate::mesh::{check_budget, fail, Mesh};
use crate::num::{text, V3};
use crate::predicates::{area_sign, P2};
use crate::profile::triangulate;
use std::f64::consts::{PI, TAU};

/// A direction in the X,Z plane, exact at quarter turns. Angles run from +X toward +Z.
fn direction(degrees: f64) -> [f64; 2] {
    match degrees.rem_euclid(360.0) {
        0.0 => [1.0, 0.0],
        90.0 => [0.0, 1.0],
        180.0 => [-1.0, 0.0],
        270.0 => [0.0, -1.0],
        d => [libm::cos(d * PI / 180.0), libm::sin(d * PI / 180.0)],
    }
}

/// A closed profile of (radius, y), turned about Y by an angle in degrees.
pub fn revolve(sides: usize, angle: f64, points: &[P2]) -> Result<Mesh> {
    if !(angle > 0.0 && angle <= 360.0) {
        return fail("G_RANGE", "The angle of revolve must be above 0deg and at most 360deg.");
    }
    if angle / sides as f64 >= 180.0 {
        return fail("G_RANGE", "Use more segments for this angle.");
    }
    if points.iter().any(|p| p[0] < 0.0) {
        return fail("G_RANGE", "The profile of revolve must not cross the axis: every radius is 0 or more.");
    }
    let mut points = points.to_vec();
    if area_sign(&points) < 0 {
        points.reverse();
    }
    let n = points.len();
    let (_, flat) = triangulate(&points)?;
    let whole = angle == 360.0;
    let columns = if whole { sides } else { sides + 1 };
    check_budget(n * columns, 2 * n * sides)?;
    let mut mesh = Mesh::default();
    // A point on the axis is one vertex for all columns. Between two others on the axis it is not used.
    let axis = |i: usize| points[i % n][0] == 0.0;
    let mut first = vec![0; n];
    for (i, [r, y]) in points.iter().enumerate() {
        first[i] = mesh.positions.len();
        if !axis(i) {
            mesh.positions.extend((0..columns).map(|k| {
                let [c, s] = direction(angle * k as f64 / sides as f64);
                [r * c, *y, r * s]
            }));
        } else if !whole || !axis(i + n - 1) || !axis(i + 1) {
            mesh.positions.push([0.0, *y, 0.0]);
        }
    }
    let at = |i: usize, k: usize| (first[i % n] + if axis(i) { 0 } else { k % columns }) as u32;
    for i in 0..n {
        for k in 0..sides {
            let (a, b, c, d) = (at(i, k), at(i + 1, k), at(i + 1, k + 1), at(i, k + 1));
            if !axis(i + 1) {
                mesh.indices.extend([a, b, c]);
            }
            if !axis(i) {
                mesh.indices.extend([a, c, d]);
            }
        }
    }
    if !whole {
        for [a, b, c] in flat {
            mesh.indices.extend([at(a, 0), at(c, 0), at(b, 0), at(a, sides), at(b, sides), at(c, sides)]);
        }
    }
    Ok(mesh)
}

/// Rings of one size around Y, closed by flat ends. `radius` gives the surface
/// by column and ring, and `turned` which diagonal divides the square after them.
fn stack(sides: usize, heights: &[f64], radius: impl Fn(usize, usize) -> f64, turned: impl Fn(usize, usize) -> bool) -> Result<Mesh> {
    let rings = heights.len();
    check_budget(sides * rings + 2, 2 * sides * rings)?;
    let around: Vec<[f64; 2]> = (0..sides).map(|i| direction(360.0 * i as f64 / sides as f64)).collect();
    let mut mesh = Mesh::default();
    for (j, y) in heights.iter().enumerate() {
        mesh.positions.extend(around.iter().enumerate().map(|(i, [c, s])| {
            let r = radius(i, j);
            [r * c, *y, r * s]
        }));
    }
    let (low, high) = ((sides * rings) as u32, (sides * rings) as u32 + 1);
    mesh.positions.extend([[0.0, heights[0], 0.0], [0.0, heights[rings - 1], 0.0]]);
    let at = |i: usize, j: usize| (j * sides + i % sides) as u32;
    for i in 0..sides {
        mesh.indices.extend([low, at(i, 0), at(i + 1, 0), high, at(i + 1, rings - 1), at(i, rings - 1)]);
        for j in 0..rings - 1 {
            let (a, b, c, d) = (at(i, j), at(i, j + 1), at(i + 1, j + 1), at(i + 1, j));
            mesh.indices.extend(if turned(i, j) { [a, b, d, b, c, d] } else { [a, b, c, a, c, d] });
        }
    }
    Ok(mesh)
}

/// ISO metric profile: depth of the groove as a part of the pitch.
const DEPTH: f64 = 0.6134;

/// A right-hand thread. The crest is 1/8 and the root 1/4 of the pitch.
pub fn thread(radius: f64, pitch: f64, length: f64, sides: usize) -> Result<Mesh> {
    if sides % 16 != 0 {
        return fail("G_RANGE", "Thread segments must be a multiple of 16.");
    }
    let depth = DEPTH * pitch;
    if depth >= radius {
        return fail(
            "G_RANGE",
            format!("The pitch is too large for this radius. It must be below {}mm.", text((radius / DEPTH * 100.0).floor() / 100.0)),
        );
    }
    let step = pitch / sides as f64;
    let count = (length / step - 1e-6).ceil();
    if count * sides as f64 > 40_000.0 {
        return fail("G_LIMIT", "This thread has too many turns. Use fewer segments or a shorter length.");
    }
    let count = count as usize;
    let heights: Vec<f64> = (0..=count).map(|j| if j == count { length / 2.0 } else { -length / 2.0 + j as f64 * step }).collect();
    let surface = |i: usize, j: usize| {
        // Sixteenths of a turn from the middle of the crest.
        let rise = (heights[j] - heights[0]) / pitch;
        let place = (i as f64 / sides as f64 + rise).rem_euclid(1.0) * 16.0;
        let off = place.min(16.0 - place);
        radius - depth * ((off - 1.0) / 5.0).clamp(0.0, 1.0)
    };
    stack(sides, &heights, surface, |_, _| true)
}

/// A round wire wound about Y, with flat ends. It turns like a right-hand thread.
pub fn spring(radius: f64, wire: f64, pitch: f64, turns: f64, sides: usize) -> Result<Mesh> {
    if wire >= radius {
        return fail("G_RANGE", "The wire must be thinner than the spring: its radius is measured to the middle of the wire.");
    }
    if !(0.25..=200.0).contains(&turns) {
        return fail("G_RANGE", "A spring has from 0.25 to 200 turns.");
    }
    let slope = crate::num::hypot(&[TAU * radius, pitch]);
    // Between neighbouring turns, square to the wire.
    if turns > 1.0 && pitch * TAU * radius / slope <= 2.0 * wire {
        return fail(
            "G_RANGE",
            format!("The turns of this spring touch. Use a pitch above {}mm.", text((2.0 * wire * slope / (TAU * radius) * 100.0).ceil() / 100.0)),
        );
    }
    let steps = (turns * sides as f64).ceil() as usize;
    let round = (sides / 3).clamp(8, 32);
    check_budget(round * (steps + 1) + 2, 2 * round * (steps + 1))?;
    let mut mesh = Mesh::default();
    let center = |k: usize| -> (V3, [f64; 2]) {
        let turn = turns * k as f64 / steps as f64;
        let [c, s] = direction(-360.0 * turn);
        ([radius * c, pitch * (turn - turns / 2.0), radius * s], [c, s])
    };
    let (flat, rise) = (TAU * radius / slope, pitch / slope);
    for k in 0..=steps {
        let (m, [c, s]) = center(k);
        for i in 0..round {
            let [out, up] = direction(360.0 * i as f64 / round as f64);
            // `up` is square to the wire and to the direction away from the axis.
            mesh.positions
                .push([m[0] + wire * (out * c - up * rise * s), m[1] + wire * up * flat, m[2] + wire * (out * s + up * rise * c)].map(|v| v + 0.0));
        }
    }
    let at = |k: usize, i: usize| (k * round + i % round) as u32;
    let ends = (round * (steps + 1)) as u32;
    mesh.positions.extend([center(0).0, center(steps).0]);
    for i in 0..round {
        mesh.indices.extend([ends, at(0, i), at(0, i + 1), ends + 1, at(steps, i + 1), at(steps, i)]);
        for k in 0..steps {
            mesh.indices.extend([at(k, i), at(k + 1, i + 1), at(k, i + 1), at(k, i), at(k + 1, i), at(k + 1, i + 1)]);
        }
    }
    Ok(mesh)
}

/// Grip surface of crossed grooves at 30 degrees to the axis, half a pitch deep.
pub fn knurl(radius: f64, height: f64, pitch: f64) -> Result<Mesh> {
    let depth = pitch / 2.0;
    let around = crate::num::round(TAU * radius * libm::cos(PI / 6.0) / pitch);
    let rows = crate::num::round(height / pitch).max(1.0);
    if around < 8.0 || depth >= radius {
        return fail("G_RANGE", "The pitch of this knurl is too large for its radius.");
    }
    if around * rows > 20_000.0 {
        return fail("G_LIMIT", "This knurl is too fine. Use a larger pitch or a smaller height.");
    }
    let (sides, rows) = (2 * around as usize, rows as usize);
    let heights: Vec<f64> = (0..=rows).map(|j| height * (j as f64 / rows as f64 - 0.5)).collect();
    // Grooves run through every second point; the points between them are the tips.
    stack(sides, &heights, |i, j| if (i + j) % 2 == 0 { radius - depth } else { radius }, |i, j| (i + j) % 2 == 1)
}
