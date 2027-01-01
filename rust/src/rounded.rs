//! Edge treatments: quarter-circle samples and the box with chamfered or rounded edges.
use crate::error::Result;
use crate::mesh::{check_budget, Mesh};
use crate::num::{cross, dot, hypot, sub};
use std::f64::consts::PI;

/// Sine of 90 degrees * t / steps for t = 0..=steps. Backwards it is the cosine.
pub fn quarter(steps: usize) -> Vec<f64> {
    (0..=steps).map(|t| libm::sin(t as f64 / steps as f64 * (PI / 2.0))).collect()
}

/// An inner box swept by a ball of radius `size`, sampled with `steps` per quarter turn.
/// Each of the 8 corners owns an octant patch; edge strips and flat faces reuse
/// the patch boundaries, so there are no cracks or T-junctions. With one step the
/// patch is a single triangle, which is the flat chamfer.
pub fn rounded_box(dimensions: &[f64], size: f64, steps: usize) -> Result<Mesh> {
    let per_corner = (steps + 1) * (steps + 2) / 2;
    let vertices = 8 * per_corner;
    check_budget(vertices, 2 * vertices - 4)?;
    let arc = quarter(steps);
    let mut mesh = Mesh::default();
    // Patch point (i, j) leans i steps toward X, j toward Y and the rest toward Z.
    let at = |corner: usize, [i, j]: [usize; 2]| corner * per_corner + i * (steps + 1) - (i * i - i) / 2 + j;
    for corner in 0..8 {
        for i in 0..=steps {
            for j in 0..=steps - i {
                let direction = [arc[i], arc[j], arc[steps - i - j]];
                // On the patch boundary the samples are already a unit circle.
                let norm = if i > 0 && j > 0 && i + j < steps { hypot(&direction) } else { 1.0 };
                // Measured from the outer face, so the outer dimensions stay exact.
                mesh.positions.push(std::array::from_fn(|axis| {
                    let side = if corner >> axis & 1 == 1 { 1.0 } else { -1.0 };
                    side * (dimensions[axis] / 2.0 - size * (1.0 - direction[axis] / norm))
                }));
            }
        }
    }
    let Mesh { positions, indices } = &mut mesh;
    // The box is convex around the origin, so every triangle can be oriented alone.
    let mut add = |a: usize, b: usize, c: usize| {
        let (p, q, r) = (positions[a], positions[b], positions[c]);
        let outward = dot(p, cross(sub(q, p), sub(r, p))) > 0.0;
        indices.extend(if outward { [a, b, c] } else { [a, c, b] }.map(|i| i as u32));
    };
    for corner in 0..8 {
        for i in 0..steps {
            for j in 0..steps - i {
                add(at(corner, [i, j]), at(corner, [i + 1, j]), at(corner, [i, j + 1]));
                if i + j + 1 < steps {
                    add(at(corner, [i + 1, j]), at(corner, [i + 1, j + 1]), at(corner, [i, j + 1]));
                }
            }
        }
    }
    let mut patch = |[a, b, c, d]: [usize; 4]| {
        add(a, b, c);
        add(a, c, d);
    };
    // Boundary arcs of a patch, one for the edges running along each axis.
    let along = |axis: usize, t: usize| [[0, t], [t, 0], [t, steps - t]][axis];
    for axis in 0..3 {
        for low in (0..8).filter(|low| low >> axis & 1 == 0) {
            let high = low | 1 << axis;
            for t in 0..steps {
                let (a, b) = (along(axis, t), along(axis, t + 1));
                patch([at(low, a), at(high, a), at(high, b), at(low, b)]);
            }
        }
    }
    let tips = [[steps, 0], [0, steps], [0, 0]];
    for (axis, tip) in tips.into_iter().enumerate() {
        let (u, v) = (1 << ((axis + 1) % 3), 1 << ((axis + 2) % 3));
        for side in [0, 1 << axis] {
            patch([side, side | u, side | u | v, side | v].map(|corner| at(corner, tip)));
        }
    }
    Ok(mesh)
}
