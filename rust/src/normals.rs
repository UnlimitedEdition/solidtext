//! Shading normals. Gently curved strips are smoothed; rims, profile corners
//! and caps stay sharp (about 29.5 degrees).
use crate::mesh::Mesh;
use crate::num::{cross, dot, hypot, round, sub, unit, V3};

const SMOOTH: f64 = 0.87;

/// One normal per triangle corner, in index order. Corner angles weight the
/// average, so the diagonal chosen for a quad does not tilt the result.
pub fn corner_normals(mesh: &Mesh) -> Vec<V3> {
    struct Face {
        key: [i64; 3],
        n: V3,
        angle: f64,
    }
    let mut faces = Vec::with_capacity(mesh.indices.len() / 3);
    let mut around: Vec<Vec<Face>> = mesh.positions.iter().map(|_| Vec::new()).collect();
    for t in mesh.indices.chunks_exact(3) {
        let p: [V3; 3] = std::array::from_fn(|k| mesh.positions[t[k] as usize]);
        let sides: [V3; 3] = std::array::from_fn(|k| unit(sub(p[(k + 1) % 3], p[k])));
        let n = unit(cross(sub(p[1], p[0]), sub(p[2], p[0])));
        faces.push(n);
        for k in 0..3 {
            let angle = libm::acos((-dot(sides[k], sides[(k + 2) % 3])).clamp(-1.0, 1.0));
            // Coplanar faces share one record. This keeps large flat fans linear.
            let key = n.map(|x| round(x * 1e6) as i64);
            let list = &mut around[t[k] as usize];
            match list.iter_mut().find(|f| f.key == key) {
                Some(known) => known.angle += angle,
                None => list.push(Face { key, n, angle }),
            }
        }
    }
    let blend = |(i, vertex): (usize, &u32)| {
        let base = faces[i / 3];
        let mut sum = [0.0; 3];
        for f in &around[*vertex as usize] {
            if dot(f.n, base) > SMOOTH {
                (0..3).for_each(|j| sum[j] += f.n[j] * f.angle);
            }
        }
        if hypot(&sum) > 0.0 {
            unit(sum)
        } else {
            base
        }
    };
    mesh.indices.iter().enumerate().map(blend).collect()
}
