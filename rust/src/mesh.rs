//! Closed triangle meshes in millimetres, and the proof that they are closed.
use crate::error::{Error, Result};
use crate::num::{add, hypot, scale, single, sub, V3};
use std::collections::hash_map::Entry;
use std::collections::{HashMap, HashSet};
use std::hash::{BuildHasherDefault, Hasher};

pub const COORDINATE_LIMIT: f64 = 100_000.0;

#[derive(Debug, Clone, Default, PartialEq)]
pub struct Mesh {
    pub positions: Vec<V3>,
    pub indices: Vec<u32>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Stats {
    pub bounds: [V3; 2],
    pub volume: f64,
    pub edges: usize,
    /// Euler characteristic: 2 for a ball, 0 for a ring.
    pub chi: i64,
    /// Separate pieces of material. Only cut, union and intersect can give more than one.
    pub bodies: usize,
}

/// Mixes well-spread integer keys. The keys come from our own vertex numbers
/// and coordinates, and their count is bounded.
#[derive(Default)]
pub struct Mix(u64);
impl Hasher for Mix {
    fn finish(&self) -> u64 {
        self.0 ^ (self.0 >> 32)
    }
    fn write(&mut self, bytes: &[u8]) {
        for b in bytes {
            self.write_u64(u64::from(*b));
        }
    }
    fn write_u64(&mut self, n: u64) {
        self.0 = (self.0.rotate_left(5) ^ n ^ (n >> 29)).wrapping_mul(0x9E37_79B9_7F4A_7C15);
    }
    fn write_usize(&mut self, n: usize) {
        self.write_u64(n as u64);
    }
}
pub type Map<K, V> = HashMap<K, V, BuildHasherDefault<Mix>>;
pub type Set<K> = HashSet<K, BuildHasherDefault<Mix>>;

pub fn fail<T>(code: &'static str, message: impl Into<String>) -> Result<T> {
    Err(Error::new(code, message))
}

pub fn check_budget(vertices: usize, triangles: usize) -> Result<()> {
    if vertices > 40_000 || triangles > 70_000 {
        return fail("G_LIMIT", "A mesh may contain at most 40000 vertices and 70000 triangles.");
    }
    Ok(())
}

pub fn key(p: V3) -> [u64; 3] {
    p.map(|v| (v + 0.0).to_bits())
}

fn read_positions(positions: &[V3]) -> Result<([V3; 2], Vec<V3>)> {
    let (mut min, mut max) = ([f64::INFINITY; 3], [f64::NEG_INFINITY; 3]);
    let mut exact = Set::default();
    let mut preview = Set::default();
    let mut rounded = Vec::with_capacity(positions.len());
    for p in positions {
        for axis in 0..3 {
            let value = p[axis];
            if !value.is_finite() || value.abs() > COORDINATE_LIMIT {
                return fail("G_RANGE", "Vertex coordinates must be finite and within ±100000 mm.");
            }
            min[axis] = min[axis].min(value);
            max[axis] = max[axis].max(value);
        }
        let q = p.map(single);
        if !exact.insert(key(*p)) {
            return fail("G_MESH", "Duplicate vertex position.");
        }
        if !preview.insert(key(q)) {
            return fail("G_PRECISION", "Vertices coincide at binary32 precision.");
        }
        rounded.push(q);
    }
    Ok(([min, max], rounded))
}

/// Six times the signed volume around a local origin, with compensated
/// summation. Absolute product magnitudes bound the scale of cancellation.
struct Volume {
    origin: V3,
    sum: f64,
    correction: f64,
    scale: f64,
}

impl Volume {
    fn new(origin: V3) -> Self {
        Volume { origin, sum: 0.0, correction: 0.0, scale: 0.0 }
    }

    fn face(&mut self, a: V3, b: V3, c: V3, code: &'static str) -> Result<V3> {
        let u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
        let v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
        let n = crate::num::cross(u, v);
        let ex = (u[1] * v[2]).abs() + (u[2] * v[1]).abs();
        let ey = (u[2] * v[0]).abs() + (u[0] * v[2]).abs();
        let ez = (u[0] * v[1]).abs() + (u[1] * v[0]).abs();
        if n[0].abs() + n[1].abs() + n[2].abs() <= 16.0 * f64::EPSILON * (ex + ey + ez) {
            return fail(code, "Degenerate or numerically unresolved triangle.");
        }
        let (x, y, z) = (a[0] - self.origin[0], a[1] - self.origin[1], a[2] - self.origin[2]);
        let term = x * n[0] + y * n[1] + z * n[2] - self.correction;
        let next = self.sum + term;
        self.correction = (next - self.sum) - term;
        self.sum = next;
        self.scale += x.abs() * ex + y.abs() * ey + z.abs() * ez;
        Ok(n)
    }

    fn outward(&self, code: &'static str) -> Result<()> {
        if self.sum > 64.0 * f64::EPSILON * self.scale {
            return Ok(());
        }
        fail(code, "Expected positive, numerically resolved signed volume and outward winding.")
    }
}

fn next_corner(edge: usize) -> usize {
    if edge % 3 == 2 {
        edge - 2
    } else {
        edge + 1
    }
}

const NONE: u32 = u32::MAX;

/// Every outgoing half-edge must belong to exactly one fan at its vertex.
/// Paired edges alone would also allow two fans pinched at one vertex.
fn check_links(first: &[u32], degree: &[u32], twin: &[u32]) -> Result<()> {
    for (start, degree) in first.iter().zip(degree) {
        if *start == NONE {
            return fail("G_MESH", "Unreferenced vertex.");
        }
        let start = *start as usize;
        let (mut visited, mut edge) = (0, start);
        loop {
            edge = next_corner(twin[edge] as usize);
            visited += 1;
            if edge == start || visited >= *degree {
                break;
            }
        }
        if edge != start || visited != *degree {
            return fail("G_MESH", "Non-manifold vertex with a disconnected link.");
        }
    }
    Ok(())
}

/// Number each triangle by the connected surface it belongs to.
fn surfaces(twin: &[u32]) -> (Vec<u32>, usize) {
    let mut number = vec![NONE; twin.len() / 3];
    let mut count = 0;
    let mut queue = Vec::new();
    for start in 0..number.len() {
        if number[start] != NONE {
            continue;
        }
        number[start] = count;
        queue.push(start);
        while let Some(face) = queue.pop() {
            for t in &twin[3 * face..3 * face + 3] {
                let neighbor = *t as usize / 3;
                if number[neighbor] == NONE {
                    number[neighbor] = count;
                    queue.push(neighbor);
                }
            }
        }
        count += 1;
    }
    (number, count as usize)
}

/// Accepts only one closed, connected, outward surface that stays so in binary32.
pub fn inspect(mesh: &Mesh) -> Result<Stats> {
    examine(mesh, false)
}

/// The same proof for the result of cut, union or intersect, which may have
/// several pieces and closed cavities.
pub fn inspect_solid(mesh: &Mesh) -> Result<Stats> {
    examine(mesh, true)
}

fn examine(mesh: &Mesh, several: bool) -> Result<Stats> {
    let Mesh { positions, indices } = mesh;
    let n = positions.len();
    let faces = indices.len() / 3;
    check_budget(n, indices.len().div_ceil(3))?;
    if n < 4 || faces < 4 || indices.len() % 3 != 0 {
        return fail("G_MESH", "Expected a closed surface with complete triangles.");
    }
    let (bounds, rounded) = read_positions(positions)?;
    let mut source = Volume::new(positions[0]);
    let mut preview = Volume::new(rounded[0]);
    let mut first = vec![NONE; n];
    let mut degree = vec![0u32; n];
    let mut twin = vec![NONE; indices.len()];
    let mut edges: Map<u64, u32> = Map::default();
    edges.reserve(indices.len() / 2);
    let mut unique: Set<u64> = Set::default();
    unique.reserve(faces);
    let wide = n as u64;
    // A long thin triangle has its problem at its shortest side, not at a far corner.
    let middle = |t: &[u32]| {
        let side = |k: usize| [t[k], t[(k + 1) % 3]].map(|v| positions[v as usize]);
        let length = |k: usize| if t[k] == t[(k + 1) % 3] { f64::INFINITY } else { hypot(&sub(side(k)[1], side(k)[0])) };
        let [a, b] = side((1..3).fold(0, |best, k| if length(k) < length(best) { k } else { best }));
        scale(add(a, b, 1.0), 0.5)
    };
    let bad = |t: &[u32], message: &str| Err(Error::new("G_MESH", message).near(middle(t)));
    for (f, t) in indices.chunks_exact(3).enumerate() {
        let base = 3 * f;
        if t.iter().any(|v| *v as usize >= n) {
            return fail("G_MESH", "Triangle index outside the vertex array.");
        }
        let (a, b, c) = (t[0], t[1], t[2]);
        let (low, high) = (a.min(b).min(c), a.max(b).max(c));
        let mid = a + b + c - low - high;
        if mid == low || mid == high {
            return bad(t, "Triangle repeats a vertex.");
        }
        if !unique.insert((u64::from(low) * wide + u64::from(mid)) * wide + u64::from(high)) {
            return bad(t, "Duplicate triangle.");
        }
        let (a, b, c) = (a as usize, b as usize, c as usize);
        let normal = source.face(positions[a], positions[b], positions[c], "G_MESH").map_err(|e| e.near(middle(t)))?;
        let narrow = preview.face(rounded[a], rounded[b], rounded[c], "G_PRECISION").map_err(|e| e.near(middle(t)))?;
        if !(crate::num::dot(normal, narrow) > 0.0) {
            return fail("G_PRECISION", "A face changes orientation at binary32 precision.");
        }
        for e in base..base + 3 {
            let (u, v) = (indices[e], indices[next_corner(e)]);
            first[u as usize] = e as u32;
            degree[u as usize] += 1;
            match edges.entry(u64::from(u.min(v)) * wide + u64::from(u.max(v))) {
                Entry::Vacant(slot) => {
                    slot.insert(e as u32);
                }
                Entry::Occupied(slot) => {
                    let other = *slot.get();
                    if twin[other as usize] != NONE {
                        return bad(&[u, v, u], "Edge has more than two incident faces.");
                    }
                    if indices[other as usize] == u {
                        return bad(&[u, v, u], "Adjacent faces have inconsistent winding.");
                    }
                    twin[e] = other;
                    twin[other as usize] = e as u32;
                }
            }
        }
    }
    if edges.len() * 2 != indices.len() {
        return fail("G_MESH", "Open boundary edge.");
    }
    check_links(&first, &degree, &twin)?;
    let (surface, count) = surfaces(&twin);
    if count > 1 && !several {
        return fail("G_MESH", "Disconnected surface components.");
    }
    source.outward("G_MESH")?;
    preview.outward("G_PRECISION")?;
    // The surface of a cavity points inward, so its own volume is negative.
    let mut own = vec![0.0; count];
    for (t, s) in indices.chunks_exact(3).zip(&surface) {
        let [a, b, c]: [V3; 3] = std::array::from_fn(|k| crate::num::sub(positions[t[k] as usize], positions[0]));
        own[*s as usize] += crate::num::dot(a, crate::num::cross(b, c));
    }
    let bodies = own.iter().filter(|v| **v > 0.0).count();
    Ok(Stats { bounds, volume: source.sum / 6.0, edges: edges.len(), chi: n as i64 - edges.len() as i64 + faces as i64, bodies })
}
