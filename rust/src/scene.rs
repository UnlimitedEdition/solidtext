//! A plan with its meshes: equal shapes are built once, and every part has a pose.
use crate::boolean::{Key, Memory, Work};
use crate::compiler::{Part, Plan, Transform};
use crate::error::{Error, Result};
use crate::kernel;
use crate::mesh::{Mesh, Stats};
use crate::num::V3;
use crate::solid;
use std::collections::HashMap;
use std::f64::consts::PI;

const VERTICES: usize = 160_000;
const TRIANGLES: usize = 200_000;
/// Comparisons for cut, union and intersect in one scene.
const WORK: u64 = 60_000_000;

pub type Matrix = [f64; 16];

#[derive(Debug)]
pub struct Shape {
    pub mesh: Mesh,
    pub stats: Stats,
}

#[derive(Debug)]
pub struct Scene {
    pub plan: Plan,
    /// Distinct shapes, and for each part the number of its shape.
    pub shapes: Vec<Shape>,
    pub shape_of: Vec<usize>,
    pub vertices: usize,
    pub triangles: usize,
    pub bounds: [V3; 2],
}

pub fn multiply(a: &Matrix, b: &Matrix) -> Matrix {
    std::array::from_fn(|n| {
        let (i, j) = (n % 4, n - n % 4);
        a[i] * b[j] + a[4 + i] * b[j + 1] + a[8 + i] * b[j + 2] + a[12 + i] * b[j + 3]
    })
}

pub fn apply(m: &Matrix, [x, y, z]: V3) -> V3 {
    std::array::from_fn(|i| m[i] * x + m[4 + i] * y + m[8 + i] * z + m[12 + i])
}

pub fn rigid(t: &Transform, time: f64) -> Matrix {
    let [a, b, c]: V3 = std::array::from_fn(|i| ((t.rotate[i] + time * t.spin[i]) % 360.0) * (PI * 2.0) / 360.0);
    let (u, v, s, h, f, g) = (libm::cos(a), libm::sin(a), libm::cos(b), libm::sin(b), libm::cos(c), libm::sin(c));
    let [x, y, z] = t.at;
    [f * s, g * s, -h, 0.0, f * h * v - g * u, g * h * v + f * u, s * v, 0.0, f * h * u + g * v, g * h * u - f * v, s * u, 0.0, x, y, z, 1.0]
}

pub fn check_time(time: f64) -> Result<()> {
    if !time.is_finite() || time.abs() > 1e9 {
        return Err(Error::new("K3_PLAN", "Time outside the supported range."));
    }
    Ok(())
}

/// Local coordinates to world, at a time in seconds.
pub fn pose(part: &Part, time: f64) -> Matrix {
    let mut steps = part.transforms.iter().map(|t| rigid(t, time));
    let first = steps.next().unwrap_or_else(|| rigid(&Transform::default(), 0.0));
    steps.fold(first, |m, next| multiply(&m, &next))
}

fn extents([low, high]: &[V3; 2], m: &Matrix) -> [V3; 2] {
    let c = apply(m, std::array::from_fn(|i| (low[i] + high[i]) / 2.0));
    let half: V3 = std::array::from_fn(|i| (high[i] - low[i]) / 2.0);
    let r: V3 = std::array::from_fn(|i| m[i].abs() * half[0] + m[i + 4].abs() * half[1] + m[i + 8].abs() * half[2]);
    [std::array::from_fn(|i| c[i] - r[i]), std::array::from_fn(|i| c[i] + r[i])]
}

pub fn signature(part: &Part) -> Key {
    let mut name = part.op.to_string();
    let mut bits: Vec<u64> = part.args.iter().map(|v| (v + 0.0).to_bits()).collect();
    if let Some(edge) = part.edge {
        bits.push(u64::MAX);
        bits.extend(edge.map(f64::to_bits));
    }
    if let Some(holes) = &part.holes {
        bits.push(u64::MAX - 1);
        bits.extend(holes.iter().flatten().map(|v| (v + 0.0).to_bits()));
    }
    if let Some(holes) = &part.cross_holes {
        bits.push(u64::MAX - 2);
        for (axis, hole) in holes {
            bits.push(*axis as u64);
            bits.extend(hole.map(|v| (v + 0.0).to_bits()));
        }
    }
    for group in part.solids.iter().flatten() {
        name += "{";
        for inner in group {
            let (text, more) = signature(inner);
            name += &text;
            name += ";";
            bits.extend([u64::MAX - 3, more.len() as u64, inner.transforms.len() as u64]);
            bits.extend(more);
            bits.extend(inner.transforms.iter().flat_map(|t| t.at.into_iter().chain(t.rotate)).map(|v| (v + 0.0).to_bits()));
        }
        name += "}";
    }
    (name, bits)
}

pub fn build(plan: Plan) -> Result<Scene> {
    build_again(plan, &mut Memory::default())
}

/// The same, faster when much of the scene was in the memory from the last time.
pub(crate) fn build_again(plan: Plan, memory: &mut Memory) -> Result<Scene> {
    let mut work = Work { left: WORK, memory: std::mem::take(memory) };
    let scene = assemble(plan, &mut work);
    *memory = work.memory;
    memory.end_round(scene.is_ok());
    scene
}

fn assemble(plan: Plan, work: &mut Work) -> Result<Scene> {
    let limit = if plan.large { 4_000_000 } else { TRIANGLES };
    let mut known: HashMap<Key, usize> = HashMap::new();
    let (mut shapes, mut shape_of): (Vec<Shape>, _) = (Vec::new(), Vec::with_capacity(plan.parts.len()));
    let (mut vertices, mut triangles, mut distinct) = (0, 0, 0);
    let (mut min, mut max) = ([f64::INFINITY; 3], [f64::NEG_INFINITY; 3]);
    for part in &plan.parts {
        let problem = |code, message: &str| Err(Error::new(code, message).at(part.line, part.column));
        if part.transforms.iter().any(|t| t.rotate.iter().chain(&t.spin).any(|a| a.abs() > 1e6)) {
            return problem("K3_RANGE", "Transform exceeds the position or angle budget.");
        }
        let key = signature(part);
        let index = match known.get(&key) {
            Some(i) => *i,
            None => {
                if part.op.starts_with("asset") {
                    return problem("K3_ASSET", "Imported meshes are not available here.");
                }
                let made = if part.solids.is_some() || part.cross_holes.is_some() {
                    solid::make(part, work)
                } else {
                    kernel::make(&part.op, &part.args, part.holes.as_deref(), part.edge)
                };
                let (mesh, stats) = made.map_err(|e| if (e.line, e.column) == (1, 1) { e.at(part.line, part.column) } else { e })?;
                vertices += mesh.positions.len();
                distinct += mesh.indices.len() / 3;
                if vertices > VERTICES || distinct > TRIANGLES {
                    return problem("K3_LIMIT", "Distinct geometry budget exceeded.");
                }
                shapes.push(Shape { mesh, stats });
                known.insert(key, shapes.len() - 1);
                shapes.len() - 1
            }
        };
        triangles += shapes[index].mesh.indices.len() / 3;
        if triangles > limit {
            return problem("K3_LIMIT", "Drawn triangle budget exceeded.");
        }
        let [low, high] = extents(&shapes[index].stats.bounds, &pose(part, 0.0));
        for i in 0..3 {
            min[i] = min[i].min(low[i]);
            max[i] = max[i].max(high[i]);
        }
        shape_of.push(index);
    }
    Ok(Scene { plan, shapes, shape_of, vertices, triangles, bounds: [min, max] })
}

impl Scene {
    /// Every part with its shape.
    pub fn parts(&self) -> impl Iterator<Item = (&Part, &Shape)> {
        self.plan.parts.iter().zip(self.shape_of.iter().map(|i| &self.shapes[*i]))
    }
    /// Sum over the parts, so overlapping material is counted more than once.
    pub fn volume(&self) -> f64 {
        self.parts().map(|(_, s)| s.stats.volume).fold(0.0, |a, b| a + b)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::params;

    const MODEL: &str = "solidtext 0.7; scene A { param bore = 6mm; param tooth = 3mm;
        part plate = cut { part body = union { part disc = cylinder(40mm, 12mm, 48); part hub = box(30mm, 30mm, 30mm); };
            repeat row(i, 6) { part b = cylinder(bore, 60mm, 24) at(28mm * cos(60deg * i), 0mm, 28mm * sin(60deg * i)); } } color #ffffff;
        part jaw = cut { part body = box(40mm, 20mm, 20mm);
            repeat t(i, 5) { part v = box(tooth, tooth, 30mm) at(7mm * (i - 2), 10mm, 0mm) rotate(0deg, 0deg, 45deg); } } color #ffffff; }";

    fn run(bore: &str, tooth: &str, memory: Memory) -> (Result<Scene>, Work) {
        let changes = [("bore".to_string(), bore.to_string()), ("tooth".to_string(), tooth.to_string())];
        let mut work = Work { left: WORK, memory };
        let scene = assemble(params::patch(MODEL, &changes).expect("valid").1, &mut work);
        work.memory.end_round(scene.is_ok());
        (scene, work)
    }

    /// What was built before changes neither the result nor the work that is charged.
    #[test]
    fn memory_changes_nothing_but_time() {
        let mut memory = Memory::default();
        let (mut good, mut bad) = (0, 0);
        for (bore, tooth) in [("6mm", "3mm"), ("6mm", "4mm"), ("6mm", "4mm"), ("80mm", "4mm"), ("7mm", "4mm"), ("80mm", "3mm"), ("6mm", "3mm")] {
            let (fresh, first) = run(bore, tooth, Memory::default());
            let (again, second) = run(bore, tooth, memory);
            memory = second.memory;
            assert_eq!(first.left, second.left, "{bore} {tooth}");
            match (fresh, again) {
                (Ok(a), Ok(b)) => {
                    good += 1;
                    assert_eq!(a.shapes.len(), 2);
                    assert!(a.shapes.iter().zip(&b.shapes).all(|(a, b)| a.mesh == b.mesh && a.stats == b.stats));
                }
                (Err(a), Err(b)) => {
                    bad += 1;
                    assert_eq!((a.code, a.line, a.column), (b.code, b.line, b.column));
                }
                _ => panic!("{bore} {tooth}: one way works and the other does not"),
            }
        }
        assert_eq!((good, bad), (5, 2));
    }
}
