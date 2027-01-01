//! Triangles for one simple outline, by ear clipping with exact signs.
use crate::error::Result;
use crate::mesh::{fail, Set};
use crate::num::single;
use crate::predicates::{area_sign, orient, separated, touches, P2};

fn check_loop(p: &[P2], code: &'static str) -> Result<bool> {
    let n = p.len();
    let unique: Set<[u64; 2]> = p.iter().map(|q| q.map(|v| (v + 0.0).to_bits())).collect();
    if unique.len() != n {
        return fail(code, "Repeated profile vertex. The loop closes implicitly.");
    }
    for i in 0..n {
        let (prev, a, b) = (p[(i + n - 1) % n], p[i], p[(i + 1) % n]);
        if orient(prev, a, b) == 0 && (separated(a[0], a[0], prev[0], b[0]) || separated(a[1], a[1], prev[1], b[1])) {
            return fail(code, "Overlapping consecutive profile edges.");
        }
        for j in i + 2..n {
            if !(i == 0 && j == n - 1) && touches(a, b, p[j], p[(j + 1) % n]) {
                return fail(code, "Profile edges cross or touch.");
            }
        }
    }
    match area_sign(p) {
        0 => fail(code, "Zero-area profile."),
        sign => Ok(sign < 0),
    }
}

fn is_ear(p: &[P2], active: &[usize], a: usize, b: usize, c: usize) -> bool {
    let (x, y, z) = (p[a], p[b], p[c]);
    orient(x, y, z) > 0
        && active.iter().all(|i| {
            // Include the diagonal boundary so clipping never strands a collinear point.
            *i == a || *i == b || *i == c || orient(x, y, p[*i]) < 0 || orient(y, z, p[*i]) < 0 || orient(z, x, p[*i]) < 0
        })
}

/// The loop in counterclockwise order, and its triangles.
pub fn triangulate(points: &[P2]) -> Result<(Vec<usize>, Vec<[usize; 3]>)> {
    let clockwise = check_loop(points, "G_PROFILE")?;
    let preview: Vec<P2> = points.iter().map(|q| q.map(single)).collect();
    if check_loop(&preview, "G_PRECISION")? != clockwise {
        return fail("G_PRECISION", "Profile winding changes at binary32 precision.");
    }
    let mut ring: Vec<usize> = (0..points.len()).collect();
    if clockwise {
        ring.reverse();
    }
    let mut active = ring.clone();
    let mut triangles = Vec::new();
    while active.len() >= 3 {
        let n = active.len();
        let ear = (0..n).find(|i| is_ear(points, &active, active[(i + n - 1) % n], active[*i], active[(i + 1) % n]));
        let Some(i) = ear else { return fail("G_PROFILE", "Cannot triangulate the simple profile.") };
        triangles.push([active[(i + n - 1) % n], active[i], active[(i + 1) % n]]);
        active.remove(i);
    }
    Ok((ring, triangles))
}
