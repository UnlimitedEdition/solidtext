//! Prismatic solids with through holes along Y. Contours are validated exactly,
//! then bridged into one loop and ear-clipped. A positive orientation of every
//! triangle together with the paired-edge check in `mesh` proves the covering.
use crate::error::Result;
use crate::mesh::{check_budget, fail, Map, Mesh};
use crate::num::{hypot, single};
use crate::predicates::{orient, touches, P2};
use std::f64::consts::PI;

pub const MAX_HOLES: usize = 64;
pub const MAX_POINTS: usize = 2048;

pub fn winding(p: &[P2], code: &'static str) -> Result<i32> {
    // The lowest, then leftmost vertex is convex, so its turn gives the sign.
    let n = p.len();
    let mut k = 0;
    for i in 1..n {
        if p[i][1] < p[k][1] || (p[i][1] == p[k][1] && p[i][0] < p[k][0]) {
            k = i;
        }
    }
    let sign = orient(p[(k + n - 1) % n], p[k], p[(k + 1) % n]);
    if sign != 0 {
        return Ok(sign);
    }
    let mut area = 0.0;
    for i in 0..n {
        let (a, b) = (p[i], p[(i + 1) % n]);
        area += (a[0] - p[0][0]) * (b[1] - p[0][1]) - (b[0] - p[0][0]) * (a[1] - p[0][1]);
    }
    if area == 0.0 {
        fail(code, "Zero-area profile.")
    } else {
        Ok(if area > 0.0 { 1 } else { -1 })
    }
}

pub fn contains(ring: &[P2], p: P2) -> bool {
    let mut inside = false;
    for i in 0..ring.len() {
        let (a, b) = (ring[(i + ring.len() - 1) % ring.len()], ring[i]);
        if (a[1] > p[1]) != (b[1] > p[1]) {
            let side = orient(a, b, p);
            if if b[1] > a[1] { side > 0 } else { side < 0 } {
                inside = !inside;
            }
        }
    }
    inside
}

fn check_contours(contours: &[Vec<P2>], code: &'static str) -> Result<Vec<i32>> {
    struct Edge {
        a: P2,
        b: P2,
        c: usize,
        i: usize,
        n: usize,
    }
    let mut edges = Vec::new();
    for (c, points) in contours.iter().enumerate() {
        let n = points.len();
        edges.extend((0..n).map(|i| Edge { a: points[i], b: points[(i + 1) % n], c, i, n }));
    }
    for (i, e) in edges.iter().enumerate() {
        for f in &edges[i + 1..] {
            if e.c == f.c && (f.i == e.i + 1 || (e.i == 0 && f.i == f.n - 1)) {
                continue;
            }
            if touches(e.a, e.b, f.a, f.b) {
                return fail(
                    code,
                    if e.c == f.c {
                        "Profile edges cross or touch.".to_string()
                    } else if e.c == 0 {
                        format!("Hole {} crosses or touches the outer contour.", f.c - 1)
                    } else {
                        format!("Holes {} and {} cross or touch.", e.c - 1, f.c - 1)
                    },
                );
            }
        }
    }
    for i in 1..contours.len() {
        if !contains(&contours[0], contours[i][0]) {
            return fail(code, format!("Hole {} lies outside the outer contour.", i - 1));
        }
        for j in 1..contours.len() {
            if i != j && contains(&contours[j], contours[i][0]) {
                return fail(code, format!("Hole {} lies inside hole {}.", i - 1, j - 1));
            }
        }
    }
    contours.iter().map(|c| winding(c, code)).collect()
}

/// Is the direction toward q inside the polygon at this occurrence of a vertex?
fn opens_toward(p: &[P2], ring: &[usize], k: usize, q: P2) -> bool {
    let n = ring.len();
    let (a, b, c) = (p[ring[(k + n - 1) % n]], p[ring[k]], p[ring[(k + 1) % n]]);
    let (left, right) = (orient(a, b, q) > 0, orient(b, c, q) > 0);
    if orient(a, b, c) >= 0 {
        left && right
    } else {
        left || right
    }
}

fn clear(p: &[P2], ring: &[usize], a: usize, b: usize) -> bool {
    (0..ring.len()).all(|i| {
        let (c, d) = (ring[i], ring[(i + 1) % ring.len()]);
        if c != a && c != b && d != a && d != b {
            return !touches(p[a], p[b], p[c], p[d]);
        }
        // An edge that shares an endpoint may not run along the bridge.
        let shared = if c == a || c == b { c } else { d };
        let far = if shared == c { d } else { c };
        let other = if shared == a { b } else { a };
        let (s, o, f) = (p[shared], p[other], p[far]);
        !(far != other && orient(s, o, f) == 0 && (f[0] - s[0]) * (o[0] - s[0]) + (f[1] - s[1]) * (o[1] - s[1]) > 0.0)
    })
}

/// Join one hole to the outer loop with a two-way cut.
fn bridge(p: &[P2], ring: &mut Vec<usize>, holes: &mut Vec<Vec<usize>>) -> Result<()> {
    let fits = |k: usize, h: usize, m: usize| {
        let (a, b) = (ring[k], holes[h][m]);
        opens_toward(p, ring, k, p[b]) && clear(p, ring, a, b) && holes.iter().all(|r| clear(p, r, a, b))
    };
    let mut nearest = Vec::new();
    for (h, hole) in holes.iter().enumerate() {
        for (m, v) in hole.iter().enumerate() {
            let q = p[*v];
            let mut best = (f64::INFINITY, 0);
            for (k, v) in ring.iter().enumerate() {
                let d = hypot(&[p[*v][0] - q[0], p[*v][1] - q[1]]);
                if d < best.0 {
                    best = (d, k);
                }
            }
            nearest.push((best.0, h, m, best.1));
        }
    }
    nearest.sort_by(|a, b| a.0.total_cmp(&b.0).then(a.1.cmp(&b.1)).then(a.2.cmp(&b.2)));
    let found = nearest.iter().map(|(_, h, m, k)| (*k, *h, *m)).find(|(k, h, m)| fits(*k, *h, *m)).or_else(|| {
        let all = holes.iter().enumerate().flat_map(|(h, hole)| (0..hole.len()).map(move |m| (h, m)));
        all.flat_map(|(h, m)| (0..ring.len()).map(move |k| (k, h, m))).find(|(k, h, m)| fits(*k, *h, *m))
    });
    let Some((k, h, m)) = found else { return fail("G_PROFILE", "Cannot connect a hole to the outer contour.") };
    let hole = holes.remove(h);
    let cut: Vec<usize> = hole[m..].iter().chain(&hole[..=m]).chain([&ring[k]]).copied().collect();
    ring.splice(k + 1..k + 1, cut);
    Ok(())
}

/// The same for faces with very many holes: take the hole that reaches furthest
/// along the first axis, and try the closest points of the outline first.
fn bridge_next(p: &[P2], ring: &mut Vec<usize>, holes: &mut Vec<Vec<usize>>, reach: &mut Vec<f64>) -> Result<()> {
    let h = (0..holes.len()).fold(0, |best, i| if reach[i] > reach[best] { i } else { best });
    let mut corners: Vec<usize> = (0..holes[h].len()).collect();
    corners.sort_by(|a, b| p[holes[h][*b]][0].total_cmp(&p[holes[h][*a]][0]).then(a.cmp(b)));
    for m in corners {
        let b = holes[h][m];
        let far = |k: usize| (p[ring[k]][0] - p[b][0]) * (p[ring[k]][0] - p[b][0]) + (p[ring[k]][1] - p[b][1]) * (p[ring[k]][1] - p[b][1]);
        let mut order: Vec<(f64, usize)> = (0..ring.len()).map(|k| (far(k), k)).collect();
        let closer = |x: &(f64, usize), y: &(f64, usize)| x.0.total_cmp(&y.0).then(x.1.cmp(&y.1));
        let fits = |k: usize| opens_toward(p, ring, k, p[b]) && clear(p, ring, ring[k], b) && holes.iter().all(|r| clear(p, r, ring[k], b));
        // One of the closest few almost always fits. Sort the rest only when none does.
        let few = order.len().min(8);
        if few < order.len() {
            order.select_nth_unstable_by(few, closer);
        }
        order[..few].sort_unstable_by(closer);
        let found = order[..few].iter().map(|o| o.1).find(|k| fits(*k)).or_else(|| {
            order[few..].sort_unstable_by(closer);
            order[few..].iter().map(|o| o.1).find(|k| fits(*k))
        });
        if let Some(k) = found {
            let hole = holes.swap_remove(h);
            reach.swap_remove(h);
            let cut: Vec<usize> = hole[m..].iter().chain(&hole[..=m]).chain([&ring[k]]).copied().collect();
            ring.splice(k + 1..k + 1, cut);
            return Ok(());
        }
    }
    fail("G_PROFILE", "Cannot connect a hole to the outer contour.")
}

fn clip(p: &[P2], ring: &[usize]) -> Result<Vec<[usize; 3]>> {
    let n = ring.len();
    let mut next: Vec<usize> = (0..n).map(|i| (i + 1) % n).collect();
    let mut prev: Vec<usize> = (0..n).map(|i| (i + n - 1) % n).collect();
    let at = |i: usize| p[ring[i]];
    let mut reflex: Vec<bool> = (0..n).map(|i| orient(at(prev[i]), at(i), at(next[i])) <= 0).collect();
    // Only a reflex corner can obstruct an ear. They are searched by first axis.
    // A corner that is not reflex stays so, because clipping makes corners smaller.
    let mut hollow: Vec<(f64, usize)> = (0..n).filter(|i| reflex[*i]).map(|i| (at(i)[0], i)).collect();
    hollow.sort_unstable_by(|a, b| a.0.total_cmp(&b.0).then(a.1.cmp(&b.1)));
    let mut triangles = Vec::with_capacity(n);
    let (mut left, mut i, mut misses) = (n, 0, 0);
    while left > 3 {
        let (a, c) = (prev[i], next[i]);
        let mut ear = !reflex[i];
        if ear {
            let (x, y, z) = (at(a), at(i), at(c));
            let low = [x[0].min(y[0]).min(z[0]), x[1].min(y[1]).min(z[1])];
            let high = [x[0].max(y[0]).max(z[0]), x[1].max(y[1]).max(z[1])];
            // Include the boundary.
            let first = hollow.partition_point(|(x, _)| *x < low[0]);
            ear = !hollow[first..].iter().take_while(|(x, _)| *x <= high[0]).any(|(_, k)| {
                let q = at(*k);
                let own = ring[*k] == ring[a] || ring[*k] == ring[i] || ring[*k] == ring[c];
                let near = q[1] >= low[1] && q[1] <= high[1];
                near && reflex[*k] && !own && orient(x, y, q) >= 0 && orient(y, z, q) >= 0 && orient(z, x, q) >= 0
            });
        }
        if ear {
            triangles.push([ring[a], ring[i], ring[c]]);
            next[a] = c;
            prev[c] = a;
            left -= 1;
            misses = 0;
            reflex[a] = reflex[a] && orient(at(prev[a]), at(a), at(c)) <= 0;
            reflex[c] = reflex[c] && orient(at(a), at(c), at(next[c])) <= 0;
            i = next[c]; // Skipping one vertex spreads the fans and limits slivers.
        } else {
            i = c;
            misses += 1;
            if misses > left {
                return fail("G_PROFILE", "Cannot triangulate the perforated profile.");
            }
        }
    }
    if orient(at(prev[i]), at(i), at(next[i])) <= 0 {
        return fail("G_PROFILE", "Cannot triangulate the perforated profile.");
    }
    triangles.push([ring[prev[i]], ring[i], ring[next[i]]]);
    Ok(triangles)
}

/// Ear clipping can leave needle triangles between aligned holes. Flip shared
/// edges toward the constrained Delaunay triangulation, which has none that
/// can be avoided. Contour edges belong to one triangle and never flip.
fn relax(p: &[P2], triangles: &mut [[usize; 3]]) {
    let mut owner: Map<(usize, usize), usize> = Map::default();
    let mut queue = Vec::with_capacity(3 * triangles.len());
    for (i, t) in triangles.iter().enumerate() {
        for k in 0..3 {
            owner.insert((t[k], t[(k + 1) % 3]), i);
            queue.push((t[k], t[(k + 1) % 3]));
        }
    }
    let angle = |o: usize, a: usize, b: usize| {
        let (u, v) = ([p[a][0] - p[o][0], p[a][1] - p[o][1]], [p[b][0] - p[o][0], p[b][1] - p[o][1]]);
        libm::atan2((u[0] * v[1] - u[1] * v[0]).abs(), u[0] * v[0] + u[1] * v[1])
    };
    let mut budget = 40 * triangles.len() + 1000;
    while budget > 0 {
        budget -= 1;
        let Some((a, b)) = queue.pop() else { break };
        let (Some(&i), Some(&j)) = (owner.get(&(a, b)), owner.get(&(b, a))) else { continue };
        let third = |t: [usize; 3]| t.into_iter().find(|v| *v != a && *v != b);
        let (Some(c), Some(d)) = (third(triangles[i]), third(triangles[j])) else { continue };
        if c == d || owner.contains_key(&(c, d)) || owner.contains_key(&(d, c)) {
            continue;
        }
        if !(angle(c, a, b) + angle(d, a, b) > PI + 1e-9) || orient(p[c], p[a], p[d]) <= 0 || orient(p[d], p[b], p[c]) <= 0 {
            continue;
        }
        owner.remove(&(a, b));
        owner.remove(&(b, a));
        triangles[i] = [c, a, d];
        triangles[j] = [d, b, c];
        for t in [i, j] {
            for k in 0..3 {
                let edge = (triangles[t][k], triangles[t][(k + 1) % 3]);
                owner.insert(edge, t);
                if k != 2 {
                    queue.push(edge);
                }
            }
        }
    }
}

/// Triangles between an outline and its holes. Material is on the left of every ring.
pub fn fill(points: &[P2], rings: &[Vec<usize>], many: bool) -> Result<Vec<[usize; 3]>> {
    let mut outline = rings[0].clone();
    let mut holes = rings[1..].to_vec();
    let mut reach: Vec<f64> = holes.iter().map(|h| h.iter().fold(f64::NEG_INFINITY, |m, v| m.max(points[*v][0]))).collect();
    while !holes.is_empty() {
        if many {
            bridge_next(points, &mut outline, &mut holes, &mut reach)?;
        } else {
            bridge(points, &mut outline, &mut holes)?;
        }
    }
    let mut triangles = clip(points, &outline)?;
    relax(points, &mut triangles);
    Ok(triangles)
}

pub fn prism(height: f64, contours: &[Vec<P2>]) -> Result<Mesh> {
    let total: usize = contours.iter().map(Vec::len).sum();
    if total > MAX_POINTS {
        return fail("G_LIMIT", format!("A perforated profile may contain at most {MAX_POINTS} points."));
    }
    check_budget(2 * total, 4 * total + 4 * (contours.len() - 1) - 4)?;
    let signs = check_contours(contours, "G_PROFILE")?;
    let narrow: Vec<Vec<P2>> = contours.iter().map(|c| c.iter().map(|q| q.map(single)).collect()).collect();
    if check_contours(&narrow, "G_PRECISION")? != signs {
        return fail("G_PRECISION", "Profile winding changes at binary32 precision.");
    }
    let points = contours.concat();
    let mut offset = 0;
    let mut rings = Vec::new();
    for (c, contour) in contours.iter().enumerate() {
        let mut ring: Vec<usize> = (offset..offset + contour.len()).collect();
        offset += contour.len();
        // Material stays on the left: outer counterclockwise, holes clockwise.
        if signs[c] != if c > 0 { -1 } else { 1 } {
            ring.reverse();
        }
        rings.push(ring);
    }
    let triangles = fill(&points, &rings, false)?;
    let mut mesh = Mesh::default();
    for y in [-height / 2.0, height / 2.0] {
        mesh.positions.extend(points.iter().map(|[x, z]| [*x, y, *z]));
    }
    let mut push = |list: [usize; 6]| mesh.indices.extend(list.map(|i| i as u32));
    for [a, b, c] in triangles {
        push([a, b, c, c + total, b + total, a + total]);
    }
    for ring in rings {
        for i in 0..ring.len() {
            let (a, b) = (ring[i], ring[(i + 1) % ring.len()]);
            push([a, a + total, b + total, a, b + total, b]);
        }
    }
    Ok(mesh)
}
